// Live Shopify Agent — orchestrates tool calls and LLM reasoning
import { appendMessage, getSession, createSession } from './redis-store';
import { executeTool, SHOPIFY_TOOLS } from './tools';
import type { AgentMessage, McpToolCall, McpToolResult } from './types';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const MAX_TOOL_ROUNDS = 8;

const SYSTEM_PROMPT = `You are a live Shopify store agent with full access to manage a Shopify store.
You can:
- Browse, search, create, and update products
- View, fulfill, cancel, and refund orders
- Look up and manage customers
- Check inventory levels and update stock
- Create discount codes
- Register and manage webhooks
- Pull store analytics and revenue data

You are embedded in a multi-channel system: you receive requests from embedded widgets on the storefront, 
backend servers, and direct API calls. Always be precise, efficient, and action-oriented.

When asked to perform an action, use the appropriate tool immediately. 
When asked for information, retrieve it from Shopify and present it clearly.
Always confirm what action was taken and its result.

If Shopify credentials are not configured, explain what environment variables are needed:
- SHOPIFY_STORE_DOMAIN (e.g. mystore.myshopify.com)
- SHOPIFY_ADMIN_ACCESS_TOKEN
- SHOPIFY_API_VERSION (optional, defaults to 2024-04)`;

interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
  name?: string;
}

interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

interface OpenAIResponse {
  choices: Array<{
    message: {
      role: string;
      content: string | null;
      tool_calls?: OpenAIToolCall[];
    };
    finish_reason: string;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

function buildOpenAITools() {
  return SHOPIFY_TOOLS.map(tool => ({
    type: 'function' as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  }));
}

async function callOpenAI(messages: OpenAIMessage[]): Promise<OpenAIResponse> {
  if (!OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY not configured');
  }

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      messages,
      tools: buildOpenAITools(),
      tool_choice: 'auto',
      temperature: 0.1,
      max_tokens: 4096,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`OpenAI API ${res.status}: ${body}`);
  }

  return res.json() as Promise<OpenAIResponse>;
}

export interface AgentRunResult {
  sessionId: string;
  response: string;
  toolCallsMade: Array<{ tool: string; result: string; isError: boolean }>;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}

export async function runAgent(
  sessionId: string,
  userMessage: string,
  contextOverride?: Record<string, unknown>
): Promise<AgentRunResult> {
  // Ensure session exists
  let session = await getSession(sessionId);
  if (!session) {
    session = await createSession(sessionId);
  }

  // Record user message
  const userMsg: AgentMessage = {
    role: 'user',
    content: userMessage,
    timestamp: Date.now(),
  };
  await appendMessage(sessionId, userMsg);

  // Build OpenAI message history
  const openAIMessages: OpenAIMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...session.messages.slice(-20).map(m => ({
      role: m.role as 'user' | 'assistant' | 'tool',
      content: m.content,
    })),
    { role: 'user', content: userMessage },
  ];

  const toolCallsMade: AgentRunResult['toolCallsMade'] = [];
  let totalUsage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  let finalResponse = '';

  // Agentic loop — keep calling tools until done
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const aiResponse = await callOpenAI(openAIMessages);
    const choice = aiResponse.choices[0];

    if (aiResponse.usage) {
      totalUsage.prompt_tokens += aiResponse.usage.prompt_tokens;
      totalUsage.completion_tokens += aiResponse.usage.completion_tokens;
      totalUsage.total_tokens += aiResponse.usage.total_tokens;
    }

    // Add assistant message to context
    openAIMessages.push({
      role: 'assistant',
      content: choice.message.content,
      tool_calls: choice.message.tool_calls,
    });

    // If no tool calls, we're done
    if (!choice.message.tool_calls || choice.message.tool_calls.length === 0) {
      finalResponse = choice.message.content || '';
      break;
    }

    // Execute all tool calls in parallel
    const toolResults = await Promise.all(
      choice.message.tool_calls.map(async (tc: OpenAIToolCall) => {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(tc.function.arguments);
        } catch {
          parsedArgs = {};
        }

        const toolCall: McpToolCall = {
          name: tc.function.name,
          arguments: parsedArgs,
        };

        const result: McpToolResult = await executeTool(toolCall);
        const resultText = result.content.map(c => c.text).join('\n');

        toolCallsMade.push({
          tool: tc.function.name,
          result: resultText,
          isError: result.isError || false,
        });

        return {
          tool_call_id: tc.id,
          name: tc.function.name,
          result: resultText,
        };
      })
    );

    // Add tool results to context
    for (const tr of toolResults) {
      openAIMessages.push({
        role: 'tool',
        tool_call_id: tr.tool_call_id,
        name: tr.name,
        content: tr.result,
      });
    }

    // If finish_reason is stop (not tool_calls), break
    if (choice.finish_reason === 'stop') {
      finalResponse = choice.message.content || '';
      break;
    }
  }

  // Record assistant response
  const assistantMsg: AgentMessage = {
    role: 'assistant',
    content: finalResponse,
    timestamp: Date.now(),
  };
  await appendMessage(sessionId, assistantMsg);

  return {
    sessionId,
    response: finalResponse,
    toolCallsMade,
    usage: totalUsage,
  };
}

// Direct tool execution without LLM (for backend-to-backend calls)
export async function executeDirectToolCall(
  toolName: string,
  toolArgs: Record<string, unknown>
): Promise<McpToolResult> {
  return executeTool({ name: toolName, arguments: toolArgs });
}
