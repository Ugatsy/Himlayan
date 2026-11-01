import type { AxiosError, AxiosResponse } from 'axios';

/**
 * Retry a transient failure once, with a short backoff.
 *
 * A 429 is deliberately NOT retried. It used to be (after a clamped
 * Retry-After), but when the client is already over budget a retry is just a
 * second spend against the same exhausted bucket — and a page that fires a
 * batch of writes turns one over-budget moment into a self-sustaining storm
 * of 429s. Back-pressure belongs at the source: debounced writers, coalesced
 * PUTs, and raised budgets in `config/rate-limiting.php`. The interceptor's
 * only job here is to absorb a blip the user should never see.
 *
 * Retried: network failures (no response at all) and 5xx. One attempt only —
 * a second retry would double the load on a server that is already struggling.
 * Not retried: every 4xx, including 429.
 *
 * "Already retried" is stamped directly onto the config object as a custom
 * property, not tracked in a side WeakSet keyed by object identity.
 *
 * It used to be a WeakSet. That assumed the config object `instance
 * .request(config)` resends is the same object reference the next failure's
 * `error.config` comes back as — it is not: axios builds a new merged config
 * for the retried call, so `alreadyRetried.has(config)` was false on every
 * single failure, including the retry's own. The guard never engaged, and a
 * persistently-failing request (an aborted connection, a real 500) was
 * resent every `RETRY_BASE_DELAY_MS` forever — a plot drag save that failed
 * once retried itself indefinitely, visible in a real browser as the same
 * request firing roughly every 300ms with no end. A plain property survives
 * the merge because axios's config merge copies unknown keys through, so it
 * is actually readable from the request that comes back.
 */
export const RETRY_BASE_DELAY_MS = 300;

export interface RetryableConfig {
    _himlayanRetried?: boolean;
}

export function isRetryable(error: Pick<AxiosError, 'response'>): boolean {
    // No response at all — the request never completed (DNS blip, socket
    // reset, offline moment). Safe to resend: the server never saw it.
    if (!error.response) {
        return true;
    }

    // 5xx is the server saying "I failed, try again later". 4xx (validation,
    // auth, and especially 429) is the server saying "no" — resending the
    // identical request changes nothing.
    return error.response.status >= 500 && error.response.status <= 599;
}

/** Minimal shape this needs from an axios instance — just enough to attach
 *  the interceptor and resend a failed request, so a test double does not
 *  have to implement the rest of axios. */
export interface RetryableAxiosInstance {
    interceptors: {
        response: {
            use(
                onFulfilled: (response: AxiosResponse) => AxiosResponse | Promise<AxiosResponse>,
                onRejected: (error: AxiosError) => unknown,
            ): number;
        };
    };
    request(config: unknown): Promise<unknown>;
}

/** Attaches the single-retry-on-transient-failure interceptor to the given
 *  axios instance (production code always passes `window.axios`, which
 *  structurally satisfies this narrower shape). */
export function attachRetryInterceptor(instance: RetryableAxiosInstance): void {
    instance.interceptors.response.use(
        (response) => response,
        (error: AxiosError) => {
            const config = error.config as (typeof error.config & RetryableConfig) | undefined;

            if (!config || config._himlayanRetried || !isRetryable(error)) {
                return Promise.reject(error);
            }

            config._himlayanRetried = true;

            return new Promise((resolve, reject) => {
                setTimeout(
                    () => instance.request(config).then(resolve, reject),
                    RETRY_BASE_DELAY_MS,
                );
            });
        },
    );
}
