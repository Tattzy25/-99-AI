// ─────────────────────────────────────────────────────────────────────────────
// Shopify Webhook Receiver — /api/mcp/webhook
//
// Receives inbound Shopify webhooks, verifies HMAC signature,
// then routes the event through the agent for processing.
// ─────────────────────────────────────────────────────────────────────────────

import { NextRequest, NextResponse } from 'next/server';
import { shopifyAgent } from '@/lib/mcp/agent';
import { sessionManager } from '@/lib/mcp/session';
import { createHmac, timingSafeEqual } from 'crypto';

const SHOPIFY_WEBHOOK_SECRET = process.env.SHOPIFY_WEBHOOK_SECRET ?? '';
const WEBHOOK_SESSION_ID = 'webhook-system-session';

// ── HMAC verification ─────────────────────────────────────────────────────────

async function verifyShopifyHmac(req: NextRequest, rawBody: string): Promise<boolean> {
  if (!SHOPIFY_WEBHOOK_SECRET) return true;  // skip if not configured

  const hmacHeader = req.headers.get('x-shopify-hmac-sha256') ?? '';
  const computed = createHmac('sha256', SHOPIFY_WEBHOOK_SECRET)
    .update(rawBody, 'utf8')
    .digest('base64');

  return timingSafeEqual(
    Buffer.from(hmacHeader),
    Buffer.from(computed),
  );
}

// ── Webhook event handlers ────────────────────────────────────────────────────

interface WebhookEvent {
  topic: string;
  shopDomain: string;
  payload: Record<string, unknown>;
}

async function processWebhookEvent(event: WebhookEvent): Promise<void> {
  // Ensure system session exists
  sessionManager.getOrCreate(WEBHOOK_SESSION_ID);
  sessionManager.update(WEBHOOK_SESSION_ID, { initialized: true });

  const session = sessionManager.get(WEBHOOK_SESSION_ID)!;

  // Store last webhook event in session context
  session.context.lastWebhookTopic = event.topic;
  session.context.lastWebhookAt    = new Date().toISOString();
  session.context.lastWebhookShop  = event.shopDomain;

  // Build agent message based on topic
  const topicMessages: Record<string, string> = {
    'orders/create':     `New order created: ${JSON.stringify(event.payload)}. Process and acknowledge.`,
    'orders/updated':    `Order updated: ${JSON.stringify(event.payload)}. Check if action needed.`,
    'orders/cancelled':  `Order cancelled: ${JSON.stringify(event.payload)}. Update records.`,
    'orders/fulfilled':  `Order fulfilled: ${JSON.stringify(event.payload)}. Confirm fulfillment.`,
    'products/create':   `New product created: ${JSON.stringify(event.payload)}. Sync to backend.`,
    'products/update':   `Product updated: ${JSON.stringify(event.payload)}. Sync changes.`,
    'products/delete':   `Product deleted: ${JSON.stringify(event.payload)}. Remove from backend.`,
    'customers/create':  `New customer: ${JSON.stringify(event.payload)}. Sync to CRM.`,
    'customers/update':  `Customer updated: ${JSON.stringify(event.payload)}. Sync changes.`,
    'inventory_levels/update': `Inventory updated: ${JSON.stringify(event.payload)}. Check stock levels.`,
    'checkouts/create':  `New checkout started: ${JSON.stringify(event.payload)}. Monitor for abandonment.`,
    'checkouts/update':  `Checkout updated: ${JSON.stringify(event.payload)}.`,
    'refunds/create':    `Refund created: ${JSON.stringify(event.payload)}. Process refund.`,
    'app/uninstalled':   `App uninstalled from ${event.shopDomain}. Clean up data.`,
  };

  const message = topicMessages[event.topic] ??
    `Shopify webhook received: topic=${event.topic}, payload=${JSON.stringify(event.payload)}`;

  // Run agent to process the event (fire-and-forget for webhook response speed)
  shopifyAgent.chat({
    sessionId: WEBHOOK_SESSION_ID,
    message,
    sessionContext: session.context,
  }).then((result) => {
    // Store agent response in session context for debugging
    session.context.lastWebhookAgentResponse = result.text;
    session.context.lastWebhookToolCalls = result.toolCalls?.length ?? 0;
  }).catch((err: unknown) => {
    console.error('[MCP Webhook] Agent error:', err);
  });
}

// ── POST — receive Shopify webhook ────────────────────────────────────────────

export async function POST(req: NextRequest): Promise<NextResponse> {
  const rawBody = await req.text();

  // Verify HMAC
  let isValid = true;
  try {
    isValid = await verifyShopifyHmac(req, rawBody);
  } catch {
    isValid = false;
  }

  if (!isValid) {
    return NextResponse.json({ error: 'Invalid HMAC signature' }, { status: 401 });
  }

  // Parse payload
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const topic      = req.headers.get('x-shopify-topic') ?? 'unknown';
  const shopDomain = req.headers.get('x-shopify-shop-domain') ?? 'unknown';
  const webhookId  = req.headers.get('x-shopify-webhook-id') ?? globalThis.crypto.randomUUID();

  // Process asynchronously — respond immediately to Shopify (must be < 5s)
  processWebhookEvent({ topic, shopDomain, payload }).catch((err: unknown) => {
    console.error('[MCP Webhook] Processing error:', err);
  });

  return NextResponse.json(
    {
      received: true,
      topic,
      shopDomain,
      webhookId,
      processedAt: new Date().toISOString(),
    },
    { status: 200 },
  );
}

// ── GET — webhook status ──────────────────────────────────────────────────────

export async function GET(): Promise<NextResponse> {
  const session = sessionManager.get(WEBHOOK_SESSION_ID);

  return NextResponse.json({
    endpoint: '/api/mcp/webhook',
    status: 'active',
    hmacVerification: !!SHOPIFY_WEBHOOK_SECRET,
    lastEvent: session?.context.lastWebhookTopic ?? null,
    lastEventAt: session?.context.lastWebhookAt ?? null,
    lastShop: session?.context.lastWebhookShop ?? null,
    supportedTopics: [
      'orders/create', 'orders/updated', 'orders/cancelled', 'orders/fulfilled',
      'products/create', 'products/update', 'products/delete',
      'customers/create', 'customers/update',
      'inventory_levels/update',
      'checkouts/create', 'checkouts/update',
      'refunds/create',
      'app/uninstalled',
    ],
  });
}
