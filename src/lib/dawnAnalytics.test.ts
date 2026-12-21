// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// public/dawn-analytics.js runs on every page. The promises that matter are
// privacy ones: nothing leaves after an opt-out or under Do Not Track.
const source = readFileSync(join(__dirname, '../../public/dawn-analytics.js'), 'utf8');

type DA = {
  init(o: object): void;
  track(event: string, props?: object): void;
  setOptOut(off: boolean): void;
  flush(): void;
};
type Batch = { batch: { event: string; distinct_id: string; properties: Record<string, unknown> }[] };

let sent: Batch[];
let da: DA;
let loaded: DA[] = [];

function load(): DA {
  new Function(source)();
  da = (window as unknown as { DA: DA }).DA;
  loaded.push(da);
  return da;
}
const events = () => sent.flatMap((b) => b.batch.map((e) => e.event));

beforeEach(() => {
  sent = [];
  vi.useFakeTimers();
  // No sendBeacon in jsdom: the module falls back to fetch.
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    return new Response();
  }));
});
afterEach(() => {
  loaded.forEach((d) => d.setOptOut(true)); // silences their window listeners and timers
  loaded = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, 'doNotTrack', { value: null, configurable: true });
});

describe('dawn-analytics.js', () => {
  it('sends queued events with the product slug every 5 seconds', () => {
    load().init({ game: 'moneyrate', type: 'app' });
    da.track('pageview', { page: '/' });
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(5000);
    expect(events()).toEqual(['session_start', 'pageview']);
    expect(sent[0].batch[1].properties).toMatchObject({ game: 'moneyrate', product_type: 'app', page: '/', is_returning: false });
  });

  it('keeps one anonymous id across visits and marks the second as returning', () => {
    load().init({});
    da.flush();
    load().init({});
    da.flush();
    expect(sent[1].batch[0].distinct_id).toBe(sent[0].batch[0].distinct_id);
    expect(sent[1].batch[0].properties.is_returning).toBe(true);
    expect(events().filter((e) => e === 'return_visit')).toHaveLength(1);
  });

  it('sends nothing and stores no id under Do Not Track', () => {
    Object.defineProperty(navigator, 'doNotTrack', { value: '1', configurable: true });
    load().init({});
    da.track('pageview');
    vi.advanceTimersByTime(60_000);
    window.dispatchEvent(new Event('pagehide'));
    expect(sent).toEqual([]);
    expect(localStorage.getItem('dawn-anon-id')).toBeNull();
  });

  it('after an opt-out forgets the id and stays silent, on this page and the next', () => {
    load().init({});
    da.setOptOut(true);
    expect(events()).toEqual(['session_start', 'analytics_optout']);
    expect(localStorage.getItem('dawn-anon-id')).toBeNull();
    sent = [];
    da.track('pageview');
    window.dispatchEvent(new Event('pagehide'));
    load().init({});
    da.track('pageview');
    vi.advanceTimersByTime(60_000);
    expect(sent).toEqual([]);
  });

  // endSession() clears state.enabled before flush(), and flush() returns early when
  // disabled, so the event stays in the queue.
  it.fails('BUG: session_end is sent, once, when the page goes away', () => {
    load().init({});
    vi.advanceTimersByTime(70_000);
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('pagehide'));
    const ends = sent.flatMap((b) => b.batch).filter((e) => e.event === 'session_end');
    expect(ends).toHaveLength(1);
    expect(ends[0].properties.duration_bucket).toBe('60-300');
  });
});
