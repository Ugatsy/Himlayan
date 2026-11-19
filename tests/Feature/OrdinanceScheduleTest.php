<?php

namespace Tests\Feature;

use App\Models\Ordinance;
use App\Models\Plot;
use App\Models\User;
use App\Services\RentalComputationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\SeedsOrdinanceSchedule;
use Tests\TestCase;

/**
 * PUT /api/ordinance: rows are matched by id (plots trace their price to an
 * ordinance id), the schedule is validated as a whole, and in-use periods
 * cannot be deleted.
 */
class OrdinanceScheduleTest extends TestCase
{
    use RefreshDatabase, SeedsOrdinanceSchedule;

    private User $cemeteryAdmin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedOrdinanceSchedule();
        $this->cemeteryAdmin = User::create([
            'name' => 'Ordinance Clerk',
            'email' => 'ordinance-clerk@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
            'is_active' => true,
        ]);
    }

    /** The seeded schedule as a payload, oldest first. @return array<int, array<string, mixed>> */
    private function currentPeriods(): array
    {
        return Ordinance::query()->orderByRaw('end_year IS NULL, end_year')->get()
            ->map(fn (Ordinance $o): array => [
                'id' => $o->id,
                'name' => $o->name,
                'start_year' => $o->start_year,
                'end_year' => $o->end_year,
                'individual_rate_per_year' => $o->individual_rate_per_year,
                'individual_decade_rate' => $o->individual_decade_rate,
                'family_rate_per_sqm' => $o->family_rate_per_sqm,
            ])->all();
    }

    /** @param  array<int, array<string, mixed>>  $periods */
    private function save(array $periods): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs($this->cemeteryAdmin)->putJson('/api/ordinance', ['periods' => $periods]);
    }

    public function test_enacting_a_new_ordinance_closes_the_old_row_instead_of_overwriting_it(): void
    {
        $periods = $this->currentPeriods();
        $oldCurrentId = $periods[2]['id'];
        $plot = Plot::factory()->create(['ordinance_id' => $oldCurrentId]);

        // What the page sends: old Present closed at year-1, its stale
        // "2013 - Present" name cleared, and a new blank-named row.
        $periods[2]['end_year'] = 2025;
        $periods[2]['name'] = '';
        $periods[] = [
            'start_year' => 2026, 'end_year' => null, 'name' => '',
            'individual_rate_per_year' => 300, 'individual_decade_rate' => null, 'family_rate_per_sqm' => 100,
        ];

        $this->save($periods)->assertOk();

        $old = Ordinance::findOrFail($oldCurrentId);
        $this->assertSame(2025, $old->end_year);
        $this->assertSame('2013 - 2025', $old->name);
        $this->assertSame(200.0, $old->individual_rate_per_year, 'the old ordinance keeps its own rates');
        $this->assertFalse($old->is_active);
        $this->assertSame($oldCurrentId, $plot->fresh()->ordinance_id);

        $active = Ordinance::active();
        $this->assertNotSame($oldCurrentId, $active->id);
        $this->assertSame('2026 - Present', $active->name);
        $this->assertSame(3000.0, $active->individual_decade_rate, 'decade rate defaults to annual x 10');
        $this->assertSame(4, Ordinance::count());
        $this->assertSame(1, Ordinance::where('is_active', true)->count());

        // Pricing follows: renewals use the new ordinance, back rent walks every bracket.
        $this->assertSame(3000.0, (new RentalComputationService())->computeDecadeRenewal('individual'));
        $this->assertTrue(RentalComputationService::fees()['is_saved']);
    }

    public function test_saving_twice_does_not_duplicate_rows(): void
    {
        $this->save($this->currentPeriods())->assertOk();
        $this->save($this->currentPeriods())->assertOk();

        $this->assertSame(3, Ordinance::count());
    }

    public function test_the_schedule_is_validated_as_a_whole(): void
    {
        $twoOpen = $this->currentPeriods();
        $twoOpen[1]['end_year'] = null;
        $this->save($twoOpen)->assertUnprocessable()->assertJsonValidationErrors('periods');

        $overlap = $this->currentPeriods();
        $overlap[2]['start_year'] = 2010; // previous runs until 2013
        $this->save($overlap)->assertUnprocessable()->assertJsonPath('errors.periods.0', '"2013 - Present" starts in 2010, but the previous ordinance runs until 2013.');

        $backwards = $this->currentPeriods();
        $backwards[1]['start_year'] = 2020;
        $this->save($backwards)->assertUnprocessable();

        // Sharing the boundary year, as the municipal schedule does, is fine.
        $this->save($this->currentPeriods())->assertOk();
    }

    public function test_a_removed_period_is_deleted_unless_lots_were_priced_under_it(): void
    {
        $periods = $this->currentPeriods();
        $plot = Plot::factory()->create(['ordinance_id' => $periods[0]['id']]);

        $this->save(array_slice($periods, 1))
            ->assertUnprocessable()
            ->assertJsonPath('errors.periods.0', '"Before 2002" cannot be deleted: lots were priced under it. Close it with a Year To instead.');
        $this->assertSame(3, Ordinance::count());

        $plot->delete();
        $this->save(array_slice($periods, 1))->assertOk();
        $this->assertSame(2, Ordinance::count());
        $this->assertDatabaseHas('activity_logs', ['action' => 'UPDATE_ORDINANCE']);
    }
}
