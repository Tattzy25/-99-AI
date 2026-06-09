// Upstash Redis session & state store for MCP agent
import { Redis } from '@upstash/redis';
import type { AgentSession, AgentMessage } from './types';

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL || 'https://flowing-hippo-71106.upstash.io',
  token: process.env.UPSTASH_REDIS_REST_TOKEN || 'gQAAAAAAARXCAAIgcDI3MDZiZjkzMWU3Y2E0NWQ2YjVjY2ZlMzE1ZGIwYTZlZA',
});

const SESSION_TTL = 60 * 60 * 24; // 24 hours
const SESSION_PREFIX = 'mcp:session:';
const RATE_PREFIX = 'mcp:rate:';

export async function createSession(sessionId: string): Promise<AgentSession> {
  const session: AgentSession = {
    sessionId,
    messages: [],
    context: {},
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  await redis.set(`${SESSION_PREFIX}${sessionId}`, JSON.stringify(session), { ex: SESSION_TTL });
  return session;
}

export async function getSession(sessionId: string): Promise<AgentSession | null> {
  const raw = await redis.get<string>(`${SESSION_PREFIX}${sessionId}`);
  if (!raw) return null;
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw as AgentSession;
  } catch {
    return null;
  }
}

export async function updateSession(sessionId: string, updates: Partial<AgentSession>): Promise<void> {
  const session = await getSession(sessionId);
  if (!session) return;
  const updated = { ...session, ...updates, updatedAt: Date.now() };
  await redis.set(`${SESSION_PREFIX}${sessionId}`, JSON.stringify(updated), { ex: SESSION_TTL });
}

export async function appendMessage(sessionId: string, message: AgentMessage): Promise<void> {
  const session = await getSession(sessionId);
  if (!session) return;
  session.messages.push(message);
  // Keep last 100 messages to avoid bloat
  if (session.messages.length > 100) {
    session.messages = session.messages.slice(-100);
  }
  await updateSession(sessionId, { messages: session.messages });
}

export async function deleteSession(sessionId: string): Promise<void> {
  await redis.del(`${SESSION_PREFIX}${sessionId}`);
}

export async function checkRateLimit(
  clientId: string,
  limit = 60,
  windowSeconds = 60
): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
  const key = `${RATE_PREFIX}${clientId}`;
  const now = Math.floor(Date.now() / 1000);
  const windowStart = now - windowSeconds;

  // Sliding window rate limit using sorted set
  const pipe = redis.pipeline();
  pipe.zremrangebyscore(key, 0, windowStart);
  pipe.zadd(key, { score: now, member: `${now}-${Math.random()}` });
  pipe.zcard(key);
  pipe.expire(key, windowSeconds + 1);
  const results = await pipe.exec();

  const count = (results[2] as number) || 0;
  const allowed = count <= limit;
  const remaining = Math.max(0, limit - count);
  const resetAt = (now + windowSeconds) * 1000;

  return { allowed, remaining, resetAt };
}

export async function cacheShopifyData(
  key: string,
  data: unknown,
  ttlSeconds = 300
): Promise<void> {
  await redis.set(`mcp:shopify:${key}`, JSON.stringify(data), { ex: ttlSeconds });
}

export async function getCachedShopifyData<T>(key: string): Promise<T | null> {
  const raw = await redis.get<string>(`mcp:shopify:${key}`);
  if (!raw) return null;
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw as T;
  } catch {
    return null;
  }
}

export async function publishEvent(channel: string, event: unknown): Promise<void> {
  await redis.set(
    `mcp:events:${channel}:${Date.now()}`,
    JSON.stringify(event),
    { ex: 3600 }
  );
}

export { redis };
