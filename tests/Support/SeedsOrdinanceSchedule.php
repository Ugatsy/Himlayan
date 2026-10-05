<?php

namespace Tests\Support;

use App\Models\Ordinance;

/**
 * The municipal ordinance schedule (§8.2.2) as database rows.
 *
 * Pricing reads the ACTIVE row (the open-ended period), so a test that exercises
 * the fee arithmetic needs the whole chronological schedule present — with only
 * one row, "the active period" and "the only period" are indistinguishable and
 * the ordering regression in ActiveOrdinanceRenewalFeeTest cannot be caught.
 *
 * There is deliberately no production seeder for this: `migrate --seed` must
 * leave an empty catalog, and ordinances are entered by an administrator.
 */
trait SeedsOrdinanceSchedule
{
    protected function seedOrdinanceSchedule(): void
    {
        $schedule = [
            [
                'name' => 'Before 2002',
                'start_year' => 1900,
                'end_year' => 2001,
                'new_lot_fee' => null,
                'individual_rate_per_year' => 20,
                'individual_decade_rate' => 200,
                'family_rate_per_sqm' => 8,
                'is_active' => false,
            ],
            [
                'name' => '2002 - 2013',
                'start_year' => 2002,
                'end_year' => 2013,
                'new_lot_fee' => null,
                'individual_rate_per_year' => 70,
                'individual_decade_rate' => 700,
                'family_rate_per_sqm' => 28,
                'is_active' => false,
            ],
            [
                'name' => '2013 - Present',
                'start_year' => 2013,
                'end_year' => null,
                'new_lot_fee' => 2000,
                'individual_rate_per_year' => 200,
                'individual_decade_rate' => 2000,
                'family_rate_per_sqm' => 80,
                'is_active' => true,
            ],
        ];

        foreach ($schedule as $ordinance) {
            Ordinance::create($ordinance);
        }
    }
}