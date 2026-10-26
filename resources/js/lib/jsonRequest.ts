export type JsonApiResponse = {
    ok: boolean;
    status: number;
    body: Record<string, unknown>;
};

/**
 * Small JSON fetch wrapper for Inertia pages that talk to API-style
 * controllers returning JSON (not Inertia redirects). Attaches the
 * XSRF token cookie as the X-XSRF-TOKEN header Laravel expects.
 *
 * Transient failures are retried once with a short backoff — same policy as
 * the axios interceptor in bootstrap.ts. These two clients have to agree, or
 * one of them turns a momentary outage into a user-visible error while the
 * other shrugs it off.
 *
 * A 429 is deliberately NOT retried (see bootstrap.ts): resending against an
 * exhausted budget is what turns a brief overage into a request storm.
 * Retried: network failures and 5xx. One attempt only.
 */
const RETRY_BASE_DELAY_MS = 300;

function isRetryableStatus(status: number): boolean {
    return status >= 500 && status <= 599;
}

export async function jsonRequest(
    url: string,
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    body?: Record<string, unknown>,
    isRetry = false,
): Promise<JsonApiResponse> {
    const xsrf = document.cookie
        .split('; ')
        .find((cookie) => cookie.startsWith('XSRF-TOKEN='))
        ?.split('=')[1];

    const send = async (): Promise<Response> =>
        fetch(url, {
            method,
            credentials: 'same-origin',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                ...(xsrf ? { 'X-XSRF-TOKEN': decodeURIComponent(xsrf) } : {}),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });

    let response: Response;
    try {
        response = await send();
    } catch (err) {
        // Network failure — the request never reached the server.
        if (isRetry) throw err;
        await new Promise((resolve) => {
            window.setTimeout(resolve, RETRY_BASE_DELAY_MS);
        });
        response = await send();
    }

    if (isRetryableStatus(response.status) && !isRetry) {
        await new Promise((resolve) => {
            window.setTimeout(resolve, RETRY_BASE_DELAY_MS);
        });
        response = await send();
    }

    const parsed: unknown = await response
        .json()
        .catch(() => ({}) as Record<string, unknown>);

    return {
        ok: response.ok,
        status: response.status,
        body:
            parsed !== null && typeof parsed === 'object'
                ? (parsed as Record<string, unknown>)
                : {},
    };
}

/** Pull a displayable message out of a Laravel `errors` bag. */
export function firstErrorMessage(
    errors: Record<string, unknown> | undefined,
    key: string,
): string | undefined {
    const value = errors?.[key];

    if (typeof value === 'string' && value.trim()) {
        return value;
    }
    if (Array.isArray(value) && typeof value[0] === 'string') {
        return value[0];
    }

    return undefined;
}
