// MCP JSON-RPC 2.0 Types — Streamable HTTP Transport (no SSE, no stdio)

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: JsonRpcError;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface McpToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface McpToolResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

export interface AgentMessage {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: McpToolCall[];
  toolResults?: McpToolResult[];
  timestamp: number;
}

export interface AgentSession {
  sessionId: string;
  messages: AgentMessage[];
  context: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

export interface ShopifyProduct {
  id: string;
  title: string;
  handle: string;
  status: string;
  variants: ShopifyVariant[];
  price?: string;
  inventory?: number;
}

export interface ShopifyVariant {
  id: string;
  title: string;
  price: string;
  inventory_quantity: number;
  sku: string;
}

export interface ShopifyOrder {
  id: string;
  order_number: number;
  email: string;
  financial_status: string;
  fulfillment_status: string | null;
  total_price: string;
  line_items: ShopifyLineItem[];
  created_at: string;
}

export interface ShopifyLineItem {
  id: string;
  title: string;
  quantity: number;
  price: string;
  variant_id: string;
}

export interface ShopifyCustomer {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  orders_count: number;
  total_spent: string;
  tags: string;
}

// JSON-RPC error codes
export const RPC_ERRORS = {
  PARSE_ERROR: { code: -32700, message: 'Parse error' },
  INVALID_REQUEST: { code: -32600, message: 'Invalid Request' },
  METHOD_NOT_FOUND: { code: -32601, message: 'Method not found' },
  INVALID_PARAMS: { code: -32602, message: 'Invalid params' },
  INTERNAL_ERROR: { code: -32603, message: 'Internal error' },
  TOOL_NOT_FOUND: { code: -32001, message: 'Tool not found' },
  SESSION_NOT_FOUND: { code: -32002, message: 'Session not found' },
  SHOPIFY_ERROR: { code: -32003, message: 'Shopify API error' },
} as const;
