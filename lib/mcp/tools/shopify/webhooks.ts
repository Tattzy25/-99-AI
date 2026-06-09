// ─────────────────────────────────────────────────────────────────────────────
// Shopify Webhook Management Tools
// ─────────────────────────────────────────────────────────────────────────────

import { toolRegistry } from '../registry';
import { shopifyAdminRest, jsonResult } from './client';

// ── List Webhooks ─────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_list_webhooks',
    description: 'List all registered webhooks in the Shopify store',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Filter by topic (e.g. orders/create)' },
      },
    },
  },
  async execute(args) {
    const params = new URLSearchParams();
    if (args.topic) params.set('topic', String(args.topic));

    const data = await shopifyAdminRest<{ webhooks: unknown[] }>(
      `/webhooks.json?${params.toString()}`,
    );
    return jsonResult(data.webhooks);
  },
});

// ── Create Webhook ────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_create_webhook',
    description: 'Register a new webhook for a Shopify event topic',
    inputSchema: {
      type: 'object',
      properties: {
        topic:   { type: 'string', description: 'Webhook topic (e.g. orders/create, products/update, customers/create)' },
        address: { type: 'string', description: 'HTTPS URL to receive webhook payloads (required)' },
        format:  { type: 'string', description: 'Payload format', enum: ['json', 'xml'] },
      },
      required: ['topic', 'address'],
    },
  },
  async execute(args) {
    const data = await shopifyAdminRest<{ webhook: unknown }>('/webhooks.json', {
      method: 'POST',
      body: JSON.stringify({
        webhook: {
          topic:   args.topic,
          address: args.address,
          format:  args.format ?? 'json',
        },
      }),
    });
    return jsonResult(data.webhook);
  },
});

// ── Delete Webhook ────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_delete_webhook',
    description: 'Delete a registered webhook by ID',
    inputSchema: {
      type: 'object',
      properties: {
        webhook_id: { type: 'string', description: 'Webhook ID to delete (required)' },
      },
      required: ['webhook_id'],
    },
  },
  async execute(args) {
    await shopifyAdminRest(`/webhooks/${args.webhook_id}.json`, { method: 'DELETE' });
    return { content: [{ type: 'text' as const, text: `Webhook ${args.webhook_id} deleted successfully` }] };
  },
});

// ── Get Webhook ───────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_get_webhook',
    description: 'Get details of a specific webhook by ID',
    inputSchema: {
      type: 'object',
      properties: {
        webhook_id: { type: 'string', description: 'Webhook ID (required)' },
      },
      required: ['webhook_id'],
    },
  },
  async execute(args) {
    const data = await shopifyAdminRest<{ webhook: unknown }>(
      `/webhooks/${args.webhook_id}.json`,
    );
    return jsonResult(data.webhook);
  },
});
