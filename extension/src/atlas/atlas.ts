import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { BM25, tokenize } from './bm25';
import { chunksFor, type Chunk } from './symbols';
import { coChange, listFiles, partners, type CoChange } from './git';

const INDEXED = /\.(py|pyi|rst|md|toml|cfg|ini|ts|tsx|js|jsx|go|rs|java|rb)$/i;
const SKIP_DIR = /(^|\/)(node_modules|\.git|\.venv|venv|dist|build|__pycache__|\.tox|\.mypy_cache|site-packages)\//;
const MAX_FILE_BYTES = 400_000;

export type ReasonKind = 'mention' | 'bm25' | 'symbol' | 'co-change' | 'test-pair' | 'doc-pair';
export interface Reason { kind: ReasonKind; label: string }
export type Tier = 'full' | 'outline' | 'stub';

export interface PackItem {
  file: string;
  tier: Tier;
  tokens: number;
  score: number;
  reasons: Reason[];
  content: string;
}

export interface ContextPack {
  query: string;
  budget: number;
  used: number;
  items: PackItem[];
  nearMisses: { file: string; reasons: Reason[] }[];
  stats: { files: number; chunks: number; commits: number; ms: number };
}

const tokens = (s: string) => Math.ceil(s.length / 4);

/**
 * Repo Atlas: an offline, in-editor index that answers "which code matters for this request?"
 * Signals: BM25 over symbol-sized chunks, symbol-name matches, explicit @mentions, git co-change,
 * and test/doc pairing. Fused with Reciprocal Rank Fusion; every result keeps its reasons.
 */
export class Atlas {
  private chunks: Chunk[] = [];
  private byFile = new Map<string, Chunk[]>();
  private bm25 = new BM25([]);
  private chunkTokens: string[][] = [];
  private cc: CoChange = { commits: new Map(), pairs: new Map(), depth: 0 };
  private files: string[] = [];
  private fileSet = new Set<string>();
  ready = false;

  constructor(private readonly root: string, private readonly read: (rel: string) => Promise<string> = rel => fs.readFile(path.join(root, rel), 'utf8')) {}

  async build(): Promise<{ files: number; chunks: number; commits: number; ms: number }> {
    const t0 = Date.now();
    const listed = (await listFiles(this.root)) ?? [];
    this.files = listed.filter(f => INDEXED.test(f) && !SKIP_DIR.test(f + '/'));
    this.fileSet = new Set(this.files);
    const [chunkLists, cc] = await Promise.all([
      Promise.all(this.files.map(async f => {
        try {
          const st = await fs.stat(path.join(this.root, f));
          if (st.size > MAX_FILE_BYTES) return [];
          return chunksFor(f, await this.read(f));
        } catch { return []; }
      })),
      coChange(this.root),
    ]);
    this.cc = cc;
    this.byFile = new Map(this.files.map((f, i) => [f, chunkLists[i]]));
    this.reindex();
    this.ready = true;
    return { files: this.files.length, chunks: this.chunks.length, commits: cc.depth, ms: Date.now() - t0 };
  }

  /** Re-chunk one file (on save or overlay edit) and refresh lexical stats. */
  async update(file: string): Promise<void> {
    if (!INDEXED.test(file)) return;
    try { this.byFile.set(file, chunksFor(file, await this.read(file))); } catch { this.byFile.delete(file); }
    if (!this.fileSet.has(file)) { this.files.push(file); this.fileSet.add(file); }
    this.reindex();
  }

  private reindex(): void {
    this.chunks = [...this.byFile.values()].flat();
    // Name and path are weighted by repetition so a hit on `routes_command` beats a passing mention.
    this.chunkTokens = this.chunks.map(c => tokenize(`${c.file} ${c.qualname} ${c.qualname} ${c.signature} ${c.doc} ${c.text}`));
    this.bm25 = new BM25(this.chunkTokens);
  }

  get stats() { return { files: this.files.length, chunks: this.chunks.length, commits: this.cc.depth }; }

  pack(query: string, budget = 12000, mentions: string[] = []): ContextPack {
    const t0 = Date.now();
    const q = tokenize(query);
    const qset = new Set(q);
    const reasons = new Map<string, Reason[]>();
    const addReason = (f: string, r: Reason) => {
      const list = reasons.get(f) ?? []; if (!list.some(x => x.kind === r.kind)) list.push(r); reasons.set(f, list);
    };
    const lists: { weight: number; files: string[] }[] = [];

    // 1. explicit @mentions (files or symbols)
    const mentioned: string[] = [];
    for (const m of mentions) {
      const file = this.fileSet.has(m) ? m : this.files.find(f => f.endsWith('/' + m) || f === m);
      if (file) { mentioned.push(file); addReason(file, { kind: 'mention', label: '@mention' }); continue; }
      const sym = this.chunks.find(c => c.name === m || c.qualname === m);
      if (sym) { mentioned.push(sym.file); addReason(sym.file, { kind: 'mention', label: `@${m}` }); }
    }
    lists.push({ weight: 4, files: mentioned });

    // 2. lexical (BM25 over chunks → best chunk per file)
    const hits = this.bm25.search(q, 120);
    const chunkScore = new Map<Chunk, number>(hits.map(([i, s]) => [this.chunks[i], s]));
    const lexFiles: string[] = [];
    for (const [i] of hits) {
      const c = this.chunks[i];
      if (!lexFiles.includes(c.file)) {
        lexFiles.push(c.file);
        const matched = [...new Set(this.chunkTokens[i].filter(t => qset.has(t)))].slice(0, 3);
        addReason(c.file, { kind: 'bm25', label: `bm25: ${matched.join(', ')}` });
      }
    }
    lists.push({ weight: 1, files: lexFiles });

    // 3. symbol-name overlap (e.g. "command" ↔ routes_command, shell_command)
    const symHits = new Map<string, number>();
    for (const c of this.chunks) {
      if (c.kind === 'module' || c.kind === 'doc-section') continue;
      const n = tokenize(c.qualname).filter(t => qset.has(t)).length;
      if (n) symHits.set(c.file, Math.max(symHits.get(c.file) ?? 0, n));
    }
    const symFiles = [...symHits].sort((a, b) => b[1] - a[1]).map(([f]) => f);
    for (const f of symFiles.slice(0, 10)) addReason(f, { kind: 'symbol', label: 'symbol match' });
    lists.push({ weight: 1, files: symFiles });

    // Seeds = best *source* files so far (tests/docs are expanded *to*, never *from*); they get a boost.
    const isSource = (f: string) => !/(^|\/)(tests?|docs?|examples?)\//.test(f) && !/\.(rst|md|txt)$/i.test(f) && !/(^|\/)test_[^/]+$/.test(f);
    const seeds = rrf(lists).filter(([f]) => isSource(f)).slice(0, 2).map(([f]) => f);
    for (const s of seeds) addReason(s, { kind: 'symbol', label: 'anchor' });
    lists.push({ weight: 1.5, files: seeds });

    // 4. git co-change partners of the seeds
    const coList: [string, number][] = [];
    for (const s of seeds) {
      for (const p of partners(this.cc, s)) {
        if (p.confidence < 0.08 || !this.fileSet.has(p.file) || p.file === s || /^CHANGES|^HISTORY|^CHANGELOG/i.test(path.basename(p.file))) continue;
        coList.push([p.file, p.confidence]);
        addReason(p.file, { kind: 'co-change', label: `co-change ${p.confidence.toFixed(2)} with ${path.basename(s)}` });
      }
    }
    lists.push({ weight: 1.2, files: coList.sort((a, b) => b[1] - a[1]).map(([f]) => f) });

    // 5. test and doc pairing for source seeds
    const pairs: string[] = [];
    for (const s of seeds) {
      if (!s.endsWith('.py') || /(^|\/)tests?\//.test(s)) continue;
      const stem = path.basename(s, '.py');
      for (const f of this.files) {
        if (f !== s && new RegExp(`(^|/)tests?/(.*/)?test_${stem}\\.py$`).test(f)) { pairs.push(f); addReason(f, { kind: 'test-pair', label: `tests ${path.basename(s)}` }); }
        if (new RegExp(`(^|/)docs?/(.*/)?${stem}\\.(rst|md)$`).test(f)) { pairs.push(f); addReason(f, { kind: 'doc-pair', label: `documents ${path.basename(s)}` }); }
      }
    }
    lists.push({ weight: 1.2, files: pairs });

    // Fuse and pack down the granularity ladder.
    const ranked = rrf(lists);
    const items: PackItem[] = [];
    let used = 0;
    const header = 120; // per-item framing overhead in tokens
    let fullSlots = 4, outlineSlots = 8;

    for (const [file, score] of ranked) {
      if (items.length >= 40) break;
      const fileChunks = this.byFile.get(file) ?? [];
      const best = fileChunks
        .filter(c => chunkScore.has(c))
        .sort((a, b) => chunkScore.get(b)! - chunkScore.get(a)!);
      const tiers: Tier[] = fullSlots > 0 && best.length ? ['full', 'outline', 'stub'] : outlineSlots > 0 ? ['outline', 'stub'] : ['stub'];
      for (const tier of tiers) {
        const content = render(tier, file, best, fileChunks);
        const cost = tokens(content) + header;
        if (used + cost > budget) continue;
        items.push({ file, tier, tokens: cost, score, reasons: reasons.get(file) ?? [], content });
        used += cost;
        if (tier === 'full') fullSlots--; else if (tier === 'outline') outlineSlots--;
        break;
      }
    }
    const packed = new Set(items.map(i => i.file));
    const nearMisses = ranked.filter(([f]) => !packed.has(f)).slice(0, 3).map(([file]) => ({ file, reasons: reasons.get(file) ?? [] }));
    return { query, budget, used, items, nearMisses, stats: { ...this.stats, ms: Date.now() - t0 } };
  }

  /** Definitions and references of a symbol name. */
  findSymbol(name: string): string {
    const defs = this.chunks.filter(c => c.name === name || c.qualname === name);
    const refRe = new RegExp(`\\b${name.replace(/[^\w]/g, '')}\\b`);
    const refs: string[] = [];
    for (const [file, cs] of this.byFile) {
      for (const c of cs) {
        if (c.kind === 'doc-section') continue;
        c.text.split('\n').forEach((l, i) => { if (refRe.test(l) && refs.length < 40 && !defs.some(d => d.file === file && d.startLine === c.startLine + i)) refs.push(`${file}:${c.startLine + i}: ${l.trim()}`); });
      }
    }
    if (!defs.length && !refs.length) {
      const near = this.chunks.filter(c => c.kind !== 'module' && c.name.toLowerCase().includes(name.toLowerCase().slice(0, 5))).slice(0, 8);
      return `No symbol named "${name}". ${near.length ? 'Similar: ' + near.map(c => `${c.qualname} (${c.file}:${c.startLine})`).join(', ') : ''}`;
    }
    return [
      `Definitions (${defs.length}):`, ...defs.map(d => `  ${d.file}:${d.startLine}-${d.endLine}  ${d.signature}${d.doc ? '  — ' + d.doc : ''}`),
      `References (${refs.length}${refs.length === 40 ? '+' : ''}):`, ...refs.map(r => '  ' + r),
    ].join('\n');
  }

  coChanged(file: string): string {
    const ps = partners(this.cc, file, 10);
    if (!this.cc.depth) return 'No git history available.';
    if (!ps.length) return `No strong co-change partners for ${file} in ${this.cc.depth} commits.`;
    return `Files changed together with ${file} (${this.cc.commits.get(file)} commits):\n` + ps.map(p => `  ${p.confidence.toFixed(2)}  ${p.file}  (${p.shared} shared commits)`).join('\n');
  }

  /** Test files paired with a source file by name (tests/test_<stem>.py). */
  pairedTests(file: string): string[] {
    const stem = path.basename(file).replace(/\.[^.]+$/, '');
    return this.files.filter(f => new RegExp(`(^|/)tests?/(.*/)?test_${stem}\\.py$`).test(f));
  }

  /** Innermost function/class containing a 1-based line. */
  symbolAt(file: string, line: number): Chunk | undefined {
    return (this.byFile.get(file) ?? [])
      .filter(c => c.kind !== 'module' && c.kind !== 'doc-section' && c.startLine <= line && line <= c.endLine)
      .sort((a, b) => (a.endLine - a.startLine) - (b.endLine - b.startLine))[0];
  }

  /** Names of symbols overlapping a 1-based line range. */
  symbolsIn(file: string, start: number, end: number): string[] {
    return (this.byFile.get(file) ?? [])
      .filter(c => c.kind !== 'module' && c.kind !== 'doc-section' && c.startLine <= end && c.endLine >= start)
      .map(c => c.qualname);
  }

  symbolSearch(name: string): string[] {
    const n = name.toLowerCase();
    return this.chunks.filter(c => c.kind !== 'module' && c.kind !== 'doc-section' && c.qualname.toLowerCase().includes(n))
      .slice(0, 40).map(c => `${c.file}:${c.startLine}: ${c.signature}`);
  }
}

function rrf(lists: { weight: number; files: string[] }[], k = 60): [string, number][] {
  const score = new Map<string, number>();
  for (const { weight, files } of lists) files.forEach((f, r) => score.set(f, (score.get(f) ?? 0) + weight / (k + r + 1)));
  return [...score].sort((a, b) => b[1] - a[1]);
}

function numbered(c: Chunk, maxLines = 140): string {
  const lines = c.text.split('\n');
  const shown = lines.slice(0, maxLines).map((l, i) => `${String(c.startLine + i).padStart(5)}  ${l}`);
  if (lines.length > maxLines) shown.push(`        … ${lines.length - maxLines} more lines (read_file ${c.file} ${c.startLine + maxLines}-${c.endLine})`);
  return shown.join('\n');
}

function render(tier: Tier, file: string, best: Chunk[], all: Chunk[]): string {
  if (tier === 'stub') return '';
  if (tier === 'full') return best.slice(0, 3).map(c => numbered(c)).join('\n\n');
  const outline = (best.length ? best : all).slice(0, 14)
    .map(c => `  L${c.startLine}-${c.endLine} ${c.kind === 'doc-section' ? '§ ' : ''}${c.signature}${c.doc ? '  — ' + c.doc : ''}`);
  return outline.join('\n');
}

/** Plain-text rendering of a pack for the model. */
export function renderPack(p: ContextPack): string {
  const out = [`Context pack for: "${p.query}"  (${p.used}/${p.budget} tokens, ${p.items.length} files from ${p.stats.files} indexed)`];
  for (const it of p.items) {
    out.push(`\n### ${it.file}  [${it.tier}]  ${it.reasons.map(r => r.label).join(' · ')}`);
    if (it.content) out.push(it.content);
  }
  if (p.nearMisses.length) out.push(`\nLeft out (near misses): ${p.nearMisses.map(n => n.file).join(', ')}`);
  out.push('\nUse read_file for full context before editing; stubs and outlines are pointers, not the whole file.');
  return out.join('\n');
}
