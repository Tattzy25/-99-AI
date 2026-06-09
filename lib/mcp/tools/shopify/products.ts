// ─────────────────────────────────────────────────────────────────────────────
// Shopify Product Tools
// ─────────────────────────────────────────────────────────────────────────────

import { toolRegistry } from '../registry';
import { shopifyAdminRest, jsonResult, textResult } from './client';

// ── List Products ─────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_list_products',
    description: 'List products from the Shopify store with optional filters',
    inputSchema: {
      type: 'object',
      properties: {
        limit:        { type: 'number',  description: 'Max products to return (default 20, max 250)' },
        status:       { type: 'string',  description: 'Filter by status: active, draft, archived', enum: ['active', 'draft', 'archived'] },
        vendor:       { type: 'string',  description: 'Filter by vendor name' },
        product_type: { type: 'string',  description: 'Filter by product type' },
        title:        { type: 'string',  description: 'Filter by title (partial match)' },
        collection_id:{ type: 'string',  description: 'Filter by collection ID' },
      },
    },
  },
  async execute(args) {
    const params = new URLSearchParams();
    if (args.limit)         params.set('limit', String(args.limit));
    if (args.status)        params.set('status', String(args.status));
    if (args.vendor)        params.set('vendor', String(args.vendor));
    if (args.product_type)  params.set('product_type', String(args.product_type));
    if (args.title)         params.set('title', String(args.title));
    if (args.collection_id) params.set('collection_id', String(args.collection_id));

    const data = await shopifyAdminRest<{ products: unknown[] }>(
      `/products.json?${params.toString()}`,
    );
    return jsonResult(data.products);
  },
});

// ── Get Product ───────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_get_product',
    description: 'Get a single product by ID including all variants and images',
    inputSchema: {
      type: 'object',
      properties: {
        product_id: { type: 'string', description: 'Shopify product ID' },
      },
      required: ['product_id'],
    },
  },
  async execute(args) {
    const data = await shopifyAdminRest<{ product: unknown }>(
      `/products/${args.product_id}.json`,
    );
    return jsonResult(data.product);
  },
});

// ── Create Product ────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_create_product',
    description: 'Create a new product in the Shopify store',
    inputSchema: {
      type: 'object',
      properties: {
        title:        { type: 'string',  description: 'Product title (required)' },
        body_html:    { type: 'string',  description: 'Product description HTML' },
        vendor:       { type: 'string',  description: 'Product vendor' },
        product_type: { type: 'string',  description: 'Product type' },
        status:       { type: 'string',  description: 'Product status', enum: ['active', 'draft', 'archived'] },
        tags:         { type: 'string',  description: 'Comma-separated tags' },
        price:        { type: 'string',  description: 'Price for the default variant (e.g. "29.99")' },
      },
      required: ['title'],
    },
  },
  async execute(args) {
    const product: Record<string, unknown> = {
      title: args.title,
      body_html: args.body_html ?? '',
      vendor: args.vendor ?? '',
      product_type: args.product_type ?? '',
      status: args.status ?? 'draft',
      tags: args.tags ?? '',
    };

    if (args.price) {
      product.variants = [{ price: args.price }];
    }

    const data = await shopifyAdminRest<{ product: unknown }>('/products.json', {
      method: 'POST',
      body: JSON.stringify({ product }),
    });
    return jsonResult(data.product);
  },
});

// ── Update Product ────────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_update_product',
    description: 'Update an existing product in the Shopify store',
    inputSchema: {
      type: 'object',
      properties: {
        product_id:   { type: 'string', description: 'Shopify product ID (required)' },
        title:        { type: 'string', description: 'New product title' },
        body_html:    { type: 'string', description: 'New product description HTML' },
        status:       { type: 'string', description: 'New status', enum: ['active', 'draft', 'archived'] },
        tags:         { type: 'string', description: 'New comma-separated tags' },
        vendor:       { type: 'string', description: 'New vendor' },
      },
      required: ['product_id'],
    },
  },
  async execute(args) {
    const { product_id, ...rest } = args;
    const data = await shopifyAdminRest<{ product: unknown }>(
      `/products/${product_id}.json`,
      { method: 'PUT', body: JSON.stringify({ product: rest }) },
    );
    return jsonResult(data.product);
  },
});

// ── Search Products ───────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_search_products',
    description: 'Search products by title, SKU, or barcode',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query string' },
        limit: { type: 'number', description: 'Max results (default 10)' },
      },
      required: ['query'],
    },
  },
  async execute(args) {
    const params = new URLSearchParams({
      title: String(args.query),
      limit: String(args.limit ?? 10),
    });
    const data = await shopifyAdminRest<{ products: unknown[] }>(
      `/products.json?${params.toString()}`,
    );
    return jsonResult(data.products);
  },
});
