#!/usr/bin/env node
// Read-only cutover preflight (GET requests only) for the token in CLOUDFLARE_API_TOKEN: which Worker, zones and
// DNS records it can see, and which runtime secrets the Worker still lacks. Public repo: prints names, never values.
//   exit 0 = ready to cut over; exit 1 = something named below is missing.
import { pathToFileURL } from 'node:url';

export const ZONES = { 'moneyrate.lol': 'moneyrate.lol', 'moneyrate.dawnstudio.app': 'dawnstudio.app' };
export const SECRETS = ['CRON_SECRET', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'GUMROAD_ACCESS_TOKEN', 'GUMROAD_PRODUCT_PERMALINK'];

export async function preflight({ get, account }) {
  const missing = [];
  const lines = [];
  const probe = async (label, path) => {
    const r = await get(path);
    lines.push(`${r.success ? 'ok     ' : 'MISSING'} ${label}${r.success ? '' : ` (HTTP ${r.status} ${(r.errors || []).map((e) => e.code).join(',')})`}`);
    if (!r.success) missing.push(label);
    return r.success ? r.result : null;
  };
  await probe('KV list', `/accounts/${account}/storage/kv/namespaces?per_page=5`);
  const secrets = await probe('worker moneyrate secrets list', `/accounts/${account}/workers/scripts/moneyrate/secrets`);
  if (secrets) {
    const have = new Set(secrets.map((s) => s.name));
    for (const name of SECRETS) {
      lines.push(`${have.has(name) ? 'ok     ' : 'MISSING'} secret ${name}`);
      if (!have.has(name)) missing.push(`secret ${name}`);
    }
  }
  for (const [host, zone] of Object.entries(ZONES)) {
    const found = await probe(`zone ${zone} readable`, `/zones?name=${zone}`);
    if (!found) continue;
    if (!found.length) {
      lines.push(`MISSING zone ${zone} (token sees no such zone)`);
      missing.push(`zone ${zone}`);
      continue;
    }
    const edit = (found[0].permissions || []).includes('#dns_records:edit');
    lines.push(`${edit ? 'ok     ' : 'MISSING'} zone ${zone} permission dns_records:edit`);
    if (!edit) missing.push(`dns_records:edit ${zone}`);
    const recs = await probe(`dns ${host} readable`, `/zones/${found[0].id}/dns_records?name=${host}`);
    for (const r of recs || []) lines.push(`info    dns ${r.type} ${r.name} -> ${r.content} proxied=${r.proxied}`);
  }
  return { lines, missing };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const get = async (path) => {
    const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
      headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` },
      signal: AbortSignal.timeout(20000),
    });
    return { status: r.status, ...(await r.json().catch(() => ({ success: false }))) };
  };
  const { lines, missing } = await preflight({ get, account: process.env.CLOUDFLARE_ACCOUNT_ID });
  console.log(lines.join('\n'));
  console.log(missing.length ? `NOT READY: ${missing.length} missing` : 'READY for cutover');
  process.exitCode = missing.length ? 1 : 0;
}
