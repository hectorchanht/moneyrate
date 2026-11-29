import { NextResponse } from 'next/server';
import * as v from 'valibot';
import {
  buildSubscribeEmail,
  decodeAlert,
  getContact,
  getOrCreateAudienceId,
  sendEmail,
  upsertContact,
  type EmailAlert,
} from '@/lib/alerts-mail';
import { checkLimit, clientIp, rateHeaders } from '@/lib/rateLimit';

// POST /api/alerts/subscribe
// Body: { email, base, target, direction: "above"|"below", target_rate }
// One active email alert per address (v1 — the address list IS the product).
// Firing is one-shot; resubscribing re-arms.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CODE_RE = /^[A-Za-z]{2,6}$/;
const SUBSCRIBE_DAILY_LIMIT = 10;

// Validation contract for the subscribe body — Valibot, the fleet's
// validation default (Dawn External Standard Shelf, Playbook §1.6; Zod is
// not present in this app, and @dawn-studio/guard wraps this engine once
// published). The route coerces raw JSON exactly as the previous
// hand-rolled checks did (String(...) + trim/case-folding + parseFloat)
// BEFORE the schema runs, and issues are mapped back to the same error
// strings in the same precedence order, so client-visible behaviour is
// byte-identical.
const SubscribeInput = v.object({
  email: v.pipe(v.string(), v.regex(EMAIL_RE)),
  base: v.pipe(v.string(), v.regex(CODE_RE)),
  target: v.pipe(v.string(), v.regex(CODE_RE)),
  direction: v.picklist(['above', 'below']),
  targetRate: v.pipe(v.number(), v.finite(), v.gtValue(0)),
});

const FIELD_ERRORS: Record<string, string> = {
  email: 'Provide a valid email address.',
  base: 'Provide different 2-6 letter currency codes.',
  target: 'Provide different 2-6 letter currency codes.',
  direction: 'direction must be "above" or "below".',
  targetRate: 'target_rate must be a positive number.',
};

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Send a JSON body.' }, { status: 400 });
  }

  const email = String(body.email || '').trim().toLowerCase();
  const base = String(body.base || '').toUpperCase();
  const target = String(body.target || '').toUpperCase();
  const direction = String(body.direction || '');
  const targetRate = parseFloat(String(body.target_rate ?? ''));

  const parsed = v.safeParse(SubscribeInput, { email, base, target, direction, targetRate });
  if (!parsed.success) {
    const key = String(parsed.issues[0]?.path?.[0]?.key ?? 'email');
    return NextResponse.json(
      { error: FIELD_ERRORS[key] ?? 'Invalid subscription request.' },
      { status: 400 }
    );
  }
  if (base === target) {
    return NextResponse.json({ error: 'Provide different 2-6 letter currency codes.' }, { status: 400 });
  }

  const ip = clientIp(request);
  const { allowed, remaining } = checkLimit('alertsub:' + ip, SUBSCRIBE_DAILY_LIMIT);
  if (!allowed) {
    return NextResponse.json(
      { error: `Too many signups (${SUBSCRIBE_DAILY_LIMIT}/day/IP). Try again tomorrow.` },
      { status: 429, headers: rateHeaders(SUBSCRIBE_DAILY_LIMIT, 0, 'free') }
    );
  }

  const alert: EmailAlert = {
    base: parsed.output.base,
    target: parsed.output.target,
    direction: parsed.output.direction,
    targetRate: parsed.output.targetRate,
  };

  try {
    if (!process.env.RESEND_API_KEY) {
      return NextResponse.json(
        { error: 'Email alerts are not configured yet. Try the in-app alerts instead.' },
        { status: 503 }
      );
    }
    const audienceId = await getOrCreateAudienceId();
    const existing = await getContact(audienceId, email);
    if (existing && !existing.unsubscribed) {
      const cur = decodeAlert(existing.first_name || '', existing.last_name || '');
      return NextResponse.json(
        {
          error: 'This email already has an active alert.',
          active: cur,
          hint: 'Wait for it to fire, or ask to be re-armed after it triggers.',
        },
        { status: 409 }
      );
    }
    await upsertContact(audienceId, email, alert, false);

    const mail = buildSubscribeEmail(email, alert);
    await sendEmail(email, mail.subject, mail.html, mail.text);

    return NextResponse.json(
      { ok: true, alert },
      { headers: rateHeaders(SUBSCRIBE_DAILY_LIMIT, remaining, 'free') }
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Subscription failed.' },
      { status: 502 }
    );
  }
}
