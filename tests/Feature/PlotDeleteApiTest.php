<?php

namespace Tests\Feature;

use App\Events\PlotWorkspaceChanged;
use App\Models\Contract;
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

    public function test_delete_is_blocked_when_the_plot_has_a_contract(): void
    {
        $plot = $this->makePlot('del-has-contract');
        Contract::factory()->create(['plot_id' => $plot->id]);

        $response = $this->actingAs($this->engineer())->deleteJson('/api/plots/'.$plot->id);

        $response->assertStatus(409)->assertJson(['success' => false]);
        $this->assertDatabaseHas('plots', ['id' => $plot->id, 'deleted_at' => null]);
    }

    public function test_delete_is_blocked_when_the_plot_has_a_direct_deceased_record(): void
    {
        $plot = $this->makePlot('del-has-deceased');
        DeceasedRecord::create([
            'id' => 'dr-del-has-deceased',
            'full_name' => 'Jane Doe',
            'plot_id' => $plot->id,
        ]);

        $response = $this->actingAs($this->engineer())->deleteJson('/api/plots/'.$plot->id);

        $response->assertStatus(409)->assertJson(['success' => false]);
        $this->assertDatabaseHas('plots', ['id' => $plot->id, 'deleted_at' => null]);
    }

    public function test_bulk_delete_rejects_the_whole_selection_when_a_plot_has_a_contract(): void
    {
        $empty = $this->makePlot('bulk-empty');
        $linked = $this->makePlot('bulk-contract');
        $contract = Contract::factory()->create(['plot_id' => $linked->id]);
        Event::fake([PlotWorkspaceChanged::class]);

        $this->actingAs($this->engineer())
            ->deleteJson('/api/plots/bulk', ['plot_ids' => [$empty->id, $linked->id]])
            ->assertStatus(409)
            ->assertJson(['success' => false])
            ->assertJsonPath('error', "Cannot delete plot {$linked->plot_number}: it still has 1 contract(s) and 0 deceased record(s) linked. Unlink or reassign them first.");

        $this->assertDatabaseHas('plots', ['id' => $empty->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('plots', ['id' => $linked->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('contracts', ['id' => $contract->id, 'plot_id' => $linked->id]);
        $this->assertDatabaseMissing('activity_logs', ['action' => 'DELETE_PLOT']);
        Event::assertNotDispatched(PlotWorkspaceChanged::class);
    }

    public function test_bulk_delete_preserves_direct_deceased_records_and_their_plot_links(): void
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
            ->assertStatus(409)
            ->assertJson(['success' => false])
            ->assertJsonPath('error', "Cannot delete plot {$linked->plot_number}: it still has 0 contract(s) and 1 deceased record(s) linked. Unlink or reassign them first.");

        $this->assertDatabaseHas('plots', ['id' => $empty->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('plots', ['id' => $linked->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('deceased_records', ['id' => $record->id, 'plot_id' => $linked->id]);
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
