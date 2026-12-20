/**
 * Writes the data behind the 3D Flask map: every file the Repo Atlas indexes, its real history, and what
 * the real retrieval picks for four requests. Run from the repo root:
 *   npx esbuild site/scripts/export-twin.ts --bundle --platform=node --outfile=/tmp/twin.cjs && node /tmp/twin.cjs <flask> site/src/twin.json
 */
import { writeFileSync } from 'node:fs';
import { Atlas } from '../../extension/src/atlas/atlas';
import { partners } from '../../extension/src/atlas/git';

const requests = [
  ['Add a flask config command', 'Add a new built-in CLI command flask config that prints the loaded application\'s configuration as JSON. It must be covered by a test and documented.'],
  ['Treat "off" as false in debug mode', "get_debug_flag should treat the values 'off' and 'n' as false as well"],
  ['Change the session cookie', 'Set the Partitioned attribute on the session cookie from a new config value'],
  ['Improve blueprint error handlers', 'Let a nested blueprint inherit error handlers from its parent blueprint'],
];

async function main() {
  const [root, out] = process.argv.slice(2);
  const atlas = new Atlas(root), stats = await atlas.build(), a = atlas as any;
  const files: string[] = a.files, at = new Map(files.map((f, i) => [f, i]));
  const data = {
    stats,
    files: files.map(f => ({ p: f, s: a.byFile.get(f).length, c: a.cc.commits.get(f) ?? 0, w: partners(a.cc, f, 5).filter(x => at.has(x.file)).map(x => [at.get(x.file), Math.round(x.confidence * 100)]) })),
    requests: requests.map(([title, text]) => {
      const pack = atlas.pack(text, 4000), seen = new Map<number, { f: number; t: number; why: string[] }>();
      for (const it of pack.items.filter(i => i.tier !== 'stub')) {
        const f = at.get(it.file)!, row = seen.get(f) ?? { f, t: 0, why: [] };
        row.t += it.tokens; for (const r of it.reasons) if (!row.why.includes(r.label)) row.why.push(r.label);
        seen.set(f, row);
      }
      return { title, used: pack.used, budget: pack.budget, picks: [...seen.values()] };
    }),
  };
  writeFileSync(out, JSON.stringify(data));
  console.log(stats, data.requests.map(r => [r.title, r.used, r.picks.map(p => files[p.f] + ' ' + p.t + ' ' + p.why.join('; '))]));
  const dirs: Record<string, number> = {}; for (const f of data.files) { const d = f.p.split('/').slice(0, 2).join('/'); dirs[d] = (dirs[d] ?? 0) + 1; }
  console.log(Object.entries(dirs).sort((x, y) => y[1] - x[1]).slice(0, 25), [...data.files].sort((x, y) => y.c - x.c).slice(0, 12).map(f => [f.p, f.c, f.s]));
}
main();
