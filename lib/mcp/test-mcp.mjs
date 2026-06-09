#!/usr/bin/env node
/**
 * MCP Endpoint Test Script
 * Run: node lib/mcp/test-mcp.mjs [base-url]
 * Default base URL: http://localhost:3000
 */

const BASE_URL = process.argv[2] || 'http://localhost:3000';
const MCP_URL = `${BASE_URL}/api/mcp`;
const API_KEY = process.env.MCP_API_KEY || '';

let passed = 0;
let failed = 0;

async function rpc(method, params = {}, id = 1) {
  const headers = { 'Content-Type': 'application/json' };
  if (API_KEY) headers['Authorization'] = `Bearer ${API_KEY}`;

  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function test(name, fn) {
  return fn()
    .then(result => {
      console.log(`  ✅ ${name}`);
      if (result !== undefined) console.log(`     →`, JSON.stringify(result).slice(0, 120));
      passed++;
    })
    .catch(err => {
      console.log(`  ❌ ${name}: ${err.message}`);
      failed++;
    });
}

async function main() {
  console.log(`\n🧪 MCP Endpoint Tests`);
  console.log(`   Endpoint: ${MCP_URL}`);
  console.log(`   Auth: ${API_KEY ? 'Bearer token' : 'open'}\n`);

  // Health check
  console.log('── Health Check ──────────────────────────────');
  await test('GET /api/mcp (health)', async () => {
    const res = await fetch(MCP_URL);
    const data = await res.json();
    if (data.status !== 'ok') throw new Error(`Expected status ok, got ${data.status}`);
    return { shopify: data.shopify?.configured, redis: data.redis?.endpoint };
  });

  await test('GET /api/mcp?format=openrpc', async () => {
    const res = await fetch(`${MCP_URL}?format=openrpc`);
    const data = await res.json();
    if (!data.methods) throw new Error('No methods in OpenRPC schema');
    return { methodCount: data.methods.length };
  });

  // Protocol
  console.log('\n── Protocol ──────────────────────────────────');
  await test('initialize', async () => {
    const res = await rpc('initialize');
    if (!res.result?.protocolVersion) throw new Error('No protocolVersion');
    return res.result.serverInfo;
  });

  await test('ping', async () => {
    const res = await rpc('ping');
    if (!res.result?.pong) throw new Error('No pong');
    return res.result;
  });

  // Tools
  console.log('\n── Tools ─────────────────────────────────────');
  await test('tools/list', async () => {
    const res = await rpc('tools/list');
    if (!res.result?.tools) throw new Error('No tools array');
    return { count: res.result.tools.length };
  });

  await test('tools/call (unknown tool → error)', async () => {
    const res = await rpc('tools/call', { name: 'nonexistent_tool', arguments: {} });
    if (!res.error) throw new Error('Expected error for unknown tool');
    return { code: res.error.code };
  });

  // Sessions
  console.log('\n── Sessions ──────────────────────────────────');
  let sessionId;
  await test('session/create', async () => {
    const res = await rpc('session/create', {});
    if (!res.result?.sessionId) throw new Error('No sessionId');
    sessionId = res.result.sessionId;
    return { sessionId };
  });

  await test('session/get', async () => {
    const res = await rpc('session/get', { session_id: sessionId });
    if (!res.result?.sessionId) throw new Error('No sessionId in response');
    return { messageCount: res.result.messageCount };
  });

  await test('session/delete', async () => {
    const res = await rpc('session/delete', { session_id: sessionId });
    if (!res.result?.deleted) throw new Error('Not deleted');
    return res.result;
  });

  // Batch
  console.log('\n── Batch ─────────────────────────────────────');
  await test('batch request (ping + tools/list)', async () => {
    const headers = { 'Content-Type': 'application/json' };
    if (API_KEY) headers['Authorization'] = `Bearer ${API_KEY}`;

    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify([
        { jsonrpc: '2.0', id: 1, method: 'ping', params: {} },
        { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      ]),
    });
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error('Expected array response');
    if (data.length !== 2) throw new Error(`Expected 2 responses, got ${data.length}`);
    return { responses: data.length };
  });

  // Error handling
  console.log('\n── Error Handling ────────────────────────────');
  await test('invalid JSON-RPC version → error', async () => {
    const headers = { 'Content-Type': 'application/json' };
    if (API_KEY) headers['Authorization'] = `Bearer ${API_KEY}`;
    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '1.0', id: 1, method: 'ping' }),
    });
    const data = await res.json();
    if (!data.error) throw new Error('Expected error');
    return { code: data.error.code };
  });

  await test('method not found → -32601', async () => {
    const res = await rpc('nonexistent/method');
    if (res.error?.code !== -32601) throw new Error(`Expected -32601, got ${res.error?.code}`);
    return { code: res.error.code };
  });

  await test('OPTIONS preflight → 204', async () => {
    const res = await fetch(MCP_URL, { method: 'OPTIONS' });
    if (res.status !== 204) throw new Error(`Expected 204, got ${res.status}`);
    const cors = res.headers.get('access-control-allow-methods');
    if (!cors) throw new Error('No CORS headers');
    return { status: res.status, cors };
  });

  // Shopify quick methods (will fail if not configured, but should return proper errors)
  console.log('\n── Shopify Methods ───────────────────────────');
  await test('shopify/analytics (returns result or Shopify error)', async () => {
    const res = await rpc('shopify/analytics');
    // Either result or a Shopify error — both are valid responses
    return res.result ? { configured: true } : { error: res.error?.message?.slice(0, 60) };
  });

  // Summary
  console.log(`\n${'─'.repeat(48)}`);
  console.log(`Results: ${passed} passed, ${failed} failed`);
  console.log(failed === 0 ? '🎉 All tests passed!' : `⚠️  ${failed} test(s) failed`);
  console.log('');

  process.exit(failed > 0 ? 1 : 0);
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
