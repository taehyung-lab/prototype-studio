import { type IncomingMessage } from 'node:http';
import { z } from 'zod';
import type { Plugin } from 'vite';
import { openDatabase } from './database';
import { readNotion } from './read-notion';
import { readFigma } from './read-figma';
import { storedMeeting } from '../src/features/workshop/model/stored-meeting';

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
/** 요청 본문. 회의 한 건의 자료와 시연이 들어갈 크기(32MB)를 넘으면 undefined다. */
export async function readBody(req: IncomingMessage) {
  const parts: Buffer[] = [];
  let bytes = 0;
  for await (const part of req) {
    bytes += part.length;
    if (bytes > 32000000) return undefined;
    parts.push(part);
  }
  return Buffer.concat(parts).toString();
}
export function workspace(): Plugin {
  return {
    name: 'local-workspace',
    apply: (_, env) => env.mode === 'mock' && env.command === 'serve',
    configureServer(server) {
      const database = openDatabase(server);
      for (const action of ['meetings', 'notion', 'figma']) {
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
            const body = await readBody(req);
            if (body === undefined) {
              send({}, 413);
              return;
            }
            const input = JSON.parse(body);
            if (action === 'notion') {
              send(
                await readNotion(
                  z.string().parse(input.url),
                  z.number().int().min(1).max(99).default(1).parse(input.round),
                  z.uuid().optional().parse(input.file),
                  z.boolean().default(false).parse(input.child)
                )
              );
              return;
            }
            if (action === 'figma') {
              send(await readFigma(z.string().parse(input.url)));
              return;
            }
            if (!database.shared(req)) {
              send(null);
              return;
            }
            const db = await database.connect();
            if (input.op === 'list') {
              const rows =
                await db`select payload from public.studio_workshop order by modified desc`;
              send(rows.map((r) => r.payload));
              return;
            }
            const m = storedMeeting.parse(input.meeting);
            const json = JSON.stringify(m);
            const rows =
              input.op === 'import' || m.stamp === 1
                ? await db`insert into public.studio_workshop(id,stamp,payload) values (${m.id},${m.stamp},${json}::text::jsonb) on conflict do nothing returning stamp`
                : await db`update public.studio_workshop set payload=${json}::text::jsonb,stamp=${m.stamp},modified=now() where id=${m.id} and stamp=${m.stamp - 1} returning stamp`;
            send({ saved: !!rows.length }, rows.length || input.op === 'import' ? 200 : 409);
          } catch {
            send({}, action === 'meetings' ? 503 : 422);
          }
        });
      }
    },
  };
}
