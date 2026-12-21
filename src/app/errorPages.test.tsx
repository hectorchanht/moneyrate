// @vitest-environment jsdom
// The two error boundaries: the last thing a visitor sees when a page crashes.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PageError from './error';
import GlobalError from './global-error';

const logged = vi.fn();
beforeEach(() => {
  logged.mockClear();
  vi.spyOn(console, 'error').mockImplementation(logged); // also hides React's <html>-in-<div> warning
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each([['error.tsx', PageError], ['global-error.tsx', GlobalError]])('%s', (_name, Page) => {
  it('logs the error, hides its message, and retries on click', () => {
    const error = new Error('secret detail');
    const reset = vi.fn();
    render(<Page error={error} reset={reset} />);
    expect(screen.getByRole('heading').textContent).toBe('Something went wrong');
    expect(document.body.textContent).not.toContain('secret detail');
    expect(logged).toHaveBeenCalledWith(error);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
