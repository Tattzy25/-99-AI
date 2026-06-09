// Shopify Webhook receiver — validates HMAC, stores events in Redis
// POST /api/mcp/webhook

import { NextRequest, NextResponse } from 'next/server';
import { createHmac } from 'crypto';
import { publishEvent, redis } from '@/lib/mcp/redis-store';

const SHOPIFY_WEBHOOK_SECRET = process.env.SHOPIFY_WEBHOOK_SECRET || '';

function verifyShopifyHmac(body: string, hmacHeader: string): boolean {
  if (!SHOPIFY_WEBHOOK_SECRET) return true; // Skip in dev if not set
  const computed = createHmac('sha256', SHOPIFY_WEBHOOK_SECRET)
    .update(body, 'utf8')
    .digest('base64');
  return computed === hmacHeader;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const topic = req.headers.get('x-shopify-topic') || 'unknown';
  const shopDomain = req.headers.get('x-shopify-shop-domain') || '';
  const hmacHeader = req.headers.get('x-shopify-hmac-sha256') || '';

  const rawBody = await req.text();

  // Verify webhook authenticity
  if (!verifyShopifyHmac(rawBody, hmacHeader)) {
    return NextResponse.json({ error: 'Invalid HMAC signature' }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    payload = rawBody;
  }

  const event = {
    topic,
    shopDomain,
    payload,
    receivedAt: new Date().toISOString(),
    timestamp: Date.now(),
  };

  // Store event in Redis for processing
  await publishEvent(topic.replace('/', ':'), event);

  // Also push to a list for ordered processing
  await redis.lpush(
    `mcp:webhook:queue`,
    JSON.stringify(event)
  );
  // Keep last 1000 webhook events
  await redis.ltrim(`mcp:webhook:queue`, 0, 999);

  // Topic-specific handling
  switch (topic) {
    case 'orders/create':
    case 'orders/updated':
    case 'orders/paid':
    case 'orders/fulfilled':
    case 'orders/cancelled': {
      const order = payload as { id?: string; order_number?: number };
      await redis.set(
        `mcp:shopify:order:${order.id}`,
        JSON.stringify(payload),
        { ex: 3600 }
      );
      break;
    }

    case 'products/create':
    case 'products/update':
    case 'products/delete': {
      const product = payload as { id?: string };
      if (topic !== 'products/delete') {
        await redis.set(
          `mcp:shopify:product:${product.id}`,
          JSON.stringify(payload),
          { ex: 600 }
        );
      } else {
        await redis.del(`mcp:shopify:product:${product.id}`);
      }
      break;
    }

    case 'customers/create':
    case 'customers/update': {
      const customer = payload as { id?: string };
      await redis.set(
        `mcp:shopify:customer:${customer.id}`,
        JSON.stringify(payload),
        { ex: 3600 }
      );
      break;
    }

    case 'inventory_levels/update': {
      // Invalidate inventory cache
      await redis.del(`mcp:shopify:inventory:*`);
      break;
    }
  }

  return NextResponse.json({ received: true, topic, timestamp: event.timestamp });
}

// GET — list recent webhook events
export async function GET(req: NextRequest): Promise<NextResponse> {
  const url = new URL(req.url);
  const limit = parseInt(url.searchParams.get('limit') || '20', 10);

  const raw = await redis.lrange(`mcp:webhook:queue`, 0, limit - 1);
  const events = raw.map(item => {
    try {
      return typeof item === 'string' ? JSON.parse(item) : item;
    } catch {
      return item;
    }
  });

  return NextResponse.json({
    events,
    count: events.length,
    timestamp: new Date().toISOString(),
  });
}
