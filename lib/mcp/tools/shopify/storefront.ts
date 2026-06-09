// ─────────────────────────────────────────────────────────────────────────────
// Shopify Storefront Tools — buyer-facing data (collections, search, metafields)
// ─────────────────────────────────────────────────────────────────────────────

import { toolRegistry } from '../registry';
import { shopifyAdminRest, shopifyStorefrontGql, jsonResult } from './client';

// ── List Collections ──────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_list_collections',
    description: 'List all collections (smart and custom) in the store',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max results (default 20)' },
        title: { type: 'string', description: 'Filter by title' },
      },
    },
  },
  async execute(args) {
    const params = new URLSearchParams();
    if (args.limit) params.set('limit', String(args.limit));
    if (args.title) params.set('title', String(args.title));

    const data = await shopifyAdminRest<{ custom_collections: unknown[]; smart_collections: unknown[] }>(
      `/custom_collections.json?${params.toString()}`,
    );
    return jsonResult(data.custom_collections);
  },
});

// ── Storefront Product Search ─────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_storefront_search',
    description: 'Search products via Storefront API (buyer-facing, for widgets)',
    inputSchema: {
      type: 'object',
      properties: {
        query:     { type: 'string', description: 'Search query (required)' },
        first:     { type: 'number', description: 'Number of results (default 10)' },
        sort_key:  { type: 'string', description: 'Sort key', enum: ['RELEVANCE', 'PRICE', 'TITLE', 'BEST_SELLING'] },
        reverse:   { type: 'string', description: 'Reverse sort order', enum: ['true', 'false'] },
      },
      required: ['query'],
    },
  },
  async execute(args) {
    const gql = `
      query searchProducts($query: String!, $first: Int!, $sortKey: ProductSortKeys, $reverse: Boolean) {
        products(first: $first, query: $query, sortKey: $sortKey, reverse: $reverse) {
          edges {
            node {
              id
              title
              handle
              description
              priceRange {
                minVariantPrice { amount currencyCode }
                maxVariantPrice { amount currencyCode }
              }
              images(first: 1) {
                edges { node { url altText } }
              }
              variants(first: 5) {
                edges {
                  node {
                    id
                    title
                    price { amount currencyCode }
                    availableForSale
                    quantityAvailable
                  }
                }
              }
            }
          }
          pageInfo { hasNextPage endCursor }
        }
      }
    `;

    const data = await shopifyStorefrontGql<{ products: unknown }>(gql, {
      query:   String(args.query),
      first:   Number(args.first ?? 10),
      sortKey: args.sort_key ?? 'RELEVANCE',
      reverse: args.reverse === 'true',
    });

    return jsonResult(data.products);
  },
});

// ── Get Discount Codes ────────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_list_price_rules',
    description: 'List price rules (discount campaigns) in the store',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max results (default 20)' },
      },
    },
  },
  async execute(args) {
    const params = new URLSearchParams();
    if (args.limit) params.set('limit', String(args.limit));

    const data = await shopifyAdminRest<{ price_rules: unknown[] }>(
      `/price_rules.json?${params.toString()}`,
    );
    return jsonResult(data.price_rules);
  },
});

// ── Get Store Metafields ──────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'shopify_get_metafields',
    description: 'Get metafields for a Shopify resource (product, customer, order, shop)',
    inputSchema: {
      type: 'object',
      properties: {
        resource:    { type: 'string', description: 'Resource type', enum: ['products', 'customers', 'orders', 'shop'] },
        resource_id: { type: 'string', description: 'Resource ID (not needed for shop)' },
        namespace:   { type: 'string', description: 'Metafield namespace filter' },
        key:         { type: 'string', description: 'Metafield key filter' },
      },
      required: ['resource'],
    },
  },
  async execute(args) {
    let path: string;
    if (args.resource === 'shop') {
      path = '/metafields.json';
    } else {
      if (!args.resource_id) {
        return { content: [{ type: 'text' as const, text: 'resource_id is required for non-shop resources' }], isError: true };
      }
      path = `/${args.resource}/${args.resource_id}/metafields.json`;
    }

    const params = new URLSearchParams();
    if (args.namespace) params.set('namespace', String(args.namespace));
    if (args.key)       params.set('key', String(args.key));

    const data = await shopifyAdminRest<{ metafields: unknown[] }>(
      `${path}?${params.toString()}`,
    );
    return jsonResult(data.metafields);
  },
});
