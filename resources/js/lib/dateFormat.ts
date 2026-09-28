/**
 * Contract/lease date parsing shared by the renewal UI.
 *
 * The API serializes Eloquent date casts as full ISO timestamps
 * (`2021-09-23T00:00:00.000000+08:00`) while computed gate dates stay bare
 * `YYYY-MM-DD`. Normalize to the date part before parsing — naively
 * appending `T00:00:00` to a full timestamp yields an Invalid Date.
 */
export function parseDateOnly(value?: string | null): Date | null {
    if (!value) return null;
    const datePart = value.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;
    const parsed = new Date(`${datePart}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** `MMM d, yyyy` in en-PH, or `—` when absent/unparseable. */
export function formatDateOnly(value?: string | null): string {
    const parsed = parseDateOnly(value);
    return parsed
        ? parsed.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
        : '—';
}
