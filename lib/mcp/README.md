# Shopify MCP Agent — JSON-RPC 2.0 over Streamable HTTP

## Overview

A live Shopify store agent exposed as a **single HTTP endpoint** using the **MCP (Model Context Protocol)** with **JSON-RPC 2.0** transport. No SSE, no stdio — pure HTTP POST.

```
POST /api/mcp
Content-Type: application/json
Authorization: Bearer <MCP_API_KEY>
```

---

## Architecture

```
Embedded Widget / Backend Server
         │
         │  HTTP POST (JSON-RPC 2.0)
         ▼
   /api/mcp  (Next.js Route Handler)
         │
         ├── tools/list        → List all 20 Shopify tools
         ├── tools/call        → Execute tool directly
         ├── agent/chat        → Natural language → LLM → tools → response
         ├── agent/execute     → Direct tool via agent namespace
         ├── session/create    → Create Redis-backed session
         ├── session/get       → Get session history
         ├── session/delete    → Delete session
         ├── shopify/products  → Quick product list
         ├── shopify/orders    → Quick order list
         ├── shopify/customers → Quick customer list
         ├── shopify/analytics → Store analytics
         ├── shopify/search    → Search products/customers
         └── ping              → Health check
         │
         ├── Upstash Redis (sessions, cache, rate limiting, events)
         ├── OpenAI GPT-4o-mini (agent reasoning + tool orchestration)
         └── Shopify Admin API (products, orders, customers, inventory)
```

---

## Available Tools (20 total)

### Products
| Tool | Description |
|------|-------------|
| `shopify_get_products` | List products |
| `shopify_get_product` | Get product by ID |
| `shopify_search_products` | Search by title |
| `shopify_create_product` | Create new product |
| `shopify_update_price` | Update variant price |
| `shopify_update_inventory` | Update stock levels |

### Orders
| Tool | Description |
|------|-------------|
| `shopify_get_orders` | List orders |
| `shopify_get_order` | Get order by ID |
| `shopify_fulfill_order` | Fulfill + add tracking |
| `shopify_cancel_order` | Cancel order |
| `shopify_refund_order` | Issue refund |

### Customers
| Tool | Description |
|------|-------------|
| `shopify_get_customers` | List customers |
| `shopify_get_customer` | Get customer by ID |
| `shopify_search_customers` | Search customers |
| `shopify_update_customer_tags` | Update customer tags |

### Store
| Tool | Description |
|------|-------------|
| `shopify_get_analytics` | Revenue, orders, products summary |
| `shopify_get_locations` | Fulfillment locations |
| `shopify_get_inventory_levels` | Inventory at location |
| `shopify_create_discount` | Create discount code |
| `shopify_get_webhooks` | List webhooks |
| `shopify_register_webhook` | Register new webhook |

---

## Usage Examples

### 1. Initialize (MCP handshake)
```json
POST /api/mcp
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "initialize",
  "params": {}
}
```

### 2. Agent Chat (natural language)
```json
POST /api/mcp
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "agent/chat",
  "params": {
    "message": "Show me all unfulfilled orders and their total value",
    "session_id": "widget-session-abc123"
  }
}
```

### 3. Direct Tool Call
```json
POST /api/mcp
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "shopify_get_orders",
    "arguments": { "status": "open", "limit": 25 }
  }
}
```

### 4. Batch Request
```json
POST /api/mcp
[
  { "jsonrpc": "2.0", "id": 1, "method": "shopify/products", "params": {} },
  { "jsonrpc": "2.0", "id": 2, "method": "shopify/analytics", "params": {} }
]
```

### 5. Embedded Widget (HTML)
```html
<div id="shopify-mcp-widget"></div>
<script src="/mcp/widget-sdk.js"></script>
<script>
  const widget = new ShopifyMCPWidget({
    endpoint: '/api/mcp',
    apiKey: 'your-mcp-key',
    containerId: 'shopify-mcp-widget',
    title: '🛍️ Store Assistant',
    theme: 'light'
  });
  widget.mount();
</script>
```

### 6. Backend Server (Node.js)
```javascript
const mcp = new ShopifyMCP({
  endpoint: 'https://your-app.com/api/mcp',
  apiKey: process.env.MCP_API_KEY
});

// Direct tool call
const orders = await mcp.callTool('shopify_get_orders', { status: 'open' });

// Agent chat
const result = await mcp.chat('Fulfill order #1234 with tracking USPS-9400111899223397');

// Batch
const [products, analytics] = await mcp.batch([
  { method: 'shopify/products' },
  { method: 'shopify/analytics' }
]);
```

---

## Webhooks

```
POST /api/mcp/webhook
```

Receives Shopify webhook events, validates HMAC, stores in Redis queue.

```
GET /api/mcp/webhook?limit=20
```

Returns recent webhook events.

---

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `SHOPIFY_STORE_DOMAIN` | ✅ | e.g. `mystore.myshopify.com` |
| `SHOPIFY_ADMIN_ACCESS_TOKEN` | ✅ | Admin API token |
| `SHOPIFY_API_VERSION` | ❌ | Default: `2024-04` |
| `SHOPIFY_WEBHOOK_SECRET` | ❌ | For webhook HMAC validation |
| `OPENAI_API_KEY` | ✅ for agent/chat | GPT-4o-mini key |
| `OPENAI_MODEL` | ❌ | Default: `gpt-4o-mini` |
| `MCP_API_KEY` | ❌ | Bearer token auth (open if unset) |
| `MCP_ALLOWED_ORIGINS` | ❌ | CORS origins (default: `*`) |
| `UPSTASH_REDIS_REST_URL` | ✅ | Auto-provisioned |
| `UPSTASH_REDIS_REST_TOKEN` | ✅ | Auto-provisioned |

---

## Redis (Upstash)

- **Endpoint**: `flowing-hippo-71106.upstash.io`
- **Region**: `us-east-1`
- **Used for**: Sessions (24h TTL), Shopify data cache, rate limiting, webhook queue

---

## Rate Limiting

- 120 requests per 60 seconds per client IP / `X-Client-Id` header
- Sliding window using Redis sorted sets
