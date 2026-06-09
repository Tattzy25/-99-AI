// JSON-RPC 2.0 dispatcher — maps method names to agent/tool/session handlers
import { v4 as uuidv4 } from 'uuid';
import type { JsonRpcRequest, JsonRpcResponse } from './types';
import { RPC_ERRORS, SHOPIFY_TOOLS } from './types';
import { SHOPIFY_TOOLS as toolList } from './tools';
import { runAgent, executeDirectToolCall } from './agent';
import {
  createSession,
  getSession,
  deleteSession,
  checkRateLimit,
} from './redis-store';

// Re-export for convenience
export { SHOPIFY_TOOLS };

function ok(id: JsonRpcRequest['id'], result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

function err(
  id: JsonRpcRequest['id'],
  code: number,
  message: string,
  data?: unknown
): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message, data } };
}

export async function handleRpcRequest(
  req: JsonRpcRequest,
  clientId: string
): Promise<JsonRpcResponse> {
  const { id, method, params = {} } = req;

  // Rate limiting
  const rate = await checkRateLimit(clientId, 120, 60);
  if (!rate.allowed) {
    return err(id, -32029, 'Rate limit exceeded', {
      remaining: rate.remaining,
      resetAt: rate.resetAt,
    });
  }

  try {
    switch (method) {
      // ── MCP Protocol Methods ──────────────────────────────────────────────

      case 'initialize': {
        // MCP handshake
        return ok(id, {
          protocolVersion: '2024-11-05',
          capabilities: {
            tools: { listChanged: false },
            resources: {},
            prompts: {},
            logging: {},
          },
          serverInfo: {
            name: 'shopify-mcp-agent',
            version: '1.0.0',
            description: 'Live Shopify store agent with full tool access',
          },
        });
      }

      case 'ping': {
        return ok(id, { pong: true, timestamp: Date.now() });
      }

      case 'tools/list': {
        return ok(id, {
          tools: toolList.map(t => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
          })),
        });
      }

      case 'tools/call': {
        const { name, arguments: toolArgs = {} } = params as {
          name: string;
          arguments?: Record<string, unknown>;
        };

        if (!name) {
          return err(id, RPC_ERRORS.INVALID_PARAMS.code, 'Missing tool name');
        }

        const tool = toolList.find(t => t.name === name);
        if (!tool) {
          return err(id, RPC_ERRORS.TOOL_NOT_FOUND.code, `Tool not found: ${name}`);
        }

        const result = await executeDirectToolCall(name, toolArgs);
        return ok(id, result);
      }

      // ── Session Management ────────────────────────────────────────────────

      case 'session/create': {
        const sessionId = (params.session_id as string) || uuidv4();
        const session = await createSession(sessionId);
        return ok(id, {
          sessionId: session.sessionId,
          createdAt: session.createdAt,
        });
      }

      case 'session/get': {
        const { session_id } = params as { session_id: string };
        if (!session_id) {
          return err(id, RPC_ERRORS.INVALID_PARAMS.code, 'Missing session_id');
        }
        const session = await getSession(session_id);
        if (!session) {
          return err(id, RPC_ERRORS.SESSION_NOT_FOUND.code, 'Session not found');
        }
        return ok(id, {
          sessionId: session.sessionId,
          messageCount: session.messages.length,
          createdAt: session.createdAt,
          updatedAt: session.updatedAt,
          context: session.context,
        });
      }

      case 'session/delete': {
        const { session_id } = params as { session_id: string };
        if (!session_id) {
          return err(id, RPC_ERRORS.INVALID_PARAMS.code, 'Missing session_id');
        }
        await deleteSession(session_id);
        return ok(id, { deleted: true, sessionId: session_id });
      }

      // ── Agent Methods ─────────────────────────────────────────────────────

      case 'agent/chat': {
        const { session_id, message, context } = params as {
          session_id?: string;
          message: string;
          context?: Record<string, unknown>;
        };

        if (!message) {
          return err(id, RPC_ERRORS.INVALID_PARAMS.code, 'Missing message');
        }

        const sessionId = session_id || uuidv4();
        const result = await runAgent(sessionId, message, context);

        return ok(id, {
          sessionId: result.sessionId,
          response: result.response,
          toolCallsMade: result.toolCallsMade,
          usage: result.usage,
        });
      }

      case 'agent/execute': {
        // Direct tool execution via agent namespace (for backend servers)
        const { tool, arguments: toolArgs = {} } = params as {
          tool: string;
          arguments?: Record<string, unknown>;
        };

        if (!tool) {
          return err(id, RPC_ERRORS.INVALID_PARAMS.code, 'Missing tool name');
        }

        const result = await executeDirectToolCall(tool, toolArgs);
        return ok(id, {
          tool,
          result,
          timestamp: Date.now(),
        });
      }

      // ── Shopify Direct Methods (convenience wrappers) ─────────────────────

      case 'shopify/products': {
        const result = await executeDirectToolCall('shopify_get_products', {
          limit: (params.limit as number) || 50,
        });
        return ok(id, result);
      }

      case 'shopify/orders': {
        const result = await executeDirectToolCall('shopify_get_orders', {
          status: (params.status as string) || 'any',
          limit: (params.limit as number) || 50,
        });
        return ok(id, result);
      }

      case 'shopify/customers': {
        const result = await executeDirectToolCall('shopify_get_customers', {
          limit: (params.limit as number) || 50,
        });
        return ok(id, result);
      }

      case 'shopify/analytics': {
        const result = await executeDirectToolCall('shopify_get_analytics', {});
        return ok(id, result);
      }

      case 'shopify/search': {
        const { query, type = 'products' } = params as {
          query: string;
          type?: 'products' | 'customers';
        };
        if (!query) {
          return err(id, RPC_ERRORS.INVALID_PARAMS.code, 'Missing query');
        }
        const toolName =
          type === 'customers' ? 'shopify_search_customers' : 'shopify_search_products';
        const result = await executeDirectToolCall(toolName, { query });
        return ok(id, result);
      }

      // ── Unknown Method ────────────────────────────────────────────────────

      default:
        return err(
          id,
          RPC_ERRORS.METHOD_NOT_FOUND.code,
          `Method not found: ${method}`
        );
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return err(id, RPC_ERRORS.INTERNAL_ERROR.code, 'Internal error', message);
  }
}

// Batch request handler
export async function handleBatchRpcRequest(
  requests: JsonRpcRequest[],
  clientId: string
): Promise<JsonRpcResponse[]> {
  return Promise.all(requests.map(req => handleRpcRequest(req, clientId)));
}
