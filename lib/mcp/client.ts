// ─────────────────────────────────────────────────────────────────────────────
// MCP Client SDK — for use in embedded widgets and backend servers
// Works in browser and Node.js environments
// ─────────────────────────────────────────────────────────────────────────────

export interface McpClientOptions {
  /** Base URL of the MCP server (e.g. https://your-store.com) */
  baseUrl: string;
  /** Optional bearer token for authentication */
  apiKey?: string;
  /** Optional widget API key (sent as X-Widget-Id header) */
  widgetId?: string;
  /** Use widget endpoint instead of main MCP endpoint */
  useWidgetEndpoint?: boolean;
  /** Session ID — auto-generated if not provided */
  sessionId?: string;
}

export interface RpcResponse<T = unknown> {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: T;
  error?: { code: number; message: string; data?: unknown };
}

let _idCounter = 1;
function nextId(): number { return _idCounter++; }

export class McpClient {
  private baseUrl: string;
  private endpoint: string;
  private headers: Record<string, string>;
  public sessionId: string;

  constructor(options: McpClientOptions) {
    this.baseUrl   = options.baseUrl.replace(/\/$/, '');
    this.endpoint  = options.useWidgetEndpoint ? '/api/mcp/widget' : '/api/mcp';
    this.sessionId = options.sessionId ?? this.generateId();

    this.headers = {
      'Content-Type': 'application/json',
      'Mcp-Session-Id': this.sessionId,
      'X-Session-Id':   this.sessionId,
    };

    if (options.apiKey)   this.headers['Authorization'] = `Bearer ${options.apiKey}`;
    if (options.widgetId) this.headers['X-Widget-Id']   = options.widgetId;
  }

  private generateId(): string {
    return typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  }

  private get url(): string {
    return `${this.baseUrl}${this.endpoint}`;
  }

  // ── Core JSON-RPC call ──────────────────────────────────────────────────────

  async call<T = unknown>(method: string, params?: unknown): Promise<T> {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: nextId(),
        method,
        params,
      }),
    });

    // Update session ID from response header
    const newSessionId = res.headers.get('mcp-session-id') ?? res.headers.get('x-session-id');
    if (newSessionId) {
      this.sessionId = newSessionId;
      this.headers['Mcp-Session-Id'] = newSessionId;
      this.headers['X-Session-Id']   = newSessionId;
    }

    const data = await res.json() as RpcResponse<T>;

    if (data.error) {
      throw new McpError(data.error.code, data.error.message, data.error.data);
    }

    return data.result as T;
  }

  // ── Batch call ──────────────────────────────────────────────────────────────

  async batch<T = unknown>(
    calls: Array<{ method: string; params?: unknown }>,
  ): Promise<Array<RpcResponse<T>>> {
    const requests = calls.map((c) => ({
      jsonrpc: '2.0' as const,
      id: nextId(),
      method: c.method,
      params: c.params,
    }));

    const res = await fetch(this.url, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(requests),
    });

    return res.json() as Promise<Array<RpcResponse<T>>>;
  }

  // ── MCP lifecycle ───────────────────────────────────────────────────────────

  async initialize(clientName = 'mcp-client', clientVersion = '1.0.0') {
    return this.call('initialize', {
      protocolVersion: '2024-11-05',
      clientInfo: { name: clientName, version: clientVersion },
    });
  }

  async ping() {
    return this.call<{ pong: boolean; ts: number }>('ping');
  }

  async sessionInfo() {
    return this.call('session/info');
  }

  // ── Tools ───────────────────────────────────────────────────────────────────

  async listTools() {
    return this.call<{ tools: unknown[] }>('tools/list');
  }

  async callTool<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    return this.call<T>('tools/call', { name, arguments: args });
  }

  // ── Agent ───────────────────────────────────────────────────────────────────

  async chat(message: string, context?: Record<string, unknown>) {
    return this.call<{
      response: string;
      toolCalls: unknown[];
      toolResults: unknown[];
      sessionId: string;
      context: Record<string, unknown>;
    }>('agent/chat', { message, context });
  }

  async chatWithHistory(
    messages: Array<{ role: string; content: string }>,
    context?: Record<string, unknown>,
  ) {
    return this.call('agent/chat', { messages, context });
  }

  // ── Shopify shortcuts ───────────────────────────────────────────────────────

  async listProducts(args: Record<string, unknown> = {}) {
    return this.callTool('shopify_list_products', args);
  }

  async getProduct(productId: string) {
    return this.callTool('shopify_get_product', { product_id: productId });
  }

  async searchProducts(query: string, limit = 10) {
    return this.callTool('shopify_search_products', { query, limit });
  }

  async listOrders(args: Record<string, unknown> = {}) {
    return this.callTool('shopify_list_orders', args);
  }

  async getOrder(orderId: string) {
    return this.callTool('shopify_get_order', { order_id: orderId });
  }

  async searchCustomers(query: string, limit = 10) {
    return this.callTool('shopify_search_customers', { query, limit });
  }

  async storefrontSearch(query: string, first = 10) {
    return this.callTool('shopify_storefront_search', { query, first });
  }

  async createCart(lines: Array<{ merchandiseId: string; quantity: number }>, email?: string) {
    return this.callTool('shopify_storefront_create_cart', {
      lines: JSON.stringify(lines),
      buyer_identity_email: email,
    });
  }

  async createDraftOrder(
    lineItems: Array<{ variant_id: number; quantity: number }>,
    opts: { customer_id?: string; email?: string; note?: string } = {},
  ) {
    return this.callTool('shopify_create_draft_order', {
      line_items: JSON.stringify(lineItems),
      ...opts,
    });
  }

  // ── Context ─────────────────────────────────────────────────────────────────

  async getContext(key?: string) {
    return this.callTool('agent_get_context', key ? { key } : {});
  }

  async setContext(key: string, value: unknown) {
    return this.callTool('agent_set_context', {
      key,
      value: typeof value === 'string' ? value : JSON.stringify(value),
    });
  }
}

// ── Widget client (simplified action format) ──────────────────────────────────

export class WidgetClient {
  private baseUrl: string;
  private headers: Record<string, string>;
  public sessionId: string;

  constructor(options: McpClientOptions) {
    this.baseUrl   = options.baseUrl.replace(/\/$/, '');
    this.sessionId = options.sessionId ?? this.generateId();

    this.headers = {
      'Content-Type': 'application/json',
      'X-Session-Id':   this.sessionId,
      'Mcp-Session-Id': this.sessionId,
    };

    if (options.apiKey)   this.headers['Authorization'] = `Bearer ${options.apiKey}`;
    if (options.widgetId) this.headers['X-Widget-Id']   = options.widgetId;
  }

  private generateId(): string {
    return typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  }

  private get url(): string {
    return `${this.baseUrl}/api/mcp/widget`;
  }

  async action<T = unknown>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({ action, ...params }),
    });

    const newSessionId = res.headers.get('mcp-session-id') ?? res.headers.get('x-session-id');
    if (newSessionId) {
      this.sessionId = newSessionId;
      this.headers['X-Session-Id']   = newSessionId;
      this.headers['Mcp-Session-Id'] = newSessionId;
    }

    const data = await res.json() as RpcResponse<T>;
    if (data.error) throw new McpError(data.error.code, data.error.message, data.error.data);
    return data.result as T;
  }

  async init() {
    const res = await fetch(this.url, { method: 'GET', headers: this.headers });
    const data = await res.json() as { sessionId: string; context: Record<string, unknown> };
    this.sessionId = data.sessionId;
    this.headers['X-Session-Id']   = data.sessionId;
    this.headers['Mcp-Session-Id'] = data.sessionId;
    return data;
  }

  async search(query: string, limit = 10) {
    return this.action('search', { query, limit });
  }

  async chat(message: string, context?: Record<string, unknown>) {
    return this.action('chat', { message, context });
  }

  async createCart(lines: Array<{ merchandiseId: string; quantity: number }>, email?: string) {
    return this.action('cart.create', { lines, email });
  }

  async getProduct(productId: string) {
    return this.action('product.get', { product_id: productId });
  }

  async listProducts(limit = 20) {
    return this.action('products.list', { limit });
  }

  async getOrder(orderId: string) {
    return this.action('order.get', { order_id: orderId });
  }

  async getContext(key?: string) {
    return this.action('context.get', key ? { key } : {});
  }

  async setContext(key: string, value: unknown) {
    return this.action('context.set', { key, value });
  }

  async ping() {
    return this.action('ping');
  }
}

// ── Error class ───────────────────────────────────────────────────────────────

export class McpError extends Error {
  constructor(
    public readonly code: number,
    message: string,
    public readonly data?: unknown,
  ) {
    super(message);
    this.name = 'McpError';
  }
}
