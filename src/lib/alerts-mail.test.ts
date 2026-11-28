import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSubscribeEmail, buildTargetHitEmail, sendEmail } from './alerts-mail';

// The united Dawn formal template: dark shell, branded header, hero box,
// a real table-button CTA, formal footer, and a plain-text part — pinned
// so the alert mails can never silently regress to bare <p> fragments.
const alert = { base: 'USD', target: 'CAD', direction: 'above' as const, targetRate: 1.4 };

describe('buildSubscribeEmail', () => {
  const mail = buildSubscribeEmail('user@example.com', alert);
  it('keeps the established subject line', () => {
    expect(mail.subject).toBe('Alert set: 1 USD ≥ 1.4 CAD');
  });
  it('renders the formal shell with a button CTA, not a bare fragment', () => {
    expect(mail.html).toContain('<!doctype html>');
    expect(mail.html).toContain('MoneyRate');
    expect(mail.html).toContain('Hi there,');
    expect(mail.html).toContain('<table role="presentation"');
    expect(mail.html).toContain('href="https://moneyrate.lol"');
    expect(mail.html).toContain('Open MoneyRate');
    expect(mail.html).toContain('MoneyRate &middot; Dawn Studio &middot; moneyrate.lol');
    expect(mail.html).toContain('user@example.com');
  });
  it('keeps the one-shot note and ships a text part', () => {
    expect(mail.html).toContain('One-shot alert');
    expect(mail.text).toContain('1 USD ≥ 1.4 CAD');
    expect(mail.text).toContain('Open MoneyRate: https://moneyrate.lol');
    expect(mail.text).toContain('MoneyRate · Dawn Studio · moneyrate.lol');
  });
});

describe('buildTargetHitEmail', () => {
  const mail = buildTargetHitEmail('user@example.com', alert, 1.42);
  it('keeps the established subject and puts the live rate in the hero', () => {
    expect(mail.subject).toBe('💱 1 USD ≥ 1.4 CAD — target hit');
    expect(mail.html).toContain('1 USD = 1.42 CAD');
    expect(mail.text).toContain('1 USD = 1.42 CAD');
  });
  it('CTA is a button to the pre-set converter URL', () => {
    expect(mail.html).toContain('href="https://moneyrate.lol/?base=usd&amp;amount=1&amp;show=usd,cad"');
    expect(mail.html).toContain('Open the converter');
    expect(mail.text).toContain('Open the converter: https://moneyrate.lol/?base=usd&amount=1&show=usd,cad');
    expect(mail.html).toContain('One-shot alert — this was its only firing.');
  });
});

describe('sendEmail', () => {
  beforeEach(() => {
    process.env.RESEND_API_KEY = 'test-key';
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.RESEND_API_KEY;
  });
  it('sends html + text parts from the unchanged From address', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ id: 'msg_1' }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    await sendEmail('user@example.com', 'S', '<p>h</p>', 'plain');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.from).toBe('MoneyRate <alerts@moneyrate.lol>');
    expect(body.to).toEqual(['user@example.com']);
    expect(body.html).toBe('<p>h</p>');
    expect(body.text).toBe('plain');
  });
});
