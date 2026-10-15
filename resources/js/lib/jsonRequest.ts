export type JsonApiResponse = {
    ok: boolean;
    status: number;
    body: Record<string, unknown>;
};

/** Server-directed back-pressure pause, clamped so a bad header cannot hang us. */
const MAX_RETRY_AFTER_MS = 2000;

/**
 * Small JSON fetch wrapper for Inertia pages that talk to API-style
 * controllers returning JSON (not Inertia redirects). Attaches the
 * XSRF token cookie as the X-XSRF-TOKEN header Laravel expects.
 *
 * A 429 is retried once after the server's Retry-After — same reasoning as the
 * axios interceptor in bootstrap.ts. These two clients have to agree, or one
 * of them turns a momentary over-budget into a user-visible error.
 */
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

    let response = await send();

    if (response.status === 429 && !isRetry) {
        const seconds = Number.parseFloat(
            response.headers.get('Retry-After') ?? '',
        );
        const ms = Number.isFinite(seconds) ? seconds * 1000 : 250;

        await new Promise((resolve) => {
            window.setTimeout(resolve, Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS));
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
