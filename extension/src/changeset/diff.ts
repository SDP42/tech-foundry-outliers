/** A contiguous change: replace `oldLines` starting at 0-based `oldStart` with `newLines`. */
export interface Hunk {
  id: number;
  oldStart: number;
  oldLines: string[];
  newLines: string[];
}

export type HunkState = 'pending' | 'accepted' | 'rejected';

/**
 * Line diff via LCS. Inputs here are regions or single files (≤ a few thousand lines), so the
 * O(n·m) table is fine and gives minimal, stable hunks.
 */
export function diffLines(a: string[], b: string[]): Hunk[] {
  // Trim the common prefix/suffix first: most edits touch a small part of the input.
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const A = a.slice(pre, a.length - suf), B = b.slice(pre, b.length - suf);

  const n = A.length, m = B.length;
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    lcs[i][j] = A[i] === B[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }

  const hunks: Hunk[] = [];
  let i = 0, j = 0, cur: Hunk | null = null;
  const flush = () => { if (cur) { hunks.push(cur); cur = null; } };
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { flush(); i++; j++; continue; }
    if (!cur) cur = { id: hunks.length, oldStart: pre + i, oldLines: [], newLines: [] };
    if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) cur.newLines.push(B[j++]);
    else cur.oldLines.push(A[i++]);
  }
  flush();
  return hunks;
}

/** How many lines a change adds and removes; `before` is null for a new file. */
export function countLines(before: string | null, after: string): { added: number; removed: number } {
  if (before === null) return { added: after.split('\n').length, removed: 0 };
  const hunks = diffLines(before.split('\n'), after.split('\n'));
  return { added: hunks.reduce((n, h) => n + h.newLines.length, 0), removed: hunks.reduce((n, h) => n + h.oldLines.length, 0) };
}

/** Rebuild text from the original lines, taking the new side only for hunks `take` says yes to. */
export function applyHunks(original: string[], hunks: Hunk[], take: (h: Hunk) => boolean): string[] {
  const out: string[] = [];
  let pos = 0;
  for (const h of hunks) {
    out.push(...original.slice(pos, h.oldStart));
    out.push(...(take(h) ? h.newLines : h.oldLines));
    pos = h.oldStart + h.oldLines.length;
  }
  out.push(...original.slice(pos));
  return out;
}

/** Where each hunk starts in the text produced by applyHunks (for placing CodeLens). */
export function hunkPositions(hunks: Hunk[], take: (h: Hunk) => boolean): number[] {
  let delta = 0;
  return hunks.map(h => {
    const at = h.oldStart + delta;
    delta += (take(h) ? h.newLines.length : h.oldLines.length) - h.oldLines.length;
    return at;
  });
}
