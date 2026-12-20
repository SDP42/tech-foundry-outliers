/**
 * Which agent commands run in the shadow copy without asking. The shell sees the raw command, so the
 * whole line is checked, not just its first word: one simple command, no shell metacharacters,
 * no paths that leave the shadow copy. Everything else goes to the user for approval.
 */
const PROGRAM = /^(?:(?:python3?|\.venv\/bin\/python3?) -m pytest|pytest|(?:python3? -m )?flask|ls|cat|git (?:status|diff|log))(?= |$)/;
const PLAIN = /^[\w./:=,@%+-]+$/;
/** Quoted arguments such as -k "a or b"; nothing the shell would expand inside the quotes. */
const QUOTED = /^(?:"[\w ./:=,@%+()[\]-]*"|'[\w ./:=,@%+()[\]-]*')$/;
const ESCAPES = /(?:^|[=:,"' ])(?:\/|~)|(?:^|[\/=:,"' ])\.\.(?:$|[\/"' ])|^-[A-Za-z]+\//;

export function isAutoAllowed(command: string): boolean {
  const cmd = command.trim();
  const program = PROGRAM.exec(cmd);
  if (!program) return false;
  const rest = cmd.slice(program[0].length);
  const args = rest.match(/"[^"]*"|'[^']*'|[^ ]+/g) ?? [];
  // Rebuilding the line catches quotes glued to words, tabs and newlines.
  if (args.join(' ') !== rest.trim().replace(/ +(?=(?:[^"']|"[^"]*"|'[^']*')*$)/g, ' ')) return false;
  return args.every(a => (PLAIN.test(a) || QUOTED.test(a)) && !ESCAPES.test(a));
}
