import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachRetryInterceptor, isRetryable, RETRY_BASE_DELAY_MS, type RetryableAxiosInstance } from './httpRetry';
import type { AxiosError } from 'axios';

/**
 * Regression coverage for the uncontrolled-retry-loop bug: a failed plot
 * drag save fired the identical request roughly every 300ms indefinitely,
 * confirmed in a real browser with both an aborted network request and a
 * real HTTP 500 response (9+ identical requests observed before this fix).
 *
 * Root cause: the "already retried" guard was a WeakSet keyed on the
 * error's `config` object. `instance.request(config)` builds a new merged
 * config for the resend, so the retried request's own failure came back
 * with a *different* config object — the WeakSet never recognised it, and
 * every failure (including the retry's own) looked unretried. The fix
 * stamps the flag directly onto the config object, which survives the
 * merge.
 */

function makeError(overrides: { status?: number; config?: Record<string, unknown> } = {}): AxiosError {
  const config = overrides.config ?? { method: 'put', url: '/api/plots/bulk' };
  return {
    config,
    response: overrides.status !== undefined ? ({ status: overrides.status } as AxiosError['response']) : undefined,
    isAxiosError: true,
    toJSON: () => ({}),
    name: 'AxiosError',
    message: 'mock',
  } as unknown as AxiosError;
}

describe('isRetryable', () => {
  it('retries a response-less network failure', () => {
    expect(isRetryable(makeError())).toBe(true);
  });

  it('retries a 500', () => {
    expect(isRetryable(makeError({ status: 500 }))).toBe(true);
  });

  it('retries a 503', () => {
    expect(isRetryable(makeError({ status: 503 }))).toBe(true);
  });

  it('does not retry a 429 (an exhausted rate-limit budget, not a blip)', () => {
    expect(isRetryable(makeError({ status: 429 }))).toBe(false);
  });

  it('does not retry a 422 validation error', () => {
    expect(isRetryable(makeError({ status: 422 }))).toBe(false);
  });

  it('does not retry a 404', () => {
    expect(isRetryable(makeError({ status: 404 }))).toBe(false);
  });
});

describe('attachRetryInterceptor', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A fake axios instance whose `request()` always fails the same way,
   *  routed back through the registered interceptor — exactly the loop a
   *  real axios instance drives when a retried request fails again. */
  function makeAlwaysFailingAxios(failure: () => AxiosError) {
    let errorHandler: (error: AxiosError) => unknown = () => {};
    const requestConfigs: unknown[] = [];

    const instance: RetryableAxiosInstance = {
      interceptors: {
        response: {
          use: (_onFulfilled, onRejected) => {
            errorHandler = onRejected;
            return 0;
          },
        },
      },
      request: vi.fn((config: unknown) => {
        requestConfigs.push(config);
        return Promise.resolve(errorHandler(failure()));
      }),
    };

    attachRetryInterceptor(instance);
    return { instance, requestConfigs, errorHandler: () => errorHandler };
  }

  it('retries a persistently-failing request exactly once, not indefinitely', async () => {
    const config: Record<string, unknown> = { method: 'put', url: '/api/plots/bulk' };
    const { instance, requestConfigs } = makeAlwaysFailingAxios(() => makeError({ config }));

    // Drive it the way production code does: one call that fails, enters
    // the retry path, and the resend it schedules fails again too. Not
    // awaited before the timers run — the retry is parked behind a real
    // `setTimeout`, so awaiting it first would deadlock against the fake
    // clock.
    const pending = instance.request(config).catch(() => {});
    await vi.runAllTimersAsync();
    await pending;

    // Exactly one retry attempt: the original call plus the one resend
    // `attachRetryInterceptor` schedules — never more, however many times
    // the resend itself keeps failing.
    expect(requestConfigs.length).toBe(2);
    expect(config._himlayanRetried).toBe(true);
  });

  it('a config already marked retried is never retried again', async () => {
    const config: Record<string, unknown> = { method: 'put', url: '/api/plots/bulk', _himlayanRetried: true };
    const { instance, requestConfigs } = makeAlwaysFailingAxios(() => makeError({ config }));

    await instance.request(config).catch(() => {});
    await vi.runAllTimersAsync();

    // Already-retried config: the interceptor must reject immediately
    // without scheduling another resend.
    expect(requestConfigs.length).toBe(1);
  });

  it('does not retry a non-retryable failure at all', async () => {
    const config: Record<string, unknown> = { method: 'put', url: '/api/plots/bulk' };
    const { instance, requestConfigs } = makeAlwaysFailingAxios(() => makeError({ status: 422, config }));

    await instance.request(config).catch(() => {});
    await vi.runAllTimersAsync();

    expect(requestConfigs.length).toBe(1);
    expect(config._himlayanRetried).toBeUndefined();
  });

  it('a retry that succeeds resolves the original caller, not just the resend', async () => {
    const config: Record<string, unknown> = { method: 'put', url: '/api/plots/bulk' };
    let failedOnce = false;

    const instance: RetryableAxiosInstance = {
      interceptors: {
        response: {
          use: (_onFulfilled, onRejected) => {
            (instance as any)._errorHandler = onRejected;
            return 0;
          },
        },
      },
      request: vi.fn((cfg: unknown) => {
        if (!failedOnce) {
          failedOnce = true;
          return Promise.resolve((instance as any)._errorHandler(makeError({ config: cfg as Record<string, unknown> })));
        }
        return Promise.resolve({ data: { success: true } });
      }),
    };
    attachRetryInterceptor(instance);

    const resultPromise = instance.request(config).catch((e) => e);
    await vi.runAllTimersAsync();
    const result = await resultPromise;

    expect(result).toEqual({ data: { success: true } });
    expect((instance.request as ReturnType<typeof vi.fn>).mock.calls.length).toBe(2);
  });
});
