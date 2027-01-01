import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config.mjs';

describe('moneyrate hosts on the Worker', () => {
  it('sends www to the apex, which the Vercel project used to do', async () => {
    const [www] = await nextConfig.redirects();
    expect(www).toMatchObject({ has: [{ type: 'host', value: 'www.moneyrate.lol' }], destination: 'https://moneyrate.lol/:path*', permanent: true });
  });
});
