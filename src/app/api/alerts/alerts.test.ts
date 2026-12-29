import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as runCronRoute } from './cron/route';
import { POST as subscribeRoute } from './subscribe/route';
import { __resetRateLimits } from '@/lib/rateLimit';

// Email-alert lifecycle, subscribe → store → cron → fire, driven through the
// real routes and the real alerts-mail client against an in-memory Resend.
// Nothing leaves the process: an unexpected URL throws.

interface Contact {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  unsubscribed: boolean;
}

interface Failures {
  audienceList?: boolean;
  contactList?: boolean;
  contactLookup?: boolean;
  contactPatch?: boolean;
  send?: (to: string) => boolean;
}

function fakeWorld(opts: { audience?: boolean; rates?: Record<string, Record<string, number>> } = {}) {
  const world = {
    audiences: opts.audience === false ? [] : [{ id: 'aud_1', name: 'moneyrate-alerts' }],
    contacts: [] as Contact[],
    sent: [] as { to: string; subject: string }[],
    rates: opts.rates ?? {},
    rateCalls: [] as string[],
    primaryRateDown: false,
    fail: {} as Failures,
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : {};

    if (url.hostname === 'latest.currency-api.pages.dev' || url.hostname === 'cdn.jsdelivr.net') {
      world.rateCalls.push(url.hostname);
      if (world.primaryRateDown && url.hostname === 'latest.currency-api.pages.dev') return json({}, 503);
      const base = url.pathname.split('/').pop()!.replace('.json', '');
      return world.rates[base] ? json({ [base]: world.rates[base] }) : json({}, 404);
    }
    if (url.hostname !== 'api.resend.com') throw new Error(`unexpected fetch: ${url}`);

    if (url.pathname === '/emails') {
      if (world.fail.send?.(body.to[0])) return json({ message: 'send down' }, 500);
      world.sent.push({ to: body.to[0], subject: body.subject });
      return json({ id: 'msg' });
    }
    if (url.pathname === '/audiences') {
      if (method === 'POST') {
        const created = { id: `aud_${world.audiences.length + 1}`, name: body.name };
        world.audiences.push(created);
        return json(created, 201);
      }
      return world.fail.audienceList ? json({ message: 'down' }, 500) : json({ data: world.audiences });
    }

    const ref = decodeURIComponent(url.pathname.split('/contacts')[1] ?? '').replace(/^\//, '');
    if (!ref && method === 'POST') {
      world.contacts.push({ id: `c${world.contacts.length + 1}`, ...body });
      return json({ id: `c${world.contacts.length}` }, 201);
    }
    if (!ref) {
      if (world.fail.contactList) return json({ message: 'down' }, 500);
      // Documented Resend paging: { has_more, data }, next page = ?after=<last id>.
      const limit = Number(url.searchParams.get('limit') ?? 20);
      const after = url.searchParams.get('after');
      const start = after ? world.contacts.findIndex((c) => c.id === after) + 1 : 0;
      const data = world.contacts.slice(start, start + limit);
      return json({ object: 'list', has_more: start + limit < world.contacts.length, data });
    }
    if (method === 'GET' && world.fail.contactLookup) return json({ message: 'down' }, 500);
    const found = world.contacts.find((c) => c.id === ref || c.email === ref);
    if (!found) return json({ message: 'not found' }, 404);
    if (method === 'PATCH') {
      if (world.fail.contactPatch) return json({ message: 'down' }, 500);
      Object.assign(found, body);
    }
    return json(found);
  });
  vi.stubGlobal('fetch', fetchMock);
  return Object.assign(world, { fetchMock });
}

const contact = (n: number, last_name: string, extra: Partial<Contact> = {}): Contact => ({
  id: `c${n}`,
  email: `u${n}@example.com`,
  first_name: 'USD',
  last_name,
  unsubscribed: false,
  ...extra,
});

const subscribe = (body: unknown, ip = '1.1.1.1') =>
  subscribeRoute(
    new Request('http://localhost/api/alerts/subscribe', {
      method: 'POST',
      headers: { 'x-forwarded-for': ip },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );

const cronResponse = () =>
  runCronRoute(new Request('http://localhost/api/alerts/cron', { headers: { authorization: 'Bearer s3' } }));
const runCron = async () => (await cronResponse()).json();

const valid = { email: 'A@Example.com ', base: 'usd', target: 'cad', direction: 'above', target_rate: '1.4' };

beforeEach(() => {
  vi.stubEnv('RESEND_API_KEY', 'test-key');
  vi.stubEnv('CRON_SECRET', 's3');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  __resetRateLimits();
});

describe('POST /api/alerts/subscribe', () => {
  it.each([
    ['non-JSON body', '{oops', /JSON body/],
    ['bad email', { ...valid, email: 'nope' }, /valid email/],
    ['bad code', { ...valid, base: 'U$D' }, /currency codes/],
    ['same pair', { ...valid, target: 'USD' }, /different/],
    ['bad direction', { ...valid, direction: 'sideways' }, /direction/],
    ['zero rate', { ...valid, target_rate: 0 }, /positive number/],
    ['missing rate', { ...valid, target_rate: undefined }, /positive number/],
  ])('rejects %s with 400 and touches nothing upstream', async (_name, body, message) => {
    const world = fakeWorld();
    const res = await subscribe(body);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(message);
    expect(world.fetchMock).not.toHaveBeenCalled();
  });

  it('stores the normalised alert and sends one confirmation', async () => {
    const world = fakeWorld();
    const res = await subscribe(valid);
    expect(res.status).toBe(200);
    expect((await res.json()).alert).toEqual({ base: 'USD', target: 'CAD', direction: 'above', targetRate: 1.4 });
    expect(world.contacts).toMatchObject([
      { email: 'a@example.com', first_name: 'USD', last_name: 'CAD|above|1.4', unsubscribed: false },
    ]);
    expect(world.sent.map((m) => m.to)).toEqual(['a@example.com']);
  });

  it('creates the audience on first use', async () => {
    const world = fakeWorld({ audience: false });
    expect((await subscribe(valid)).status).toBe(200);
    expect(world.audiences.map((a) => a.name)).toEqual(['moneyrate-alerts']);
  });

  it('answers 409 for an active alert and leaves it unchanged', async () => {
    const world = fakeWorld();
    await subscribe(valid);
    const res = await subscribe({ ...valid, target_rate: 9 });
    expect(res.status).toBe(409);
    expect((await res.json()).active.targetRate).toBe(1.4);
    expect(world.contacts[0].last_name).toBe('CAD|above|1.4');
    expect(world.sent).toHaveLength(1);
  });

  it('answers 503 when email is not configured', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    const world = fakeWorld();
    expect((await subscribe(valid)).status).toBe(503);
    expect(world.fetchMock).not.toHaveBeenCalled();
  });

  it('answers 502 when Resend cannot say whether an alert exists, and overwrites nothing', async () => {
    const world = fakeWorld();
    world.contacts = [contact(1, 'CAD|above|1.4', { email: 'a@example.com' })];
    world.fail.contactLookup = true;
    const res = await subscribe({ ...valid, target_rate: 9 });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/lookup failed/);
    expect(world.contacts.map((c) => c.last_name)).toEqual(['CAD|above|1.4']);
    expect(world.sent).toEqual([]);
  });

  it('caps signups at 10 a day per IP', async () => {
    fakeWorld();
    for (let i = 0; i < 10; i++) {
      expect((await subscribe({ ...valid, email: `u${i}@example.com` })).status).toBe(200);
    }
    expect((await subscribe({ ...valid, email: 'late@example.com' })).status).toBe(429);
    expect((await subscribe({ ...valid, email: 'late@example.com' }, '2.2.2.2')).status).toBe(200);
  });

  // KNOWN BUG: the contact is stored as active before the confirmation is sent,
  // so a failed send answers 502 and every retry then answers 409.
  // `it.fails` turns red once the route is fixed: change it to `it` then.
  it.fails('BUG: a signup whose confirmation failed can be retried', async () => {
    const world = fakeWorld();
    world.fail.send = () => true;
    await subscribe(valid);
    world.fail.send = undefined;
    expect((await subscribe(valid)).status).toBe(200);
  });
});

describe('GET /api/alerts/cron', () => {
  it('fires only alerts whose target is reached, on either side and at equality', async () => {
    const world = fakeWorld({ rates: { usd: { cad: 1.4 } } });
    world.contacts = [
      contact(1, 'CAD|above|1.4'),
      contact(2, 'CAD|above|1.41'),
      contact(3, 'CAD|below|1.4'),
      contact(4, 'CAD|below|1.39'),
    ];
    expect(await runCron()).toEqual({ checked: 4, fired: 2, errors: [] });
    expect(world.sent.map((m) => m.to)).toEqual(['u1@example.com', 'u3@example.com']);
    expect(world.contacts.map((c) => c.unsubscribed)).toEqual([true, false, true, false]);
  });

  it('is one-shot: a fired alert stays silent until the address resubscribes', async () => {
    const world = fakeWorld({ rates: { usd: { cad: 1.5 } } });
    await subscribe(valid);
    expect((await runCron()).fired).toBe(1);
    expect(await runCron()).toEqual({ checked: 0, fired: 0, errors: [] });
    expect((await subscribe(valid)).status).toBe(200);
    expect(world.contacts).toHaveLength(1);
    expect((await runCron()).fired).toBe(1);
  });

  it('skips contacts whose stored alert cannot be decoded', async () => {
    const world = fakeWorld({ rates: { usd: { cad: 1.5 } } });
    world.contacts = [
      contact(1, ''),
      contact(2, 'CAD|sideways|1'),
      contact(3, 'CAD|above|abc'),
      contact(4, 'CAD|above|1', { first_name: '' }),
    ];
    expect(await runCron()).toEqual({ checked: 4, fired: 0, errors: [] });
  });

  it('falls back to the second rate mirror and looks each pair up once', async () => {
    const world = fakeWorld({ rates: { usd: { cad: 1.5 } } });
    world.primaryRateDown = true;
    world.contacts = [contact(1, 'CAD|above|1.4'), contact(2, 'CAD|above|1.4')];
    expect((await runCron()).fired).toBe(2);
    expect(world.rateCalls).toEqual(['latest.currency-api.pages.dev', 'cdn.jsdelivr.net']);
  });

  it('keeps the alert armed when no rate is available', async () => {
    const world = fakeWorld();
    world.contacts = [contact(1, 'CAD|below|99')];
    expect(await runCron()).toEqual({ checked: 1, fired: 0, errors: [] });
    expect(world.contacts[0].unsubscribed).toBe(false);
  });

  it('one failed send is reported, stays armed and does not block the rest', async () => {
    const world = fakeWorld({ rates: { usd: { cad: 1.5 } } });
    world.contacts = [contact(1, 'CAD|above|1.4'), contact(2, 'CAD|above|1.4')];
    world.fail.send = (to) => to === 'u1@example.com';
    const out = await runCron();
    expect(out.fired).toBe(1);
    expect(out.errors).toHaveLength(1);
    expect(out.errors[0]).toMatch(/^u1@example\.com: .*500/);
    expect(world.contacts.map((c) => c.unsubscribed)).toEqual([false, true]);
  });

  it('a contact list that cannot be read fails the run and mails nobody', async () => {
    const world = fakeWorld({ rates: { usd: { cad: 1.5 } } });
    world.contacts = [contact(1, 'CAD|above|1.4')];
    world.fail.contactList = true;
    await expect(runCron()).rejects.toThrow(/contact list failed/);
    expect(world.sent).toEqual([]);
  });

  // KNOWN BUG: the HTTP status is the job's only health signal (worker.ts marks a
  // run failed on a non-2xx), and the route answers 200 for these two, so a dead
  // mail account or rate source looks like a quiet day.
  it.fails.each<[string, (w: ReturnType<typeof fakeWorld>) => void]>([
    ['no mail could be sent', (w) => { w.fail.send = () => true; }],
    ['no rate could be read', (w) => { w.rates = {}; }],
  ])('BUG: the run is marked failed when %s', async (_name, breakIt) => {
    const world = fakeWorld({ rates: { usd: { cad: 1.5 } } });
    world.contacts = [contact(1, 'CAD|above|1.4'), contact(2, 'CAD|above|1.4')];
    breakIt(world);
    expect((await cronResponse()).ok).toBe(false);
  });

  // KNOWN BUG: listContacts reads `pagination.after`, but Resend answers
  // { has_more, data } and expects ?after=<last id>
  // (resend.com/docs/api-reference/pagination), so paging stops at 100.
  it.fails('BUG: checks every contact past the first page of 100', async () => {
    const world = fakeWorld({ rates: { usd: { cad: 1 } } });
    world.contacts = Array.from({ length: 101 }, (_, i) => contact(i + 1, 'CAD|above|9'));
    expect((await runCron()).checked).toBe(101);
  });

  // KNOWN BUG: the mail goes out before the fired mark is stored, so a failed
  // mark sends the "one-shot" mail again on every run.
  it.fails('BUG: does not mail twice when storing the fired mark fails', async () => {
    const world = fakeWorld({ rates: { usd: { cad: 1.5 } } });
    world.contacts = [contact(1, 'CAD|above|1.4')];
    world.fail.contactPatch = true;
    await runCron();
    await runCron();
    expect(world.sent).toHaveLength(1);
  });

  // KNOWN BUG: getOrCreateAudienceId ignores a failed list call and creates a
  // second audience, so this run checks an empty list and reports success.
  it.fails('BUG: does not create a second audience when listing audiences fails', async () => {
    const world = fakeWorld();
    world.fail.audienceList = true;
    await runCron().catch(() => undefined);
    expect(world.audiences).toHaveLength(1);
  });
});
