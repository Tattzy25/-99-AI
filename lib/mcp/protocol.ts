// ─────────────────────────────────────────────────────────────────────────────
// MCP Protocol Handler — JSON-RPC 2.0 dispatcher
// Handles: initialize, tools/list, tools/call, ping, agent/chat
// ─────────────────────────────────────────────────────────────────────────────

import {
  JsonRpcRequest,
  JsonRpcResponse,
  JsonRpcSuccess,
  JsonRpcError,
  RpcErrorCode,
  JSONRPC_VERSION,
  MCP_VERSION,
  McpCapabilities,
  McpServerInfo,
  McpClientInfo,
} from './types';
import { sessionManager } from './session';
import { toolRegistry } from './tools/registry';
import { shopifyAgent } from './agent';

const SERVER_INFO: McpServerInfo = {
  name: 'bridgit-shopify-mcp',
  version: '1.0.0',
};

const SERVER_CAPABILITIES: McpCapabilities = {
  tools: { listChanged: false },
  logging: {},
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function ok<T>(id: JsonRpcRequest['id'], result: T): JsonRpcSuccess<T> {
  return { jsonrpc: JSONRPC_VERSION, id, result };
}

function err(
  id: JsonRpcRequest['id'],
  code: number,
  message: string,
  data?: unknown,
): JsonRpcError {
  return { jsonrpc: JSONRPC_VERSION, id, error: { code, message, data } };
}

// ── Method handlers ───────────────────────────────────────────────────────────

async function handleInitialize(
  req: JsonRpcRequest,
  sessionId: string,
): Promise<JsonRpcResponse> {
  const params = req.params as {
    protocolVersion?: string;
    clientInfo?: McpClientInfo;
    capabilities?: McpCapabilities;
  } | undefined;

  const session = sessionManager.getOrCreate(sessionId, params?.clientInfo);
  sessionManager.update(sessionId, { initialized: true, clientInfo: params?.clientInfo });

  return ok(req.id, {
    protocolVersion: MCP_VERSION,
    serverInfo: SERVER_INFO,
    capabilities: SERVER_CAPABILITIES,
    sessionId: session.id,
  });
}

async function handleToolsList(req: JsonRpcRequest): Promise<JsonRpcResponse> {
  await toolRegistry.ensureInitialized();
  return ok(req.id, { tools: toolRegistry.list() });
}

async function handleToolsCall(
  req: JsonRpcRequest,
  sessionId: string,
): Promise<JsonRpcResponse> {
  const params = req.params as { name?: string; arguments?: Record<string, unknown> } | undefined;

  if (!params?.name) {
    return err(req.id, RpcErrorCode.InvalidParams, 'Missing tool name');
  }

  const tool = toolRegistry.get(params.name);
  if (!tool) {
    return err(req.id, RpcErrorCode.ToolNotFound, `Tool not found: ${params.name}`);
  }

  const session = sessionManager.get(sessionId);

  try {
    const result = await tool.execute(params.arguments ?? {}, session ?? undefined);
    return ok(req.id, result);
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    return ok(req.id, {
      content: [{ type: 'text', text: `Tool error: ${message}` }],
      isError: true,
    });
  }
}

async function handleAgentChat(
  req: JsonRpcRequest,
  sessionId: string,
): Promise<JsonRpcResponse> {
  const params = req.params as {
    message?: string;
    messages?: Array<{ role: string; content: string }>;
    context?: Record<string, unknown>;
  } | undefined;

  if (!params?.message && !params?.messages?.length) {
    return err(req.id, RpcErrorCode.InvalidParams, 'Missing message or messages');
  }

  const session = sessionManager.getOrCreate(sessionId);

  // Merge any extra context into session
  if (params.context) {
    Object.assign(session.context, params.context);
  }

  try {
    const response = await shopifyAgent.chat({
      sessionId,
      message: params.message,
      messages: params.messages,
      sessionContext: session.context,
    });

    // Persist updated context back to session
    if (response.updatedContext) {
      Object.assign(session.context, response.updatedContext);
    }

    return ok(req.id, {
      response: response.text,
      toolCalls: response.toolCalls ?? [],
      toolResults: response.toolResults ?? [],
      sessionId,
      context: session.context,
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    return err(req.id, RpcErrorCode.AgentError, `Agent error: ${message}`);
  }
}

async function handlePing(req: JsonRpcRequest): Promise<JsonRpcResponse> {
  return ok(req.id, { pong: true, ts: Date.now() });
}

async function handleSessionInfo(
  req: JsonRpcRequest,
  sessionId: string,
): Promise<JsonRpcResponse> {
  const session = sessionManager.get(sessionId);
  if (!session) {
    return err(req.id, RpcErrorCode.SessionExpired, 'Session not found or expired');
  }
  return ok(req.id, {
    sessionId: session.id,
    initialized: session.initialized,
    createdAt: session.createdAt,
    lastActiveAt: session.lastActiveAt,
    context: session.context,
  });
}

// ── Main dispatcher ───────────────────────────────────────────────────────────

export async function dispatch(
  req: JsonRpcRequest,
  sessionId: string,
): Promise<JsonRpcResponse> {
  // Ensure all tool modules are loaded (lazy, runs once)
  await toolRegistry.ensureInitialized();
  // All methods except initialize require an initialized session
  if (req.method !== 'initialize') {
    const session = sessionManager.get(sessionId);
    if (!session?.initialized) {
      // Auto-initialize for convenience (widget callers may skip initialize)
      sessionManager.getOrCreate(sessionId);
      sessionManager.update(sessionId, { initialized: true });
    }
  }

  switch (req.method) {
    case 'initialize':
      return handleInitialize(req, sessionId);

    case 'tools/list':
      return handleToolsList(req);

    case 'tools/call':
      return handleToolsCall(req, sessionId);

    case 'agent/chat':
      return handleAgentChat(req, sessionId);

    case 'session/info':
      return handleSessionInfo(req, sessionId);

    case 'ping':
      return handlePing(req);

    default:
      return err(req.id, RpcErrorCode.MethodNotFound, `Method not found: ${req.method}`);
  }
}

// ── Batch dispatcher ──────────────────────────────────────────────────────────

export async function dispatchBatch(
  requests: JsonRpcRequest[],
  sessionId: string,
): Promise<JsonRpcResponse[]> {
  return Promise.all(requests.map((r) => dispatch(r, sessionId)));
}
