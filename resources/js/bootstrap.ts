import axios from 'axios';
import type { AxiosError } from 'axios';

window.axios = axios;

window.axios.defaults.withCredentials = true;
window.axios.defaults.headers.common['X-Requested-With'] = 'XMLHttpRequest';

/**
 * Laravel's CSRF protection works through the XSRF-TOKEN cookie. Axios
 * automatically sends it as the X-XSRF-TOKEN header on same-origin
 * requests, so the cookie only needs to be readable by JavaScript.
 */
const token: HTMLMetaElement | null = document.head.querySelector(
    'meta[name="csrf-token"]',
);

if (token) {
    window.axios.defaults.headers.common['X-CSRF-TOKEN'] = token.content;
}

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
 * "Already retried" is tracked in a WeakSet rather than stamped onto the
 * config object, so nothing is written into a config axios also hands to
 * adapters (and to our own callers) for reading.
 */
const RETRY_BASE_DELAY_MS = 300;

const alreadyRetried = new WeakSet<object>();

function isRetryable(error: AxiosError): boolean {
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

window.axios.interceptors.response.use(
    (response) => response,
    (error: AxiosError) => {
        const config = error.config;

        if (!config || alreadyRetried.has(config) || !isRetryable(error)) {
            return Promise.reject(error);
        }

        alreadyRetried.add(config);

        return new Promise((resolve, reject) => {
            window.setTimeout(
                () => window.axios.request(config).then(resolve, reject),
                RETRY_BASE_DELAY_MS,
            );
        });
    },
);
