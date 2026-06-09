// ─────────────────────────────────────────────────────────────────────────────
// MCP Session Manager — in-memory with TTL cleanup
// ─────────────────────────────────────────────────────────────────────────────

import { McpSession, McpClientInfo } from './types';

const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes

class SessionManager {
  private sessions = new Map<string, McpSession>();
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;

  constructor() {
    // Cleanup expired sessions every 5 minutes
    if (typeof setInterval !== 'undefined') {
      this.cleanupInterval = setInterval(() => this.cleanup(), 5 * 60 * 1000);
    }
  }

  create(id: string, clientInfo?: McpClientInfo): McpSession {
    const session: McpSession = {
      id,
      clientInfo,
      initialized: false,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
      context: {},
    };
    this.sessions.set(id, session);
    return session;
  }

  get(id: string): McpSession | undefined {
    const session = this.sessions.get(id);
    if (!session) return undefined;

    // Check TTL
    if (Date.now() - session.lastActiveAt > SESSION_TTL_MS) {
      this.sessions.delete(id);
      return undefined;
    }

    session.lastActiveAt = Date.now();
    return session;
  }

  getOrCreate(id: string, clientInfo?: McpClientInfo): McpSession {
    return this.get(id) ?? this.create(id, clientInfo);
  }

  update(id: string, patch: Partial<McpSession>): McpSession | undefined {
    const session = this.get(id);
    if (!session) return undefined;
    Object.assign(session, patch, { lastActiveAt: Date.now() });
    return session;
  }

  setContext(id: string, key: string, value: unknown): void {
    const session = this.get(id);
    if (session) {
      session.context[key] = value;
      session.lastActiveAt = Date.now();
    }
  }

  delete(id: string): void {
    this.sessions.delete(id);
  }

  list(): McpSession[] {
    return Array.from(this.sessions.values());
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [id, session] of this.sessions) {
      if (now - session.lastActiveAt > SESSION_TTL_MS) {
        this.sessions.delete(id);
      }
    }
  }

  destroy(): void {
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
  }
}

// Singleton — shared across all requests in the same process
export const sessionManager = new SessionManager();
