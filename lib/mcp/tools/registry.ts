// ─────────────────────────────────────────────────────────────────────────────
// Tool Registry — central store for all MCP tools
// ─────────────────────────────────────────────────────────────────────────────

import { ToolDefinition, ToolCallResult, McpSession } from '../types';

export interface RegisteredTool {
  definition: ToolDefinition;
  execute: (
    args: Record<string, unknown>,
    session?: McpSession,
  ) => Promise<ToolCallResult>;
}

class ToolRegistry {
  private tools = new Map<string, RegisteredTool>();
  private initialized = false;

  register(tool: RegisteredTool): void {
    this.tools.set(tool.definition.name, tool);
  }

  get(name: string): RegisteredTool | undefined {
    return this.tools.get(name);
  }

  list(): ToolDefinition[] {
    return Array.from(this.tools.values()).map((t) => t.definition);
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  // Called once to load all tool modules (avoids circular init at module load)
  async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    await import('./shopify/products');
    await import('./shopify/orders');
    await import('./shopify/customers');
    await import('./shopify/inventory');
    await import('./shopify/cart');
    await import('./shopify/webhooks');
    await import('./shopify/storefront');
    await import('./agent/context');
  }
}

export const toolRegistry = new ToolRegistry();
