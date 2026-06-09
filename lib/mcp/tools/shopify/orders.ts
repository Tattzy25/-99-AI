// ─────────────────────────────────────────────────────────────────────────────
// Shopify Order Tools
// ─────────────────────────────────────────────────────────────────────────────

import { toolRegistry } from '../registry';
import { shopifyAdminRest, jsonResult, textResult } from './client';

// ── List Orders ───────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_list_orders',
    description: 'List orders from the Shopify store with optional filters',
    inputSchema: {
      type: 'object',
      properties: {
        limit:          { type: 'number', description: 'Max orders to return (default 20)' },
        status:         { type: 'string', description: 'Order status filter', enum: ['open', 'closed', 'cancelled', 'any'] },
        financial_status: { type: 'string', description: 'Financial status filter', enum: ['pending', 'authorized', 'partially_paid', 'paid', 'partially_refunded', 'refunded', 'voided'] },
        fulfillment_status: { type: 'string', description: 'Fulfillment status filter', enum: ['shipped', 'partial', 'unshipped', 'unfulfilled'] },
        customer_id:    { type: 'string', description: 'Filter by customer ID' },
        created_at_min: { type: 'string', description: 'Filter orders created after this ISO date' },
        created_at_max: { type: 'string', description: 'Filter orders created before this ISO date' },
      },
    },
  },
  async execute(args) {
    const params = new URLSearchParams();
    if (args.limit)               params.set('limit', String(args.limit));
    if (args.status)              params.set('status', String(args.status));
    if (args.financial_status)    params.set('financial_status', String(args.financial_status));
    if (args.fulfillment_status)  params.set('fulfillment_status', String(args.fulfillment_status));
    if (args.customer_id)         params.set('customer_id', String(args.customer_id));
    if (args.created_at_min)      params.set('created_at_min', String(args.created_at_min));
    if (args.created_at_max)      params.set('created_at_max', String(args.created_at_max));

    const data = await shopifyAdminRest<{ orders: unknown[] }>(
      `/orders.json?${params.toString()}`,
    );
    return jsonResult(data.orders);
  },
});

// ── Get Order ─────────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_get_order',
    description: 'Get a single order by ID with full details',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: 'Shopify order ID' },
      },
      required: ['order_id'],
    },
  },
  async execute(args) {
    const data = await shopifyAdminRest<{ order: unknown }>(
      `/orders/${args.order_id}.json`,
    );
    return jsonResult(data.order);
  },
});

// ── Update Order ──────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_update_order',
    description: 'Update order attributes (note, tags, email, shipping address)',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: 'Shopify order ID (required)' },
        note:     { type: 'string', description: 'Order note' },
        tags:     { type: 'string', description: 'Comma-separated tags' },
        email:    { type: 'string', description: 'Customer email' },
      },
      required: ['order_id'],
    },
  },
  async execute(args) {
    const { order_id, ...rest } = args;
    const data = await shopifyAdminRest<{ order: unknown }>(
      `/orders/${order_id}.json`,
      { method: 'PUT', body: JSON.stringify({ order: rest }) },
    );
    return jsonResult(data.order);
  },
});

// ── Cancel Order ──────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_cancel_order',
    description: 'Cancel an order with optional reason and refund',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: 'Shopify order ID (required)' },
        reason:   { type: 'string', description: 'Cancellation reason', enum: ['customer', 'fraud', 'inventory', 'declined', 'other'] },
        email:    { type: 'string', description: 'Send cancellation email to customer', enum: ['true', 'false'] },
        refund:   { type: 'string', description: 'Issue refund on cancel', enum: ['true', 'false'] },
      },
      required: ['order_id'],
    },
  },
  async execute(args) {
    const body: Record<string, unknown> = {};
    if (args.reason) body.reason = args.reason;
    if (args.email)  body.email  = args.email === 'true';
    if (args.refund) body.refund = args.refund === 'true';

    const data = await shopifyAdminRest<{ order: unknown }>(
      `/orders/${args.order_id}/cancel.json`,
      { method: 'POST', body: JSON.stringify(body) },
    );
    return jsonResult(data.order);
  },
});

// ── Fulfill Order ─────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_fulfill_order',
    description: 'Create a fulfillment for an order',
    inputSchema: {
      type: 'object',
      properties: {
        order_id:         { type: 'string', description: 'Shopify order ID (required)' },
        tracking_number:  { type: 'string', description: 'Tracking number' },
        tracking_company: { type: 'string', description: 'Shipping carrier name' },
        tracking_url:     { type: 'string', description: 'Tracking URL' },
        notify_customer:  { type: 'string', description: 'Notify customer', enum: ['true', 'false'] },
      },
      required: ['order_id'],
    },
  },
  async execute(args) {
    const fulfillment: Record<string, unknown> = {
      notify_customer: args.notify_customer !== 'false',
    };
    if (args.tracking_number)  fulfillment.tracking_number  = args.tracking_number;
    if (args.tracking_company) fulfillment.tracking_company = args.tracking_company;
    if (args.tracking_url)     fulfillment.tracking_url     = args.tracking_url;

    const data = await shopifyAdminRest<{ fulfillment: unknown }>(
      `/orders/${args.order_id}/fulfillments.json`,
      { method: 'POST', body: JSON.stringify({ fulfillment }) },
    );
    return jsonResult(data.fulfillment);
  },
});

// ── Create Refund ─────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_create_refund',
    description: 'Create a refund for an order',
    inputSchema: {
      type: 'object',
      properties: {
        order_id:        { type: 'string', description: 'Shopify order ID (required)' },
        note:            { type: 'string', description: 'Refund note' },
        notify:          { type: 'string', description: 'Notify customer', enum: ['true', 'false'] },
        shipping_amount: { type: 'string', description: 'Amount to refund for shipping' },
      },
      required: ['order_id'],
    },
  },
  async execute(args) {
    const refund: Record<string, unknown> = {
      notify: args.notify !== 'false',
    };
    if (args.note)            refund.note = args.note;
    if (args.shipping_amount) refund.shipping = { amount: args.shipping_amount, full_refund: false };

    const data = await shopifyAdminRest<{ refund: unknown }>(
      `/orders/${args.order_id}/refunds.json`,
      { method: 'POST', body: JSON.stringify({ refund }) },
    );
    return jsonResult(data.refund);
  },
});
