import { createServer, type IncomingMessage } from 'node:http';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import postgres from 'postgres';

const derive = promisify(scrypt);
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const credentials = z.strictObject({
  loginId: z.string().trim().min(1).max(80),
  password: z.string().min(12).max(256),
});
const text = z
  .string()
  .max(100_000)
  .refine((s) => !s.includes('\0'));
const meeting = z
  .strictObject({
    requestId: z.uuid(),
    title: z.string().trim().min(1).max(160),
    meetingDate: z.iso.date().refine((s) => !s.startsWith('0000')),
    notes: text,
    reference: text,
    link: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(2048)]),
    file: z
      .strictObject({
        name: z
          .string()
          .max(255)
          .regex(/^[^/\\]+\.(txt|md)$/i),
        body: text.refine((s) => !!s.trim() && Buffer.byteLength(s) <= 100000),
      })
      .nullable(),
  })
  .refine((x) => !!(x.notes.trim() || x.reference.trim() || x.file));
const listing = z.object({
  keyword: z.string().max(160).default(''),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
});
class RequestError extends Error {
  status: number;
  constructor(status: number) {
    super();
    this.status = status;
  }
}
async function body(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new RequestError(415);
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2_000_000) throw new RequestError(413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString()) as unknown;
  } catch {
    throw new RequestError(400);
  }
}

export async function start(port: number, schema = 'public') {
  if (!/^(public|test_[a-f0-9]{32})$/.test(schema)) throw Error('invalid schema');
  const sql = postgres({ connection: { search_path: schema }, onnotice: () => {} });
  await sql.unsafe(await readFile(new URL('schema.sql', import.meta.url), 'utf8'));
  let origin = '';
  async function handle(req: IncomingMessage, path: string, query: URLSearchParams) {
    const method = req.method;
    if (path === '/api/auth/setup' && method === 'GET') {
      const [r] = await sql`select not exists(select 1 from accounts) as needed`;
      return r;
    }
    if ((path === '/api/auth/sign-in' || path === '/api/auth/setup') && method === 'POST') {
      const setup = path === '/api/auth/setup';
      const parsed = credentials.safeParse(await body(req));
      if (!parsed.success) throw new RequestError(setup ? 400 : 401);
      const { loginId, password } = parsed.data;
      const [user] = await sql`select salt,digest from accounts where login=${loginId}`;
      const salt = user?.salt ?? randomBytes(16).toString('hex');
      const digest = (await derive(password, salt, 64)) as Buffer;
      if (setup) {
        await sql.begin(async (tx) => {
          await tx`lock table accounts in exclusive mode`;
          const existing = await tx`select 1 from accounts limit 1`;
          if (existing.length) throw new RequestError(409);
          await tx`insert into accounts values(${loginId},'admin',${salt},${digest.toString('hex')})`;
        });
      } else if (!user || !timingSafeEqual(digest, Buffer.from(user.digest, 'hex')))
        throw new RequestError(401);
      const accessToken = randomBytes(32).toString('hex');
      await sql`delete from sessions where expires_at<=now()`;
      await sql`insert into sessions values(${hash(accessToken)},${loginId},now()+interval '8 hours')`;
      return { accessToken };
    }
    const fingerprint = hash(
      req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1] ?? ''
    );
    const [user] =
      await sql`select login, role from sessions join accounts using(login) where fingerprint=${fingerprint} and expires_at>now()`;
    if (!user) throw new RequestError(401);
    if (path === '/api/auth/sign-out' && method === 'POST') {
      await sql`delete from sessions where fingerprint=${fingerprint}`;
      return {};
    }
    if (path === '/api/auth/me' && method === 'GET') return user;
    if (path === '/api/meetings' && method === 'POST') {
      const data = meeting.parse(await body(req));
      const contentHash = hash(JSON.stringify(data));
      return sql.begin(async (tx) => {
        const [account] = await tx`select role from accounts where login=${user.login} for share`;
        if (!['admin', 'developer'].includes(account?.role)) throw new RequestError(403);
        const [created] =
          await tx`insert into meetings(author,request_id,content_hash,title,meeting_date)
 values(${user.login},${data.requestId},${contentHash},${data.title},${data.meetingDate})
 on conflict(author,request_id) do nothing returning id`;
        if (!created) {
          const [original] =
            await tx`select id,content_hash from meetings where author=${user.login} and request_id=${data.requestId}`;
          if (original?.content_hash !== contentHash) throw new RequestError(409);
          return { id: original.id };
        }
        for (const kind of ['notes', 'reference', 'link', 'file'] as const) {
          const value = kind === 'file' ? data.file?.body : data[kind];
          if (value?.trim())
            await tx`insert into sources(meeting_id,kind,filename,body)
 values(${created.id},${kind},${kind === 'file' ? (data.file?.name ?? null) : null},${value})`;
        }
        await tx`insert into analysis_jobs(meeting_id) values(${created.id})`;
        return { id: created.id };
      });
    }
    if (path === '/api/meetings' && method === 'GET') {
      const { page, keyword } = listing.parse(Object.fromEntries(query));
      const [result] = await sql`with matches as (
 select m.id,title,meeting_date::text as "meetingDate",author,status, m.created_at
 from meetings m join analysis_jobs j on m.id=j.meeting_id
 where strpos(lower(title),lower(${keyword}))>0)
 select count(*)::int as total,coalesce((select json_agg(r) from
 (select * from matches order by created_at desc,id desc limit 20 offset ${(page - 1) * 20}) r),'[]') as rows from matches`;
      return result;
    }
    const id = path.match(/^\/api\/meetings\/([^/]+)$/)?.[1];
    if (method === 'GET' && id && z.uuid().safeParse(id).success) {
      const [row] = await sql`select m.id,title,meeting_date::text as "meetingDate",author,status,
 max(body) filter(where kind='notes') notes,max(body) filter(where kind='reference') reference,
 max(body) filter(where kind='link') link,max(body) filter(where kind='file') as "fileBody",max(filename) as "fileName"
 from meetings m join analysis_jobs j on j.meeting_id=m.id join sources s on s.meeting_id=m.id
 where m.id=${id} group by m.id,j.status`;
      if (row) return row;
    }
    throw new RequestError(404);
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          header: {
            resultCode: status === 200 ? 200 : status * 10,
            resultMessage: status === 200 ? 'OK' : 'Request failed',
          },
          data,
        })
      );
    };
    try {
      if (
        'http://' + req.headers.host !== origin ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        throw new RequestError(403);
      const url = new URL(req.url ?? '/', origin);
      if (url.pathname.startsWith('/api/'))
        return send(200, await handle(req, url.pathname, url.searchParams));
      if (req.method !== 'GET') throw new RequestError(405);
      const asset = /^\/assets\/[\w.-]+\.(css|js)$/.test(url.pathname);
      const name = asset ? url.pathname : '/index.html';
      const file = await readFile(new URL('../dist' + name, import.meta.url));
      res.writeHead(200, {
        'Content-Type': asset
          ? name.endsWith('.js')
            ? 'text/javascript'
            : 'text/css'
          : 'text/html; charset=utf-8',
      });
      res.end(file);
    } catch (error) {
      const status =
        error instanceof RequestError ? error.status : error instanceof z.ZodError ? 400 : 500;
      if (status === 500)
        console.error(
          'Request failed',
          error instanceof postgres.PostgresError ? error.code : 'internal'
        );
      send(status, null);
    }
  });
  await new Promise<void>((resolve, reject) =>
    server.once('error', reject).listen(port, '127.0.0.1', resolve)
  );
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('TCP address required');
  origin = 'http://127.0.0.1:' + address.port;
  return {
    url: origin,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await sql.end();
    },
  };
}

if (import.meta.main) {
  const app = await start(Number(process.env.PORT ?? 4310));
  console.log('Prototype Studio', app.url);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void app.close());
}
