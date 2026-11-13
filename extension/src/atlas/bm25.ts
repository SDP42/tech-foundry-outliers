const STOP = new Set('a an and are as at be by for from has have in is it its of on or that the this to was were will with not no if else return self none true false def class import any all new must also be should can into than then their them they which who when where what how out use used using'.split(' '));

/** Splits identifiers (snake_case, camelCase, dotted) into lowercase terms; keeps the joined form too. */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []) {
    const parts = raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[_\s]+/).filter(Boolean);
    const joined = raw.toLowerCase();
    if (!STOP.has(joined) && joined.length > 1) out.push(joined);
    if (parts.length > 1) for (const p of parts) { const t = p.toLowerCase(); if (!STOP.has(t) && t.length > 1) out.push(t); }
  }
  return out.map(stem);
}

/** Tiny suffix stemmer: commands→command, masking→mask, configured→configur. Good enough for code search. */
function stem(t: string): string {
  if (t.length > 5 && t.endsWith('ing')) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.length > 4 && t.endsWith('es') && !t.endsWith('ses')) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  if (t.length > 5 && t.endsWith('ed')) return t.slice(0, -2);
  return t;
}

/** Okapi BM25 over documents given as token arrays. */
export class BM25 {
  private readonly df = new Map<string, number>();
  private readonly tf: Map<string, number>[] = [];
  private readonly len: number[] = [];
  private avg = 0;

  constructor(docs: string[][], private readonly k1 = 1.2, private readonly b = 0.75) {
    for (const d of docs) {
      const m = new Map<string, number>();
      for (const t of d) m.set(t, (m.get(t) ?? 0) + 1);
      for (const t of m.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      this.tf.push(m);
      this.len.push(d.length);
    }
    this.avg = this.len.reduce((a, b) => a + b, 0) / Math.max(1, docs.length);
  }

  /** Returns [docIndex, score] for docs with a positive score, best first. */
  search(query: string[], limit = 50): [number, number][] {
    const N = this.tf.length;
    const terms = [...new Set(query)];
    const scores: [number, number][] = [];
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (const t of terms) {
        const f = this.tf[i].get(t);
        if (!f) continue;
        const df = this.df.get(t)!;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        s += idf * (f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + this.b * this.len[i] / this.avg));
      }
      if (s > 0) scores.push([i, s]);
    }
    return scores.sort((a, b) => b[1] - a[1]).slice(0, limit);
  }
}
