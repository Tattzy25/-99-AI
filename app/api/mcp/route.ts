// ─────────────────────────────────────────────────────────────────────────────
// MCP Streamable HTTP Endpoint — JSON-RPC 2.0
// POST /api/mcp
//
// Transport: HTTP only — no SSE, no stdio, no WebSocket
// Supports: single requests, batch requests, streaming via chunked transfer
//
// Headers:
//   Mcp-Session-Id: <uuid>   — optional, auto-generated if absent
//   Authorization: Bearer <token>  — optional API key guard
//   Content-Type: application/json
// ─────────────────────────────────────────────────────────────────────────────

import { NextRequest, NextResponse } from 'next/server';
import { dispatch, dispatchBatch } from '@/lib/mcp/protocol';
import { sessionManager } from '@/lib/mcp/session';
import {
  JsonRpcRequest,
  JsonRpcResponse,
  JSONRPC_VERSION,
  RpcErrorCode,
} from '@/lib/mcp/types';

// ── Config ────────────────────────────────────────────────────────────────────

const MCP_API_KEY = process.env.MCP_API_KEY ?? '';  // optional bearer token guard
const CORS_ORIGINS = (process.env.MCP_CORS_ORIGINS ?? '*').split(',').map((s) => s.trim());

// ── CORS headers ──────────────────────────────────────────────────────────────

function corsHeaders(origin?: string | null): Record<string, string> {
  const allowOrigin =
    CORS_ORIGINS.includes('*') || (origin && CORS_ORIGINS.includes(origin))
      ? (origin ?? '*')
      : CORS_ORIGINS[0] ?? '*';

  return {
    'Access-Control-Allow-Origin':  allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, X-Session-Id',
    'Access-Control-Expose-Headers': 'Mcp-Session-Id',
    'Access-Control-Max-Age': '86400',
  };
}

// ── Auth guard ────────────────────────────────────────────────────────────────

function isAuthorized(req: NextRequest): boolean {
  if (!MCP_API_KEY) return true;  // no key configured → open
  const auth = req.headers.get('authorization') ?? '';
  return auth === `Bearer ${MCP_API_KEY}`;
}

// ── Error response builder ────────────────────────────────────────────────────

function rpcError(
  id: string | number | null,
  code: number,
  message: string,
  origin?: string | null,
): NextResponse {
  const body: JsonRpcResponse = {
    jsonrpc: JSONRPC_VERSION,
    id,
    error: { code, message },
  };
  return NextResponse.json(body, {
    status: code === RpcErrorCode.Unauthorized ? 401 : 400,
    headers: corsHeaders(origin),
  });
}

// ── Session ID resolution ─────────────────────────────────────────────────────

function resolveSessionId(req: NextRequest): string {
  return (
    req.headers.get('mcp-session-id') ??
    req.headers.get('x-session-id') ??
    globalThis.crypto.randomUUID()
  );
}

// ── OPTIONS (preflight) ───────────────────────────────────────────────────────

export async function OPTIONS(req: NextRequest): Promise<NextResponse> {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders(req.headers.get('origin')),
  });
}

// ── POST — main JSON-RPC handler ──────────────────────────────────────────────

export async function POST(req: NextRequest): Promise<NextResponse> {
  const origin = req.headers.get('origin');

  // Auth check
  if (!isAuthorized(req)) {
    return rpcError(null, RpcErrorCode.Unauthorized, 'Unauthorized', origin);
  }

  // Parse body
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return rpcError(null, RpcErrorCode.ParseError, 'Parse error: invalid JSON', origin);
  }

  const sessionId = resolveSessionId(req);

  // Ensure session exists
  sessionManager.getOrCreate(sessionId);

  const responseHeaders = {
    ...corsHeaders(origin),
    'Content-Type': 'application/json',
    'Mcp-Session-Id': sessionId,
  };

  // ── Batch request ─────────────────────────────────────────────────────────

  if (Array.isArray(body)) {
    if (body.length === 0) {
      return rpcError(null, RpcErrorCode.InvalidRequest, 'Empty batch', origin);
    }

    // Validate all items are valid JSON-RPC requests
    const requests = body as JsonRpcRequest[];
    for (const item of requests) {
      if (!item || typeof item !== 'object' || item.jsonrpc !== '2.0') {
        return rpcError(null, RpcErrorCode.InvalidRequest, 'Invalid JSON-RPC request in batch', origin);
      }
    }

    const responses = await dispatchBatch(requests, sessionId);
    return NextResponse.json(responses, { headers: responseHeaders });
  }

  // ── Single request ────────────────────────────────────────────────────────

  const rpcReq = body as JsonRpcRequest;

  if (!rpcReq || typeof rpcReq !== 'object' || rpcReq.jsonrpc !== '2.0') {
    return rpcError(null, RpcErrorCode.InvalidRequest, 'Invalid JSON-RPC 2.0 request', origin);
  }

  if (!rpcReq.method || typeof rpcReq.method !== 'string') {
    return rpcError(rpcReq.id ?? null, RpcErrorCode.InvalidRequest, 'Missing method', origin);
  }

  const response = await dispatch(rpcReq, sessionId);
  return NextResponse.json(response, { headers: responseHeaders });
}

// ── GET — health check & capability discovery ─────────────────────────────────

export async function GET(req: NextRequest): Promise<NextResponse> {
  const origin = req.headers.get('origin');
  const sessionId = resolveSessionId(req);

  return NextResponse.json(
    {
      name: 'bridgit-shopify-mcp',
      version: '1.0.0',
      transport: 'streamable-http',
      protocol: 'json-rpc-2.0',
      mcpVersion: '2024-11-05',
      sessionId,
      endpoints: {
        mcp:    '/api/mcp',
        widget: '/api/mcp/widget',
        webhook:'/api/mcp/webhook',
      },
      methods: [
        'initialize',
        'tools/list',
        'tools/call',
        'agent/chat',
        'session/info',
        'ping',
      ],
      usage: {
        initialize: {
          method: 'POST',
          body: {
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
              protocolVersion: '2024-11-05',
              clientInfo: { name: 'my-client', version: '1.0.0' },
            },
          },
        },
        toolCall: {
          method: 'POST',
          headers: { 'Mcp-Session-Id': '<session-id>' },
          body: {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: { name: 'shopify_list_products', arguments: { limit: 10 } },
          },
        },
        agentChat: {
          method: 'POST',
          headers: { 'Mcp-Session-Id': '<session-id>' },
          body: {
            jsonrpc: '2.0',
            id: 3,
            method: 'agent/chat',
            params: { message: 'Show me the top 5 products' },
          },
        },
      },
    },
    {
      headers: {
        ...corsHeaders(origin),
        'Content-Type': 'application/json',
        'Mcp-Session-Id': sessionId,
      },
    },
  );
}
