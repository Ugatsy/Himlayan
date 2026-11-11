<?php

namespace App\Services;

use App\Models\Ordinance;
use App\Models\Setting;
use App\Support\Money;

class RentalComputationService
{
    public const NEW_LOT_FEE = 2000;

    /** Standard contract term (years) used when pricing a new burial lot. */
    public const DEFAULT_CONTRACT_YEARS = 10;

    public const ORDINANCE_PERIODS = [
        'pre_2002'     => ['label' => 'Before 2002', 'max_year' => 2001],
        '2002_2013'    => ['label' => '2002 - 2013', 'max_year' => 2013],
        '2013_present' => ['label' => '2013 - Present', 'max_year' => null],
    ];

    public const INDIVIDUAL_RATES = [
        ['max_year' => 2001, 'annual' => 20, 'decade' => 200],
        ['max_year' => 2013, 'start_year' => 2002, 'annual' => 70, 'decade' => 700],
        ['max_year' => null, 'start_year' => 2013, 'annual' => 200, 'decade' => 2000],
    ];

    public const FAMILY_RATES = [
        ['max_year' => 2001, 'annual' => 8],
        ['max_year' => 2013, 'start_year' => 2002, 'annual' => 28],
        ['max_year' => null, 'start_year' => 2013, 'annual' => 80],
    ];

    /**
     * Fee for a newly established lot (§8.2.2a): P2,000 renewable every 10
     * years — i.e. the ACTIVE period's individual 10-year (decade) rate.
     * Falls back to the row's legacy new_lot_fee column, then Settings,
     * then the built-in default.
     */
    public static function newLotFee(): float
    {
        $active = Ordinance::active();

        if ($active !== null && $active->individual_decade_rate !== null) {
            return (float) $active->individual_decade_rate;
        }

        if ($active !== null && $active->new_lot_fee !== null) {
            return (float) $active->new_lot_fee;
        }

        $value = Setting::get('fees.new_lot_fee');

        return $value !== null && is_numeric($value) ? (float) $value : (float) self::NEW_LOT_FEE;
    }

    /**
     * All ordinance schedule rows from the database, ordered oldest first —
     * closed periods chronologically, the open-ended ACTIVE period last, so
     * `end(rates)` is always the ordinance currently in force (this is what
     * the forward-renewal fee and the back-rent bracket walk rely on).
     *
     * @return array<int, array{ordinance: Ordinance, max_year: int|null}>
     */
    private static function ordinanceSchedule(): array
    {
        return Ordinance::query()
            ->orderByRaw('end_year IS NULL, end_year ASC')
            ->get()
            ->map(fn (Ordinance $o) => ['ordinance' => $o, 'max_year' => $o->end_year])
            ->all();
    }

    /**
     * Ordinance rate table for a lot type, resolved from the `ordinances`
     * table with fallback to the built-in constants when the table is empty.
     *
     * @return array<int, array<string, int|null>>
     */
    public static function ratesFor(string $lotType): array
    {
        $defaults = $lotType === 'family' ? self::FAMILY_RATES : self::INDIVIDUAL_RATES;

        $schedule = self::ordinanceSchedule();
        if ($schedule === []) {
            return $defaults;
        }

        return array_map(function (array $entry) use ($lotType) {
            /** @var Ordinance $o */
            $o = $entry['ordinance'];

            return [
                'max_year' => $o->end_year,
                'start_year' => $o->start_year,
                'label' => $o->name,
                'annual' => $lotType === 'family'
                    ? (float) $o->family_rate_per_sqm
                    : (float) $o->individual_rate_per_year,
                'decade' => $lotType === 'family' ? null
                    : ($o->individual_decade_rate !== null ? (float) $o->individual_decade_rate : null),
                'ordinance_id' => $o->id,
            ];
        }, $schedule);
    }

    public static function ordinancePeriods(): array
    {
        return self::ORDINANCE_PERIODS;
    }

    /**
     * Ordinance sale rate per square meter per year for family lots, taken
     * from the active `ordinances` row (open-ended period).
     */
    public static function familyLotRatePerSqm(): float
    {
        return (float) self::rateForPeriod('2013_present', 'family')['annual'];
    }

    /**
     * Compute a burial lot's ordinance price from its BUSINESS dimensions.
     *
     * Individual lots use the active ordinance's fixed new-lot fee
     * (standard 1 m x 2 m lot). Family lots follow the ordinance schedule
     * over the default 10-year contract: area x years x the ACTIVE row's
     * per-sqm/yr family rate — e.g. 6 sqm x 10 yrs x P80 = P4,800.
     *
     * @return array{price: float, reference: string, ordinance_id: int|null}
     */
    public static function computeLotPrice(string $lotKind, ?float $widthM = null, ?float $lengthM = null): array
    {
        if ($lotKind === 'family') {
            $area = ($widthM ?? 0) * ($lengthM ?? 0);
            $active = Ordinance::active();
            $ratePerSqmYear = self::familyLotRatePerSqm();
            $years = self::DEFAULT_CONTRACT_YEARS;
            $price = round($area * $years * $ratePerSqmYear, 2);

            return [
                'price' => $price,
                'reference' => sprintf(
                    'ordinance #%s %s: %.2f sqm x %d yrs x %s/sqm/yr',
                    $active?->id ?? '-',
                    $active?->periodLabel() ?? 'n/a',
                    $area,
                    $years,
                    Money::rate($ratePerSqmYear).'/sqm/yr'
                ),
                'ordinance_id' => $active?->id,
            ];
        }

        $fee = self::newLotFee();
        $active = Ordinance::active();

        return [
            'price' => $fee,
            'reference' => sprintf(
                'ordinance #%s %s: individual fixed new-lot fee',
                $active?->id ?? '-',
                $active?->periodLabel() ?? 'n/a'
            ),
            'ordinance_id' => $active?->id,
        ];
    }

    /**
     * Full current fee configuration (new-lot fee + per-period rate tables),
     * merged with defaults. Used by the Settings page to render and save.
     *
     * @return array{new_lot_fee: float, individual_rates: array<int, array<string, int|null>>, family_rates: array<int, array<string, int|null>>}
     */
    public static function fees(): array
    {
        return [
            // false = the ordinances table is empty and every rate below is the
            // built-in fallback; the Ordinance page warns until it is saved.
            'is_saved' => Ordinance::query()->exists(),
            'new_lot_fee' => self::newLotFee(),
            'default_contract_years' => self::DEFAULT_CONTRACT_YEARS,
            'family_lot_rate_per_sqm' => self::familyLotRatePerSqm(),
            'individual_rates' => self::ratesFor('individual'),
            'family_rates' => self::ratesFor('family'),
        ];
    }

    public static function rateForPeriod(string $ordinancePeriod, string $lotType): array
    {
        $period = self::ORDINANCE_PERIODS[$ordinancePeriod] ?? self::ORDINANCE_PERIODS['2013_present'];
        $rates = self::ratesFor($lotType);

        foreach ($rates as $rate) {
            $rateMaxYear = $rate['max_year'] ?? null;
            if (($period['max_year'] === null && $rateMaxYear === null)
                || ($period['max_year'] !== null && $rateMaxYear === $period['max_year'])) {
                return $rate;
            }
        }

        return end($rates);
    }

    public function computeRenewalByOrdinance(string $ordinancePeriod, string $lotType, ?float $area = null, int $termYears = 10): array
    {
        $rate = self::rateForPeriod($ordinancePeriod, $lotType);
        $isFamily = $lotType === 'family';

        if ($isFamily) {
            $annual = round(($area ?? 1) * $rate['annual'], 2);
            $total = round($annual * $termYears, 2);
            $breakdown = number_format($area ?? 1, 2).' sqm x '.Money::rate($rate['annual']).'/sqm/yr x '.$termYears.' yrs = '.Money::format($total);
        } else {
            $annual = (float) $rate['annual'];
            $total = $annual * $termYears;
            $breakdown = Money::rate($annual).'/yr x '.$termYears.' yrs = '.Money::format($total);
        }

        return [
            'type' => 'renewal',
            'ordinance_period' => $ordinancePeriod,
            'fee' => $total,
            'years' => $termYears,
            'annual' => $annual,
            'annual_rate' => (float) $rate['annual'],
            'breakdown' => $breakdown,
        ];
    }

    public function computeBackRent(int $yearEstablished, string $lotType, ?float $area = null): array
    {
        $currentYear = (int) now()->year;

        if ($yearEstablished >= $currentYear) {
            $fee = self::newLotFee();

            return [
                'type' => 'new',
                'fee' => $fee,
                'years' => 10,
                'annual_rate' => null,
                'breakdown' => 'New lot fee: '.Money::format($fee),
            ];
        }

        $isFamily = $lotType === 'family';
        $yearsOccupied = $currentYear - $yearEstablished;
        $rates = self::ratesFor($lotType);

        $total = 0;
        $remainingYears = $yearsOccupied;
        $breakdownParts = [];
        $currentCheckYear = $yearEstablished;

        foreach ($rates as $rate) {
            if ($remainingYears <= 0) {
                break;
            }

            $rateEndYear = $rate['max_year'] ?? $currentYear;
            $yearsInBracket = min($remainingYears, $rateEndYear - $currentCheckYear + 1);
            if ($yearsInBracket <= 0) {
                $currentCheckYear = $rateEndYear + 1;
                continue;
            }

            if ($isFamily) {
                $bracketTotal = $area * $yearsInBracket * $rate['annual'];
                $breakdownParts[] = number_format($area, 2).' sqm x '.$yearsInBracket.' yrs x '.Money::rate($rate['annual']).'/yr = '.Money::format($bracketTotal);
            } else {
                $bracketTotal = $yearsInBracket * $rate['annual'];
                $breakdownParts[] = $yearsInBracket.' yrs x '.Money::rate($rate['annual']).'/yr = '.Money::format($bracketTotal);
            }

            $total += $bracketTotal;
            $remainingYears -= $yearsInBracket;
            $currentCheckYear = $rateEndYear + 1;
        }

        return [
            'type' => 'back_rent',
            'fee' => round($total, 2),
            'years' => $yearsOccupied,
            'annual_rate' => null,
            'breakdown' => implode(' + ', $breakdownParts).' = '.Money::format(round($total, 2)),
        ];
    }

    public function computeForwardRenewal(string $lotType, ?float $area = null, int $termYears = 10): array
    {
        $isFamily = $lotType === 'family';
        $rates = self::ratesFor($lotType);

        // The renewal price is based on the ACTIVE ordinance (the open-ended
        // period) — pick it explicitly rather than trusting the schedule
        // order, with the latest closed period as a defensive fallback.
        $currentRates = collect($rates)->firstWhere('max_year', null) ?? end($rates);

        if ($isFamily) {
            $annual = round(($area ?? 1) * $currentRates['annual'], 2);
            $total = round($annual * $termYears, 2);
            $breakdown = number_format($area ?? 1, 2).' sqm x '.Money::rate($currentRates['annual']).'/sqm/yr x '.$termYears.' yrs = '.Money::format($total);
        } else {
            $annual = (float) $currentRates['annual'];
            $total = $annual * $termYears;
            $breakdown = Money::rate($annual).'/yr x '.$termYears.' yrs = '.Money::format($total);
        }

        return [
            'type' => 'forward_renewal',
            'fee' => $total,
            'years' => $termYears,
            'annual' => $annual,
            'annual_rate' => (float) $currentRates['annual'],
            'breakdown' => $breakdown,
        ];
    }

    public function compute(int $yearEstablished, string $lotType, ?float $area = null): array
    {
        $currentYear = (int) now()->year;

        if ($yearEstablished >= $currentYear) {
            $fee = self::newLotFee();

            return [
                'type' => 'new',
                'fee' => $fee,
                'years' => 10,
                'annual' => null,
                'breakdown' => 'New lot fee: '.Money::format($fee),
            ];
        }

        return $this->computeBackRent($yearEstablished, $lotType, $area);
    }

    public function computeDecadeRenewal(string $lotType, ?float $area = null): float
    {
        return $this->computeForwardRenewal($lotType, $area, 10)['fee'];
    }
}
