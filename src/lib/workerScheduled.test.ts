import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cronTrigger from './cronTrigger';

// worker.ts is the only thing that runs the daily alert cron on Cloudflare.
// It imports the OpenNext bundle, which exists only after a build, so compile
// the real file and hand it a stand-in for that one import.
const openNext = { fetch: vi.fn() };

type Worker = {
  fetch: unknown;
  scheduled(event: unknown, env: object, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void>;
};
function loadWorker(): Worker {
  const source = readFileSync(join(__dirname, '../../worker.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const modules: Record<string, unknown> = {
    './.open-next/worker.js': { __esModule: true, default: openNext },
    './src/lib/cronTrigger': cronTrigger,
  };
  const exports: { default?: Worker } = {};
  new Function('exports', 'require', outputText)(exports, (id: string) => {
    if (!(id in modules)) throw new Error(`worker.ts imports ${id}: add it to this test`);
    return modules[id];
  });
  return exports.default!;
}

async function runCron(env: object) {
  const worker = loadWorker();
  const jobs: Promise<unknown>[] = [];
  await worker.scheduled({}, env, { waitUntil: (p) => void jobs.push(p) });
  expect(jobs).toHaveLength(1);
  return jobs[0];
}

describe('worker.ts', () => {
  beforeEach(() => {
    openNext.fetch.mockReset();
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('hands HTTP traffic straight to OpenNext', () => {
    expect(loadWorker().fetch).toBe(openNext.fetch);
  });

  it('scheduled calls the alerts cron with the secret and passes env through', async () => {
    openNext.fetch.mockResolvedValue(new Response('{"checked":0}'));
    const env = { CRON_SECRET: 's3' };
    await runCron(env);
    expect(openNext.fetch).toHaveBeenCalledTimes(1);
    const [request, passedEnv] = openNext.fetch.mock.calls[0];
    expect(request.url).toBe('https://moneyrate.lol/api/alerts/cron');
    expect(request.headers.get('authorization')).toBe('Bearer s3');
    expect(passedEnv).toBe(env);
  });

  it.each([401, 503, 500])('a %i from the cron route fails the run instead of passing quietly', async (status) => {
    openNext.fetch.mockResolvedValue(new Response('nope', { status }));
    await expect(runCron({})).rejects.toThrow(`alerts cron ${status}: nope`);
  });
});
