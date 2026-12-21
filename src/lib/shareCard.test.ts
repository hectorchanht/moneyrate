// @vitest-environment jsdom
// Share-as-image: which path runs (share sheet, download, failure) and what is drawn.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shareRateCard } from './shareCard';

const drawn: string[] = [];
const ctx = {
  fillRect: () => {},
  createRadialGradient: () => ({ addColorStop: () => {} }),
  fillText: (t: string) => { drawn.push(t); },
};
const opts = {
  baseCur: 'usd', amount: '100', footerDate: 'Rates as of Dec 18',
  rows: Array.from({ length: 10 }, (_, i) => ({ code: `c${i}`, text: `${i}.00` })),
};
const setShare = (canShare: unknown, share: unknown) => {
  Object.defineProperty(navigator, 'canShare', { value: canShare, configurable: true });
  Object.defineProperty(navigator, 'share', { value: share, configurable: true });
};

beforeEach(() => {
  drawn.length = 0;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => cb(new Blob(['png'])));
  URL.createObjectURL = vi.fn(() => 'blob:card');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'canShare');
  Reflect.deleteProperty(navigator, 'share');
});

describe('shareRateCard', () => {
  it('shares a PNG through the share sheet, drawing at most 8 rows', async () => {
    const share = vi.fn<(data: { files: File[] }) => Promise<void>>(async () => {});
    setShare(() => true, share);
    expect(await shareRateCard(opts)).toBe('shared');
    expect(share.mock.calls[0][0].files[0]).toMatchObject({ name: 'moneyrate-rates.png', type: 'image/png' });
    expect(drawn).toContain('100 USD');
    expect(drawn).toContain('C7');
    expect(drawn).not.toContain('C8');
    expect(drawn).toContain('moneyrate.lol · Rates as of Dec 18');
  });

  it('downloads the file when files cannot be shared, and cleans up the link', async () => {
    setShare(() => false, vi.fn());
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    expect(await shareRateCard(opts)).toBe('downloaded');
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('reports failure, without throwing, on cancel, no canvas or no blob', async () => {
    setShare(() => true, vi.fn(async () => { throw new DOMException('cancelled', 'AbortError'); }));
    expect(await shareRateCard(opts)).toBe('failed');
    vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation((cb) => cb(null));
    expect(await shareRateCard(opts)).toBe('failed');
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    expect(await shareRateCard(opts)).toBe('failed');
  });
});
