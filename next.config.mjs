/** @type {import('next').NextConfig} */

const isDev = process.env.NODE_ENV !== 'production';

// Content Security Policy.
// - script/style 'unsafe-inline': required by Next.js' inline bootstrap and recharts' inline styles.
// - 'unsafe-eval' in dev only: webpack HMR / react-refresh need it; never shipped to production.
// - connect-src: browser-side SWR hits the rates hosts directly — Frankfurter
//   v2 (api.frankfurter.dev) is the PRIMARY source since the fix-the-API
//   migration, the currency-api mirrors are its fallbacks; the chart route
//   is same-origin. (The Frankfurter host was missing here until step 4 —
//   CSP silently blocked the primary in every browser and the fallbacks
//   masked it.)
// - clarity.ms: allowed for the Microsoft Clarity analytics snippet loaded from /clarity.js.
// - static.cloudflareinsights.com / cloudflareinsights.com: Cloudflare Web Analytics beacon auto-injected by the Cloudflare proxy.
// - us.i.posthog.com / us-assets.i.posthog.com: PostHog (src/lib/analytics.ts) — the SDK fetches remote config and lazy-loads asset scripts from these hosts; without them the CSP silently blocks PostHog's own scripts.
const csp = [
  `default-src 'self'`,
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''} https://www.clarity.ms https://*.clarity.ms https://static.cloudflareinsights.com https://us.i.posthog.com https://us-assets.i.posthog.com`,
  `style-src 'self' 'unsafe-inline'`,
  `worker-src 'self'`,
  `img-src 'self' data:`,
  `font-src 'self'`,
  `connect-src 'self' https://api.frankfurter.dev https://*.currency-api.pages.dev https://cdn.jsdelivr.net https://*.clarity.ms https://cloudflareinsights.com https://us.i.posthog.com https://us-assets.i.posthog.com`,
  `frame-ancestors 'none'`,
  `base-uri 'self'`,
  `object-src 'none'`,
  `form-action 'self'`,
].join('; ');

// If Cloudflare edge HSTS is enabled in the dashboard it takes precedence; keep it matching.
// Manual follow-up: submit the domain at hstspreload.org.
const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig = {
  // `next dev` would write an AGENTS.md, which the Dawn Gate refuses in this repo.
  agentRules: false,
  // The shared Dawn chrome regions ship as raw HTML strings (`?raw`), verbatim.
  webpack: (config) => {
    config.module.rules.push({ resourceQuery: /raw/, type: "asset/source" });
    return config;
  },
  async redirects() {
    return [
      { source: '/:path*', has: [{ type: 'host', value: 'www.moneyrate.lol' }], destination: 'https://moneyrate.lol/:path*', permanent: true },
    ];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
