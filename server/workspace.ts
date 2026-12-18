import { type IncomingMessage } from 'node:http';
import postgres from 'postgres';
import { z } from 'zod';
import { loadEnv, type Plugin } from 'vite';
import { readNotion } from './read-notion';

export function localRequest(req: IncomingMessage) {
  const host = req.headers.host ?? '';
  return (
    req.method === 'POST' &&
    /^(127\.0\.0\.1|localhost):\d+$/.test(host) &&
    req.headers.origin === 'http://' + host &&
    req.headers['sec-fetch-site'] === 'same-origin' &&
    req.headers['content-type'] === 'application/json' &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
  );
}
const meeting = z.looseObject({
  id: z.union([z.uuid(), z.enum(['refund', 'signup'])]),
  stamp: z.number().int().positive(),
  title: z.string(),
  date: z.string(),
  summary: z.string(),
  sources: z.array(
    z.looseObject({
      name: z.string(),
      body: z.string(),
      link: z.url({ protocol: /^https?$/ }).optional(),
    })
  ),
  points: z.array(z.object({ id: z.string(), text: z.string() })),
  comments: z.array(z.object({ text: z.string() }).loose()),
  versions: z.array(
    z.looseObject({ notes: z.object({ points: z.array(z.unknown()) }).loose() })
  ),
});
export function workspace(): Plugin {
  return {
    name: 'local-workspace',
    apply: (_, env) => env.mode === 'mock' && env.command === 'serve',
    configureServer(server) {
      const env = loadEnv('mock', process.cwd(), ['PG', 'STUDIO_']);
      const port = env.STUDIO_PG_PORT;
      let sql: ReturnType<typeof postgres> | undefined;
      async function database() {
        if (!sql) {
          if (!env.PGDATABASE || !env.PGHOST) throw Error();
          sql = postgres({
            host: env.PGHOST,
            port: Number(env.PGPORT || 5432),
            database: env.PGDATABASE,
            username: env.PGUSER,
            password: env.PGPASSWORD,
            max: 3,
            connect_timeout: 5,
            onnotice: () => {},
          });
        }
        await sql`create table if not exists public.studio_workshop (id text primary key, stamp integer not null, payload jsonb not null, modified timestamptz default now())`;
        return sql;
      }
      server.httpServer?.once('close', () => void sql?.end());
      for (const action of ['meetings', 'notion']) {
        server.middlewares.use('/__studio/' + action, async (req, res) => {
          if (!localRequest(req)) {
            res.writeHead(403).end();
            return;
          }
          const send = (data: unknown, code = 200) =>
            res
              .writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
              .end(JSON.stringify(data));
          try {
            const parts: Buffer[] = [];
            let bytes = 0;
            for await (const part of req) {
              bytes += part.length;
              if (bytes > 32000000) {
                send({}, 413);
                return;
              }
              parts.push(part);
            }
            const input = JSON.parse(Buffer.concat(parts).toString());
            if (action === 'notion') {
              send(await readNotion(z.string().parse(input.url)));
              return;
            }
            if (!port || req.socket.localPort !== Number(port)) {
              send(null);
              return;
            }
            const db = await database();
            if (input.op === 'list') {
              const rows =
                await db`select payload from public.studio_workshop order by modified desc`;
              send(rows.map((r) => r.payload));
              return;
            }
            const m = meeting.parse(input.meeting);
            const json = JSON.stringify(m);
            const rows =
              input.op === 'import' || m.stamp === 1
                ? await db`insert into public.studio_workshop(id,stamp,payload) values (${m.id},${m.stamp},${json}::text::jsonb) on conflict do nothing returning stamp`
                : await db`update public.studio_workshop set payload=${json}::text::jsonb,stamp=${m.stamp},modified=now() where id=${m.id} and stamp=${m.stamp - 1} returning stamp`;
            send({ saved: !!rows.length }, rows.length || input.op === 'import' ? 200 : 409);
          } catch {
            send({}, action === 'notion' ? 422 : 503);
          }
        });
      }
    },
  };
}
