<?php

namespace Tests\Feature;

use App\Models\Ordinance;
use App\Services\RentalComputationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\Support\SeedsOrdinanceSchedule;
use Tests\TestCase;

/**
 * The renewal price must follow the ordinance in force (the open-ended
 * "active" row). Regression for the schedule-ordering bug where the open-
 * ended row sorted FIRST and `end($rates)` returned the 2002-2013 bracket
 * (₱700 instead of ₱2,000) whenever the ordinances table was populated —
 * which is always the case outside the empty-table test fallback.
 */
class ActiveOrdinanceRenewalFeeTest extends TestCase
{
    use RefreshDatabase;
    use SeedsOrdinanceSchedule;

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    public function test_decade_renewal_uses_active_ordinance_rate(): void
    {
        $this->seedOrdinanceSchedule();

        $service = new RentalComputationService();

        // Individual 10-year renewal = active period's decade rate (₱2,000),
        // NOT the 2002-2013 bracket (₱700).
        self::assertSame(2000.0, $service->computeDecadeRenewal('individual'));
        self::assertNotSame(700.0, $service->computeDecadeRenewal('individual'));

        // Family 10-year renewal = area x active per-sqm/yr rate x 10 years.
        self::assertSame(4800.0, $service->computeDecadeRenewal('family', 6.0));

        // Forward renewal reports the active annual rate.
        $individual = $service->computeForwardRenewal('individual');
        self::assertSame(200.0, $individual['annual_rate']);
        self::assertSame(2000.0, $individual['fee']);

        // Schedule is chronological with the open-ended active period last.
        $rates = RentalComputationService::ratesFor('individual');
        self::assertCount(3, $rates);
        $last = end($rates);
        self::assertNull($last['max_year']);
        self::assertSame(Ordinance::active()?->id, $last['ordinance_id']);
    }

    public function test_back_rent_brackets_by_ordinance_period(): void
    {
        Carbon::setTestNow('2026-06-15 08:00:00');
        $this->seedOrdinanceSchedule();

        $result = (new RentalComputationService())->computeBackRent(1990, 'individual');

        // 1990-2001 (12 yrs x ₱20) + 2002-2013 (12 yrs x ₱70) + 2014-2025
        // (12 yrs x ₱200, the active rate) — not 36 yrs x the active rate.
        self::assertSame(3480.0, $result['fee']);
        self::assertStringContainsString('12 yrs x ₱20/yr', $result['breakdown']);
        self::assertStringContainsString('12 yrs x ₱70/yr', $result['breakdown']);
        self::assertStringContainsString('12 yrs x ₱200/yr', $result['breakdown']);
        self::assertNotSame(7200.0, $result['fee']);
    }
}
