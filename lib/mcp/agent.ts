// ─────────────────────────────────────────────────────────────────────────────
// Shopify Live Agent
// Orchestrates tool calls, maintains conversation state, routes traffic
// between the store, widgets, and backend servers
// ─────────────────────────────────────────────────────────────────────────────

import { toolRegistry } from './tools/registry';
import { ToolCallResult } from './types';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY ?? '';
const OPENAI_MODEL   = process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY ?? '';

// ── System prompt ─────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a live Shopify store agent. You have full access to the store's Admin API and Storefront API through a set of tools.

Your responsibilities:
1. **Traffic Director** — Route data between the Shopify store, embedded widgets, and backend servers
2. **Store Operations** — Manage products, orders, customers, inventory, and fulfillments
3. **Customer Service** — Help customers find products, track orders, process returns
4. **Data Sync** — Move data between Shopify and external backend systems
5. **Cart Management** — Create and manage carts/draft orders for widget sessions

When a user or system asks you to perform a store operation, use the appropriate tool.
Always confirm actions before making destructive changes (cancellations, deletions).
For data queries, return structured, actionable information.
When moving data between systems, confirm what was sent and received.

Available tool categories:
- shopify_list_products, shopify_get_product, shopify_create_product, shopify_update_product, shopify_search_products
- shopify_list_orders, shopify_get_order, shopify_update_order, shopify_cancel_order, shopify_fulfill_order, shopify_create_refund
- shopify_search_customers, shopify_get_customer, shopify_create_customer, shopify_update_customer, shopify_get_customer_orders
- shopify_get_inventory_levels, shopify_adjust_inventory, shopify_set_inventory, shopify_list_locations, shopify_get_inventory_item
- shopify_create_draft_order, shopify_get_draft_order, shopify_update_draft_order, shopify_complete_draft_order, shopify_storefront_create_cart
- shopify_list_webhooks, shopify_create_webhook, shopify_delete_webhook, shopify_get_webhook
- shopify_list_collections, shopify_storefront_search, shopify_list_price_rules, shopify_get_metafields
- agent_get_context, agent_set_context, agent_clear_context, agent_list_sessions

Be concise, accurate, and always use tools when store data is needed.`;

// ── Types ─────────────────────────────────────────────────────────────────────

interface ChatInput {
  sessionId: string;
  message?: string;
  messages?: Array<{ role: string; content: string }>;
  sessionContext?: Record<string, unknown>;
}

interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

interface ChatOutput {
  text: string;
  toolCalls?: ToolCall[];
  toolResults?: Array<{ toolCallId: string; name: string; result: ToolCallResult }>;
  updatedContext?: Record<string, unknown>;
}

// ── OpenAI tool schema builder ────────────────────────────────────────────────

function buildOpenAiTools() {
  return toolRegistry.list().map((tool) => ({
    type: 'function' as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  }));
}

// ── OpenAI agent loop ─────────────────────────────────────────────────────────

async function runOpenAiAgent(
  messages: Array<{ role: string; content: string }>,
  sessionContext: Record<string, unknown>,
): Promise<ChatOutput> {
  const tools = buildOpenAiTools();
  const allMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: SYSTEM_PROMPT + (
      Object.keys(sessionContext).length
        ? `\n\nCurrent session context: ${JSON.stringify(sessionContext)}`
        : ''
    )},
    ...messages,
  ];

  const toolCalls: ToolCall[] = [];
  const toolResults: Array<{ toolCallId: string; name: string; result: ToolCallResult }> = [];
  const updatedContext: Record<string, unknown> = {};

  // Agentic loop — max 5 iterations to prevent runaway
  for (let iteration = 0; iteration < 5; iteration++) {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        messages: allMessages,
        tools,
        tool_choice: 'auto',
        max_tokens: 2048,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI API error ${res.status}: ${errText}`);
    }

    const data = await res.json() as {
      choices: Array<{
        message: {
          role: string;
          content: string | null;
          tool_calls?: Array<{
            id: string;
            function: { name: string; arguments: string };
          }>;
        };
        finish_reason: string;
      }>;
    };

    const choice = data.choices[0];
    const msg = choice.message;

    // Add assistant message to history
    allMessages.push({ role: 'assistant', content: msg.content, tool_calls: msg.tool_calls });

    // If no tool calls, we're done
    if (!msg.tool_calls?.length || choice.finish_reason === 'stop') {
      return {
        text: msg.content ?? '',
        toolCalls,
        toolResults,
        updatedContext,
      };
    }

    // Execute tool calls
    for (const tc of msg.tool_calls) {
      let args: Record<string, unknown> = {};
      try { args = JSON.parse(tc.function.arguments); } catch { /* use empty */ }

      const call: ToolCall = { id: tc.id, name: tc.function.name, arguments: args };
      toolCalls.push(call);

      let result: ToolCallResult;
      const registeredTool = toolRegistry.get(tc.function.name);
      if (registeredTool) {
        try {
          result = await registeredTool.execute(args);
          // Capture context updates from agent_set_context
          if (tc.function.name === 'agent_set_context' && args.key) {
            try {
              updatedContext[String(args.key)] = JSON.parse(String(args.value));
            } catch {
              updatedContext[String(args.key)] = args.value;
            }
          }
        } catch (e: unknown) {
          result = {
            content: [{ type: 'text', text: `Tool error: ${e instanceof Error ? e.message : String(e)}` }],
            isError: true,
          };
        }
      } else {
        result = {
          content: [{ type: 'text', text: `Unknown tool: ${tc.function.name}` }],
          isError: true,
        };
      }

      toolResults.push({ toolCallId: tc.id, name: tc.function.name, result });

      // Add tool result to message history
      allMessages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: result.content.map((c) => c.text ?? '').join('\n'),
      });
    }
  }

  return {
    text: 'Agent reached maximum iterations. Please refine your request.',
    toolCalls,
    toolResults,
    updatedContext,
  };
}

// ── Fallback: rule-based agent (no LLM key) ───────────────────────────────────

async function runRuleBasedAgent(
  messages: Array<{ role: string; content: string }>,
  sessionContext: Record<string, unknown>,
): Promise<ChatOutput> {
  const lastMessage = messages[messages.length - 1]?.content?.toLowerCase() ?? '';

  // Simple intent routing
  let toolName: string | null = null;
  let toolArgs: Record<string, unknown> = {};

  if (lastMessage.includes('list product') || lastMessage.includes('show product')) {
    toolName = 'shopify_list_products';
    toolArgs = { limit: 10, status: 'active' };
  } else if (lastMessage.includes('list order') || lastMessage.includes('show order')) {
    toolName = 'shopify_list_orders';
    toolArgs = { limit: 10, status: 'any' };
  } else if (lastMessage.includes('list customer') || lastMessage.includes('show customer')) {
    toolName = 'shopify_search_customers';
    toolArgs = { query: '*', limit: 10 };
  } else if (lastMessage.includes('inventory')) {
    toolName = 'shopify_get_inventory_levels';
    toolArgs = { limit: 20 };
  } else if (lastMessage.includes('location')) {
    toolName = 'shopify_list_locations';
    toolArgs = {};
  } else if (lastMessage.includes('webhook')) {
    toolName = 'shopify_list_webhooks';
    toolArgs = {};
  } else if (lastMessage.includes('collection')) {
    toolName = 'shopify_list_collections';
    toolArgs = { limit: 20 };
  } else if (lastMessage.includes('context') || lastMessage.includes('session')) {
    toolName = 'agent_get_context';
    toolArgs = {};
  }

  if (toolName) {
    const tool = toolRegistry.get(toolName);
    if (tool) {
      try {
        const result = await tool.execute(toolArgs);
        const text = result.content.map((c) => c.text ?? '').join('\n');
        return {
          text: `Here is the data from ${toolName}:\n\n${text}`,
          toolCalls: [{ id: 'rule-1', name: toolName, arguments: toolArgs }],
          toolResults: [{ toolCallId: 'rule-1', name: toolName, result }],
        };
      } catch (e: unknown) {
        return { text: `Error executing ${toolName}: ${e instanceof Error ? e.message : String(e)}` };
      }
    }
  }

  return {
    text: `I'm your Shopify store agent. I can help you manage products, orders, customers, inventory, and more. 
    
Available operations:
- List/search/create/update products
- View/update/cancel/fulfill orders  
- Search/create/update customers
- Check/adjust inventory levels
- Manage webhooks
- Create carts and draft orders for widgets
- Move data between Shopify and your backend

What would you like to do?`,
  };
}

// ── Main agent interface ──────────────────────────────────────────────────────

class ShopifyAgent {
  async chat(input: ChatInput): Promise<ChatOutput> {
    // Build message history
    const messages: Array<{ role: string; content: string }> = [];

    if (input.messages?.length) {
      messages.push(...input.messages);
    } else if (input.message) {
      messages.push({ role: 'user', content: input.message });
    }

    const context = input.sessionContext ?? {};

    // Use OpenAI if key is available, otherwise rule-based fallback
    if (OPENAI_API_KEY) {
      return runOpenAiAgent(messages, context);
    }

    return runRuleBasedAgent(messages, context);
  }
}

export const shopifyAgent = new ShopifyAgent();
