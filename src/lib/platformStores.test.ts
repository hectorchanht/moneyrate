// Platform-separation seam (canon Dawn-App-Playbook §A): a KV binding added to
// wrangler.jsonc must be declared in platform-stores.json with a verdict in the
// same change. Without this, only agent-board's 15-minute gate notices.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

type Store = { kind: string; name: string; ok?: string; single?: string; source?: object };

it('every KV binding is declared with a verdict, and none is stale', () => {
  const wrangler = readFileSync('wrangler.jsonc', 'utf8');
  const kv = wrangler.match(/"kv_namespaces"\s*:\s*\[([^\]]*)\]/)?.[1] ?? '';
  const bindings = [...kv.matchAll(/"binding"\s*:\s*"([^"]+)"/g)].map((m) => m[1]);
  const { stores } = JSON.parse(readFileSync('platform-stores.json', 'utf8')) as { stores: Store[] };
  const declared = stores.filter((s) => s.kind === 'kv' && (s.ok || s.single || s.source)).map((s) => s.name);
  expect(bindings).toContain('NEXT_INC_CACHE_KV');
  expect(declared.sort()).toEqual(bindings.sort());
});
