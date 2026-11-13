/** Messages between the agent panel webview and the extension host. Plain JSON, both ways. */

export interface ToolCallView {
  id: string;
  name: string;
  args: string;
  threadId: string;
  result?: string;
  isError?: boolean;
}

export interface ApprovalView {
  id: string; // tool call id
  threadId: string;
  tool: string;
  summary: string;
  files?: { path: string; added: number; removed: number; isNew: boolean }[];
}

export type HostToPanel =
  | { type: 'state'; model: string; chain: string[]; trueforge: 'online' | 'offline'; busy: boolean }
  | { type: 'user'; text: string }
  | { type: 'turnStart'; sessionUrl: string; model: string }
  | { type: 'delta'; text: string }
  | { type: 'toolCall'; call: ToolCallView }
  | { type: 'toolResult'; id: string; result: string; isError: boolean }
  | { type: 'thread'; threadId: string; title: string; status: 'running' | 'done' | 'error' }
  | { type: 'plan'; steps: { file: string; why: string }[] }
  | { type: 'staged'; file: string }
  | { type: 'approval'; approval: ApprovalView }
  | { type: 'approvalResolved'; id: string; allow: boolean }
  | { type: 'relay'; kind: 'backoff' | 'relayed' | 'exhausted'; text: string }
  | { type: 'done'; status: 'done' | 'cancelled' | 'error'; text?: string; tokens?: number; costUsd?: number; seconds: number }
  | { type: 'files'; files: string[] };

export type PanelToHost =
  | { type: 'ready' }
  | { type: 'send'; text: string }
  | { type: 'cancel' }
  | { type: 'approve'; id: string; allow: boolean; reason?: string }
  | { type: 'openSession' }
  | { type: 'listFiles'; query: string };
