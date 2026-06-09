// ─────────────────────────────────────────────────────────────────────────────
// Widget Bridge Endpoint — /api/mcp/widget
//
// Simplified MCP interface for embedded storefront widgets.
// Accepts both JSON-RPC 2.0 and a simplified REST-like format.
// Handles CORS for cross-origin widget embeds.
// ─────────────────────────────────────────────────────────────────────────────

import { NextRequest, NextResponse } from 'next/server';
import { dispatch } from '@/lib/mcp/protocol';
import { sessionManager } from '@/lib/mcp/session';
import { JSONRPC_VERSION, RpcErrorCode } from '@/lib/mcp/types';

const WIDGET_API_KEY = process.env.WIDGET_API_KEY ?? '';

// ── CORS — wide open for widget embeds ───────────────────────────────────────

function widgetCors(origin?: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin':  origin ?? '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Widget-Id, X-Session-Id, Mcp-Session-Id',
    'Access-Control-Expose-Headers': 'Mcp-Session-Id, X-Session-Id',
    'Access-Control-Max-Age': '86400',
  };
}

function isWidgetAuthorized(req: NextRequest): boolean {
  if (!WIDGET_API_KEY) return true;
  const auth = req.headers.get('authorization') ?? '';
  const key  = req.headers.get('x-widget-id') ?? '';
  return auth === `Bearer ${WIDGET_API_KEY}` || key === WIDGET_API_KEY;
}

export async function OPTIONS(req: NextRequest): Promise<NextResponse> {
  return new NextResponse(null, {
    status: 204,
    headers: widgetCors(req.headers.get('origin')),
  });
}

// ── GET — widget session init ─────────────────────────────────────────────────

export async function GET(req: NextRequest): Promise<NextResponse> {
  const origin    = req.headers.get('origin');
  const sessionId = req.headers.get('x-session-id') ?? globalThis.crypto.randomUUID();

  const session = sessionManager.getOrCreate(sessionId);
  sessionManager.update(sessionId, { initialized: true });

  return NextResponse.json(
    {
      sessionId,
      initialized: true,
      context: session.context,
      capabilities: {
        tools: true,
        agentChat: true,
        cart: true,
        search: true,
      },
    },
    {
      headers: {
        ...widgetCors(origin),
        'Mcp-Session-Id': sessionId,
        'X-Session-Id':   sessionId,
      },
    },
  );
}

// ── POST — widget JSON-RPC or simplified action ───────────────────────────────

export async function POST(req: NextRequest): Promise<NextResponse> {
  const origin = req.headers.get('origin');

  if (!isWidgetAuthorized(req)) {
    return NextResponse.json(
      { jsonrpc: JSONRPC_VERSION, id: null, error: { code: RpcErrorCode.Unauthorized, message: 'Unauthorized' } },
      { status: 401, headers: widgetCors(origin) },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: JSONRPC_VERSION, id: null, error: { code: RpcErrorCode.ParseError, message: 'Invalid JSON' } },
      { status: 400, headers: widgetCors(origin) },
    );
  }

  const sessionId =
    req.headers.get('mcp-session-id') ??
    req.headers.get('x-session-id') ??
    (body as Record<string, string>)?.sessionId ??
    globalThis.crypto.randomUUID();

  sessionManager.getOrCreate(sessionId);
  sessionManager.update(sessionId, { initialized: true });

  const responseHeaders = {
    ...widgetCors(origin),
    'Content-Type': 'application/json',
    'Mcp-Session-Id': sessionId,
    'X-Session-Id':   sessionId,
  };

  // ── Simplified widget action format ───────────────────────────────────────
  // { action: 'search', query: 'shoes' }
  // { action: 'chat', message: 'What shoes do you have?' }
  // { action: 'cart.create', lines: [...] }
  // { action: 'tool', name: 'shopify_get_product', args: { product_id: '...' } }

  const b = body as Record<string, unknown>;

  if (b.action && !b.jsonrpc) {
    return handleWidgetAction(b, sessionId, responseHeaders);
  }

  // ── Standard JSON-RPC 2.0 passthrough ────────────────────────────────────

  if (b.jsonrpc === '2.0') {
    const response = await dispatch(b as Parameters<typeof dispatch>[0], sessionId);
    return NextResponse.json(response, { headers: responseHeaders });
  }

  return NextResponse.json(
    { jsonrpc: JSONRPC_VERSION, id: null, error: { code: RpcErrorCode.InvalidRequest, message: 'Invalid request format' } },
    { status: 400, headers: responseHeaders },
  );
}

// ── Widget action router ──────────────────────────────────────────────────────

async function handleWidgetAction(
  body: Record<string, unknown>,
  sessionId: string,
  headers: Record<string, string>,
): Promise<NextResponse> {
  const action = String(body.action ?? '');
  const id = body.id ?? 1;

  // Map simplified actions to JSON-RPC tool calls
  const actionMap: Record<string, { method: string; buildParams: (b: Record<string, unknown>) => unknown }> = {
    'search': {
      method: 'tools/call',
      buildParams: (b) => ({
        name: 'shopify_storefront_search',
        arguments: { query: b.query, first: b.limit ?? 10 },
      }),
    },
    'chat': {
      method: 'agent/chat',
      buildParams: (b) => ({
        message: b.message,
        messages: b.messages,
        context: b.context,
      }),
    },
    'cart.create': {
      method: 'tools/call',
      buildParams: (b) => ({
        name: 'shopify_storefront_create_cart',
        arguments: {
          lines: typeof b.lines === 'string' ? b.lines : JSON.stringify(b.lines),
          buyer_identity_email: b.email,
        },
      }),
    },
    'cart.draft': {
      method: 'tools/call',
      buildParams: (b) => ({
        name: 'shopify_create_draft_order',
        arguments: {
          line_items: typeof b.line_items === 'string' ? b.line_items : JSON.stringify(b.line_items),
          customer_id: b.customer_id,
          email: b.email,
          note: b.note,
        },
      }),
    },
    'product.get': {
      method: 'tools/call',
      buildParams: (b) => ({
        name: 'shopify_get_product',
        arguments: { product_id: b.product_id },
      }),
    },
    'products.list': {
      method: 'tools/call',
      buildParams: (b) => ({
        name: 'shopify_list_products',
        arguments: { limit: b.limit ?? 20, status: b.status ?? 'active' },
      }),
    },
    'order.get': {
      method: 'tools/call',
      buildParams: (b) => ({
        name: 'shopify_get_order',
        arguments: { order_id: b.order_id },
      }),
    },
    'customer.get': {
      method: 'tools/call',
      buildParams: (b) => ({
        name: 'shopify_get_customer',
        arguments: { customer_id: b.customer_id },
      }),
    },
    'customer.search': {
      method: 'tools/call',
      buildParams: (b) => ({
        name: 'shopify_search_customers',
        arguments: { query: b.query, limit: b.limit ?? 10 },
      }),
    },
    'context.get': {
      method: 'tools/call',
      buildParams: (b) => ({
        name: 'agent_get_context',
        arguments: { key: b.key },
      }),
    },
    'context.set': {
      method: 'tools/call',
      buildParams: (b) => ({
        name: 'agent_set_context',
        arguments: { key: b.key, value: typeof b.value === 'string' ? b.value : JSON.stringify(b.value) },
      }),
    },
    'tool': {
      method: 'tools/call',
      buildParams: (b) => ({
        name: b.name,
        arguments: b.args ?? b.arguments ?? {},
      }),
    },
    'session.info': {
      method: 'session/info',
      buildParams: () => ({}),
    },
    'ping': {
      method: 'ping',
      buildParams: () => ({}),
    },
  };

  const mapped = actionMap[action];
  if (!mapped) {
    return NextResponse.json(
      {
        jsonrpc: JSONRPC_VERSION,
        id,
        error: {
          code: RpcErrorCode.MethodNotFound,
          message: `Unknown widget action: ${action}. Available: ${Object.keys(actionMap).join(', ')}`,
        },
      },
      { status: 400, headers },
    );
  }

  const rpcRequest = {
    jsonrpc: JSONRPC_VERSION as '2.0',
    id,
    method: mapped.method,
    params: mapped.buildParams(body),
  };

  const response = await dispatch(rpcRequest, sessionId);
  return NextResponse.json(response, { headers });
}
