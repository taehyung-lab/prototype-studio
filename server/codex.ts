import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

/** 로그인된 로컬 Codex를 도구 없이 한 번 부른다. */
export const codexOptions = [
  '--ignore-user-config',
  '--ephemeral',
  '--skip-git-repo-check',
  '--sandbox',
  'read-only',
  '--disable',
  'shell_tool',
  '--disable',
  'unified_exec',
  '--disable',
  'apps',
  '--disable',
  'hooks',
  '--disable',
  'multi_agent_v2',
  '-c',
  'model_reasoning_effort="low"',
];

/** 답이 schema에 맞을 때만 돌려준다. 실패는 login·missing·quota·provider·invalid 코드로 알린다. pictures는 그림 파일 경로다. */
export async function runCodex<T extends z.ZodType>(
  schema: T,
  prompt: string,
  pictures: string[],
  signal: AbortSignal
): Promise<z.infer<T>> {
  const dir = await mkdtemp(join(tmpdir(), 'studio-ai-'));
  try {
    await writeFile(join(dir, 'schema.json'), JSON.stringify(z.toJSONSchema(schema)));
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        'codex',
        [
          'exec',
          ...codexOptions,
          '--output-schema',
          'schema.json',
          '-o',
          'result.json',
          ...pictures.flatMap((path) => ['-i', path]),
          '-',
        ],
        {
          cwd: dir,
          signal,
          stdio: ['pipe', 'ignore', 'pipe'],
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            CODEX_HOME: process.env.CODEX_HOME,
          },
        }
      );
      let reason = 'provider';
      child.stderr.on('data', (buffer) => {
        const text = String(buffer);
        if (/usage limit|rate limit|quota exceeded/i.test(text)) reason = 'quota';
        if (/unauthorized|not logged in|authentication required|please sign in/i.test(text))
          reason = 'login';
      });
      child.on('error', (e: NodeJS.ErrnoException) =>
        reject(Error(e.code === 'ENOENT' ? 'missing' : 'provider'))
      );
      child.stdin.on('error', () => reject(Error('provider')));
      child.on('close', (code) => (code === 0 ? resolve() : reject(Error(reason))));
      child.stdin.end(prompt);
    });
    try {
      return schema.parse(JSON.parse(await readFile(join(dir, 'result.json'), 'utf8')));
    } catch {
      throw Error('invalid');
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
