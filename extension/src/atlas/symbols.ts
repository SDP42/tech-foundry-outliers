/** A unit of code the Atlas can retrieve: a function/class body, a doc section, or a file's module-level code. */
export interface Chunk {
  file: string;
  kind: 'function' | 'class' | 'method' | 'module' | 'doc-section';
  name: string; // symbol or heading; `<module>` for top-level code
  qualname: string; // Class.method for methods
  startLine: number; // 1-based inclusive
  endLine: number;
  signature: string; // first line(s) of the definition, or the heading
  doc: string; // first docstring / paragraph line
  text: string;
}

const PY_DEF = /^(\s*)(async\s+def|def|class)\s+([A-Za-z_]\w*)/;

/** Indentation-aware Python outline: decorators included, nested defs attributed to their class. */
export function pythonChunks(file: string, src: string): Chunk[] {
  const lines = src.split('\n');
  const out: Chunk[] = [];
  const indentOf = (l: string) => l.length - l.trimStart().length;
  const stack: { indent: number; name: string }[] = [];
  const covered = new Array(lines.length).fill(false);

  for (let i = 0; i < lines.length; i++) {
    const m = PY_DEF.exec(lines[i]);
    if (!m) continue;
    const indent = m[1].length;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1];

    let start = i;
    while (start > 0 && /^\s*@/.test(lines[start - 1])) start--;
    let end = i;
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].trim() === '') continue;
      if (indentOf(lines[j]) <= indent) break;
      end = j;
    }
    // signature may span lines until the closing ':'
    let sigEnd = i;
    while (sigEnd < end && !/:\s*(#.*)?$/.test(lines[sigEnd])) sigEnd++;
    const signature = lines.slice(i, sigEnd + 1).map(l => l.trim()).join(' ');
    const docLine = lines.slice(sigEnd + 1, Math.min(end + 1, sigEnd + 4)).join(' ').match(/(?:"""|''')\s*([^"']+)/);

    const kind = m[2] === 'class' ? 'class' : parent ? 'method' : 'function';
    out.push({
      file, kind, name: m[3], qualname: parent ? `${parent.name}.${m[3]}` : m[3],
      startLine: start + 1, endLine: end + 1, signature, doc: docLine?.[1].trim().slice(0, 160) ?? '',
      text: lines.slice(start, end + 1).join('\n'),
    });
    if (indent === 0) for (let k = start; k <= end; k++) covered[k] = true;
    stack.push({ indent, name: m[3] });
  }

  // Module-level code (imports, constants, registrations like cli.add_command) as one chunk.
  const moduleLines = lines.map((l, i) => (covered[i] ? '' : l));
  const moduleText = moduleLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (moduleText) {
    out.push({ file, kind: 'module', name: '<module>', qualname: '<module>', startLine: 1, endLine: lines.length, signature: `module ${file}`, doc: '', text: moduleText });
  }
  return out;
}

/** reStructuredText / Markdown split by headings. */
export function docChunks(file: string, src: string): Chunk[] {
  const lines = src.split('\n');
  const heads: { line: number; title: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const md = /^#{1,4}\s+(.+)/.exec(lines[i]);
    if (md) heads.push({ line: i, title: md[1].trim() });
    else if (i + 1 < lines.length && lines[i].trim() && /^([=\-~^"'`#*+])\1{2,}\s*$/.test(lines[i + 1]) && lines[i + 1].trim().length >= lines[i].trim().length - 2) {
      heads.push({ line: i, title: lines[i].trim() });
    }
  }
  if (!heads.length) heads.push({ line: 0, title: file });
  return heads.map((h, k) => {
    const end = (heads[k + 1]?.line ?? lines.length) - 1;
    const body = lines.slice(h.line, end + 1).join('\n');
    const para = body.split('\n').slice(2).find(l => l.trim() && !/^[.:=\-~]/.test(l.trim())) ?? '';
    return { file, kind: 'doc-section' as const, name: h.title, qualname: h.title, startLine: h.line + 1, endLine: end + 1, signature: h.title, doc: para.trim().slice(0, 160), text: body };
  });
}

/** Lightweight fallback for other languages: top-level function/class-like lines. */
export function genericChunks(file: string, src: string): Chunk[] {
  const lines = src.split('\n');
  const out: Chunk[] = [];
  const re = /^(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|const|func|fn|pub\s+fn)\s+([A-Za-z_$][\w$]*)/;
  const starts = lines.map((l, i) => (re.test(l) ? i : -1)).filter(i => i >= 0);
  starts.forEach((s, k) => {
    const end = (starts[k + 1] ?? lines.length) - 1;
    const name = re.exec(lines[s])![1];
    out.push({ file, kind: 'function', name, qualname: name, startLine: s + 1, endLine: end + 1, signature: lines[s].trim(), doc: '', text: lines.slice(s, end + 1).join('\n') });
  });
  if (!out.length) out.push({ file, kind: 'module', name: '<module>', qualname: '<module>', startLine: 1, endLine: lines.length, signature: `module ${file}`, doc: '', text: src });
  return out;
}

export function chunksFor(file: string, src: string): Chunk[] {
  if (file.endsWith('.py')) return pythonChunks(file, src);
  if (/\.(rst|md|markdown|txt)$/i.test(file)) return docChunks(file, src);
  return genericChunks(file, src);
}
