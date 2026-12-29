import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// moneyrate.pages.dev serves the Worker, moneyrate.lol still serves Vercel: only a deploy per push keeps them the same app.
it('every push to master deploys the Worker', () => {
  const yml = readFileSync('.github/workflows/moneyrate-deploy.yml', 'utf8');
  expect(yml).toMatch(/^ {2}push:\n {4}branches: \[master\]$/m);
  // A push has no inputs: each step that deploys must read an empty mode as "deploy".
  expect(yml.match(/inputs\.mode == 'deploy'/g)).toBeNull();
  expect(yml.match(/\(inputs\.mode \|\| 'deploy'\) == 'deploy'/g)?.length).toBeGreaterThanOrEqual(3);
});
