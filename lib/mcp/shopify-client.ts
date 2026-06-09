// Shopify Admin API client — REST + GraphQL
import { cacheShopifyData, getCachedShopifyData } from './redis-store';
import type {
  ShopifyProduct,
  ShopifyOrder,
  ShopifyCustomer,
  ShopifyVariant,
} from './types';

const SHOPIFY_STORE = process.env.SHOPIFY_STORE_DOMAIN || '';
const SHOPIFY_TOKEN = process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || '';
const API_VERSION = process.env.SHOPIFY_API_VERSION || '2024-04';

function shopifyUrl(path: string): string {
  return `https://${SHOPIFY_STORE}/admin/api/${API_VERSION}${path}`;
}

async function shopifyFetch<T>(
  path: string,
  options: RequestInit = {},
  cacheKey?: string,
  cacheTtl = 300
): Promise<T> {
  if (cacheKey) {
    const cached = await getCachedShopifyData<T>(cacheKey);
    if (cached) return cached;
  }

  const res = await fetch(shopifyUrl(path), {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': SHOPIFY_TOKEN,
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Shopify API ${res.status}: ${body}`);
  }

  const data = await res.json() as T;

  if (cacheKey) {
    await cacheShopifyData(cacheKey, data, cacheTtl);
  }

  return data;
}

// ─── Products ────────────────────────────────────────────────────────────────

export async function getProducts(limit = 50): Promise<ShopifyProduct[]> {
  const data = await shopifyFetch<{ products: ShopifyProduct[] }>(
    `/products.json?limit=${limit}&status=active`,
    {},
    `products:list:${limit}`,
    120
  );
  return data.products;
}

export async function getProduct(productId: string): Promise<ShopifyProduct> {
  const data = await shopifyFetch<{ product: ShopifyProduct }>(
    `/products/${productId}.json`,
    {},
    `product:${productId}`,
    120
  );
  return data.product;
}

export async function searchProducts(query: string): Promise<ShopifyProduct[]> {
  const data = await shopifyFetch<{ products: ShopifyProduct[] }>(
    `/products.json?title=${encodeURIComponent(query)}&limit=20`,
    {},
    `products:search:${query}`,
    60
  );
  return data.products;
}

export async function updateProductInventory(
  variantId: string,
  locationId: string,
  available: number
): Promise<unknown> {
  // Get inventory item id first
  const variantData = await shopifyFetch<{ variant: ShopifyVariant & { inventory_item_id: string } }>(
    `/variants/${variantId}.json`
  );
  const inventoryItemId = variantData.variant.inventory_item_id;

  return shopifyFetch(
    `/inventory_levels/set.json`,
    {
      method: 'POST',
      body: JSON.stringify({
        location_id: locationId,
        inventory_item_id: inventoryItemId,
        available,
      }),
    }
  );
}

export async function updateProductPrice(
  variantId: string,
  price: string
): Promise<unknown> {
  return shopifyFetch(
    `/variants/${variantId}.json`,
    {
      method: 'PUT',
      body: JSON.stringify({ variant: { id: variantId, price } }),
    }
  );
}

export async function createProduct(productData: Partial<ShopifyProduct>): Promise<ShopifyProduct> {
  const data = await shopifyFetch<{ product: ShopifyProduct }>(
    `/products.json`,
    {
      method: 'POST',
      body: JSON.stringify({ product: productData }),
    }
  );
  return data.product;
}

// ─── Orders ──────────────────────────────────────────────────────────────────

export async function getOrders(
  status = 'any',
  limit = 50
): Promise<ShopifyOrder[]> {
  const data = await shopifyFetch<{ orders: ShopifyOrder[] }>(
    `/orders.json?status=${status}&limit=${limit}`,
    {},
    `orders:${status}:${limit}`,
    60
  );
  return data.orders;
}

export async function getOrder(orderId: string): Promise<ShopifyOrder> {
  const data = await shopifyFetch<{ order: ShopifyOrder }>(
    `/orders/${orderId}.json`,
    {},
    `order:${orderId}`,
    60
  );
  return data.order;
}

export async function fulfillOrder(
  orderId: string,
  locationId: string,
  trackingNumber?: string,
  trackingCompany?: string
): Promise<unknown> {
  // Get fulfillment order id
  const foData = await shopifyFetch<{ fulfillment_orders: Array<{ id: string }> }>(
    `/orders/${orderId}/fulfillment_orders.json`
  );
  const fulfillmentOrderId = foData.fulfillment_orders[0]?.id;
  if (!fulfillmentOrderId) throw new Error('No fulfillment order found');

  return shopifyFetch(
    `/fulfillments.json`,
    {
      method: 'POST',
      body: JSON.stringify({
        fulfillment: {
          line_items_by_fulfillment_order: [{ fulfillment_order_id: fulfillmentOrderId }],
          tracking_info: trackingNumber
            ? { number: trackingNumber, company: trackingCompany || 'Other' }
            : undefined,
          notify_customer: true,
        },
      }),
    }
  );
}

export async function cancelOrder(orderId: string, reason?: string): Promise<unknown> {
  return shopifyFetch(
    `/orders/${orderId}/cancel.json`,
    {
      method: 'POST',
      body: JSON.stringify({ reason: reason || 'customer' }),
    }
  );
}

export async function refundOrder(
  orderId: string,
  amount: string,
  note?: string
): Promise<unknown> {
  return shopifyFetch(
    `/orders/${orderId}/refunds.json`,
    {
      method: 'POST',
      body: JSON.stringify({
        refund: {
          note: note || 'Refund via MCP agent',
          transactions: [{ amount, kind: 'refund', gateway: 'manual' }],
        },
      }),
    }
  );
}

// ─── Customers ───────────────────────────────────────────────────────────────

export async function getCustomers(limit = 50): Promise<ShopifyCustomer[]> {
  const data = await shopifyFetch<{ customers: ShopifyCustomer[] }>(
    `/customers.json?limit=${limit}`,
    {},
    `customers:list:${limit}`,
    120
  );
  return data.customers;
}

export async function getCustomer(customerId: string): Promise<ShopifyCustomer> {
  const data = await shopifyFetch<{ customer: ShopifyCustomer }>(
    `/customers/${customerId}.json`,
    {},
    `customer:${customerId}`,
    120
  );
  return data.customer;
}

export async function searchCustomers(query: string): Promise<ShopifyCustomer[]> {
  const data = await shopifyFetch<{ customers: ShopifyCustomer[] }>(
    `/customers/search.json?query=${encodeURIComponent(query)}&limit=20`,
    {},
    `customers:search:${query}`,
    60
  );
  return data.customers;
}

export async function updateCustomerTags(
  customerId: string,
  tags: string
): Promise<unknown> {
  return shopifyFetch(
    `/customers/${customerId}.json`,
    {
      method: 'PUT',
      body: JSON.stringify({ customer: { id: customerId, tags } }),
    }
  );
}

// ─── Store Analytics ─────────────────────────────────────────────────────────

export async function getStoreAnalytics(): Promise<unknown> {
  const [orders, products, customers] = await Promise.all([
    getOrders('any', 250),
    getProducts(250),
    getCustomers(250),
  ]);

  const totalRevenue = orders.reduce(
    (sum, o) => sum + parseFloat(o.total_price || '0'),
    0
  );
  const pendingOrders = orders.filter(o => o.fulfillment_status === null).length;
  const activeProducts = products.filter(p => p.status === 'active').length;

  return {
    totalOrders: orders.length,
    totalRevenue: totalRevenue.toFixed(2),
    pendingOrders,
    totalProducts: products.length,
    activeProducts,
    totalCustomers: customers.length,
    averageOrderValue: orders.length
      ? (totalRevenue / orders.length).toFixed(2)
      : '0.00',
  };
}

// ─── Inventory ───────────────────────────────────────────────────────────────

export async function getLocations(): Promise<unknown[]> {
  const data = await shopifyFetch<{ locations: unknown[] }>(
    `/locations.json`,
    {},
    'locations',
    600
  );
  return data.locations;
}

export async function getInventoryLevels(locationId: string): Promise<unknown[]> {
  const data = await shopifyFetch<{ inventory_levels: unknown[] }>(
    `/inventory_levels.json?location_ids=${locationId}&limit=250`,
    {},
    `inventory:${locationId}`,
    120
  );
  return data.inventory_levels;
}

// ─── Discounts ───────────────────────────────────────────────────────────────

export async function createDiscountCode(
  code: string,
  valueType: 'percentage' | 'fixed_amount',
  value: string,
  usageLimit?: number
): Promise<unknown> {
  // Create price rule first
  const priceRule = await shopifyFetch<{ price_rule: { id: string } }>(
    `/price_rules.json`,
    {
      method: 'POST',
      body: JSON.stringify({
        price_rule: {
          title: code,
          target_type: 'line_item',
          target_selection: 'all',
          allocation_method: 'across',
          value_type: valueType,
          value: valueType === 'percentage' ? `-${value}` : `-${value}`,
          customer_selection: 'all',
          starts_at: new Date().toISOString(),
          usage_limit: usageLimit || null,
        },
      }),
    }
  );

  return shopifyFetch(
    `/price_rules/${priceRule.price_rule.id}/discount_codes.json`,
    {
      method: 'POST',
      body: JSON.stringify({ discount_code: { code } }),
    }
  );
}

// ─── Webhooks ────────────────────────────────────────────────────────────────

export async function registerWebhook(
  topic: string,
  address: string
): Promise<unknown> {
  return shopifyFetch(
    `/webhooks.json`,
    {
      method: 'POST',
      body: JSON.stringify({
        webhook: { topic, address, format: 'json' },
      }),
    }
  );
}

export async function getWebhooks(): Promise<unknown[]> {
  const data = await shopifyFetch<{ webhooks: unknown[] }>(
    `/webhooks.json`,
    {},
    'webhooks',
    300
  );
  return data.webhooks;
}
