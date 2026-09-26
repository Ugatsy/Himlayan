export type JsonApiResponse = {
    ok: boolean;
    status: number;
    body: Record<string, unknown>;
};

/**
 * Small JSON fetch wrapper for Inertia pages that talk to API-style
 * controllers returning JSON (not Inertia redirects). Attaches the
 * XSRF token cookie as the X-XSRF-TOKEN header Laravel expects.
 */
export async function jsonRequest(
    url: string,
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    body?: Record<string, unknown>,
): Promise<JsonApiResponse> {
    const xsrf = document.cookie
        .split('; ')
        .find((cookie) => cookie.startsWith('XSRF-TOKEN='))
        ?.split('=')[1];

    const response = await fetch(url, {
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
