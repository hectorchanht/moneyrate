// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const posthog = vi.hoisted(() => ({ init: vi.fn(), register: vi.fn(), capture: vi.fn() }));
vi.mock('posthog-js', () => ({ default: posthog }));

const load = async () => {
  vi.resetModules();
  return import('./analytics');
};

describe('analytics', () => {
  beforeEach(() => {
    Object.values(posthog).forEach((f) => f.mockReset());
  });

  it('starts once, with autocapture and session recording off, tagged as moneyrate', async () => {
    const { initAnalytics } = await load();
    initAnalytics();
    initAnalytics();
    expect(posthog.init).toHaveBeenCalledTimes(1);
    expect(posthog.init.mock.calls[0][1]).toMatchObject({ autocapture: false, disable_session_recording: true });
    expect(posthog.register).toHaveBeenCalledWith({ app: 'moneyrate' });
  });

  it('drops events before init, and never throws into the app after it', async () => {
    const { initAnalytics, track } = await load();
    track('early');
    expect(posthog.capture).not.toHaveBeenCalled();
    initAnalytics();
    posthog.capture.mockImplementation(() => { throw new Error('blocked'); });
    expect(() => track('late')).not.toThrow();
    expect(posthog.capture).toHaveBeenCalledWith('late', undefined);
  });

  it.each([
    [NaN, 'unknown'], [Infinity, 'unknown'], [0, '0'], [0.5, '<1'], [1, '1-10'], [10, '10-100'],
    [-50, '10-100'], [100, '100-1000'], [1000, '1k-10k'], [10_000, '10k+'],
  ])('amountBucket(%d) logs the range %s, not the amount', async (amount, bucket) => {
    const { amountBucket } = await load();
    expect(amountBucket(amount)).toBe(bucket);
  });
});
