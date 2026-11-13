import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Tracked + untracked-but-not-ignored files, as git sees them. Falls back to null outside a repo. */
export async function listFiles(root: string): Promise<string[] | null> {
  try {
    const { stdout } = await run('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, maxBuffer: 64 << 20 });
    return stdout.split('\n').filter(Boolean);
  } catch {
    return null;
  }
}

export interface CoChange {
  /** commits that touched each file */
  commits: Map<string, number>;
  /** pair counts: file → (other file → commits touching both) */
  pairs: Map<string, Map<string, number>>;
  depth: number;
}

/**
 * Mines `git log` for files that change together. Renames are followed (old paths are
 * mapped to today's path), so Flask's move into src/ does not erase history. Huge commits
 * (mass reformatting, licence headers) are ignored because they carry no coupling signal.
 */
export async function coChange(root: string, maxCommits = 4000, maxFilesPerCommit = 20): Promise<CoChange> {
  const empty: CoChange = { commits: new Map(), pairs: new Map(), depth: 0 };
  let stdout: string;
  try {
    ({ stdout } = await run('git', ['log', '-M', `-n${maxCommits}`, '--format=tformat:@', '--name-status'], { cwd: root, maxBuffer: 256 << 20 }));
  } catch {
    return empty;
  }
  const lines = stdout.split('\n');
  const alias = new Map<string, string>();
  for (const l of lines) {
    if (l.startsWith('R')) {
      const [, oldPath, newPath] = l.split('\t');
      alias.set(oldPath, alias.get(newPath) ?? newPath);
    }
  }
  const canon = (p: string) => { for (let i = 0; i < 10 && alias.has(p); i++) p = alias.get(p)!; return p; };

  const commits: string[][] = [];
  let cur: Set<string> | null = null;
  for (const l of lines) {
    if (l === '@') { cur = new Set(); commits.push(cur as unknown as string[]); continue; }
    if (!l.trim() || !cur) continue;
    const parts = l.split('\t');
    cur.add(canon(parts[parts.length - 1]));
  }

  const result: CoChange = { commits: new Map(), pairs: new Map(), depth: commits.length };
  for (const c of commits as unknown as Set<string>[]) {
    const files = [...c];
    if (files.length > maxFilesPerCommit) continue;
    for (const f of files) {
      result.commits.set(f, (result.commits.get(f) ?? 0) + 1);
      let m = result.pairs.get(f);
      if (!m) result.pairs.set(f, (m = new Map()));
      for (const g of files) if (g !== f) m.set(g, (m.get(g) ?? 0) + 1);
    }
  }
  return result;
}

/** Partners of `file` with confidence = P(other changes | file changes). Needs ≥3 shared commits. */
export function partners(cc: CoChange, file: string, limit = 8): { file: string; confidence: number; shared: number }[] {
  const n = cc.commits.get(file) ?? 0;
  const m = cc.pairs.get(file);
  if (!n || !m) return [];
  return [...m]
    .filter(([, k]) => k >= 3)
    .map(([f, k]) => ({ file: f, confidence: k / n, shared: k }))
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, limit);
}
