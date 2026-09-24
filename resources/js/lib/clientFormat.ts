/**
 * Structural subsets of Client so any client-shaped payload
 * (full Client, local list row types, API records) can be formatted
 * without duplicating name/address rules across components.
 */
export interface ClientNameSource {
    full_name?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    middle_name?: string | null;
}

export interface ClientAddressSource {
    address?: string | null;
    address_no?: string | null;
    street?: string | null;
    barangay?: string | null;
    municipality?: string | null;
}

/**
 * Display name: prefer normalized name fields
 * ("last, first I." from first_name/last_name/middle_name), fall back to
 * the legacy free-text full_name for imported/incomplete records.
 */
export function formatClientName(client?: ClientNameSource | null): string {
    if (!client) return '';
    const last = client.last_name?.trim() ?? '';
    const first = client.first_name?.trim() ?? '';
    if (last && first) {
        const initial = formatMiddleName(client.middle_name);
        return initial ? `${last}, ${first} ${initial}` : `${last}, ${first}`;
    }
    return (client.full_name ?? '').trim();
}

/**
 * Display form of a middle name: first letter only + period ("Maria" → "M.").
 * Full middle names are stored; only the initial is ever shown.
 */
export function formatMiddleName(middle?: string | null): string {
    const value = (middle ?? '').trim().replace(/\.+$/, '');
    if (!value) return '';
    return `${value.charAt(0).toUpperCase()}.`;
}

/**
 * Display address: legacy free-text address wins when present,
 * otherwise build from normalized columns (address_no, street, barangay,
 * municipality) with empty/null parts filtered out.
 */
export function formatClientAddress(client?: ClientAddressSource | null): string {
    if (!client) return '';
    const legacy = client.address?.trim() ?? '';
    if (legacy) return legacy;
    return [client.address_no, client.street, client.barangay, client.municipality]
        .map((part) => (part ?? '').trim())
        .filter(Boolean)
        .join(', ');
}
