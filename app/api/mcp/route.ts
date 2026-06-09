// MCP Streamable HTTP JSON-RPC 2.0 Transport
// POST /api/mcp — single endpoint, no SSE, no stdio
// Supports: single requests, batch requests, CORS for embedded widgets

import { NextRequest, NextResponse } from 'next/server';
import { handleRpcRequest, handleBatchRpcRequest } from '@/lib/mcp/rpc-handler';
import type { JsonRpcRequest } from '@/lib/mcp/types';

// ─── CORS Headers ─────────────────────────────────────────────────────────────

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': process.env.MCP_ALLOWED_ORIGINS || '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Session-Id, X-Client-Id, X-MCP-Version',
  'Access-Control-Max-Age': '86400',
  'Content-Type': 'application/json',
};

// ─── Auth ─────────────────────────────────────────────────────────────────────

function getClientId(req: NextRequest): string {
  // Prefer explicit client ID header, fall back to IP
  return (
    req.headers.get('x-client-id') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'anonymous'
  );
}

function validateAuth(req: NextRequest): boolean {
  const apiKey = process.env.MCP_API_KEY;
  if (!apiKey) return true; // No key configured = open (dev mode)

  const authHeader = req.headers.get('authorization');
  if (!authHeader) return false;

  // Support: "Bearer <key>" or just "<key>"
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : authHeader;

  return token === apiKey;
}

// ─── OPTIONS (preflight) ──────────────────────────────────────────────────────

export async function OPTIONS(): Promise<NextResponse> {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

// ─── POST (main MCP endpoint) ─────────────────────────────────────────────────

export async function POST(req: NextRequest): Promise<NextResponse> {
  // Auth check
  if (!validateAuth(req)) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32000, message: 'Unauthorized' },
      },
      { status: 401, headers: CORS_HEADERS }
    );
  }

  // Parse body
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON' },
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const clientId = getClientId(req);

  // ── Batch request ──────────────────────────────────────────────────────────
  if (Array.isArray(body)) {
    if (body.length === 0) {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request: empty batch' },
        },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (body.length > 20) {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Batch too large (max 20)' },
        },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const responses = await handleBatchRpcRequest(
      body as JsonRpcRequest[],
      clientId
    );
    return NextResponse.json(responses, { headers: CORS_HEADERS });
  }

  // ── Single request ─────────────────────────────────────────────────────────
  const rpcReq = body as JsonRpcRequest;

  // Validate JSON-RPC 2.0 structure
  if (
    !rpcReq ||
    typeof rpcReq !== 'object' ||
    rpcReq.jsonrpc !== '2.0' ||
    !rpcReq.method
  ) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: (rpcReq as JsonRpcRequest)?.id ?? null,
        error: { code: -32600, message: 'Invalid Request' },
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const response = await handleRpcRequest(rpcReq, clientId);
  return NextResponse.json(response, { headers: CORS_HEADERS });
}

// ─── GET — health check & capability discovery ────────────────────────────────

export async function GET(req: NextRequest): Promise<NextResponse> {
  const url = new URL(req.url);
  const format = url.searchParams.get('format');

  if (format === 'openrpc') {
    // OpenRPC schema for tool discovery
    return NextResponse.json(
      {
        openrpc: '1.3.2',
        info: {
          title: 'Shopify MCP Agent',
          version: '1.0.0',
          description:
            'MCP JSON-RPC 2.0 endpoint for live Shopify store management via AI agent',
        },
        servers: [{ url: '/api/mcp' }],
        methods: [
          {
            name: 'initialize',
            description: 'MCP protocol handshake',
            params: [],
          },
          {
            name: 'tools/list',
            description: 'List all available Shopify tools',
            params: [],
          },
          {
            name: 'tools/call',
            description: 'Execute a specific Shopify tool directly',
            params: [
              { name: 'name', schema: { type: 'string' }, required: true },
              { name: 'arguments', schema: { type: 'object' } },
            ],
          },
          {
            name: 'agent/chat',
            description: 'Send a natural language message to the Shopify agent',
            params: [
              { name: 'message', schema: { type: 'string' }, required: true },
              { name: 'session_id', schema: { type: 'string' } },
              { name: 'context', schema: { type: 'object' } },
            ],
          },
          {
            name: 'agent/execute',
            description: 'Execute a tool via the agent namespace',
            params: [
              { name: 'tool', schema: { type: 'string' }, required: true },
              { name: 'arguments', schema: { type: 'object' } },
            ],
          },
          {
            name: 'session/create',
            description: 'Create a new agent session',
            params: [{ name: 'session_id', schema: { type: 'string' } }],
          },
          {
            name: 'session/get',
            description: 'Get session info and message history',
            params: [
              { name: 'session_id', schema: { type: 'string' }, required: true },
            ],
          },
          {
            name: 'session/delete',
            description: 'Delete a session',
            params: [
              { name: 'session_id', schema: { type: 'string' }, required: true },
            ],
          },
          {
            name: 'shopify/products',
            description: 'Quick access: list products',
            params: [{ name: 'limit', schema: { type: 'number' } }],
          },
          {
            name: 'shopify/orders',
            description: 'Quick access: list orders',
            params: [
              { name: 'status', schema: { type: 'string' } },
              { name: 'limit', schema: { type: 'number' } },
            ],
          },
          {
            name: 'shopify/customers',
            description: 'Quick access: list customers',
            params: [{ name: 'limit', schema: { type: 'number' } }],
          },
          {
            name: 'shopify/analytics',
            description: 'Quick access: store analytics',
            params: [],
          },
          {
            name: 'shopify/search',
            description: 'Search products or customers',
            params: [
              { name: 'query', schema: { type: 'string' }, required: true },
              {
                name: 'type',
                schema: { type: 'string', enum: ['products', 'customers'] },
              },
            ],
          },
          { name: 'ping', description: 'Health check', params: [] },
        ],
      },
      { headers: CORS_HEADERS }
    );
  }

  // Default health check
  return NextResponse.json(
    {
      status: 'ok',
      service: 'shopify-mcp-agent',
      version: '1.0.0',
      transport: 'streamable-http',
      protocol: 'json-rpc-2.0',
      endpoint: '/api/mcp',
      methods: 'POST',
      auth: process.env.MCP_API_KEY ? 'bearer-token' : 'open',
      shopify: {
        configured: !!(
          process.env.SHOPIFY_STORE_DOMAIN &&
          process.env.SHOPIFY_ADMIN_ACCESS_TOKEN
        ),
        store: process.env.SHOPIFY_STORE_DOMAIN || 'not configured',
        apiVersion: process.env.SHOPIFY_API_VERSION || '2024-04',
      },
      redis: {
        endpoint: 'flowing-hippo-71106.upstash.io',
        region: 'us-east-1',
      },
      llm: {
        configured: !!process.env.OPENAI_API_KEY,
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      },
      docs: `${req.url}?format=openrpc`,
      timestamp: new Date().toISOString(),
    },
    { headers: CORS_HEADERS }
  );
}
