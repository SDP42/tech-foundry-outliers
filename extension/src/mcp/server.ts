import * as http from 'node:http';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

/** What the editor exposes to the agent. Implemented in tools.ts against VS Code + Atlas + Overlay. */
export interface EditorTools {
  contextPack(a: { query: string; budget_tokens?: number }): Promise<string>;
  readFile(a: { path: string; start_line?: number; end_line?: number }): Promise<string>;
  searchCode(a: { query: string; mode?: 'lexical' | 'regex' | 'symbol' }): Promise<string>;
  declarePlan(a: { steps: { file: string; why: string }[] }): Promise<string>;
  proposeEdit(a: { path: string; old_text: string; new_text: string }): Promise<string>;
  createFile(a: { path: string; content: string }): Promise<string>;
  findSymbol(a: { name: string }): Promise<string>;
  coChangedFiles(a: { path: string }): Promise<string>;
  listDir(a: { path: string }): Promise<string>;
  runCommand(a: { command: string }): Promise<string>;
  submitChangeset(a: { summary: string }): Promise<string>;
}

const READ = { readOnlyHint: true, destructiveHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false } as const;

function build(tools: EditorTools): McpServer {
  const server = new McpServer({ name: 'cartograph-editor', version: '0.1.0' });
  const wrap = <A>(fn: (a: A) => Promise<string>) => async (a: A) => {
    try {
      return { content: [{ type: 'text' as const, text: await fn(a) }] };
    } catch (err) {
      return { isError: true, content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }] };
    }
  };

  server.registerTool('context_pack', {
    description: 'Retrieve the most relevant code for a task from the Repo Atlas, packed under a token budget. Each item says why it was chosen (symbol match, co-change, test/doc pairing, lexical). Call this first.',
    inputSchema: { query: z.string(), budget_tokens: z.number().int().positive().optional() },
    annotations: READ,
  }, wrap(a => tools.contextPack(a)));

  server.registerTool('read_file', {
    description: 'Read a workspace file (including your pending edits). Optionally a 1-based inclusive line range.',
    inputSchema: { path: z.string(), start_line: z.number().int().optional(), end_line: z.number().int().optional() },
    annotations: READ,
  }, wrap(a => tools.readFile(a)));

  server.registerTool('search_code', {
    description: 'Search the workspace. mode: lexical (default), regex, or symbol (definitions by name).',
    inputSchema: { query: z.string(), mode: z.enum(['lexical', 'regex', 'symbol']).optional() },
    annotations: READ,
  }, wrap(a => tools.searchCode(a)));

  server.registerTool('declare_plan', {
    description: 'Declare which files you will change and why, before editing. Shown to the user as a live checklist.',
    inputSchema: { steps: z.array(z.object({ file: z.string(), why: z.string() })) },
    annotations: READ,
  }, wrap(a => tools.declarePlan(a)));

  server.registerTool('propose_edit', {
    description: 'Replace exact existing text in a file. old_text must appear exactly once. The edit is staged for user review, not written to disk.',
    inputSchema: { path: z.string(), old_text: z.string(), new_text: z.string() },
    annotations: WRITE,
  }, wrap(a => tools.proposeEdit(a)));

  server.registerTool('create_file', {
    description: 'Create a new file. Staged for user review, not written to disk.',
    inputSchema: { path: z.string(), content: z.string() },
    annotations: WRITE,
  }, wrap(a => tools.createFile(a)));

  server.registerTool('find_symbol', {
    description: 'Find where a symbol is defined and referenced.',
    inputSchema: { name: z.string() },
    annotations: READ,
  }, wrap(a => tools.findSymbol(a)));

  server.registerTool('co_changed_files', {
    description: 'Files that git history shows are usually changed together with the given file.',
    inputSchema: { path: z.string() },
    annotations: READ,
  }, wrap(a => tools.coChangedFiles(a)));

  server.registerTool('list_dir', {
    description: 'List a workspace directory.',
    inputSchema: { path: z.string() },
    annotations: READ,
  }, wrap(a => tools.listDir(a)));

  server.registerTool('run_command', {
    description: 'Run a shell command in a shadow copy of the workspace that includes your pending edits (e.g. run tests). Never touches the real files.',
    inputSchema: { command: z.string() },
    annotations: WRITE,
  }, wrap(a => tools.runCommand(a)));

  server.registerTool('submit_changeset', {
    description: 'Submit all pending edits for the user to review hunk by hunk. The result lists which hunks were accepted and rejected.',
    inputSchema: { summary: z.string() },
    annotations: WRITE,
  }, wrap(a => tools.submitChangeset(a)));

  return server;
}

/** Starts the MCP server on 127.0.0.1:<random>, guarded by a per-launch bearer token. */
export async function startMcpServer(tools: EditorTools): Promise<{ url: string; token: string; close(): Promise<void> }> {
  const token = randomBytes(24).toString('hex');
  const httpServer = http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401).end();
      return;
    }
    if (!req.url?.startsWith('/mcp')) {
      res.writeHead(404).end();
      return;
    }
    // Stateless: a fresh server + transport per request keeps tool calls independent.
    const server = build(tools);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  });
  await new Promise<void>(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    token,
    close: () => new Promise(resolve => {
      httpServer.close(() => resolve());
      // TrueForge keeps MCP connections alive; without this, close() waits forever.
      httpServer.closeAllConnections();
    }),
  };
}
