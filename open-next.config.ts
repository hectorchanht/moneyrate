import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import kvIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/kv-incremental-cache";
import memoryQueue from "@opennextjs/cloudflare/overrides/queue/memory-queue";

// moneyrate on Cloudflare Workers (Vercel exit, R4 2026-12-21).
// ISR + the fetch Data Cache matter here: /convert/[pair] revalidates hourly and
// src/lib/fxRates.ts caches the FX table with `next.revalidate`. A KV-backed
// incremental cache keeps those entries across isolates; the memory queue runs
// time-based revalidation in the isolate that served the stale hit.
export default defineCloudflareConfig({
  incrementalCache: kvIncrementalCache,
  queue: memoryQueue,
});
