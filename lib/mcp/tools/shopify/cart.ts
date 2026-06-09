// ─────────────────────────────────────────────────────────────────────────────
// Shopify Cart / Draft Order Tools
// Used by embedded widgets to manage shopping sessions
// ─────────────────────────────────────────────────────────────────────────────

import { toolRegistry } from '../registry';
import { shopifyAdminRest, shopifyStorefrontGql, jsonResult } from './client';
import { McpSession } from '../../types';

// ── Create Draft Order (server-side cart) ─────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_create_draft_order',
    description: 'Create a draft order (server-side cart) for a customer',
    inputSchema: {
      type: 'object',
      properties: {
        customer_id:  { type: 'string', description: 'Shopify customer ID' },
        email:        { type: 'string', description: 'Customer email' },
        line_items:   { type: 'string', description: 'JSON array of line items: [{variant_id, quantity}]' },
        note:         { type: 'string', description: 'Order note' },
        tags:         { type: 'string', description: 'Comma-separated tags' },
        discount_code:{ type: 'string', description: 'Discount code to apply' },
      },
      required: ['line_items'],
    },
  },
  async execute(args, session?: McpSession) {
    let lineItems: Array<{ variant_id: number; quantity: number }>;
    try {
      lineItems = JSON.parse(String(args.line_items));
    } catch {
      return { content: [{ type: 'text' as const, text: 'Invalid line_items JSON' }], isError: true };
    }

    const draft: Record<string, unknown> = { line_items: lineItems };
    if (args.customer_id) draft.customer = { id: Number(args.customer_id) };
    if (args.email)       draft.email    = args.email;
    if (args.note)        draft.note     = args.note;
    if (args.tags)        draft.tags     = args.tags;
    if (args.discount_code) {
      draft.applied_discount = { value_type: 'percentage', value: '0', title: args.discount_code };
    }

    const data = await shopifyAdminRest<{ draft_order: Record<string, unknown> }>(
      '/draft_orders.json',
      { method: 'POST', body: JSON.stringify({ draft_order: draft }) },
    );

    // Store draft order ID in session context
    if (session) {
      session.context.draft_order_id = (data.draft_order as Record<string, unknown>).id;
    }

    return jsonResult(data.draft_order);
  },
});

// ── Get Draft Order ───────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_get_draft_order',
    description: 'Get a draft order by ID',
    inputSchema: {
      type: 'object',
      properties: {
        draft_order_id: { type: 'string', description: 'Draft order ID (required)' },
      },
      required: ['draft_order_id'],
    },
  },
  async execute(args) {
    const data = await shopifyAdminRest<{ draft_order: unknown }>(
      `/draft_orders/${args.draft_order_id}.json`,
    );
    return jsonResult(data.draft_order);
  },
});

// ── Update Draft Order ────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_update_draft_order',
    description: 'Update line items or details of a draft order',
    inputSchema: {
      type: 'object',
      properties: {
        draft_order_id: { type: 'string', description: 'Draft order ID (required)' },
        line_items:     { type: 'string', description: 'JSON array of line items: [{variant_id, quantity}]' },
        note:           { type: 'string', description: 'Order note' },
        email:          { type: 'string', description: 'Customer email' },
      },
      required: ['draft_order_id'],
    },
  },
  async execute(args) {
    const update: Record<string, unknown> = {};
    if (args.line_items) {
      try { update.line_items = JSON.parse(String(args.line_items)); }
      catch { return { content: [{ type: 'text' as const, text: 'Invalid line_items JSON' }], isError: true }; }
    }
    if (args.note)  update.note  = args.note;
    if (args.email) update.email = args.email;

    const data = await shopifyAdminRest<{ draft_order: unknown }>(
      `/draft_orders/${args.draft_order_id}.json`,
      { method: 'PUT', body: JSON.stringify({ draft_order: update }) },
    );
    return jsonResult(data.draft_order);
  },
});

// ── Complete Draft Order ──────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_complete_draft_order',
    description: 'Complete a draft order and convert it to a real order',
    inputSchema: {
      type: 'object',
      properties: {
        draft_order_id: { type: 'string', description: 'Draft order ID (required)' },
        payment_pending: { type: 'string', description: 'Mark payment as pending', enum: ['true', 'false'] },
      },
      required: ['draft_order_id'],
    },
  },
  async execute(args) {
    const params = new URLSearchParams();
    if (args.payment_pending) params.set('payment_pending', String(args.payment_pending));

    const data = await shopifyAdminRest<{ draft_order: unknown }>(
      `/draft_orders/${args.draft_order_id}/complete.json?${params.toString()}`,
      { method: 'PUT' },
    );
    return jsonResult(data.draft_order);
  },
});

// ── Storefront Cart (Buyer-facing) ────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_storefront_create_cart',
    description: 'Create a Storefront API cart for buyer-facing widget checkout',
    inputSchema: {
      type: 'object',
      properties: {
        lines: { type: 'string', description: 'JSON array of cart lines: [{merchandiseId, quantity}]' },
        buyer_identity_email: { type: 'string', description: 'Buyer email for personalization' },
      },
      required: ['lines'],
    },
  },
  async execute(args) {
    let lines: Array<{ merchandiseId: string; quantity: number }>;
    try {
      lines = JSON.parse(String(args.lines));
    } catch {
      return { content: [{ type: 'text' as const, text: 'Invalid lines JSON' }], isError: true };
    }

    const query = `
      mutation cartCreate($input: CartInput!) {
        cartCreate(input: $input) {
          cart {
            id
            checkoutUrl
            lines(first: 50) {
              edges {
                node {
                  id
                  quantity
                  merchandise {
                    ... on ProductVariant {
                      id
                      title
                      price { amount currencyCode }
                    }
                  }
                }
              }
            }
            cost {
              totalAmount { amount currencyCode }
              subtotalAmount { amount currencyCode }
            }
          }
          userErrors { field message }
        }
      }
    `;

    const variables: Record<string, unknown> = { input: { lines } };
    if (args.buyer_identity_email) {
      variables.input = { ...variables.input as object, buyerIdentity: { email: args.buyer_identity_email } };
    }

    const data = await shopifyStorefrontGql<{
      cartCreate: { cart: unknown; userErrors: unknown[] };
    }>(query, variables);

    return jsonResult(data.cartCreate);
  },
});
