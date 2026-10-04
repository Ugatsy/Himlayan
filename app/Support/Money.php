<?php

namespace App\Support;

/**
 * Single formatter for every peso amount this app renders.
 *
 * Money used to be formatted ad-hoc at ~20 call sites in four conventions:
 * `₱` + number_format() in notifications and the rental breakdowns, an ASCII
 * `P` prefix in the printed contracts, `P` glued to the number with no space in
 * a fourth place, and four activity-log strings that interpolated the raw float
 * so `4500` printed as `₱4500` instead of `₱4,500.00`. Those logs are the audit
 * trail, so the inconsistency was permanent rather than cosmetic.
 *
 * Every amount is Philippine pesos — there is no other currency in the schema —
 * so the symbol is fixed here rather than configured. All money is written
 * with 2 decimals; whole-peso call sites (lot totals) pass 0.
 */
class Money
{
    /** The peso sign. Not "P": the printed contracts and the app UI must match. */
    public const SYMBOL = '₱';

    /** Rendered where an amount is genuinely unknown, so it is never a false ₱0.00. */
    public const UNKNOWN = '—';

    /**
     * Format as `₱4,500.00`. Returns an empty string when the amount is absent or
     * not numeric — callers that must distinguish "unknown" from zero should use
     * formatUnknown() so the UI shows a dash instead of a blank.
     */
    public static function format(float|int|string|null $amount, int $decimals = 2): string
    {
        $value = self::normalize($amount);

        if ($value === null) {
            return '';
        }

        // number_format() keeps the minus in front of the digits, so a naive
        // prefix would read "₱-1,000.00". The sign belongs outside the symbol.
        return ($value < 0 ? '-' : '').self::SYMBOL.number_format(abs($value), $decimals);
    }

    /** Format without the symbol, for table cells that carry the unit in the header. */
    public static function plain(float|int|string|null $amount, int $decimals = 2): string
    {
        $value = self::normalize($amount);

        return $value === null ? '' : number_format($value, $decimals);
    }

    /**
     * Format, falling back to a dash when the amount is absent. A contract
     * imported without pricing has an unknown total, not a free one — never
     * present that as ₱0.00.
     */
    public static function formatUnknown(float|int|string|null $amount, int $decimals = 2): string
    {
        $formatted = self::format($amount, $decimals);

        return $formatted === '' ? self::UNKNOWN : $formatted;
    }

    /**
     * Per-unit rate in an ordinance breakdown ("₱20/yr"): the rate is authored as
     * a whole peso in the ordinance table, so trim the trailing ".00" instead of
     * printing "₱20.00/yr".
     */
    public static function rate(float|int|string|null $amount): string
    {
        $formatted = self::format($amount, 2);

        if ($formatted === '') {
            return '';
        }

        return str_ends_with($formatted, '.00')
            ? substr($formatted, 0, -3)
            : $formatted;
    }

    private static function normalize(float|int|string|null $amount): ?float
    {
        if ($amount === null) {
            return null;
        }

        return is_numeric($amount) ? (float) $amount : null;
    }
}