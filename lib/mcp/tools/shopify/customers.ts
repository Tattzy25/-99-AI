// ─────────────────────────────────────────────────────────────────────────────
// Shopify Customer Tools
// ─────────────────────────────────────────────────────────────────────────────

import { toolRegistry } from '../registry';
import { shopifyAdminRest, jsonResult } from './client';

// ── Search Customers ──────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_search_customers',
    description: 'Search customers by name, email, phone, or tags',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query (name, email, phone, tag)' },
        limit: { type: 'number', description: 'Max results (default 10)' },
      },
      required: ['query'],
    },
  },
  async execute(args) {
    const params = new URLSearchParams({
      query: String(args.query),
      limit: String(args.limit ?? 10),
    });
    const data = await shopifyAdminRest<{ customers: unknown[] }>(
      `/customers/search.json?${params.toString()}`,
    );
    return jsonResult(data.customers);
  },
});

// ── Get Customer ──────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_get_customer',
    description: 'Get a customer by ID with full profile and order history',
    inputSchema: {
      type: 'object',
      properties: {
        customer_id: { type: 'string', description: 'Shopify customer ID' },
      },
      required: ['customer_id'],
    },
  },
  async execute(args) {
    const data = await shopifyAdminRest<{ customer: unknown }>(
      `/customers/${args.customer_id}.json`,
    );
    return jsonResult(data.customer);
  },
});

// ── Create Customer ───────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_create_customer',
    description: 'Create a new customer in the Shopify store',
    inputSchema: {
      type: 'object',
      properties: {
        first_name: { type: 'string', description: 'First name' },
        last_name:  { type: 'string', description: 'Last name' },
        email:      { type: 'string', description: 'Email address (required)' },
        phone:      { type: 'string', description: 'Phone number' },
        tags:       { type: 'string', description: 'Comma-separated tags' },
        note:       { type: 'string', description: 'Customer note' },
        verified_email: { type: 'string', description: 'Mark email as verified', enum: ['true', 'false'] },
      },
      required: ['email'],
    },
  },
  async execute(args) {
    const customer: Record<string, unknown> = {
      email: args.email,
      first_name: args.first_name ?? '',
      last_name:  args.last_name  ?? '',
      verified_email: args.verified_email !== 'false',
    };
    if (args.phone) customer.phone = args.phone;
    if (args.tags)  customer.tags  = args.tags;
    if (args.note)  customer.note  = args.note;

    const data = await shopifyAdminRest<{ customer: unknown }>('/customers.json', {
      method: 'POST',
      body: JSON.stringify({ customer }),
    });
    return jsonResult(data.customer);
  },
});

// ── Update Customer ───────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_update_customer',
    description: 'Update an existing customer profile',
    inputSchema: {
      type: 'object',
      properties: {
        customer_id: { type: 'string', description: 'Shopify customer ID (required)' },
        first_name:  { type: 'string', description: 'First name' },
        last_name:   { type: 'string', description: 'Last name' },
        email:       { type: 'string', description: 'Email address' },
        phone:       { type: 'string', description: 'Phone number' },
        tags:        { type: 'string', description: 'Comma-separated tags' },
        note:        { type: 'string', description: 'Customer note' },
      },
      required: ['customer_id'],
    },
  },
  async execute(args) {
    const { customer_id, ...rest } = args;
    const data = await shopifyAdminRest<{ customer: unknown }>(
      `/customers/${customer_id}.json`,
      { method: 'PUT', body: JSON.stringify({ customer: rest }) },
    );
    return jsonResult(data.customer);
  },
});

// ── Get Customer Orders ───────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_get_customer_orders',
    description: 'Get all orders for a specific customer',
    inputSchema: {
      type: 'object',
      properties: {
        customer_id: { type: 'string', description: 'Shopify customer ID (required)' },
        limit:       { type: 'number', description: 'Max orders to return (default 10)' },
        status:      { type: 'string', description: 'Order status filter', enum: ['open', 'closed', 'cancelled', 'any'] },
      },
      required: ['customer_id'],
    },
  },
  async execute(args) {
    const params = new URLSearchParams({
      limit: String(args.limit ?? 10),
    });
    if (args.status) params.set('status', String(args.status));

    const data = await shopifyAdminRest<{ orders: unknown[] }>(
      `/customers/${args.customer_id}/orders.json?${params.toString()}`,
    );
    return jsonResult(data.orders);
  },
});
