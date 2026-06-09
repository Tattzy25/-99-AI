// ─────────────────────────────────────────────────────────────────────────────
// Backend Data Sync Endpoint — /api/mcp/sync
//
// Allows backend servers to push/pull data between Shopify and external systems.
// Uses the MCP agent to orchestrate multi-step data operations.
// ─────────────────────────────────────────────────────────────────────────────

import { NextRequest, NextResponse } from 'next/server';
import { dispatch } from '@/lib/mcp/protocol';
import { sessionManager } from '@/lib/mcp/session';
import { JSONRPC_VERSION, RpcErrorCode } from '@/lib/mcp/types';

const SYNC_API_KEY = process.env.SYNC_API_KEY ?? process.env.MCP_API_KEY ?? '';

function isAuthorized(req: NextRequest): boolean {
  if (!SYNC_API_KEY) return true;
  const auth = req.headers.get('authorization') ?? '';
  return auth === `Bearer ${SYNC_API_KEY}`;
}

function syncCors(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin':  '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Source, Mcp-Session-Id',
    'Access-Control-Expose-Headers': 'Mcp-Session-Id',
  };
}

export async function OPTIONS(): Promise<NextResponse> {
  return new NextResponse(null, { status: 204, headers: syncCors() });
}

// ── GET — sync status ─────────────────────────────────────────────────────────

export async function GET(req: NextRequest): Promise<NextResponse> {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: syncCors() });
  }

  const sessions = sessionManager.list();

  return NextResponse.json({
    endpoint: '/api/mcp/sync',
    status: 'active',
    activeSessions: sessions.length,
    syncOperations: [
      'products.export',
      'products.import',
      'orders.export',
      'customers.export',
      'customers.import',
      'inventory.sync',
      'agent.run',
    ],
    usage: {
      description: 'POST a sync operation to move data between Shopify and your backend',
      example: {
        operation: 'products.export',
        filters: { status: 'active', limit: 100 },
        destination: 'https://your-backend.com/api/products',
      },
    },
  }, { headers: syncCors() });
}

// ── POST — execute sync operation ─────────────────────────────────────────────

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: syncCors() });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400, headers: syncCors() });
  }

  const syncSource = req.headers.get('x-sync-source') ?? 'backend';
  const sessionId  = req.headers.get('mcp-session-id') ?? `sync-${syncSource}-${Date.now()}`;

  sessionManager.getOrCreate(sessionId);
  sessionManager.update(sessionId, { initialized: true });
  sessionManager.setContext(sessionId, 'syncSource', syncSource);

  const responseHeaders = {
    ...syncCors(),
    'Content-Type': 'application/json',
    'Mcp-Session-Id': sessionId,
  };

  const operation = String(body.operation ?? '');

  // ── Operation routing ─────────────────────────────────────────────────────

  const operationMap: Record<string, { method: string; params: unknown }> = {
    'products.export': {
      method: 'tools/call',
      params: {
        name: 'shopify_list_products',
        arguments: {
          limit: body.limit ?? 250,
          status: body.status ?? 'active',
          ...(body.filters as object ?? {}),
        },
      },
    },
    'orders.export': {
      method: 'tools/call',
      params: {
        name: 'shopify_list_orders',
        arguments: {
          limit: body.limit ?? 250,
          status: body.status ?? 'any',
          ...(body.filters as object ?? {}),
        },
      },
    },
    'customers.export': {
      method: 'tools/call',
      params: {
        name: 'shopify_search_customers',
        arguments: {
          query: String(body.query ?? '*'),
          limit: body.limit ?? 250,
        },
      },
    },
    'inventory.sync': {
      method: 'tools/call',
      params: {
        name: 'shopify_get_inventory_levels',
        arguments: {
          limit: body.limit ?? 250,
          ...(body.location_ids ? { location_ids: body.location_ids } : {}),
        },
      },
    },
    'agent.run': {
      method: 'agent/chat',
      params: {
        message: body.message ?? body.prompt,
        messages: body.messages,
        context: body.context,
      },
    },
  };

  // Handle JSON-RPC passthrough
  if (body.jsonrpc === '2.0') {
    const response = await dispatch(body as Parameters<typeof dispatch>[0], sessionId);
    return NextResponse.json(response, { headers: responseHeaders });
  }

  const mapped = operationMap[operation];
  if (!mapped) {
    return NextResponse.json(
      {
        jsonrpc: JSONRPC_VERSION,
        id: body.id ?? 1,
        error: {
          code: RpcErrorCode.MethodNotFound,
          message: `Unknown sync operation: ${operation}. Available: ${Object.keys(operationMap).join(', ')}`,
        },
      },
      { status: 400, headers: responseHeaders },
    );
  }

  const rpcRequest = {
    jsonrpc: JSONRPC_VERSION as '2.0',
    id: body.id ?? 1,
    method: mapped.method,
    params: mapped.params,
  };

  const response = await dispatch(rpcRequest, sessionId);

  // If destination URL provided, forward the data
  if (body.destination && typeof body.destination === 'string') {
    try {
      const forwardRes = await fetch(body.destination, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sync-Source': 'bridgit-shopify-mcp',
          'X-Session-Id': sessionId,
          ...(body.destinationHeaders as Record<string, string> ?? {}),
        },
        body: JSON.stringify({
          operation,
          sessionId,
          syncedAt: new Date().toISOString(),
          data: response,
        }),
      });

      return NextResponse.json(
        {
          ...response,
          forwarded: {
            destination: body.destination,
            status: forwardRes.status,
            ok: forwardRes.ok,
          },
        },
        { headers: responseHeaders },
      );
    } catch (e: unknown) {
      return NextResponse.json(
        {
          ...response,
          forwarded: {
            destination: body.destination,
            error: e instanceof Error ? e.message : String(e),
          },
        },
        { headers: responseHeaders },
      );
    }
  }

  return NextResponse.json(response, { headers: responseHeaders });
}
