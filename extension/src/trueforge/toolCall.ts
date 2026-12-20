/** A tool call as it appears on a TrueForge model message. */
export interface RawToolCall {
  id?: string;
  function?: { name?: string; arguments?: string };
  toolInfo?: { name?: string };
}

/**
 * The tool a call really targets, and its own arguments. Tools that are not preloaded arrive wrapped by
 * TrueForge's deferred-tools helper: `call_tool({ mcp_server, tool_name, input: {...} })`.
 */
export function unwrapToolCall(call: RawToolCall | undefined): { name: string; args: unknown } {
  const name = call?.toolInfo?.name ?? call?.function?.name ?? 'unknown';
  const args = safeJson(call?.function?.arguments);
  if (call?.function?.name !== 'call_tool' || !args || typeof args !== 'object') return { name, args };
  const w = args as { tool_name?: string; input?: unknown };
  return { name: w.tool_name ?? name, args: safeJson(w.input) ?? {} };
}

function safeJson(s: unknown): unknown {
  if (typeof s !== 'string') return s;
  try { return JSON.parse(s); } catch { return s; }
}
