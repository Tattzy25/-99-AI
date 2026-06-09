# Bridgit Shopify MCP Server

**Streamable HTTP JSON-RPC 2.0 transport — no SSE, no stdio**

A live agent that directs all traffic in and out of your Shopify store, with full tool-call capabilities via MCP. Call it from embedded widgets, backend servers, or any MCP-compatible client.

---

## Endpoints

| Endpoint | Purpose |
|---|---|
| `POST /api/mcp` | Main MCP endpoint (JSON-RPC 2.0) |
| `GET  /api/mcp` | Capability discovery & health check |
| `POST /api/mcp/widget` | Simplified widget bridge (JSON-RPC + action format) |
| `GET  /api/mcp/widget` | Widget session init |
| `POST /api/mcp/webhook` | Shopify webhook receiver (HMAC verified) |
| `GET  /api/mcp/webhook` | Webhook status |
| `POST /api/mcp/sync` | Backend data sync (push/pull between Shopify & backends) |
| `GET  /api/mcp/sync` | Sync status |

---

## Quick Start

### 1. Configure environment

```bash
cp .env.example .env.local
# Fill in your Shopify credentials and optional API keys
```

### 2. Initialize a session

```bash
curl -X POST https://your-store.com/api/mcp \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
      "protocolVersion": "2024-11-05",
      "clientInfo": { "name": "my-backend", "version": "1.0.0" }
    }
  }'
```

Response includes `sessionId` — pass it as `Mcp-Session-Id` header in all subsequent requests.

### 3. List available tools

```bash
curl -X POST https://your-store.com/api/mcp \
  -H "Content-Type: application/json" \
  -H "Mcp-Session-Id: <session-id>" \
  -d '{ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }'
```

### 4. Call a tool directly

```bash
curl -X POST https://your-store.com/api/mcp \
  -H "Content-Type: application/json" \
  -H "Mcp-Session-Id: <session-id>" \
  -d '{
    "jsonrpc": "2.0",
    "id": 3,
    "method": "tools/call",
    "params": {
      "name": "shopify_list_products",
      "arguments": { "limit": 10, "status": "active" }
    }
  }'
```

### 5. Chat with the live agent

```bash
curl -X POST https://your-store.com/api/mcp \
  -H "Content-Type: application/json" \
  -H "Mcp-Session-Id: <session-id>" \
  -d '{
    "jsonrpc": "2.0",
    "id": 4,
    "method": "agent/chat",
    "params": { "message": "Show me the 5 most recent orders" }
  }'
```

---

## Available Tools

### Products
| Tool | Description |
|---|---|
| `shopify_list_products` | List products with filters (status, vendor, type, collection) |
| `shopify_get_product` | Get single product by ID |
| `shopify_create_product` | Create a new product |
| `shopify_update_product` | Update product fields |
| `shopify_search_products` | Search by title/SKU |

### Orders
| Tool | Description |
|---|---|
| `shopify_list_orders` | List orders with filters |
| `shopify_get_order` | Get single order by ID |
| `shopify_update_order` | Update order note/tags/email |
| `shopify_cancel_order` | Cancel an order |
| `shopify_fulfill_order` | Create fulfillment with tracking |
| `shopify_create_refund` | Issue a refund |

### Customers
| Tool | Description |
|---|---|
| `shopify_search_customers` | Search by name/email/phone |
| `shopify_get_customer` | Get customer profile |
| `shopify_create_customer` | Create new customer |
| `shopify_update_customer` | Update customer profile |
| `shopify_get_customer_orders` | Get all orders for a customer |

### Inventory
| Tool | Description |
|---|---|
| `shopify_get_inventory_levels` | Get inventory levels |
| `shopify_adjust_inventory` | Relative inventory adjustment |
| `shopify_set_inventory` | Set absolute inventory quantity |
| `shopify_list_locations` | List fulfillment locations |
| `shopify_get_inventory_item` | Get inventory item details |

### Cart / Draft Orders
| Tool | Description |
|---|---|
| `shopify_create_draft_order` | Create server-side cart (draft order) |
| `shopify_get_draft_order` | Get draft order |
| `shopify_update_draft_order` | Update draft order |
| `shopify_complete_draft_order` | Convert draft to real order |
| `shopify_storefront_create_cart` | Create Storefront API cart for widgets |

### Storefront
| Tool | Description |
|---|---|
| `shopify_storefront_search` | Buyer-facing product search |
| `shopify_list_collections` | List collections |
| `shopify_list_price_rules` | List discount campaigns |
| `shopify_get_metafields` | Get metafields for any resource |

### Webhooks
| Tool | Description |
|---|---|
| `shopify_list_webhooks` | List registered webhooks |
| `shopify_create_webhook` | Register a new webhook |
| `shopify_delete_webhook` | Delete a webhook |
| `shopify_get_webhook` | Get webhook details |

### Agent Context
| Tool | Description |
|---|---|
| `agent_get_context` | Read session context |
| `agent_set_context` | Write to session context |
| `agent_clear_context` | Clear session context |
| `agent_list_sessions` | List all active sessions |

---

## Widget Integration

### JavaScript (browser)

```html
<script type="module">
import { WidgetClient } from '/lib/mcp/client.js';

const widget = new WidgetClient({
  baseUrl: 'https://your-store.com',
  widgetId: 'my-widget',
});

// Initialize session
await widget.init();

// Search products
const results = await widget.search('blue sneakers');

// Chat with agent
const reply = await widget.chat('What shoes do you have under $100?');

// Create cart
const cart = await widget.createCart([
  { merchandiseId: 'gid://shopify/ProductVariant/123', quantity: 1 }
]);
</script>
```

### Simplified action format (widget endpoint only)

```javascript
// POST /api/mcp/widget
{ "action": "search",        "query": "shoes" }
{ "action": "chat",          "message": "What's on sale?" }
{ "action": "cart.create",   "lines": [...] }
{ "action": "product.get",   "product_id": "123" }
{ "action": "products.list", "limit": 20 }
{ "action": "order.get",     "order_id": "456" }
{ "action": "context.set",   "key": "customer_id", "value": "789" }
{ "action": "context.get",   "key": "customer_id" }
{ "action": "tool",          "name": "shopify_list_products", "args": {} }
{ "action": "ping" }
```

---

## Backend Server Integration

### Node.js

```typescript
import { McpClient } from './lib/mcp/client';

const mcp = new McpClient({
  baseUrl: 'https://your-store.com',
  apiKey: process.env.MCP_API_KEY,
});

// Initialize
await mcp.initialize('my-backend-server', '1.0.0');

// Direct tool calls
const products = await mcp.listProducts({ status: 'active', limit: 50 });
const order    = await mcp.getOrder('12345');

// Agent chat
const result = await mcp.chat('Adjust inventory for SKU-001 by -5 at location 123');

// Batch calls
const [prods, orders] = await mcp.batch([
  { method: 'tools/call', params: { name: 'shopify_list_products', arguments: { limit: 10 } } },
  { method: 'tools/call', params: { name: 'shopify_list_orders',   arguments: { limit: 10 } } },
]);
```

### Data Sync (backend → Shopify → backend)

```bash
# Export all active products to your backend
curl -X POST https://your-store.com/api/mcp/sync \
  -H "Authorization: Bearer <sync-api-key>" \
  -H "Content-Type: application/json" \
  -d '{
    "operation": "products.export",
    "limit": 250,
    "destination": "https://your-backend.com/api/shopify/products"
  }'

# Run agent operation
curl -X POST https://your-store.com/api/mcp/sync \
  -H "Authorization: Bearer <sync-api-key>" \
  -H "Content-Type: application/json" \
  -d '{
    "operation": "agent.run",
    "message": "Sync all unfulfilled orders to our warehouse system"
  }'
```

---

## Webhook Setup

Register your webhook receiver in Shopify:

```bash
# Via MCP tool
curl -X POST https://your-store.com/api/mcp \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "shopify_create_webhook",
      "arguments": {
        "topic": "orders/create",
        "address": "https://your-store.com/api/mcp/webhook"
      }
    }
  }'
```

The webhook receiver at `/api/mcp/webhook`:
- Verifies Shopify HMAC signature
- Routes events through the live agent
- Responds within 5 seconds (async processing)
- Stores last event in session context

---

## Session Management

Sessions are maintained in-memory with a 30-minute TTL.

- Pass `Mcp-Session-Id` header to maintain state across requests
- Session context persists: customer ID, cart, preferences, etc.
- Use `agent_get_context` / `agent_set_context` tools to read/write context
- Sessions auto-expire after 30 minutes of inactivity

---

## Authentication

| Header | Used for |
|---|---|
| `Authorization: Bearer <key>` | Main MCP endpoint, sync endpoint |
| `X-Widget-Id: <key>` | Widget endpoint |
| `Mcp-Session-Id: <uuid>` | Session continuity |

Set `MCP_API_KEY` env var to enable auth. Leave empty for open access (dev only).

---

## Batch Requests

Send multiple JSON-RPC calls in a single HTTP request:

```json
[
  { "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "shopify_list_products", "arguments": {} } },
  { "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": "shopify_list_orders",   "arguments": {} } },
  { "jsonrpc": "2.0", "id": 3, "method": "agent/chat",  "params": { "message": "Summarize store status" } }
]
```

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                   Bridgit MCP Server                     │
│                                                          │
│  POST /api/mcp          ← Backend servers, MCP clients  │
│  POST /api/mcp/widget   ← Embedded storefront widgets   │
│  POST /api/mcp/webhook  ← Shopify event webhooks        │
│  POST /api/mcp/sync     ← Data sync operations          │
│                                                          │
│  ┌──────────────┐   ┌──────────────┐   ┌─────────────┐ │
│  │ JSON-RPC 2.0 │   │  Session Mgr │   │  Tool Reg.  │ │
│  │  Dispatcher  │──▶│  (in-memory) │   │  (30+ tools)│ │
│  └──────────────┘   └──────────────┘   └─────────────┘ │
│          │                                      │        │
│          ▼                                      ▼        │
│  ┌──────────────┐                    ┌──────────────────┐│
│  │  Live Agent  │                    │  Shopify APIs    ││
│  │  (OpenAI or  │──── tool calls ───▶│  Admin REST      ││
│  │  rule-based) │                    │  Storefront GQL  ││
│  └──────────────┘                    └──────────────────┘│
└─────────────────────────────────────────────────────────┘
```
