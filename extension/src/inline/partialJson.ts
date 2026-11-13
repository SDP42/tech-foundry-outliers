/**
 * Reads a string field out of a JSON object that is still streaming in, e.g.
 *   {"path":"src/x.py","old_text":"...","new_text":"def f():\n    re
 * returns `def f():\n    re` (unescaped) for field "new_text". Returns undefined until the field starts.
 */
export function partialStringField(json: string, field: string): string | undefined {
  const m = new RegExp(`"${field}"\\s*:\\s*"`).exec(json);
  if (!m) return undefined;
  let out = '';
  for (let i = m.index + m[0].length; i < json.length; i++) {
    const c = json[i];
    if (c === '"') return out;
    if (c !== '\\') { out += c; continue; }
    const n = json[i + 1];
    if (n === undefined) return out; // escape split across chunks
    const simple: Record<string, string> = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f' };
    if (n in simple) { out += simple[n]; i++; continue; }
    if (n === 'u') {
      const hex = json.slice(i + 2, i + 6);
      if (hex.length < 4) return out;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 5;
      continue;
    }
    out += n; i++;
  }
  return out;
}

/** Last fenced code block in a reply, for models that answer in prose instead of calling the tool. */
export function lastCodeBlock(text: string): string | undefined {
  const blocks = [...text.matchAll(/```[\w+-]*\n([\s\S]*?)```/g)];
  return blocks.length ? blocks[blocks.length - 1][1].replace(/\n$/, '') : undefined;
}

/**
 * Best-effort proposal from a plain-text reply, for models that do not emit real tool calls:
 * 1. a tool call written out as JSON text ({"name":"propose_edit","parameters":{...,"new_text":"..."}}),
 * 2. otherwise the last fenced code block.
 * Works on partial replies too, so the diff can stream either way.
 */
export function proposalFromText(reply: string): string | undefined {
  const at = reply.search(/"new_text"\s*:/);
  if (at !== -1) {
    const v = partialStringField(reply.slice(Math.max(0, reply.lastIndexOf('{', at))), 'new_text');
    if (v !== undefined) return v;
  }
  return lastCodeBlock(reply);
}
