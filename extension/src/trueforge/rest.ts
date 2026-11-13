/**
 * Minimal TrueForge HTTP API client for config-shaped calls (settings, agents, sessions).
 * These bodies are written in the documented snake_case wire format (the same as agent/*.json),
 * so we send them as-is. The TS SDK expects camelCase input and would mangle passthrough keys
 * such as model.params.max_tokens; we keep the SDK for streaming turns, where it shines.
 */
export class TrueForgeRest {
  constructor(private readonly baseUrl: string) {}

  async call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(new URL(path, this.baseUrl), {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`TrueForge ${method} ${path} → ${res.status}: ${text.slice(0, 400)}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  upsertModelProvider(manifest: unknown) {
    return this.call('PUT', '/api/v1/settings/model-providers', { manifest });
  }

  upsertMcpServer(manifest: unknown) {
    return this.call('PUT', '/api/v1/settings/mcp-servers', { manifest });
  }

  async listAgents(): Promise<{ id: string; name: string }[]> {
    const out: { id: string; name: string }[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.call<{ data: { id: string; name: string }[]; pagination?: { next_page_token?: string } }>(
        'GET', `/api/v1/agents?limit=100${cursor ? `&page_token=${encodeURIComponent(cursor)}` : ''}`);
      out.push(...page.data);
      cursor = page.pagination?.next_page_token ?? undefined;
    } while (cursor);
    return out;
  }

  createAgent(name: string, description: string, manifest: unknown) {
    return this.call('POST', '/api/v1/agents', { name, description, manifest });
  }

  updateAgent(id: string, description: string, manifest: unknown) {
    return this.call('PUT', `/api/v1/agents/${id}`, { description, manifest });
  }

  /** agent: `{ name }` for a saved agent, or `{ spec }` for an inline manifest (used by the relay). */
  async createSession(agent: { name: string } | { spec: unknown }): Promise<string> {
    const res = await this.call<{ data: { id: string } }>('POST', '/api/v1/sessions', { agent });
    return res.data.id;
  }

  cancelSession(id: string) {
    return this.call('POST', `/api/v1/sessions/${id}/cancel`);
  }
}
