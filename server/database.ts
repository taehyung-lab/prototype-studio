import type { IncomingMessage } from 'node:http';
import postgres from 'postgres';
import { loadEnv, type ViteDevServer } from 'vite';
import type { Meeting } from '../src/features/workshop/model/meeting';
import type { JobRecord, JobStore } from './jobs';

/**
 * 회의(studio_workshop)와 AI 작업(studio_jobs)을 저장하는 로컬 PostgreSQL.
 * STUDIO_PG_PORT로 접속한 화면만 쓰고, 다른 포트의 화면은 브라우저에 저장한다.
 */
export function openDatabase(server: ViteDevServer) {
  const env = loadEnv('mock', process.cwd(), ['PG', 'STUDIO_']);
  let sql: ReturnType<typeof postgres> | undefined;
  server.httpServer?.once('close', () => void sql?.end());
  return {
    shared: (req: IncomingMessage) =>
      !!env.STUDIO_PG_PORT && req.socket.localPort === Number(env.STUDIO_PG_PORT),
    async connect() {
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
      await sql`create table if not exists public.studio_jobs (id text primary key, payload jsonb not null, modified timestamptz default now())`;
      return sql;
    },
  };
}
type Connect = ReturnType<typeof openDatabase>['connect'];

export function jobStore(connect: Connect): JobStore {
  const save = (sql: postgres.Sql | postgres.TransactionSql, job: JobRecord) =>
    sql`insert into public.studio_jobs(id,payload) values (${job.id},${JSON.stringify(job)}::text::jsonb)
      on conflict (id) do update set payload=excluded.payload,modified=now()`;
  return {
    async list() {
      const sql = await connect();
      const rows = await sql`select payload from public.studio_jobs order by modified`;
      return rows.map((r) => r.payload as JobRecord);
    },
    async read(id) {
      const sql = await connect();
      const [row] = await sql`select payload from public.studio_jobs where id=${id}`;
      return row?.payload as JobRecord | undefined;
    },
    async put(job) {
      await save(await connect(), job);
    },
    async remove(ids) {
      const sql = await connect();
      await sql`delete from public.studio_jobs where id in ${sql(ids)}`;
    },
    async meeting(id) {
      const sql = await connect();
      const [row] = await sql`select payload from public.studio_workshop where id=${id}`;
      return row?.payload as Meeting | undefined;
    },
    async commit(m, base, job) {
      const sql = await connect();
      const json = JSON.stringify(m);
      return sql.begin(async (tx) => {
        const rows = base
          ? await tx`update public.studio_workshop set payload=${json}::text::jsonb,stamp=${m.stamp},modified=now() where id=${m.id} and stamp=${base} returning stamp`
          : await tx`insert into public.studio_workshop(id,stamp,payload) values (${m.id},${m.stamp},${json}::text::jsonb) on conflict do nothing returning stamp`;
        if (rows.length) await save(tx, job);
        return rows.length > 0;
      });
    },
  };
}
