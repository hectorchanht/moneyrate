import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// public/sw.js decides what a returning or offline visitor sees, and nothing
// else in the suite loads it (e2e blocks service workers). Run the real file
// against an in-memory Cache Storage.

const ORIGIN = 'https://moneyrate.lol';
const source = readFileSync(join(__dirname, '../../public/sw.js'), 'utf8');

type Req = { url: string; method: string; mode: string };
type Handler = (event: Record<string, unknown>) => void;

const req = (url: string, over: Partial<Req> = {}): Req => ({
  url: new URL(url, ORIGIN).href,
  method: 'GET',
  mode: 'cors',
  ...over,
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function loadWorker() {
  const stores = new Map<string, Map<string, Response>>();
  const keyOf = (r: Req | string) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).href;
  const net = { online: true, body: 'v1', status: 200, calls: [] as string[] };
  const fetchMock = async (r: Req | string) => {
    net.calls.push(keyOf(r));
    if (!net.online) throw new TypeError('Failed to fetch');
    return new Response(net.body, { status: net.status });
  };
  const caches = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        put: async (r: Req | string, res: Response) => void store.set(keyOf(r), res),
        addAll: async (urls: string[]) => {
          for (const u of urls) store.set(keyOf(u), await fetchMock(u));
        },
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (r: Req | string) => {
      for (const store of stores.values()) {
        const hit = store.get(keyOf(r));
        if (hit) return hit.clone();
      }
      return undefined;
    },
  };
  const handlers: Record<string, Handler> = {};
  const self = {
    addEventListener: (type: string, fn: Handler) => void (handlers[type] = fn),
    location: { origin: ORIGIN },
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
  };
  new Function('self', 'caches', 'fetch', source)(self, caches, fetchMock);

  const lifecycle = async (type: 'install' | 'activate') => {
    let work: unknown;
    handlers[type]({ waitUntil: (p: unknown) => void (work = p) });
    await work;
  };
  /** The body the page receives, or null when the worker leaves the request to the browser. */
  const request = async (r: Req): Promise<string | null> => {
    let answer: Promise<Response> | undefined;
    handlers.fetch({ request: r, respondWith: (p: Promise<Response>) => void (answer = p) });
    if (!answer) return null;
    const res = await answer;
    const body = await res.text();
    await settle(); // let background cache writes land
    return body;
  };
  return { stores, net, self, lifecycle, request };
}

const RATES = 'https://latest.currency-api.pages.dev/v1/currencies/usd.json';

describe('sw.js lifecycle', () => {
  it('caches the app shell on install and takes over at once', async () => {
    const sw = loadWorker();
    await sw.lifecycle('install');
    expect([...sw.stores.values()][0].has(`${ORIGIN}/`)).toBe(true);
    expect(sw.self.skipWaiting).toHaveBeenCalled();
  });

  it('drops caches of older versions on activate and keeps its own', async () => {
    const sw = loadWorker();
    await sw.lifecycle('install');
    const [current] = sw.stores.keys();
    sw.stores.set('moneyrate-v0', new Map());
    await sw.lifecycle('activate');
    expect([...sw.stores.keys()]).toEqual([current]);
  });
});

describe('sw.js requests', () => {
  it('serves pages from the network first, so a deploy is seen at once', async () => {
    const sw = loadWorker();
    const page = req('/trip', { mode: 'navigate' });
    expect(await sw.request(page)).toBe('v1');
    sw.net.body = 'v2';
    expect(await sw.request(page)).toBe('v2');
  });

  it('offline: a visited page comes back, an unvisited one gets the shell', async () => {
    const sw = loadWorker();
    sw.net.body = 'shell';
    await sw.lifecycle('install');
    sw.net.body = 'trip';
    await sw.request(req('/trip', { mode: 'navigate' }));
    sw.net.online = false;
    expect(await sw.request(req('/trip', { mode: 'navigate' }))).toBe('trip');
    expect(await sw.request(req('/batch', { mode: 'navigate' }))).toBe('shell');
  });

  it('never keeps an error response', async () => {
    const sw = loadWorker();
    const chunk = req('/_next/static/chunks/a1b2.js');
    sw.net.status = 500;
    sw.net.body = 'boom';
    await sw.request(chunk);
    sw.net.status = 200;
    sw.net.body = 'ok';
    expect(await sw.request(chunk)).toBe('ok');
  });

  it('serves a hashed build chunk from cache without a second download', async () => {
    const sw = loadWorker();
    const chunk = req('/_next/static/chunks/a1b2.js');
    await sw.request(chunk);
    await sw.request(chunk);
    expect(sw.net.calls).toHaveLength(1);
  });

  it('mirror rates: answers from cache, refreshes behind, and works offline', async () => {
    const sw = loadWorker();
    sw.net.body = 'monday';
    expect(await sw.request(req(RATES))).toBe('monday');
    sw.net.body = 'tuesday';
    expect(await sw.request(req(RATES))).toBe('monday');
    sw.net.online = false;
    expect(await sw.request(req(RATES))).toBe('tuesday');
  });

  it.each([
    ['a POST', req('/api/alerts/subscribe', { method: 'POST' })],
    ['its own API', req('/api/convert?from=USD&to=EUR')],
    ['a lookalike rate host', req('https://evilcurrency-api.pages.dev/v1/currencies/usd.json')],
    ['third-party scripts', req('https://static.cloudflareinsights.com/beacon.min.js')],
  ])('leaves %s to the browser', async (_name, r) => {
    const sw = loadWorker();
    expect(await sw.request(r)).toBeNull();
  });

  // Frankfurter became the primary source, but isRateApi still lists only the mirrors.
  it.fails('BUG: rates from the primary source work offline', async () => {
    const sw = loadWorker();
    const primary = req('https://api.frankfurter.dev/v2/rates?base=USD');
    await sw.request(primary);
    sw.net.online = false;
    expect(await sw.request(primary)).toBe('v1');
  });

  // /dawn-analytics.js and /fns.js carry no hash, so cache-first pins the first copy
  // until someone bumps CACHE by hand.
  it.fails('BUG: an updated unhashed script reaches a returning visitor', async () => {
    const sw = loadWorker();
    const script = req('/dawn-analytics.js');
    await sw.request(script);
    sw.net.body = 'v2';
    await sw.request(script);
    // Leaving the request to the browser (null) would be a fix too.
    expect((await sw.request(script)) ?? sw.net.body).toBe('v2');
  });
});
