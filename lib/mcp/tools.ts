// MCP Tool definitions + executors for the Shopify agent
import type { McpTool, McpToolCall, McpToolResult } from './types';
import * as shopify from './shopify-client';

// ─── Tool Registry ────────────────────────────────────────────────────────────

export const SHOPIFY_TOOLS: McpTool[] = [
  // Products
  {
    name: 'shopify_get_products',
    description: 'List products from the Shopify store. Returns product titles, prices, inventory, and status.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max products to return (default 50, max 250)' },
      },
    },
  },
  {
    name: 'shopify_get_product',
    description: 'Get detailed information about a specific Shopify product by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        product_id: { type: 'string', description: 'Shopify product ID' },
      },
      required: ['product_id'],
    },
  },
  {
    name: 'shopify_search_products',
    description: 'Search for products by title or keyword in the Shopify store.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query string' },
      },
      required: ['query'],
    },
  },
  {
    name: 'shopify_create_product',
    description: 'Create a new product in the Shopify store.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Product title' },
        body_html: { type: 'string', description: 'Product description (HTML)' },
        vendor: { type: 'string', description: 'Product vendor/brand' },
        product_type: { type: 'string', description: 'Product type/category' },
        price: { type: 'string', description: 'Product price (e.g. "29.99")' },
        sku: { type: 'string', description: 'Product SKU' },
        inventory_quantity: { type: 'number', description: 'Initial inventory quantity' },
      },
      required: ['title', 'price'],
    },
  },
  {
    name: 'shopify_update_price',
    description: 'Update the price of a specific product variant.',
    inputSchema: {
      type: 'object',
      properties: {
        variant_id: { type: 'string', description: 'Shopify variant ID' },
        price: { type: 'string', description: 'New price (e.g. "19.99")' },
      },
      required: ['variant_id', 'price'],
    },
  },
  {
    name: 'shopify_update_inventory',
    description: 'Update inventory quantity for a product variant at a specific location.',
    inputSchema: {
      type: 'object',
      properties: {
        variant_id: { type: 'string', description: 'Shopify variant ID' },
        location_id: { type: 'string', description: 'Shopify location ID' },
        available: { type: 'number', description: 'New available inventory count' },
      },
      required: ['variant_id', 'location_id', 'available'],
    },
  },
  // Orders
  {
    name: 'shopify_get_orders',
    description: 'List orders from the Shopify store with their status and details.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description: 'Order status filter: open, closed, cancelled, any (default: any)',
          enum: ['open', 'closed', 'cancelled', 'any'],
        },
        limit: { type: 'number', description: 'Max orders to return (default 50)' },
      },
    },
  },
  {
    name: 'shopify_get_order',
    description: 'Get detailed information about a specific order by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: 'Shopify order ID' },
      },
      required: ['order_id'],
    },
  },
  {
    name: 'shopify_fulfill_order',
    description: 'Fulfill an order and optionally add tracking information.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: 'Shopify order ID' },
        location_id: { type: 'string', description: 'Fulfillment location ID' },
        tracking_number: { type: 'string', description: 'Shipping tracking number (optional)' },
        tracking_company: { type: 'string', description: 'Shipping carrier (optional)' },
      },
      required: ['order_id', 'location_id'],
    },
  },
  {
    name: 'shopify_cancel_order',
    description: 'Cancel an order in Shopify.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: 'Shopify order ID' },
        reason: {
          type: 'string',
          description: 'Cancellation reason: customer, fraud, inventory, declined, other',
          enum: ['customer', 'fraud', 'inventory', 'declined', 'other'],
        },
      },
      required: ['order_id'],
    },
  },
  {
    name: 'shopify_refund_order',
    description: 'Issue a refund for an order.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: 'Shopify order ID' },
        amount: { type: 'string', description: 'Refund amount (e.g. "25.00")' },
        note: { type: 'string', description: 'Internal note for the refund' },
      },
      required: ['order_id', 'amount'],
    },
  },
  // Customers
  {
    name: 'shopify_get_customers',
    description: 'List customers from the Shopify store.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max customers to return (default 50)' },
      },
    },
  },
  {
    name: 'shopify_get_customer',
    description: 'Get detailed information about a specific customer.',
    inputSchema: {
      type: 'object',
      properties: {
        customer_id: { type: 'string', description: 'Shopify customer ID' },
      },
      required: ['customer_id'],
    },
  },
  {
    name: 'shopify_search_customers',
    description: 'Search for customers by name, email, or other attributes.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query (name, email, phone, etc.)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'shopify_update_customer_tags',
    description: 'Update tags on a customer record for segmentation.',
    inputSchema: {
      type: 'object',
      properties: {
        customer_id: { type: 'string', description: 'Shopify customer ID' },
        tags: { type: 'string', description: 'Comma-separated tags to set on the customer' },
      },
      required: ['customer_id', 'tags'],
    },
  },
  // Analytics
  {
    name: 'shopify_get_analytics',
    description: 'Get store analytics summary: revenue, order counts, product stats, customer counts.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  // Inventory & Locations
  {
    name: 'shopify_get_locations',
    description: 'Get all fulfillment locations configured in the Shopify store.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'shopify_get_inventory_levels',
    description: 'Get inventory levels for all products at a specific location.',
    inputSchema: {
      type: 'object',
      properties: {
        location_id: { type: 'string', description: 'Shopify location ID' },
      },
      required: ['location_id'],
    },
  },
  // Discounts
  {
    name: 'shopify_create_discount',
    description: 'Create a discount code in the Shopify store.',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Discount code string (e.g. "SAVE20")' },
        value_type: {
          type: 'string',
          description: 'Type of discount: percentage or fixed_amount',
          enum: ['percentage', 'fixed_amount'],
        },
        value: { type: 'string', description: 'Discount value (e.g. "20" for 20% or "10.00" for $10)' },
        usage_limit: { type: 'number', description: 'Max number of times code can be used (optional)' },
      },
      required: ['code', 'value_type', 'value'],
    },
  },
  // Webhooks
  {
    name: 'shopify_get_webhooks',
    description: 'List all registered webhooks in the Shopify store.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'shopify_register_webhook',
    description: 'Register a new webhook to receive Shopify events at a specified URL.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: 'Webhook topic (e.g. orders/create, products/update, customers/create)',
        },
        address: { type: 'string', description: 'HTTPS URL to receive webhook payloads' },
      },
      required: ['topic', 'address'],
    },
  },
];

// ─── Tool Executor ────────────────────────────────────────────────────────────

export async function executeTool(call: McpToolCall): Promise<McpToolResult> {
  const { name, arguments: args } = call;

  try {
    let result: unknown;

    switch (name) {
      // Products
      case 'shopify_get_products':
        result = await shopify.getProducts((args.limit as number) || 50);
        break;
      case 'shopify_get_product':
        result = await shopify.getProduct(args.product_id as string);
        break;
      case 'shopify_search_products':
        result = await shopify.searchProducts(args.query as string);
        break;
      case 'shopify_create_product':
        result = await shopify.createProduct({
          title: args.title as string,
          body_html: args.body_html as string,
          vendor: args.vendor as string,
          product_type: args.product_type as string,
          variants: [
            {
              id: '',
              title: 'Default Title',
              price: args.price as string,
              inventory_quantity: (args.inventory_quantity as number) || 0,
              sku: (args.sku as string) || '',
            },
          ],
        });
        break;
      case 'shopify_update_price':
        result = await shopify.updateProductPrice(
          args.variant_id as string,
          args.price as string
        );
        break;
      case 'shopify_update_inventory':
        result = await shopify.updateProductInventory(
          args.variant_id as string,
          args.location_id as string,
          args.available as number
        );
        break;

      // Orders
      case 'shopify_get_orders':
        result = await shopify.getOrders(
          (args.status as string) || 'any',
          (args.limit as number) || 50
        );
        break;
      case 'shopify_get_order':
        result = await shopify.getOrder(args.order_id as string);
        break;
      case 'shopify_fulfill_order':
        result = await shopify.fulfillOrder(
          args.order_id as string,
          args.location_id as string,
          args.tracking_number as string | undefined,
          args.tracking_company as string | undefined
        );
        break;
      case 'shopify_cancel_order':
        result = await shopify.cancelOrder(
          args.order_id as string,
          args.reason as string | undefined
        );
        break;
      case 'shopify_refund_order':
        result = await shopify.refundOrder(
          args.order_id as string,
          args.amount as string,
          args.note as string | undefined
        );
        break;

      // Customers
      case 'shopify_get_customers':
        result = await shopify.getCustomers((args.limit as number) || 50);
        break;
      case 'shopify_get_customer':
        result = await shopify.getCustomer(args.customer_id as string);
        break;
      case 'shopify_search_customers':
        result = await shopify.searchCustomers(args.query as string);
        break;
      case 'shopify_update_customer_tags':
        result = await shopify.updateCustomerTags(
          args.customer_id as string,
          args.tags as string
        );
        break;

      // Analytics
      case 'shopify_get_analytics':
        result = await shopify.getStoreAnalytics();
        break;

      // Inventory
      case 'shopify_get_locations':
        result = await shopify.getLocations();
        break;
      case 'shopify_get_inventory_levels':
        result = await shopify.getInventoryLevels(args.location_id as string);
        break;

      // Discounts
      case 'shopify_create_discount':
        result = await shopify.createDiscountCode(
          args.code as string,
          args.value_type as 'percentage' | 'fixed_amount',
          args.value as string,
          args.usage_limit as number | undefined
        );
        break;

      // Webhooks
      case 'shopify_get_webhooks':
        result = await shopify.getWebhooks();
        break;
      case 'shopify_register_webhook':
        result = await shopify.registerWebhook(
          args.topic as string,
          args.address as string
        );
        break;

      default:
        return {
          content: [{ type: 'text', text: `Unknown tool: ${name}` }],
          isError: true,
        };
    }

    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: 'text', text: `Tool error: ${message}` }],
      isError: true,
    };
  }
}

export function getToolByName(name: string): McpTool | undefined {
  return SHOPIFY_TOOLS.find(t => t.name === name);
}
