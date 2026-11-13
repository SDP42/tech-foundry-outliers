/**
 * Try the Repo Atlas from a terminal:
 *   node extension/dist/atlas-cli.js <repo> "<query>" [budget] [--text]
 */
import { Atlas, renderPack } from '../atlas/atlas';

async function main() {
  const [root, query = 'flask config command', budget = '12000', flag] = process.argv.slice(2);
  const atlas = new Atlas(root);
  const s = await atlas.build();
  if (flag !== '--json') console.log(`indexed ${s.files} files, ${s.chunks} chunks, ${s.commits} commits in ${s.ms} ms`);
  const p = atlas.pack(query, Number(budget));
  if (flag === '--json') {
    console.log(JSON.stringify({ query: p.query, budget: p.budget, used: p.used, stats: p.stats, nearMisses: p.nearMisses,
      items: p.items.map(({ file, tier, tokens, reasons }) => ({ file, tier, tokens, reasons })) }));
    return;
  }
  console.log(`pack: ${p.used}/${p.budget} tokens, ${p.items.length} items, ${p.stats.ms} ms\n`);
  for (const it of p.items) console.log(`${it.tier.padEnd(7)} ${String(it.tokens).padStart(5)}  ${it.file.padEnd(34)} ${it.reasons.map(r => r.label).join(' · ')}`);
  console.log('\nnear misses:', p.nearMisses.map(n => n.file).join(', '));
  if (flag === '--text') console.log('\n' + renderPack(p));
}
main().catch(e => { console.error(e); process.exit(1); });
