// ─────────────────────────────────────────────────────────────────────────────
// Agent Context Tools — read/write session context from widgets & backends
// ─────────────────────────────────────────────────────────────────────────────

import { toolRegistry } from '../registry';
import { sessionManager } from '../../session';
import { jsonResult, textResult } from '../shopify/client';

// ── Get Session Context ───────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'agent_get_context',
    description: 'Get the current session context (customer, cart, preferences, etc.)',
    inputSchema: {
      type: 'object',
      properties: {
        key: { type: 'string', description: 'Specific context key to retrieve (omit for all)' },
      },
    },
  },
  async execute(args, session) {
    if (!session) {
      return { content: [{ type: 'text' as const, text: 'No active session' }], isError: true };
    }
    if (args.key) {
      return jsonResult({ [String(args.key)]: session.context[String(args.key)] ?? null });
    }
    return jsonResult(session.context);
  },
});

// ── Set Session Context ───────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'agent_set_context',
    description: 'Set a value in the session context (persist data across tool calls)',
    inputSchema: {
      type: 'object',
      properties: {
        key:   { type: 'string', description: 'Context key (required)' },
        value: { type: 'string', description: 'Value to store (JSON string for objects)' },
      },
      required: ['key', 'value'],
    },
  },
  async execute(args, session) {
    if (!session) {
      return { content: [{ type: 'text' as const, text: 'No active session' }], isError: true };
    }

    let value: unknown = args.value;
    try {
      value = JSON.parse(String(args.value));
    } catch {
      // keep as string
    }

    sessionManager.setContext(session.id, String(args.key), value);
    return { content: [{ type: 'text' as const, text: `Context key "${args.key}" updated` }] };
  },
});

// ── Clear Session Context ─────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'agent_clear_context',
    description: 'Clear all or a specific key from the session context',
    inputSchema: {
      type: 'object',
      properties: {
        key: { type: 'string', description: 'Specific key to clear (omit to clear all)' },
      },
    },
  },
  async execute(args, session) {
    if (!session) {
      return { content: [{ type: 'text' as const, text: 'No active session' }], isError: true };
    }

    if (args.key) {
      delete session.context[String(args.key)];
      return { content: [{ type: 'text' as const, text: `Context key "${args.key}" cleared` }] };
    }

    session.context = {};
    return { content: [{ type: 'text' as const, text: 'Session context cleared' }] };
  },
});

// ── List Active Sessions ──────────────────────────────────────────────────────

toolRegistry.register({
  definition: {
    name: 'agent_list_sessions',
    description: 'List all active MCP sessions (admin use)',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  async execute() {
    const sessions = sessionManager.list().map((s) => ({
      id: s.id,
      initialized: s.initialized,
      createdAt: new Date(s.createdAt).toISOString(),
      lastActiveAt: new Date(s.lastActiveAt).toISOString(),
      clientInfo: s.clientInfo,
      contextKeys: Object.keys(s.context),
    }));
    return jsonResult(sessions);
  },
});
