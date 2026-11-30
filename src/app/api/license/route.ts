import { NextResponse } from 'next/server';
import { resolveTierDetail } from '@/lib/license';
import { clientIp } from '@/lib/rateLimit';

// GET /api/license?key=...
// Lets the web app (Settings → Pro) verify a license key the user pastes in.
// Returns { valid: true } for a genuine paid Gumroad license — and for
// the fleet tester key (see lib/license), which answers tester: true
// so the two kinds of Pro are never confused in any record.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const key = (searchParams.get('key') || '').trim();
  if (!key) return NextResponse.json({ valid: false, tester: false });
  const { tier, tester } = await resolveTierDetail(key, clientIp(request));
  return NextResponse.json({ valid: tier === 'paid', tester });
}
