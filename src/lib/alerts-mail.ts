// Server-only: Resend-backed email rate alerts.
//
// Storage design (v1, no database on Vercel): Resend Audiences holds one
// contact per email. Alert params are encoded in the contact's name fields
// (first_name = base code, last_name = "TARGET|direction|targetRate") because
// Resend contacts have no custom-metadata fields. One active alert per email;
// firing sets unsubscribed=true (one-shot, same semantics as the in-app
// push alerts). Re-subscribing re-arms.
//
// Needs on Vercel: RESEND_API_KEY, CRON_SECRET, and a verified sending
// domain in Resend (DNS). The audience is auto-created on first use.

const API = 'https://api.resend.com';
const AUDIENCE_NAME = 'moneyrate-alerts';

function apiKey(): string {
  const k = process.env.RESEND_API_KEY;
  if (!k) throw new Error('RESEND_API_KEY is not set');
  return k;
}

async function resend(path: string, method: string, body?: unknown) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}

export interface EmailAlert {
  base: string; // 3-letter, uppercase
  target: string; // 3-letter, uppercase
  direction: 'above' | 'below';
  targetRate: number;
}

export function encodeAlert(a: EmailAlert): { first_name: string; last_name: string } {
  return {
    first_name: a.base.toUpperCase(),
    last_name: `${a.target.toUpperCase()}|${a.direction}|${a.targetRate}`,
  };
}

export function decodeAlert(firstName: string, lastName: string): EmailAlert | null {
  // first_name holds the base code; last_name holds "TARGET|direction|rate"
  if (!/^[A-Za-z]{2,6}$/.test(firstName || '')) return null;
  const parts = String(lastName || '').split('|');
  if (parts.length !== 3) return null;
  const [target, direction, rateStr] = parts;
  const rate = parseFloat(rateStr);
  if (!/^[A-Za-z]{2,6}$/.test(target) || (direction !== 'above' && direction !== 'below') || !(rate > 0)) {
    return null;
  }
  return { base: firstName.toUpperCase(), target: target.toUpperCase(), direction: direction as 'above' | 'below', targetRate: rate };
}

export async function getOrCreateAudienceId(): Promise<string> {
  const list = await resend('/audiences', 'GET');
  const found = list.json?.data?.find?.((a: { name: string }) => a.name === AUDIENCE_NAME);
  if (found?.id) return found.id;
  const created = await resend('/audiences', 'POST', { name: AUDIENCE_NAME });
  if (!created.ok || !created.json?.id) {
    throw new Error(`Could not create Resend audience (status ${created.status})`);
  }
  return created.json.id;
}

export async function getContact(audienceId: string, email: string) {
  const r = await resend(`/audiences/${audienceId}/contacts/${encodeURIComponent(email)}`, 'GET');
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Resend contact lookup failed (status ${r.status})`);
  return r.json as { id: string; email: string; unsubscribed: boolean; first_name?: string; last_name?: string } | null;
}

export async function upsertContact(
  audienceId: string,
  email: string,
  alert: EmailAlert,
  unsubscribed: boolean
) {
  const existing = await getContact(audienceId, email);
  const { first_name, last_name } = encodeAlert(alert);
  if (existing) {
    const r = await resend(`/audiences/${audienceId}/contacts/${existing.id}`, 'PATCH', {
      first_name,
      last_name,
      unsubscribed,
    });
    if (!r.ok) throw new Error(`Resend contact update failed (status ${r.status})`);
    return r.json;
  }
  const r = await resend(`/audiences/${audienceId}/contacts`, 'POST', {
    email,
    first_name,
    last_name,
    unsubscribed,
  });
  if (!r.ok) throw new Error(`Resend contact create failed (status ${r.status}): ${JSON.stringify(r.json).slice(0, 200)}`);
  return r.json;
}

export async function listContacts(audienceId: string) {
  const out: { id: string; email: string; unsubscribed: boolean; first_name?: string; last_name?: string }[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const q = cursor ? `?limit=100&after=${cursor}` : '?limit=100';
    const r = await resend(`/audiences/${audienceId}/contacts${q}`, 'GET');
    if (!r.ok) throw new Error(`Resend contact list failed (status ${r.status})`);
    const data = r.json?.data ?? [];
    out.push(...data);
    cursor = r.json?.pagination?.after;
    if (!cursor || data.length === 0) break;
  }
  return out;
}

export function fromEmail(): string {
  return process.env.RESEND_FROM_EMAIL || 'MoneyRate <alerts@moneyrate.lol>';
}

export async function sendEmail(to: string, subject: string, html: string, text?: string) {
  const r = await resend('/emails', 'POST', {
    from: fromEmail(),
    to: [to],
    subject,
    html,
    ...(text ? { text } : {}),
  });
  if (!r.ok) throw new Error(`Resend send failed (status ${r.status}): ${JSON.stringify(r.json).slice(0, 200)}`);
  return r.json;
}

// --- The united Dawn formal email shell -----------------------------------
// Modelled on the canonical @dawn-studio/auth sign-in email
// (~/workspace/dawn-auth/src/email.ts): dark shell, branded header, card,
// a REAL table-button CTA (not a coloured text link), hero box for the one
// figure the mail exists to deliver, formal footer, HTML + plain text.
// MoneyRate identity: appName "MoneyRate", domain moneyrate.lol, brand
// colour = the app's own primary (#0080ff, src/theme/theme.ts).

export const APP_NAME = 'MoneyRate';
export const APP_DOMAIN = 'moneyrate.lol';
export const BRAND_COLOR = '#0080ff';
export const SITE_URL = 'https://moneyrate.lol';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface AlertEmail {
  subject: string;
  html: string;
  text: string;
}

export interface AlertEmailParams {
  /** Recipient address (HTML-escaped in the footer). */
  toEmail: string;
  subject: string;
  /** Short formal line after the greeting, e.g. "Your rate alert is set." */
  intro: string;
  /** The one big figure in the hero box, e.g. "1 USD = 1.36 CAD". */
  hero: string;
  /** One line under the hero, e.g. what triggered / what happens next. */
  heroNote: string;
  ctaLabel: string;
  ctaUrl: string;
  /** Closing small-print line inside the card (the one-shot note). */
  note: string;
}

export function buildAlertEmail(p: AlertEmailParams): AlertEmail {
  const safeEmail = escapeHtml(p.toEmail);
  const safeUrl = escapeHtml(p.ctaUrl);
  const brand = `${APP_NAME} &middot; Dawn Studio &middot; ${APP_DOMAIN}`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background-color:#0a0a0a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<div style="max-width:480px;margin:0 auto;padding:32px 24px;">
<div style="text-align:center;margin-bottom:24px;">
<span style="font-size:22px;font-weight:700;color:#ffffff;letter-spacing:0.5px;">${APP_NAME}</span>
</div>
<div style="background-color:#141414;border:1px solid #2a2a2a;border-radius:16px;padding:32px 28px;">
<p style="color:#ffffff;font-size:16px;margin:0 0 16px;">Hi there,</p>
<p style="color:#b3b3b3;font-size:14px;line-height:1.6;margin:0 0 20px;">${escapeHtml(p.intro)}</p>
<div style="background-color:#0a0a0a;border:1px dashed ${BRAND_COLOR};border-radius:12px;padding:20px 12px;text-align:center;margin:0 0 8px;">
<span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:24px;font-weight:700;color:#ffffff;user-select:all;-webkit-user-select:all;">${escapeHtml(p.hero)}</span>
</div>
<p style="color:#737373;font-size:12px;line-height:1.6;margin:0 0 24px;">${escapeHtml(p.heroNote)}</p>
<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 auto 8px;"><tr><td style="border-radius:999px;background-color:${BRAND_COLOR};">
<a href="${safeUrl}" style="display:inline-block;padding:14px 36px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px;">${escapeHtml(p.ctaLabel)}</a>
</td></tr></table>
<p style="color:#737373;font-size:12px;line-height:1.6;margin:16px 0 0;">${escapeHtml(p.note)}</p>
</div>
<p style="color:#737373;font-size:12px;line-height:1.6;text-align:center;margin:24px 0 8px;">This message was sent to ${safeEmail} at your request.</p>
<p style="color:#525252;font-size:12px;text-align:center;margin:0;">${brand}</p>
</div>
</body></html>`;
  const text = `Hi there,

${p.intro}

${p.hero}
${p.heroNote}

${p.ctaLabel}: ${p.ctaUrl}

${p.note}

This message was sent to ${p.toEmail} at your request.
${APP_NAME} · Dawn Studio · ${APP_DOMAIN}`;
  return { subject: p.subject, html, text };
}

/** Subscribe confirmation: the alert is armed; the CTA opens the converter. */
export function buildSubscribeEmail(toEmail: string, a: EmailAlert): AlertEmail {
  const arrow = a.direction === 'above' ? '≥' : '≤';
  const line = `1 ${a.base} ${arrow} ${a.targetRate} ${a.target}`;
  return buildAlertEmail({
    toEmail,
    subject: `Alert set: ${line}`,
    intro: "You're on the list. Your MoneyRate rate alert is set — we'll email you once, the moment the rate reaches your target.",
    hero: line,
    heroNote: `We watch 1 ${a.base} against ${a.target} and fire the instant it is ${a.direction === 'above' ? 'at or above' : 'at or below'} ${a.targetRate}.`,
    ctaLabel: 'Open MoneyRate',
    ctaUrl: SITE_URL,
    note: 'One-shot alert — it fires once, then stops. Set a new one anytime at moneyrate.lol.',
  });
}

/** Target-hit alert: the live rate line is the hero; CTA opens the pair. */
export function buildTargetHitEmail(toEmail: string, a: EmailAlert, rate: number): AlertEmail {
  const arrow = a.direction === 'above' ? '≥' : '≤';
  const converterUrl = `${SITE_URL}/?base=${a.base.toLowerCase()}&amount=1&show=${a.base.toLowerCase()},${a.target.toLowerCase()}`;
  return buildAlertEmail({
    toEmail,
    subject: `💱 1 ${a.base} ${arrow} ${a.targetRate} ${a.target} — target hit`,
    intro: 'Good news — your MoneyRate rate alert just triggered.',
    hero: `1 ${a.base} = ${rate} ${a.target}`,
    heroNote: `Your alert was 1 ${a.base} ${arrow} ${a.targetRate} ${a.target} — the live rate has reached it.`,
    ctaLabel: 'Open the converter',
    ctaUrl: converterUrl,
    note: 'One-shot alert — this was its only firing. Set a new one anytime at moneyrate.lol.',
  });
}
