/**
 * The single peso formatter for the whole UI.
 *
 * Money used to be formatted ad-hoc at ~40 call sites in five conventions:
 * `'₱' + toLocaleString('en-PH', …)` (duplicated six times), a `peso()` helper
 * copy-pasted into two dashboards, an `Intl` currency call in the reports, and —
 * worst — a dozen bare `toLocaleString()` calls with no locale argument. Those
 * last ones resolve against the *browser's* locale, so the same ₱4,500.00
 * rendered as `₱4.500` on a de-DE machine. Pinning en-PH makes the grouping
 * deterministic everywhere.
 *
 * Everything in the schema is Philippine pesos, so the symbol is a constant
 * rather than something to thread through from an API.
 */

/** Mirrors App\Support\Money::SYMBOL. */
export const PESO_SIGN = '₱';

/** Mirrors App\Support\Money::UNKNOWN — an absent amount is unknown, not free. */
const UNKNOWN = '—';

const LOCALE = 'en-PH';

function toNumber(value: number | string | null | undefined): number | null {
    if (value === null || value === undefined || value === '') return null;
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

/**
 * `₱4,500.00`. Returns an empty string for absent/unparseable input so a caller
 * that only ever has real numbers doesn't silently print `₱NaN`.
 */
export function formatPeso(
    value: number | string | null | undefined,
    decimals: number = 2,
): string {
    const parsed = toNumber(value);
    if (parsed === null) return '';
    const formatted = Math.abs(parsed).toLocaleString(LOCALE, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });
    // The sign belongs outside the symbol: -₱1,000.00, not ₱-1,000.00.
    return `${parsed < 0 ? '-' : ''}${PESO_SIGN}${formatted}`;
}

/**
 * Like formatPeso but falls back to `—` when the amount is absent.
 *
 * Use this wherever "unknown" is a real state — a contract imported without
 * pricing has an unknown total, and printing ₱0.00 claims it was free.
 */
export function formatPesoOrDash(
    value: number | string | null | undefined,
    decimals: number = 2,
): string {
    return formatPeso(value, decimals) || UNKNOWN;
}

/**
 * Format without the symbol, for table cells whose header already carries the
 * unit (`₱/yr`).
 */
export function formatAmount(
    value: number | string | null | undefined,
    decimals: number = 2,
): string {
    const parsed = toNumber(value);
    if (parsed === null) return '';
    return parsed.toLocaleString(LOCALE, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });
}

/**
 * Per-unit rate (`₱20/yr`). Ordinance rates are authored as whole pesos, so trim
 * the trailing `.00` instead of printing `₱20.00/yr`.
 */
export function formatPesoRate(
    value: number | string | null | undefined,
): string {
    const formatted = formatPeso(value, 2);
    if (!formatted) return '';
    return formatted.endsWith('.00') ? formatted.slice(0, -3) : formatted;
}