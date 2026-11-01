<?php

namespace Tests\Feature;

use App\Events\PlotWorkspaceChanged;
use App\Models\Contract;
use App\Models\Burial;
use App\Models\Payment;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Tests\TestCase;

/**
 * API-level coverage for the delete paths the Engineer workspace's optimistic
 * UI relies on (see EngineerWorkspacePage's executeDeletePlotsDirectly): a
 * frontend rollback decision is only correct if "404" really does mean
 * "already gone, not a failure" and every other rejection really is visible
 * as a non-2xx response, never a silent/soft failure inside a 200.
 */
class PlotDeleteApiTest extends TestCase
{
    use RefreshDatabase;

    private function engineer(): User
    {
        return User::factory()->create(['role' => 'super_admin']);
    }

    private function makePlot(string $id): Plot
    {
        return Plot::create([
            'id' => $id,
            'plot_number' => 'DEL-'.$id,
            'section' => 'A',
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'capacity' => 1,
            'status' => 'available',
        ]);
    }

    public function test_delete_single_plot_succeeds_and_actually_removes_it(): void
    {
        $plot = $this->makePlot('del-ok');

        $response = $this->actingAs($this->engineer())->deleteJson('/api/plots/'.$plot->id);

        $response->assertOk()->assertJson(['success' => true]);
        $this->assertDatabaseMissing('plots', ['id' => $plot->id, 'deleted_at' => null]);
    }

    public function test_delete_nonexistent_plot_returns_404_not_a_fabricated_success(): void
    {
        $response = $this->actingAs($this->engineer())->deleteJson('/api/plots/does-not-exist');

        $response->assertStatus(404)->assertJson(['success' => false]);
    }

    public function test_delete_dispatches_workspace_changed_event_for_sync(): void
    {
        Event::fake([PlotWorkspaceChanged::class]);
        $plot = $this->makePlot('del-evt');

        $this->actingAs($this->engineer())->deleteJson('/api/plots/'.$plot->id)->assertOk();

        Event::assertDispatched(PlotWorkspaceChanged::class);
    }

    public function test_bulk_delete_removes_every_requested_plot(): void
    {
        $a = $this->makePlot('del-bulk-a');
        $b = $this->makePlot('del-bulk-b');

        $response = $this->actingAs($this->engineer())
            ->deleteJson('/api/plots/bulk', ['plot_ids' => [$a->id, $b->id]]);

        $response->assertOk()->assertJson(['success' => true, 'data' => ['deleted' => 2]]);
        $this->assertDatabaseMissing('plots', ['id' => $a->id, 'deleted_at' => null]);
        $this->assertDatabaseMissing('plots', ['id' => $b->id, 'deleted_at' => null]);
    }

    public function test_bulk_delete_without_plot_ids_is_a_visible_validation_error_not_a_silent_noop(): void
    {
        $response = $this->actingAs($this->engineer())->deleteJson('/api/plots/bulk', []);

        $response->assertStatus(422);
    }

    public function test_bulk_delete_skips_ids_already_gone_without_failing_the_whole_request(): void
    {
        $a = $this->makePlot('del-bulk-partial');

        // Mirrors a real race: one id in the request was already deleted by
        // another session between the engineer's click and this request.
        $response = $this->actingAs($this->engineer())
            ->deleteJson('/api/plots/bulk', ['plot_ids' => [$a->id, 'already-gone-elsewhere']]);

        $response->assertOk()->assertJson(['success' => true, 'data' => ['deleted' => 1]]);
        $this->assertDatabaseMissing('plots', ['id' => $a->id, 'deleted_at' => null]);
    }

    public function test_delete_detaches_a_contract_and_preserves_its_lot_reference(): void
    {
        $plot = $this->makePlot('del-has-contract');
        $contract = Contract::factory()->create(['plot_id' => $plot->id]);

        $response = $this->actingAs($this->engineer())->deleteJson('/api/plots/'.$plot->id);

        $response->assertOk()->assertJson(['success' => true]);
        $this->assertDatabaseMissing('plots', ['id' => $plot->id]);
        $this->assertDatabaseHas('contracts', [
            'id' => $contract->id, 'plot_id' => null,
            'legacy_plot_location' => $plot->plot_number,
            'assignment_status' => Contract::ASSIGNMENT_UNASSIGNED,
        ]);
    }

    public function test_delete_detaches_a_direct_deceased_record_and_preserves_its_lot_reference(): void
    {
        $plot = $this->makePlot('del-has-deceased');
        DeceasedRecord::create([
            'id' => 'dr-del-has-deceased',
            'full_name' => 'Jane Doe',
            'plot_id' => $plot->id,
        ]);

        $response = $this->actingAs($this->engineer())->deleteJson('/api/plots/'.$plot->id);

        $response->assertOk()->assertJson(['success' => true]);
        $this->assertDatabaseMissing('plots', ['id' => $plot->id]);
        $this->assertDatabaseHas('deceased_records', [
            'id' => 'dr-del-has-deceased', 'plot_id' => null,
            'legacy_plot_location' => $plot->plot_number, 'full_name' => 'Jane Doe',
        ]);
    }

    public function test_bulk_delete_detaches_contracts_without_deleting_them(): void
    {
        $empty = $this->makePlot('bulk-empty');
        $linked = $this->makePlot('bulk-contract');
        $contract = Contract::factory()->create(['plot_id' => $linked->id]);
        Event::fake([PlotWorkspaceChanged::class]);

        $this->actingAs($this->engineer())
            ->deleteJson('/api/plots/bulk', ['plot_ids' => [$empty->id, $linked->id]])
            ->assertOk()->assertJsonPath('data.deleted', 2);

        $this->assertDatabaseMissing('plots', ['id' => $empty->id]);
        $this->assertDatabaseMissing('plots', ['id' => $linked->id]);
        $this->assertDatabaseHas('contracts', ['id' => $contract->id, 'plot_id' => null, 'legacy_plot_location' => $linked->plot_number]);
        $this->assertDatabaseHas('activity_logs', ['action' => 'DELETE_PLOT']);
        Event::assertDispatchedTimes(PlotWorkspaceChanged::class, 2);
    }

    public function test_bulk_delete_preserves_direct_deceased_records_for_rematching(): void
    {
        $empty = $this->makePlot('bulk-empty-deceased');
        $linked = $this->makePlot('bulk-deceased');
        $record = DeceasedRecord::create([
            'id' => 'dr-bulk-deceased',
            'full_name' => 'Jane Doe',
            'plot_id' => $linked->id,
        ]);

        $this->actingAs($this->engineer())
            ->deleteJson('/api/plots/bulk', ['plot_ids' => [$empty->id, $linked->id]])
            ->assertOk()->assertJsonPath('data.deleted', 2);

        $this->assertDatabaseMissing('plots', ['id' => $empty->id]);
        $this->assertDatabaseMissing('plots', ['id' => $linked->id]);
        $this->assertDatabaseHas('deceased_records', ['id' => $record->id, 'plot_id' => null, 'legacy_plot_location' => $linked->plot_number]);
    }

    public function test_redrawing_and_renaming_relinks_contract_history_without_resetting_the_workflow(): void
    {
        $this->actingAs($this->engineer());
        $plot = $this->makePlot('redraw-contract');
        $contract = Contract::factory()->create([
            'plot_id' => $plot->id, 'status' => Contract::STATUS_RELEASED,
            'assignment_status' => Contract::ASSIGNMENT_VERIFIED,
            'verified_at' => now(), 'amount_paid' => 5000, 'balance_remaining' => 10000,
            'space_number' => 'unrelated-old-reference',
        ]);
        $record = DeceasedRecord::create([
            'id' => 'redraw-linked-deceased', 'full_name' => 'Jane Doe',
            'contract_id' => $contract->id, 'plot_id' => $plot->id,
        ]);
        $burial = Burial::create([
            'id' => 'redraw-burial', 'contract_id' => $contract->id,
            'plot_id' => $plot->id, 'deceased_name' => 'Jane Doe', 'burial_date' => now(),
        ]);
        $payment = Payment::create([
            'id' => 'redraw-payment', 'contract_id' => $contract->id,
            'amount' => 5000, 'payment_date' => now(),
        ]);

        $this->deleteJson('/api/plots/'.$plot->id)->assertOk();
        $this->assertDatabaseMissing('plots', ['id' => $plot->id]);
        $this->assertDatabaseHas('contracts', [
            'id' => $contract->id, 'plot_id' => null, 'status' => Contract::STATUS_RELEASED,
            'assignment_status' => Contract::ASSIGNMENT_UNASSIGNED, 'verified_at' => null,
        ]);
        $this->assertDatabaseHas('deceased_records', ['id' => $record->id, 'contract_id' => $contract->id, 'plot_id' => null]);
        $this->assertDatabaseHas('burials', ['id' => $burial->id, 'plot_id' => null]);

        $newId = $this->postJson('/api/plots', [
            'plot_number' => 'TEMP-REDRAW', 'section' => 'A', 'lot_type' => 'single',
        ])->assertOk()->json('data.id');
        $this->assertNull($contract->fresh()->plot_id);
        $this->putJson('/api/plots/'.$newId, ['plot_number' => $plot->plot_number])->assertOk();

        $this->assertNotSame($plot->id, $newId);
        $this->assertDatabaseHas('contracts', [
            'id' => $contract->id, 'plot_id' => $newId, 'status' => Contract::STATUS_RELEASED,
            'amount_paid' => 5000, 'balance_remaining' => 10000,
            'assignment_status' => Contract::ASSIGNMENT_ASSIGNED,
        ]);
        $this->assertDatabaseHas('deceased_records', ['id' => $record->id, 'plot_id' => $newId, 'contract_id' => $contract->id]);
        $this->assertDatabaseHas('burials', ['id' => $burial->id, 'plot_id' => $newId]);
        $this->assertDatabaseHas('payments', ['id' => $payment->id, 'contract_id' => $contract->id, 'amount' => 5000]);
    }

    public function test_redrawing_a_plot_relinks_a_direct_deceased_record(): void
    {
        $this->actingAs($this->engineer());
        $plot = $this->makePlot('redraw-direct');
        $record = DeceasedRecord::create([
            'id' => 'redraw-direct-record', 'full_name' => 'Jane Doe', 'plot_id' => $plot->id,
        ]);
        $this->deleteJson('/api/plots/bulk', ['plot_ids' => [$plot->id]])->assertOk();
        $newId = $this->postJson('/api/plots', [
            'plot_number' => $plot->plot_number, 'section' => 'A', 'lot_type' => 'single',
        ])->assertOk()->json('data.id');

        $this->assertDatabaseHas('deceased_records', [
            'id' => $record->id, 'plot_id' => $newId, 'full_name' => 'Jane Doe',
            'legacy_plot_location' => $plot->plot_number,
        ]);
    }

    public function test_detached_contracts_still_respect_capacity_when_rematching(): void
    {
        $this->actingAs($this->engineer());
        $old = $this->makePlot('redraw-capacity');
        $contract = Contract::factory()->create(['plot_id' => $old->id, 'status' => Contract::STATUS_APPROVED]);
        $this->deleteJson('/api/plots/'.$old->id)->assertOk();
        $new = $this->makePlot('new-capacity');
        DeceasedRecord::create(['id' => 'existing-occupant', 'full_name' => 'Existing Occupant', 'plot_id' => $new->id]);

        $this->putJson('/api/plots/'.$new->id, ['plot_number' => $old->plot_number])->assertOk();
        $this->assertNull($contract->fresh()->plot_id);
        $this->putJson('/api/plots/'.$new->id, ['capacity' => 2])->assertOk();
        $this->assertSame($new->id, $contract->fresh()->plot_id);
        $this->assertSame(Contract::STATUS_APPROVED, $contract->fresh()->status);
    }

    public function test_apartment_redraw_preserves_the_individual_stack_reference(): void
    {
        $this->actingAs($this->engineer());
        $payload = ['plot_number' => 'NMC-NICHES-77A', 'section' => 'A', 'lot_type' => 'apartment'];
        $oldId = $this->postJson('/api/plots', $payload)->assertOk()->json('data.id');
        $contract = Contract::factory()->create([
            'plot_id' => $oldId, 'space_number' => 'NMC-NICHES-77C',
            'status' => Contract::STATUS_RELEASED,
        ]);
        $record = DeceasedRecord::create([
            'id' => 'stack-direct', 'full_name' => 'Stack Occupant',
            'plot_id' => $oldId, 'legacy_plot_location' => 'NMC-NICHES-77D',
        ]);
        $this->deleteJson('/api/plots/'.$oldId)->assertOk();
        $this->assertSame('NMC-NICHES-77C', $contract->fresh()->legacy_plot_location);
        $this->assertSame('NMC-NICHES-77D', $record->fresh()->legacy_plot_location);

        $newId = $this->postJson('/api/plots', $payload)->assertOk()->json('data.id');
        $this->assertSame($newId, $contract->fresh()->plot_id);
        $this->assertSame($newId, $record->fresh()->plot_id);
    }

    public function test_detached_contract_is_not_matched_to_an_ambiguous_number(): void
    {
        $this->actingAs($this->engineer());
        $old = $this->makePlot('redraw-ambiguous');
        $contract = Contract::factory()->create(['plot_id' => $old->id, 'status' => Contract::STATUS_RELEASED]);
        $this->deleteJson('/api/plots/'.$old->id)->assertOk();
        $first = $this->makePlot('ambiguous-first');
        $first->updateQuietly(['plot_number' => $old->plot_number]);
        $second = $this->makePlot('ambiguous-second');

        $this->putJson('/api/plots/'.$second->id, ['plot_number' => $old->plot_number])->assertOk();
        $this->assertNull($contract->fresh()->plot_id);
        $this->assertSame(Contract::ASSIGNMENT_UNASSIGNED, $contract->fresh()->assignment_status);
    }

    public function test_bulk_deletion_rolls_back_links_and_plots_if_any_deletion_fails(): void
    {
        $first = $this->makePlot('rollback-first');
        $second = $this->makePlot('rollback-second');
        $contract = Contract::factory()->create(['plot_id' => $first->id]);
        Event::listen('eloquent.forceDeleting: '.Plot::class, function (Plot $plot) use ($second): void {
            if ($plot->id === $second->id) {
                throw new \RuntimeException('Simulated deletion failure');
            }
        });

        $this->actingAs($this->engineer())
            ->deleteJson('/api/plots/bulk', ['plot_ids' => [$first->id, $second->id]])
            ->assertStatus(500);

        $this->assertDatabaseHas('plots', ['id' => $first->id]);
        $this->assertDatabaseHas('plots', ['id' => $second->id]);
        $this->assertDatabaseHas('contracts', ['id' => $contract->id, 'plot_id' => $first->id]);
        $this->assertDatabaseMissing('activity_logs', ['action' => 'DELETE_PLOT']);
    }

    public function test_delete_requires_authentication(): void
    {
        $plot = $this->makePlot('del-unauth');

        $response = $this->deleteJson('/api/plots/'.$plot->id);

        $response->assertStatus(401);
        $this->assertDatabaseHas('plots', ['id' => $plot->id, 'deleted_at' => null]);
    }

    /**
     * A double-click on the delete action fires the same DELETE request twice
     * in quick succession. The first must succeed; the second must land as a
     * plain 404 ("already gone"), never a 500, never a second fabricated
     * success, and never a resurrection of the plot.
     */
    public function test_double_click_delete_is_a_204_then_a_404_not_two_successes(): void
    {
        $plot = $this->makePlot('del-doubleclick');
        $engineer = $this->engineer();

        $first = $this->actingAs($engineer)->deleteJson('/api/plots/'.$plot->id);
        $second = $this->actingAs($engineer)->deleteJson('/api/plots/'.$plot->id);

        $first->assertOk()->assertJson(['success' => true]);
        $second->assertStatus(404)->assertJson(['success' => false]);
        $this->assertDatabaseMissing('plots', ['id' => $plot->id, 'deleted_at' => null]);
    }

    /**
     * Mirrors a fast drag-release-drag-release: two PATCH-style updates to the
     * same plot's geometry land back to back. The server must persist exactly
     * the last one written, not an interleaved or stale value, and must not
     * error on the repeat.
     */
    public function test_rapid_duplicate_geometry_updates_converge_on_the_last_value(): void
    {
        $plot = $this->makePlot('drag-rapid');
        $engineer = $this->engineer();

        $this->actingAs($engineer)
            ->putJson('/api/plots/'.$plot->id, ['lat' => 14.6001, 'lng' => 121.0001])
            ->assertOk();

        $this->actingAs($engineer)
            ->putJson('/api/plots/'.$plot->id, ['lat' => 14.6002, 'lng' => 121.0002])
            ->assertOk();

        $this->assertDatabaseHas('plots', [
            'id' => $plot->id,
            'lat' => 14.6002,
            'lng' => 121.0002,
        ]);
    }
}
