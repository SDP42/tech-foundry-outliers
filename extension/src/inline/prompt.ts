import * as path from 'node:path';
import { renderPack, type Atlas } from '../atlas/atlas';

/**
 * The inline-edit request sent to the cartograph-inline agent. Kept small and explicit so it
 * works with weak or local models: the exact selection, its symbols, a tiny related-code pack,
 * and one unambiguous instruction about the tool call.
 */
export function buildInlineMessage(atlas: Atlas, rel: string, region: { start: number; end: number }, selected: string, instruction: string): string {
  const symbols = atlas.ready ? atlas.symbolsIn(rel, region.start + 1, region.end) : [];
  let related = '';
  if (atlas.ready) {
    const pack = atlas.pack(`${instruction} ${symbols.join(' ')}`, 2500, [rel]);
    pack.items = pack.items.filter(i => i.file !== rel && i.tier !== 'stub').slice(0, 3);
    if (pack.items.length) related = `\n\nRelated code (for reference only, do not edit):\n${renderPack(pack)}`;
  }
  const lang = path.extname(rel).slice(1) || 'text';
  return [
    `Inline edit in ${rel}, lines ${region.start + 1}-${region.end}${symbols.length ? ` (${symbols.join(', ')})` : ''}.`,
    `Instruction: ${instruction}`,
    '',
    'Selected code (this exact text is old_text):',
    '```' + lang,
    selected,
    '```',
    '',
    `Call propose_edit exactly once with path="${rel}", old_text set to the selected code above, and new_text set to the complete replacement for those lines. Keep the indentation. Change nothing outside the selection.`,
    related,
  ].join('\n');
}
