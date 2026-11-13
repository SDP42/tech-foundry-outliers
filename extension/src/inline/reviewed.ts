/**
 * Edits the user already reviewed in the editor (inline mode). When TrueForge resumes after the
 * approval and actually executes propose_edit, the tool reports the user's decision instead of
 * re-applying text that is already on disk (or was rejected).
 */
const decided = new Map<string, string>();
const key = (file: string, oldText: string) => `${file.replace(/^\.?\//, '')}\u0000${oldText.trim()}`;

export function markReviewed(file: string, oldText: string, summary: string): void {
  decided.set(key(file, oldText), summary);
  if (decided.size > 50) decided.delete(decided.keys().next().value!);
}

export function takeReviewed(file: string, oldText: string): string | undefined {
  const k = key(file, oldText);
  const s = decided.get(k);
  decided.delete(k);
  return s;
}
