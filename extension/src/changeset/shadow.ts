import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { listFiles } from '../atlas/git';
import { isSecretFile, withoutSecrets } from './secrets';

export interface ShadowResult {
  command: string;
  exitCode: number | null;
  timedOut: boolean;
  output: string; // tail of combined stdout/stderr
  ms: number;
}

/**
 * Runs a command against a throwaway copy of the workspace with the proposed edits applied.
 * The user's files are never touched. Python `src/` layouts are put first on PYTHONPATH so tests
 * exercise the copy, not some other installed version of the package.
 */
export async function runInShadow(
  root: string,
  edits: { path: string; content: string | null }[],
  command: string,
  opts: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<ShadowResult> {
  const started = Date.now();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cartograph-shadow-'));
  try {
    const files = (await listFiles(root)) ?? [];
    const realRoot = await fs.realpath(root);
    await Promise.all(files.map(async f => {
      // Never copy in key files, or files a symlink pulls from outside the workspace.
      const real = await fs.realpath(path.join(root, f)).catch(() => null);
      if (!real?.startsWith(realRoot + path.sep) || await isSecretFile(root, f)) return;
      const dst = path.join(dir, f);
      await fs.mkdir(path.dirname(dst), { recursive: true });
      await fs.copyFile(path.join(root, f), dst).catch(() => undefined);
    }));
    for (const e of edits) {
      const dst = path.join(dir, e.path);
      if (e.content === null) await fs.rm(dst, { force: true });
      else { await fs.mkdir(path.dirname(dst), { recursive: true }); await fs.writeFile(dst, e.content); }
    }

    const env: NodeJS.ProcessEnv = { ...withoutSecrets(process.env), PYTHONDONTWRITEBYTECODE: '1', NO_COLOR: '1' };
    const src = path.join(dir, 'src');
    if (await fs.stat(src).then(s => s.isDirectory(), () => false)) env.PYTHONPATH = [src, env.PYTHONPATH].filter(Boolean).join(path.delimiter);

    return await new Promise<ShadowResult>(resolve => {
      const child = spawn(command, { cwd: dir, env, shell: true });
      let out = '';
      const keep = (b: Buffer) => { out += b.toString(); if (out.length > 200_000) out = out.slice(-100_000); };
      child.stdout.on('data', keep);
      child.stderr.on('data', keep);
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, opts.timeoutMs ?? 120_000);
      opts.signal?.addEventListener('abort', () => child.kill('SIGKILL'), { once: true });
      child.on('close', code => {
        clearTimeout(timer);
        resolve({ command, exitCode: code, timedOut, output: tail(out, 60), ms: Date.now() - started });
      });
    });
  } finally {
    void fs.rm(dir, { recursive: true, force: true });
  }
}

function tail(s: string, lines: number): string {
  const all = s.trimEnd().split('\n');
  return (all.length > lines ? [`… ${all.length - lines} earlier lines`, ...all.slice(-lines)] : all).join('\n');
}

/** Quotes one argument for the shell `runInShadow` uses. File names come from the agent, so they are untrusted. */
export function shellQuote(arg: string): string {
  if (/^[\w./@+-]+$/.test(arg)) return arg;
  if (process.platform === 'win32') {
    if (/["%!\r\n]/.test(arg)) throw new Error(`Unsafe file name: ${arg}`);
    return `"${arg}"`;
  }
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

/** One-line summary of a pytest run, e.g. "5 passed" or "2 failed, 3 passed". */
export function pytestSummary(output: string): string | undefined {
  const m = output.match(/=+\s*(.*?(?:passed|failed|error|no tests ran).*?)\s+in\s+[\d.]+s/i) ?? output.match(/^(\d+ (?:passed|failed).*?) in [\d.]+s/m);
  return m?.[1].replace(/=+/g, '').trim();
}
