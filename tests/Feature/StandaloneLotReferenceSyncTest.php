<?php

namespace Tests\Feature;

use App\Events\PlotWorkspaceChanged;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Tests\TestCase;

class StandaloneLotReferenceSyncTest extends TestCase
{
    private User $cemeteryAdmin;

    private User $engineer;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertTrue(app()->environment('testing'));
        if (config('database.default') !== 'sqlite') {
            $this->markTestSkipped("Guards a real sqlite :memory: connection before any fixture write; CI's dedicated MySQL job is covered elsewhere.");
        }
        $this->assertSame(':memory:', config('database.connections.sqlite.database'));
        $this->artisan('migrate', ['--force' => true])->assertExitCode(0);
        $this->cemeteryAdmin = User::factory()->create(['role' => 'cemetery_admin', 'name' => 'TEST CEMETERY ADMIN']);
        $this->engineer = User::factory()->create(['role' => 'engineer', 'name' => 'TEST ENGINEER']);
    }

    private function plot(string $number, int $capacity = 2): Plot
    {
        $response = $this->actingAs($this->engineer)->postJson('/api/plots', [
            'plot_number' => $number, 'section' => 'NMC', 'lot_type' => 'family',
            'lot_view' => 'ground', 'lot_kind' => 'family', 'capacity' => $capacity,
            'cemetery_id' => 'reference-sync-test',
        ])->assertOk();

        return Plot::findOrFail($response->json('data.id'));
    }

    private function import(string $reference, bool $confirmed = true): DeceasedRecord
    {
        $this->actingAs($this->cemeteryAdmin)->postJson('/api/import/contracts', [
            'rows' => [['record_type' => 'deceased_only', 'deceased_name' => 'TEST REFERENCE PERSON', 'tomb' => $reference]],
        ])->assertOk()->assertJsonPath('created', 1);

        $record = DeceasedRecord::where('full_name', 'TEST REFERENCE PERSON')->sole();
        if (! $confirmed) {
            // A record imported before every import counted as a burial.
            $record->update(['historical_occupancy_confirmed' => false]);
        }

        return $record;
    }

    private function assertStatus(Plot $plot, string $status, int $used): void
    {
        $plot->refresh();
        $this->assertSame($status, $plot->computed_status);
        $this->assertSame($status, $plot->status);
        $this->assertSame($used, $plot->occupant_count);
        $this->assertSame($plot->capacity - $used, $plot->remaining_capacity);
        $this->assertTrue(Plot::whereKey($plot->id)->wherePlotStatus($status)->exists());
    }

    public function test_engineer_rename_detaches_old_reference_and_cemetery_admin_reference_edit_restores_occupancy(): void
    {
        $plot = $this->plot('NMC-01');
        $record = $this->import('NMC-01');
        $this->assertSame($plot->id, $record->plot_id);
        $this->assertStatus($plot, 'occupied', 1);
        $this->actingAs($this->engineer)->putJson('/api/plots/'.$plot->id, ['plot_number' => 'NMC-02'])
            ->assertOk()->assertJsonPath('auto_matched.0.unlinked', true);
        $this->assertNull($record->refresh()->plot_id);
        $this->assertSame('NMC-01', $record->legacy_plot_location);
        $this->assertTrue($record->historical_occupancy_confirmed);
        $this->assertStatus($plot, 'available', 0);

        Event::fake([PlotWorkspaceChanged::class]);
        $this->actingAs($this->cemeteryAdmin)->putJson('/api/deceased-records/'.$record->id, ['legacy_plot_location' => 'NMC-02'])
            ->assertOk()->assertJsonPath('data.plot_id', $plot->id)->assertJsonPath('auto_matched.0.result', 'MATCHED');
        $this->assertSame($plot->id, $record->refresh()->plot_id);
        $this->assertTrue($record->historical_occupancy_confirmed);
        $this->assertStatus($plot, 'occupied', 1);
        Event::assertDispatched(PlotWorkspaceChanged::class, fn ($event) => $event->plotId === $plot->id);
        $this->assertDatabaseHas('activity_logs', ['action' => 'UPDATE_DECEASED_RECORD']);

        $row = $this->getJson('/api/reports/deceased')->assertOk()->json('data.0');
        $this->assertSame('NMC-02', $row['legacy_plot_location']);
        $this->assertSame($plot->id, $row['plot']['id']);
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/plots/search-deceased?q=TEST%20REFERENCE')->assertOk()->assertJsonPath('data.0.plot_number', 'NMC-02');
        $this->getJson('/api/plots/'.$plot->id)->assertOk()->assertJsonPath('data.computed_status', 'occupied');
        $this->assertSame(1, DeceasedRecord::count());
        $this->assertSame(0, DB::table('contracts')->count());
    }

    public function test_record_change_before_engineer_rename_leaves_pending_reference_then_bulk_save_matches(): void
    {
        $plot = $this->plot('NMC-01');
        $record = $this->import('NMC-01');
        $this->actingAs($this->cemeteryAdmin)->putJson('/api/deceased-records/'.$record->id, ['legacy_plot_location' => 'NMC-02'])
            ->assertOk()->assertJsonPath('data.plot_id', null)->assertJsonPath('auto_matched.0.result', 'UNMATCHED');
        $this->assertStatus($plot, 'available', 0);
        $this->actingAs($this->engineer)->putJson('/api/plots/bulk', ['plots' => [['id' => $plot->id, 'plot_number' => 'NMC-02']]])
            ->assertOk();
        $this->assertSame($plot->id, $record->refresh()->plot_id);
        $this->assertStatus($plot, 'occupied', 1);
    }

    public function test_reference_edit_moves_between_existing_plots_and_recomputes_both(): void
    {
        $old = $this->plot('NMC-01');
        $new = $this->plot('NMC-02');
        $record = $this->import('NMC-01');
        $this->actingAs($this->cemeteryAdmin)->putJson('/api/deceased-records/'.$record->id, ['legacy_plot_location' => ' nmc - 02 '])
            ->assertOk()->assertJsonPath('data.plot_id', $new->id);
        $this->assertStatus($old, 'available', 0);
        $this->assertStatus($new, 'occupied', 1);
    }

    public function test_full_target_leaves_edited_record_pending_without_overbooking(): void
    {
        $old = $this->plot('NMC-01');
        $full = $this->plot('NMC-02', 1);
        DeceasedRecord::create(['id' => 'existing-occupant', 'full_name' => 'TEST EXISTING PERSON', 'plot_id' => $full->id]);
        $record = $this->import('NMC-01');
        $this->actingAs($this->cemeteryAdmin)->putJson('/api/deceased-records/'.$record->id, ['legacy_plot_location' => 'NMC-02'])
            ->assertOk()->assertJsonPath('data.plot_id', null)->assertJsonPath('auto_matched.0.result', 'CAPACITY_EXCEEDED');
        $this->assertStatus($old, 'available', 0);
        $this->assertStatus($full, 'full', 1);
    }

    public function test_ambiguous_reference_is_not_guessed_and_deleted_candidate_is_ignored(): void
    {
        $first = $this->plot('NMC-02');
        $second = $this->plot('NMC-02');
        $record = $this->import('NMC-01');
        $this->actingAs($this->cemeteryAdmin)->putJson('/api/deceased-records/'.$record->id, ['legacy_plot_location' => 'NMC-02'])
            ->assertOk()->assertJsonPath('data.plot_id', null)->assertJsonPath('auto_matched.0.result', 'AMBIGUOUS');
        $second->delete();
        $this->putJson('/api/deceased-records/'.$record->id, ['legacy_plot_location' => 'NMC-02'])
            ->assertOk()->assertJsonPath('data.plot_id', $first->id);
    }

    public function test_clearing_reference_unlinks_but_never_erases_the_record_or_confirmation(): void
    {
        $plot = $this->plot('NMC-01');
        $record = $this->import('NMC-01');
        $this->actingAs($this->cemeteryAdmin)->putJson('/api/deceased-records/'.$record->id, ['legacy_plot_location' => null])
            ->assertOk()->assertJsonPath('data.plot_id', null);
        $this->assertTrue($record->refresh()->historical_occupancy_confirmed);
        $this->assertStatus($plot, 'available', 0);
        $this->assertSame(1, DeceasedRecord::count());
    }

    public function test_unconfirmed_import_does_not_gain_physical_confirmation_through_matching(): void
    {
        $plot = $this->plot('NMC-02');
        $record = $this->import('NMC-01', false);
        $this->actingAs($this->cemeteryAdmin)->putJson('/api/deceased-records/'.$record->id, ['legacy_plot_location' => 'NMC-02'])
            ->assertOk()->assertJsonPath('data.plot_id', $plot->id);
        $this->assertFalse($record->refresh()->historical_occupancy_confirmed);
        $this->assertStatus($plot, 'available', 0);
    }

    public function test_engineer_cannot_edit_the_cemetery_admin_reference_and_invalid_input_does_not_detach(): void
    {
        $plot = $this->plot('NMC-01');
        $record = $this->import('NMC-01');
        $this->actingAs($this->engineer)->putJson('/api/deceased-records/'.$record->id, ['legacy_plot_location' => 'NMC-02'])->assertForbidden();
        $this->actingAs($this->cemeteryAdmin)->putJson('/api/deceased-records/'.$record->id, ['legacy_plot_location' => ['NMC-02']])->assertUnprocessable();
        $this->assertSame($plot->id, $record->refresh()->plot_id);
    }

    public function test_normalized_rename_keeps_matching_reference_and_manual_records_without_reference_stay_linked(): void
    {
        $plot = $this->plot('NMC-01', 3);
        $record = $this->import('NMC-01');
        $manual = DeceasedRecord::create(['id' => 'manual-no-reference', 'full_name' => 'TEST MANUAL PERSON', 'plot_id' => $plot->id]);
        $this->actingAs($this->engineer)->putJson('/api/plots/'.$plot->id, ['plot_number' => 'nmc - 01'])->assertOk();
        $this->assertSame($plot->id, $record->refresh()->plot_id);
        $this->assertStatus($plot, 'occupied', 2);
        $this->putJson('/api/plots/'.$plot->id, ['plot_number' => 'NMC-02'])->assertOk();
        $this->assertNull($record->refresh()->plot_id);
        $this->assertSame($plot->id, $manual->refresh()->plot_id);
        $this->assertStatus($plot, 'occupied', 1);
    }

    public function test_contract_linked_record_follows_contract_and_cannot_change_its_lot_reference_independently(): void
    {
        $plot = $this->plot('NMC-01');
        $other = $this->plot('NMC-02');
        $client = \App\Models\Client::create(['id' => 'sync-test-client', 'full_name' => 'TEST CONTRACT CLIENT']);
        $contract = \App\Models\Contract::create([
            'id' => 'sync-test-contract', 'contract_number' => 'TEST-SYNC-01', 'client_id' => $client->id,
            'plot_id' => $plot->id, 'status' => 'released', 'total_amount' => 0,
        ]);
        $record = DeceasedRecord::create(['id' => 'sync-contract-person', 'full_name' => 'TEST CONTRACT PERSON', 'contract_id' => $contract->id, 'plot_id' => $plot->id]);
        $this->actingAs($this->cemeteryAdmin)->putJson('/api/deceased-records/'.$record->id, ['legacy_plot_location' => 'NMC-02'])
            ->assertUnprocessable()->assertJsonValidationErrors('legacy_plot_location');
        $this->putJson('/api/deceased-records/'.$record->id, ['plot_id' => $other->id])->assertOk()->assertJsonPath('data.plot_id', $plot->id);
        $this->assertSame('released', $contract->refresh()->status);
    }
}
