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
 * Retry a throttled request once, after the server's Retry-After delay.
 *
 * The `/api` group is rate limited (throttle:api, config/rate-limiting.php).
 * A 429 is legitimate back-pressure, not a failure, so it must not surface as
 * one: a single `Promise.all` batch would otherwise take the whole page down
 * because one member of it was briefly over budget. Retrying transparently
 * keeps the limiter's protection while leaving the UI untouched.
 *
 * One retry only — the window is a rolling minute, so a genuine flood still
 * gets the 429 on the second attempt. The delay is capped: a hostile or
 * misconfigured Retry-After must not park the tab's request queue for minutes.
 *
 * "Already retried" is tracked in a WeakSet rather than stamped onto the
 * config object, so nothing is written into a config axios also hands to
 * adapters (and to our own callers) for reading.
 */
const MAX_RETRY_AFTER_MS = 2000;

const alreadyRetried = new WeakSet<object>();

function retryAfterMs(headers: unknown): number {
    const raw =
        (headers as Record<string, string> | undefined)?.['retry-after'] ?? '';
    const seconds = Number.parseFloat(raw);

    // A non-numeric or absent Retry-After gets a short fixed pause rather
    // than an immediate resend, which would just burn the next slot.
    const ms = Number.isFinite(seconds) ? seconds * 1000 : 250;

    return Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS);
}

window.axios.interceptors.response.use(
    (response) => response,
    (error: AxiosError) => {
        const config = error.config;

        if (
            error.response?.status !== 429 ||
            !config ||
            alreadyRetried.has(config)
        ) {
            return Promise.reject(error);
        }

        alreadyRetried.add(config);

        return new Promise((resolve, reject) => {
            window.setTimeout(
                () => window.axios.request(config).then(resolve, reject),
                retryAfterMs(error.response?.headers),
            );
        });
    },
);
