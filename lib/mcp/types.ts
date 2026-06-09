// ─────────────────────────────────────────────────────────────────────────────
// MCP / JSON-RPC 2.0 Core Types
// Streamable HTTP transport — no SSE, no stdio
// ─────────────────────────────────────────────────────────────────────────────

export const JSONRPC_VERSION = '2.0' as const;
export const MCP_VERSION = '2024-11-05' as const;

// ── JSON-RPC primitives ───────────────────────────────────────────────────────

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: JsonRpcId;
  method: string;
  params?: unknown;
}

export interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: unknown;
}

export interface JsonRpcSuccess<T = unknown> {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result: T;
}

export interface JsonRpcError {
  jsonrpc: '2.0';
  id: JsonRpcId;
  error: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export type JsonRpcResponse<T = unknown> = JsonRpcSuccess<T> | JsonRpcError;
export type JsonRpcMessage = JsonRpcRequest | JsonRpcNotification | JsonRpcResponse;

// ── JSON-RPC error codes ──────────────────────────────────────────────────────

export const RpcErrorCode = {
  ParseError:      -32700,
  InvalidRequest:  -32600,
  MethodNotFound:  -32601,
  InvalidParams:   -32602,
  InternalError:   -32603,
  // MCP-specific
  Unauthorized:    -32001,
  ToolNotFound:    -32002,
  AgentError:      -32003,
  SessionExpired:  -32004,
} as const;

// ── MCP capability types ──────────────────────────────────────────────────────

export interface McpCapabilities {
  tools?: { listChanged?: boolean };
  resources?: { subscribe?: boolean; listChanged?: boolean };
  prompts?: { listChanged?: boolean };
  logging?: Record<string, never>;
}

export interface McpServerInfo {
  name: string;
  version: string;
}

export interface McpClientInfo {
  name: string;
  version: string;
}

// ── Tool types ────────────────────────────────────────────────────────────────

export interface ToolInputSchema {
  type: 'object';
  properties: Record<string, {
    type: string;
    description?: string;
    enum?: string[];
    items?: { type: string };
    required?: boolean;
  }>;
  required?: string[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: ToolInputSchema;
}

export interface ToolCallResult {
  content: Array<{
    type: 'text' | 'image' | 'resource';
    text?: string;
    data?: string;
    mimeType?: string;
  }>;
  isError?: boolean;
}

// ── Session ───────────────────────────────────────────────────────────────────

export interface McpSession {
  id: string;
  clientInfo?: McpClientInfo;
  initialized: boolean;
  createdAt: number;
  lastActiveAt: number;
  context: Record<string, unknown>;  // per-session agent context (cart, customer, etc.)
}

// ── Agent message types ───────────────────────────────────────────────────────

export type AgentRole = 'user' | 'assistant' | 'tool';

export interface AgentMessage {
  role: AgentRole;
  content: string;
  toolCallId?: string;
  toolName?: string;
}

export interface AgentTurn {
  sessionId: string;
  messages: AgentMessage[];
  toolResults?: ToolCallResult[];
}
