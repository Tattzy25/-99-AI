/**
 * Shopify MCP Widget SDK
 * Embeddable client for storefront widgets and backend servers
 * Transport: Streamable HTTP JSON-RPC 2.0 (no SSE, no stdio)
 *
 * Usage:
 *   <script src="/mcp/widget-sdk.js"></script>
 *   <script>
 *     const mcp = new ShopifyMCP({ endpoint: '/api/mcp', apiKey: 'your-key' });
 *     const result = await mcp.chat('What products are low on inventory?');
 *   </script>
 */

(function (global) {
  'use strict';

  let _idCounter = 1;

  function nextId() {
    return _idCounter++;
  }

  class ShopifyMCPClient {
    /**
     * @param {Object} options
     * @param {string} options.endpoint - MCP endpoint URL (default: '/api/mcp')
     * @param {string} [options.apiKey] - Bearer token for auth
     * @param {string} [options.sessionId] - Persistent session ID
     * @param {number} [options.timeout] - Request timeout ms (default: 30000)
     * @param {Function} [options.onError] - Global error handler
     */
    constructor(options = {}) {
      this.endpoint = options.endpoint || '/api/mcp';
      this.apiKey = options.apiKey || null;
      this.sessionId = options.sessionId || null;
      this.timeout = options.timeout || 30000;
      this.onError = options.onError || null;
      this._pendingRequests = new Map();
    }

    // ── Core RPC transport ──────────────────────────────────────────────────

    async _rpc(method, params = {}) {
      const id = nextId();
      const body = JSON.stringify({
        jsonrpc: '2.0',
        id,
        method,
        params,
      });

      const headers = {
        'Content-Type': 'application/json',
        'X-MCP-Version': '2024-11-05',
      };

      if (this.apiKey) {
        headers['Authorization'] = `Bearer ${this.apiKey}`;
      }

      if (this.sessionId) {
        headers['X-Session-Id'] = this.sessionId;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeout);

      try {
        const res = await fetch(this.endpoint, {
          method: 'POST',
          headers,
          body,
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}: ${res.statusText}`);
        }

        const data = await res.json();

        if (data.error) {
          const err = new Error(data.error.message);
          err.code = data.error.code;
          err.data = data.error.data;
          throw err;
        }

        return data.result;
      } catch (err) {
        clearTimeout(timeoutId);
        if (this.onError) this.onError(err, method, params);
        throw err;
      }
    }

    // ── Batch RPC ───────────────────────────────────────────────────────────

    async _batchRpc(requests) {
      const headers = {
        'Content-Type': 'application/json',
        'X-MCP-Version': '2024-11-05',
      };

      if (this.apiKey) {
        headers['Authorization'] = `Bearer ${this.apiKey}`;
      }

      const body = JSON.stringify(
        requests.map(({ method, params }) => ({
          jsonrpc: '2.0',
          id: nextId(),
          method,
          params: params || {},
        }))
      );

      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers,
        body,
      });

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }

    // ── Protocol ────────────────────────────────────────────────────────────

    async initialize() {
      return this._rpc('initialize');
    }

    async ping() {
      return this._rpc('ping');
    }

    // ── Tools ───────────────────────────────────────────────────────────────

    async listTools() {
      return this._rpc('tools/list');
    }

    async callTool(name, args = {}) {
      return this._rpc('tools/call', { name, arguments: args });
    }

    // ── Agent ───────────────────────────────────────────────────────────────

    /**
     * Send a natural language message to the Shopify agent
     * @param {string} message
     * @param {Object} [context] - Optional context to inject
     * @returns {Promise<{response: string, toolCallsMade: Array, sessionId: string}>}
     */
    async chat(message, context = {}) {
      const params = { message, context };
      if (this.sessionId) params.session_id = this.sessionId;

      const result = await this._rpc('agent/chat', params);

      // Auto-persist session
      if (result.sessionId && !this.sessionId) {
        this.sessionId = result.sessionId;
      }

      return result;
    }

    /**
     * Execute a tool directly via agent namespace
     * @param {string} tool - Tool name
     * @param {Object} args - Tool arguments
     */
    async execute(tool, args = {}) {
      return this._rpc('agent/execute', { tool, arguments: args });
    }

    // ── Sessions ────────────────────────────────────────────────────────────

    async createSession(sessionId) {
      const result = await this._rpc('session/create', sessionId ? { session_id: sessionId } : {});
      this.sessionId = result.sessionId;
      return result;
    }

    async getSession() {
      if (!this.sessionId) throw new Error('No active session');
      return this._rpc('session/get', { session_id: this.sessionId });
    }

    async deleteSession() {
      if (!this.sessionId) throw new Error('No active session');
      const result = await this._rpc('session/delete', { session_id: this.sessionId });
      this.sessionId = null;
      return result;
    }

    // ── Shopify Quick Access ─────────────────────────────────────────────────

    async getProducts(limit = 50) {
      return this._rpc('shopify/products', { limit });
    }

    async getOrders(status = 'any', limit = 50) {
      return this._rpc('shopify/orders', { status, limit });
    }

    async getCustomers(limit = 50) {
      return this._rpc('shopify/customers', { limit });
    }

    async getAnalytics() {
      return this._rpc('shopify/analytics');
    }

    async search(query, type = 'products') {
      return this._rpc('shopify/search', { query, type });
    }

    // ── Batch convenience ────────────────────────────────────────────────────

    async batch(requests) {
      return this._batchRpc(requests);
    }

    // ── Health ───────────────────────────────────────────────────────────────

    async health() {
      const res = await fetch(this.endpoint, { method: 'GET' });
      return res.json();
    }
  }

  // ── Widget UI Component ──────────────────────────────────────────────────────

  class ShopifyMCPWidget {
    /**
     * @param {Object} options
     * @param {string} options.endpoint
     * @param {string} [options.apiKey]
     * @param {string} [options.containerId] - DOM element ID to mount into
     * @param {string} [options.title] - Widget title
     * @param {string} [options.placeholder] - Input placeholder
     * @param {string} [options.theme] - 'light' | 'dark'
     */
    constructor(options = {}) {
      this.client = new ShopifyMCPClient({
        endpoint: options.endpoint || '/api/mcp',
        apiKey: options.apiKey,
      });
      this.containerId = options.containerId || 'shopify-mcp-widget';
      this.title = options.title || '🛍️ Store Assistant';
      this.placeholder = options.placeholder || 'Ask about orders, products, customers...';
      this.theme = options.theme || 'light';
      this._messages = [];
      this._mounted = false;
    }

    mount() {
      const container = document.getElementById(this.containerId);
      if (!container) {
        console.warn(`[ShopifyMCP] Container #${this.containerId} not found`);
        return;
      }

      const isDark = this.theme === 'dark';
      const bg = isDark ? '#1a1a2e' : '#ffffff';
      const fg = isDark ? '#e0e0e0' : '#1a1a1a';
      const inputBg = isDark ? '#16213e' : '#f5f5f5';
      const borderColor = isDark ? '#0f3460' : '#e0e0e0';
      const accentColor = '#96bf48'; // Shopify green

      container.innerHTML = `
        <div id="mcp-widget" style="
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          background: ${bg};
          color: ${fg};
          border: 1px solid ${borderColor};
          border-radius: 12px;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          height: 480px;
          max-width: 420px;
          box-shadow: 0 4px 24px rgba(0,0,0,0.12);
        ">
          <div style="
            background: ${accentColor};
            color: white;
            padding: 14px 16px;
            font-weight: 600;
            font-size: 15px;
            display: flex;
            align-items: center;
            gap: 8px;
          ">
            ${this.title}
            <span id="mcp-status" style="
              margin-left: auto;
              width: 8px;
              height: 8px;
              border-radius: 50%;
              background: #fff;
              opacity: 0.5;
            "></span>
          </div>
          <div id="mcp-messages" style="
            flex: 1;
            overflow-y: auto;
            padding: 16px;
            display: flex;
            flex-direction: column;
            gap: 10px;
          ">
            <div style="
              background: ${inputBg};
              border-radius: 8px;
              padding: 10px 12px;
              font-size: 13px;
              color: ${isDark ? '#aaa' : '#666'};
            ">
              Hi! I'm your Shopify store assistant. I can help you manage products, orders, customers, inventory, and more.
            </div>
          </div>
          <div style="
            padding: 12px;
            border-top: 1px solid ${borderColor};
            display: flex;
            gap: 8px;
          ">
            <input
              id="mcp-input"
              type="text"
              placeholder="${this.placeholder}"
              style="
                flex: 1;
                background: ${inputBg};
                border: 1px solid ${borderColor};
                border-radius: 8px;
                padding: 10px 12px;
                font-size: 13px;
                color: ${fg};
                outline: none;
              "
            />
            <button
              id="mcp-send"
              style="
                background: ${accentColor};
                color: white;
                border: none;
                border-radius: 8px;
                padding: 10px 16px;
                font-size: 13px;
                font-weight: 600;
                cursor: pointer;
                white-space: nowrap;
              "
            >Send</button>
          </div>
        </div>
      `;

      const input = document.getElementById('mcp-input');
      const sendBtn = document.getElementById('mcp-send');
      const messagesEl = document.getElementById('mcp-messages');
      const statusEl = document.getElementById('mcp-status');

      const setStatus = (online) => {
        if (statusEl) statusEl.style.opacity = online ? '1' : '0.4';
      };

      const addMessage = (text, isUser = false, isError = false) => {
        const msg = document.createElement('div');
        msg.style.cssText = `
          background: ${isUser ? accentColor : (isError ? '#ff4444' : inputBg)};
          color: ${isUser ? 'white' : (isError ? 'white' : fg)};
          border-radius: 8px;
          padding: 10px 12px;
          font-size: 13px;
          line-height: 1.5;
          align-self: ${isUser ? 'flex-end' : 'flex-start'};
          max-width: 85%;
          word-break: break-word;
          white-space: pre-wrap;
        `;
        msg.textContent = text;
        messagesEl.appendChild(msg);
        messagesEl.scrollTop = messagesEl.scrollHeight;
        return msg;
      };

      const sendMessage = async () => {
        const text = input.value.trim();
        if (!text) return;

        input.value = '';
        input.disabled = true;
        sendBtn.disabled = true;
        addMessage(text, true);

        const thinking = addMessage('Thinking...', false);
        setStatus(true);

        try {
          const result = await this.client.chat(text);
          thinking.remove();
          addMessage(result.response || '(no response)');

          if (result.toolCallsMade && result.toolCallsMade.length > 0) {
            const toolNames = result.toolCallsMade.map(t => t.tool).join(', ');
            const meta = document.createElement('div');
            meta.style.cssText = `
              font-size: 11px;
              color: ${isDark ? '#666' : '#aaa'};
              padding: 2px 4px;
            `;
            meta.textContent = `🔧 Used: ${toolNames}`;
            messagesEl.appendChild(meta);
          }
        } catch (err) {
          thinking.remove();
          addMessage(`Error: ${err.message}`, false, true);
        } finally {
          input.disabled = false;
          sendBtn.disabled = false;
          input.focus();
          setStatus(false);
        }
      };

      sendBtn.addEventListener('click', sendMessage);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendMessage();
        }
      });

      this._mounted = true;
    }
  }

  // ── Exports ──────────────────────────────────────────────────────────────────

  global.ShopifyMCP = ShopifyMCPClient;
  global.ShopifyMCPWidget = ShopifyMCPWidget;

  // Auto-init from data attributes
  document.addEventListener('DOMContentLoaded', () => {
    const autoEl = document.querySelector('[data-mcp-widget]');
    if (autoEl) {
      const widget = new ShopifyMCPWidget({
        endpoint: autoEl.dataset.mcpEndpoint || '/api/mcp',
        apiKey: autoEl.dataset.mcpKey,
        containerId: autoEl.id || 'shopify-mcp-widget',
        title: autoEl.dataset.mcpTitle,
        theme: autoEl.dataset.mcpTheme || 'light',
      });
      widget.mount();
    }
  });
})(typeof window !== 'undefined' ? window : global);
