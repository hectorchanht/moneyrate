import { spawn } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// The published MCP server, driven over real stdio against a loopback stub.
// mcp/smoke-test.mjs covers the happy path, and only when a tag is published;
// this covers what an agent sees when something goes wrong.

type Reply = {
  id: number;
  result?: { isError?: boolean; content?: { text: string }[] };
  error?: { code: number; message: string };
};

let stub: http.Server | undefined;
afterEach(() => new Promise<void>((resolve) => (stub ? stub.close(() => resolve()) : resolve())));

async function startApi(status: number, body: string) {
  const urls: string[] = [];
  stub = http.createServer((request, response) => {
    urls.push(request.url!);
    response.writeHead(status, { 'content-type': 'application/json' }).end(body);
  });
  await new Promise<void>((resolve) => stub!.listen(0, '127.0.0.1', resolve));
  return { base: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, urls };
}

/** Feed raw stdin, close it, and collect the replies by id. */
function drive(base: string, stdin: string): Promise<{ byId: Record<number, Reply>; count: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(__dirname, '../../mcp/server.mjs')], {
      env: { ...process.env, MONEYRATE_BASE_URL: base },
    });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.on('error', reject);
    child.on('close', () => {
      const replies = out.split('\n').filter(Boolean).map((l) => JSON.parse(l) as Reply);
      resolve({ byId: Object.fromEntries(replies.map((r) => [r.id, r])), count: replies.length });
    });
    child.stdin.end(stdin);
  });
}
const rpc = (id: number | undefined, method: string, params?: unknown) =>
  JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
const convert = (args: object) => rpc(1, 'tools/call', { name: 'convert_currency', arguments: args });

describe('mcp/server.mjs', () => {
  it('uppercases codes, defaults the amount to 1 and forwards the license key', async () => {
    const api = await startApi(200, '{"result":0.9}');
    await drive(api.base + '/', convert({ from: 'usd', to: 'eur', license_key: 'k y' }));
    expect(api.urls).toEqual(['/api/convert?from=USD&to=EUR&amount=1&license_key=k+y']);
  });

  it('marks an API error as a tool error and keeps its reason', async () => {
    const api = await startApi(429, '{"error":"Daily limit reached"}');
    const { byId } = await drive(api.base, convert({ from: 'USD', to: 'EUR' }));
    expect(byId[1].result?.isError).toBe(true);
    expect(byId[1].result?.content?.[0].text).toContain('HTTP 429');
    expect(byId[1].result?.content?.[0].text).toContain('Daily limit reached');
  });

  it('does not turn a chart error into an empty summary', async () => {
    const api = await startApi(404, '{"error":"No chart data"}');
    const { byId } = await drive(api.base, rpc(1, 'tools/call', { name: 'currency_chart', arguments: { q: 'usd-eur' } }));
    expect(byId[1].result?.isError).toBe(true);
    expect(byId[1].result?.content?.[0].text).toContain('No chart data');
  });

  it('answers with a JSON-RPC error when the API is unreachable', async () => {
    const api = await startApi(200, '{}');
    await new Promise<void>((resolve) => stub!.close(() => resolve()));
    stub = undefined;
    const { byId } = await drive(api.base, convert({ from: 'USD', to: 'EUR' }));
    expect(byId[1].error?.code).toBe(-32603);
  });

  it('caps a huge payload so it cannot flood the context', async () => {
    const api = await startApi(200, JSON.stringify({ blob: 'x'.repeat(50_000) }));
    const { byId } = await drive(api.base, convert({ from: 'USD', to: 'EUR' }));
    const text = byId[1].result!.content![0].text;
    expect(text.length).toBeLessThan(8_100);
    expect(text).toContain('truncated');
  });

  it('survives junk, stays silent on notifications, and rejects unknown methods and tools', async () => {
    const { byId, count } = await drive(
      'http://127.0.0.1:9',
      '{oops\n\n' +
        rpc(undefined, 'notifications/initialized') +
        rpc(2, 'nope') +
        rpc(3, 'tools/call', { name: 'nope' }) +
        rpc(4, 'ping'),
    );
    expect(byId[2].error?.code).toBe(-32601);
    expect(byId[3].result?.isError).toBe(true);
    expect(byId[4].result).toEqual({});
    expect(count).toBe(3);
  });
});
