// ─────────────────────────────────────────────────────────────────────────────
// Shopify Inventory Tools
// ─────────────────────────────────────────────────────────────────────────────

import { toolRegistry } from '../registry';
import { shopifyAdminRest, jsonResult } from './client';

// ── Get Inventory Level ───────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_get_inventory_levels',
    description: 'Get inventory levels for one or more inventory items or locations',
    inputSchema: {
      type: 'object',
      properties: {
        inventory_item_ids: { type: 'string', description: 'Comma-separated inventory item IDs' },
        location_ids:       { type: 'string', description: 'Comma-separated location IDs' },
        limit:              { type: 'number', description: 'Max results (default 50)' },
      },
    },
  },
  async execute(args) {
    const params = new URLSearchParams();
    if (args.inventory_item_ids) params.set('inventory_item_ids', String(args.inventory_item_ids));
    if (args.location_ids)       params.set('location_ids', String(args.location_ids));
    if (args.limit)              params.set('limit', String(args.limit));

    const data = await shopifyAdminRest<{ inventory_levels: unknown[] }>(
      `/inventory_levels.json?${params.toString()}`,
    );
    return jsonResult(data.inventory_levels);
  },
});

// ── Adjust Inventory ──────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_adjust_inventory',
    description: 'Adjust inventory quantity for an item at a location (relative adjustment)',
    inputSchema: {
      type: 'object',
      properties: {
        inventory_item_id: { type: 'string', description: 'Inventory item ID (required)' },
        location_id:       { type: 'string', description: 'Location ID (required)' },
        available_adjustment: { type: 'number', description: 'Quantity to add (positive) or remove (negative) (required)' },
      },
      required: ['inventory_item_id', 'location_id', 'available_adjustment'],
    },
  },
  async execute(args) {
    const data = await shopifyAdminRest<{ inventory_level: unknown }>(
      '/inventory_levels/adjust.json',
      {
        method: 'POST',
        body: JSON.stringify({
          inventory_item_id:    Number(args.inventory_item_id),
          location_id:          Number(args.location_id),
          available_adjustment: Number(args.available_adjustment),
        }),
      },
    );
    return jsonResult(data.inventory_level);
  },
});

// ── Set Inventory ─────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_set_inventory',
    description: 'Set absolute inventory quantity for an item at a location',
    inputSchema: {
      type: 'object',
      properties: {
        inventory_item_id: { type: 'string', description: 'Inventory item ID (required)' },
        location_id:       { type: 'string', description: 'Location ID (required)' },
        available:         { type: 'number', description: 'New absolute quantity (required)' },
      },
      required: ['inventory_item_id', 'location_id', 'available'],
    },
  },
  async execute(args) {
    const data = await shopifyAdminRest<{ inventory_level: unknown }>(
      '/inventory_levels/set.json',
      {
        method: 'POST',
        body: JSON.stringify({
          inventory_item_id: Number(args.inventory_item_id),
          location_id:       Number(args.location_id),
          available:         Number(args.available),
        }),
      },
    );
    return jsonResult(data.inventory_level);
  },
});

// ── List Locations ────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_list_locations',
    description: 'List all fulfillment locations in the Shopify store',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  async execute() {
    const data = await shopifyAdminRest<{ locations: unknown[] }>('/locations.json');
    return jsonResult(data.locations);
  },
});

// ── Get Inventory Item ────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_get_inventory_item',
    description: 'Get inventory item details including SKU and tracking settings',
    inputSchema: {
      type: 'object',
      properties: {
        inventory_item_id: { type: 'string', description: 'Inventory item ID (required)' },
      },
      required: ['inventory_item_id'],
    },
  },
  async execute(args) {
    const data = await shopifyAdminRest<{ inventory_item: unknown }>(
      `/inventory_items/${args.inventory_item_id}.json`,
    );
    return jsonResult(data.inventory_item);
  },
});
