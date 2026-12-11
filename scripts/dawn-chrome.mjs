#!/usr/bin/env node
// Runs the ONE shared Dawn chrome component against this repo. Nothing is copied:
// the current component is fetched from https://dawnstudio.app/lib/dawn-chrome/v1/dawn-chrome.mjs
// on every run, so a canon change not yet synced here fails `check` (and so CI).
//   node scripts/dawn-chrome.mjs check   (dawn-gate CI)
//   node scripts/dawn-chrome.mjs sync    (after editing dawn-chrome.json or a canon change)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const SRC = 'https://dawnstudio.app/lib/dawn-chrome/v1/dawn-chrome.mjs';
const cmd = process.argv[2] || 'check';
const res = await fetch(SRC, { headers: { 'cache-control': 'no-cache', 'user-agent': 'dawn-chrome-check' } });
if (!res.ok) { console.error(`dawn-chrome: cannot fetch ${SRC} (HTTP ${res.status})`); process.exit(1); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dawn-chrome-'));
const f = path.join(dir, 'dawn-chrome.mjs');
fs.writeFileSync(f, await res.text());
const r = spawnSync(process.execPath, [f, cmd, path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')], { encoding: 'utf8' });
fs.rmSync(dir, { recursive: true, force: true });
process.stdout.write(r.stdout || ''); process.stderr.write(r.stderr || '');
// never a silent pass: check must have run and said OK
if (cmd === 'check' && r.status === 0 && !/dawn-chrome: OK/.test(r.stdout || '')) { console.error('dawn-chrome: component did not run'); process.exit(1); }
process.exit(r.status ?? 1);
