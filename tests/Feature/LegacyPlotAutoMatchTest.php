<?php

namespace Tests\Feature;

use App\Models\Burial;
use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\PlotAssignment;
use App\Models\User;
use App\Services\LegacyPlotMatcher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class LegacyPlotAutoMatchTest extends TestCase
{
    use RefreshDatabase;

    private User $rccUser;

    protected function setUp(): void
    {
        parent::setUp();

        $this->rccUser = User::query()->firstOrCreate(
            ['email' => 'rcc-automatch@himlayan.gov.ph'],
            [
                'id' => 'test-rcc-automatch',
                'name' => 'Test RCC AutoMatch',
                'password' => 'Admin@123',
                'role' => 'rcc',
                'is_active' => true,
            ],
        );
    }

    private function createClient(array $overrides = []): Client
    {
        return Client::create(array_merge([
            'id' => 'cli-am-'.Str::random(6),
            'full_name' => 'AutoMatch Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
        ], $overrides));
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-am-'.Str::random(6),
            'plot_number' => 'AM-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function createImportedContract(array $overrides = []): Contract
    {
        $client = $this->createClient();

        return Contract::create(array_merge([
            'id' => 'ctr-am-'.Str::random(6),
            'contract_number' => 'HMC-AM-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => null,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_FOR_PLOT_ASSIGNMENT,
            'amount_paid' => 0,
            'balance_remaining' => 15000,
            'legacy_plot_location' => null,
            'deceased_name_new' => 'Juan Dela Cruz',
        ], $overrides));
    }

    // ── Import behavior ──────────────────────────────────────────────────

    public function test_imported_contract_starts_unassigned(): void
    {
        $contract = $this->createImportedContract();

        $this->assertNull($contract->plot_id);
        $this->assertNull($contract->assignment_status);
        $this->assertSame(Contract::STATUS_FOR_PLOT_ASSIGNMENT, $contract->status);
    }

    public function test_imported_contract_preserves_legacy_plot_location(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'A-027',
        ]);

        $this->assertSame('A-027', $contract->legacy_plot_location);
        $this->assertNull($contract->plot_id);
    }

    public function test_imported_contract_with_null_legacy_location(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => null,
        ]);

        $this->assertNull($contract->legacy_plot_location);
        $this->assertNull($contract->plot_id);
    }

    public function test_imported_contract_with_invalid_legacy_location(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'undefined',
        ]);

        // "undefined" should be normalized to null by the import controller
        // but if it somehow gets stored, it should not auto-match
        $this->assertSame('undefined', $contract->legacy_plot_location);
        $this->assertNull($contract->plot_id);
    }

    // ── Manual assignment: for_plot_assignment → draft ───────────────────

    public function test_manual_assignment_transitions_to_draft(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'A-027',
        ]);

        $this->assertSame(Contract::STATUS_FOR_PLOT_ASSIGNMENT, $contract->status);

        $res = $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ]);

        $res->assertOk()->assertJson(['success' => true]);

        $contract->refresh();
        $this->assertSame($plot->id, $contract->plot_id);
        $this->assertSame(PlotAssignment::STATUS_ASSIGNED, $contract->assignment_status);
        $this->assertNotNull($contract->assigned_at);
        // Non-imported contracts now transition through draft → rental_computed
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status);
    }

    public function test_manual_assignment_preserves_legacy_plot_location(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'A-027',
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        $this->assertSame('A-027', $contract->legacy_plot_location, 'Legacy plot location must not be overwritten');
        $this->assertSame($plot->id, $contract->plot_id);
    }

    public function test_manual_assignment_creates_history_record(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract();

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
            'reason' => 'Physical verification',
        ])->assertOk();

        $assignment = PlotAssignment::where('contract_id', $contract->id)->first();
        $this->assertNotNull($assignment);
        $this->assertSame($plot->id, $assignment->plot_id);
        $this->assertSame(PlotAssignment::STATUS_ASSIGNED, $assignment->status);
        $this->assertSame('Physical verification', $assignment->reason);
    }

    // ── Automatic matching ──────────────────────────────────────────────

    public function test_auto_match_connects_contract_to_plot(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'A-027',
        ]);

        $plot = $this->createPlot(['plot_number' => 'A-027']);

        $matched = LegacyPlotMatcher::matchPendingContracts($plot);

        $this->assertCount(1, $matched);
        $this->assertTrue($matched[0]['assigned']);

        $contract->refresh();
        $this->assertSame($plot->id, $contract->plot_id);
        $this->assertSame(PlotAssignment::STATUS_ASSIGNED, $contract->assignment_status);
        $this->assertNotNull($contract->assigned_at);
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status);
    }

    public function test_auto_match_transitions_to_draft(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'A-027',
        ]);

        $plot = $this->createPlot(['plot_number' => 'A-027']);

        $this->assertSame(Contract::STATUS_FOR_PLOT_ASSIGNMENT, $contract->status);

        LegacyPlotMatcher::matchPendingContracts($plot);

        $contract->refresh();
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status);
    }

    public function test_auto_match_creates_audit_record(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'A-027',
        ]);

        $plot = $this->createPlot(['plot_number' => 'A-027']);

        LegacyPlotMatcher::matchPendingContracts($plot);

        $assignment = PlotAssignment::where('contract_id', $contract->id)->first();
        $this->assertNotNull($assignment);
        $this->assertSame($plot->id, $assignment->plot_id);
        $this->assertSame(PlotAssignment::STATUS_ASSIGNED, $assignment->status);
        $this->assertStringContainsString('Automatic match', $assignment->reason);
        $this->assertStringContainsString('A-027', $assignment->reason);
        $this->assertNull($assignment->assigned_by, 'Auto-match should have null assigned_by');
    }

    public function test_auto_match_preserves_legacy_plot_location(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'A-027',
        ]);

        $plot = $this->createPlot(['plot_number' => 'A-027']);

        LegacyPlotMatcher::matchPendingContracts($plot);

        $contract->refresh();
        $this->assertSame('A-027', $contract->legacy_plot_location, 'Legacy plot location must be preserved after auto-match');
    }

    public function test_auto_match_does_not_affect_payment_status(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'A-027',
            'amount_paid' => 5000,
            'total_amount' => 15000,
        ]);

        $plot = $this->createPlot(['plot_number' => 'A-027']);

        LegacyPlotMatcher::matchPendingContracts($plot);

        $contract->refresh();
        // Must be draft, NOT paid/approved/released
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status);
        $this->assertEquals(5000, $contract->amount_paid, 'amount_paid must be preserved');
    }

    public function test_auto_match_multiple_records_same_plot(): void
    {
        $c1 = $this->createImportedContract([
            'id' => 'ctr-multi-1',
            'legacy_plot_location' => 'B-005',
            'deceased_name_new' => 'Juan Dela Cruz',
        ]);
        $c2 = $this->createImportedContract([
            'id' => 'ctr-multi-2',
            'legacy_plot_location' => 'B-005',
            'deceased_name_new' => 'Maria Dela Cruz',
        ]);
        $c3 = $this->createImportedContract([
            'id' => 'ctr-multi-3',
            'legacy_plot_location' => 'B-005',
            'deceased_name_new' => 'Pedro Dela Cruz',
        ]);

        $plot = $this->createPlot(['plot_number' => 'B-005', 'capacity' => 5]);

        $matched = LegacyPlotMatcher::matchPendingContracts($plot);

        $this->assertCount(3, $matched);
        foreach ($matched as $m) {
            $this->assertTrue($m['assigned']);
        }

        $c1->refresh();
        $c2->refresh();
        $c3->refresh();
        $this->assertSame(Contract::STATUS_DRAFT, $c1->status);
        $this->assertSame(Contract::STATUS_DRAFT, $c2->status);
        $this->assertSame(Contract::STATUS_DRAFT, $c3->status);
    }

    public function test_auto_match_respects_capacity(): void
    {
        $plot = $this->createPlot(['plot_number' => 'C-010', 'capacity' => 2]);

        $c1 = $this->createImportedContract([
            'id' => 'ctr-cap-1',
            'legacy_plot_location' => 'C-010',
        ]);
        $c2 = $this->createImportedContract([
            'id' => 'ctr-cap-2',
            'legacy_plot_location' => 'C-010',
        ]);
        $c3 = $this->createImportedContract([
            'id' => 'ctr-cap-3',
            'legacy_plot_location' => 'C-010',
        ]);

        $matched = LegacyPlotMatcher::matchPendingContracts($plot);

        // Only 2 should be assigned (capacity = 2)
        $assignedCount = collect($matched)->where('assigned', true)->count();
        $skippedCount = collect($matched)->where('assigned', false)->count();
        $this->assertSame(2, $assignedCount);
        $this->assertSame(1, $skippedCount);

        $c1->refresh();
        $c2->refresh();
        $c3->refresh();
        $this->assertSame(Contract::STATUS_DRAFT, $c1->status);
        $this->assertSame(Contract::STATUS_DRAFT, $c2->status);
        // Third contract should remain for_plot_assignment
        $this->assertSame(Contract::STATUS_FOR_PLOT_ASSIGNMENT, $c3->status);
        $this->assertNull($c3->plot_id);
    }

    public function test_auto_match_no_match_for_different_plot_number(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'A-027',
        ]);

        $plot = $this->createPlot(['plot_number' => 'A-028']);

        $matched = LegacyPlotMatcher::matchPendingContracts($plot);

        $this->assertCount(0, $matched);

        $contract->refresh();
        $this->assertNull($contract->plot_id);
        $this->assertSame(Contract::STATUS_FOR_PLOT_ASSIGNMENT, $contract->status);
    }

    public function test_auto_match_skips_invalid_legacy_location(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'undefined',
        ]);

        $plot = $this->createPlot(['plot_number' => 'undefined']);

        $matched = LegacyPlotMatcher::matchPendingContracts($plot);

        // Should not match invalid plot numbers
        $this->assertCount(0, $matched);
    }

    public function test_auto_match_skips_empty_plot_number(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => '',
        ]);

        $plot = $this->createPlot(['plot_number' => 'X-001']);

        $matched = LegacyPlotMatcher::matchPendingContracts($plot);

        $this->assertCount(0, $matched);
    }

    public function test_auto_match_does_not_reassign_existing_contract(): void
    {
        $this->actingAs($this->rccUser);

        $plot1 = $this->createPlot(['plot_number' => 'D-001']);
        $plot2 = $this->createPlot(['plot_number' => 'D-002']);

        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'D-001',
        ]);

        // Manually assign to plot1 first
        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot1->id,
        ])->assertOk();

        $contract->refresh();
        // Non-imported contracts transition to rental_computed after assignment
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status);
        $this->assertSame($plot1->id, $contract->plot_id);

        // Now try to auto-match to plot2 — should NOT reassign
        $matched = LegacyPlotMatcher::matchPendingContracts($plot2);
        $this->assertCount(0, $matched);

        $contract->refresh();
        $this->assertSame($plot1->id, $contract->plot_id, 'Must not reassign already assigned contract');
    }

    public function test_auto_match_empty_legacy_location_skipped(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => null,
        ]);

        $plot = $this->createPlot(['plot_number' => 'E-001']);

        $matched = LegacyPlotMatcher::matchPendingContracts($plot);

        $this->assertCount(0, $matched);
        $this->assertNull($contract->plot_id);
    }

    // ── Occupancy ───────────────────────────────────────────────────────

    public function test_auto_match_updates_occupancy(): void
    {
        $plot = $this->createPlot(['plot_number' => 'F-001', 'capacity' => 5]);

        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'F-001',
        ]);

        // Before auto-match: plot should be available
        $plot->refresh();
        $this->assertSame('available', $plot->computed_status);
        $this->assertSame(0, $plot->occupant_count);

        LegacyPlotMatcher::matchPendingContracts($plot);

        // After auto-match: contract is draft, so plot should still be available
        // (draft contracts are excluded from occupancy)
        $plot->refresh();
        $this->assertSame('available', $plot->computed_status);
        $this->assertSame(0, $plot->occupant_count);
    }

    public function test_draft_contracts_excluded_from_occupancy(): void
    {
        $plot = $this->createPlot(['plot_number' => 'G-001', 'capacity' => 5]);

        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'G-001',
        ]);

        LegacyPlotMatcher::matchPendingContracts($plot);

        $contract->refresh();
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status);
        $this->assertSame($plot->id, $contract->plot_id);

        // Draft contracts are excluded from occupancy
        $plot->refresh();
        $this->assertSame(0, $plot->occupant_count);
        $this->assertSame('available', $plot->computed_status);
    }

    public function test_for_plot_assignment_does_not_occupy_plot(): void
    {
        $plot = $this->createPlot(['capacity' => 5]);

        $this->createImportedContract([
            'id' => 'ctr-occ-test',
            'plot_id' => null,
            'legacy_plot_location' => 'OCC-TEST',
        ]);

        $plot->refresh();
        $this->assertSame('available', $plot->status);
        $this->assertSame(0, $plot->occupant_count);
        $this->assertSame(5, $plot->remaining_capacity);
    }

    // ── Reassignment ────────────────────────────────────────────────────

    public function test_unassign_reverts_to_for_plot_assignment(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract();

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        // Non-imported contracts transition to rental_computed after assignment
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status);

        $this->postJson("/api/assign-plot/{$contract->id}/unassign")->assertOk();

        $contract->refresh();
        $this->assertNull($contract->plot_id);
        $this->assertSame(Contract::STATUS_FOR_PLOT_ASSIGNMENT, $contract->status);
    }

    public function test_reassign_after_unassign(): void
    {
        $this->actingAs($this->rccUser);
        $plot1 = $this->createPlot(['plot_number' => 'R-1']);
        $plot2 = $this->createPlot(['plot_number' => 'R-2']);
        $contract = $this->createImportedContract();

        // Assign to plot1
        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot1->id,
        ])->assertOk();

        // Unassign
        $this->postJson("/api/assign-plot/{$contract->id}/unassign")->assertOk();

        // Assign to plot2
        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot2->id,
        ])->assertOk();

        $contract->refresh();
        $this->assertSame($plot2->id, $contract->plot_id);
        $this->assertSame(PlotAssignment::STATUS_ASSIGNED, $contract->assignment_status);
        // Non-imported contracts transition to rental_computed after assignment
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status);

        // History should have 3 records: assigned(p1), unassigned(p1), assigned(p2)
        $history = PlotAssignment::where('contract_id', $contract->id)->get();
        $this->assertCount(3, $history);
    }

    // ── Plot creation triggers auto-match ───────────────────────────────

    public function test_plot_store_triggers_auto_match(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'A-027',
        ]);

        $this->actingAs($this->rccUser);

        $res = $this->postJson('/api/plots', [
            'plot_number' => 'A-027',
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
        ]);

        $res->assertOk();
        $data = $res->json('data');
        $autoMatched = $res->json('auto_matched');

        $this->assertNotEmpty($autoMatched);
        $this->assertTrue($autoMatched[0]['assigned']);

        $contract->refresh();
        $this->assertSame($data['id'], $contract->plot_id);
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status);
    }

    public function test_plot_update_triggers_auto_match_when_number_changes(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'NEW-001',
        ]);

        $plot = $this->createPlot(['plot_number' => 'OLD-001']);

        $this->actingAs($this->rccUser);

        $res = $this->putJson("/api/plots/{$plot->id}", [
            'plot_number' => 'NEW-001',
        ]);

        $res->assertOk();
        $autoMatched = $res->json('auto_matched');
        $this->assertNotEmpty($autoMatched);

        $contract->refresh();
        $this->assertSame($plot->id, $contract->plot_id);
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status);
    }

    public function test_plot_update_does_not_trigger_auto_match_without_number_change(): void
    {
        $contract = $this->createImportedContract([
            'legacy_plot_location' => 'A-027',
        ]);

        $plot = $this->createPlot(['plot_number' => 'A-027']);

        $this->actingAs($this->rccUser);

        // Update capacity but not plot_number
        $res = $this->putJson("/api/plots/{$plot->id}", [
            'capacity' => 10,
        ]);

        $res->assertOk();
        $autoMatched = $res->json('auto_matched');
        $this->assertEmpty($autoMatched);

        $contract->refresh();
        $this->assertNull($contract->plot_id);
    }

    // ── Verify manually assigned contract ───────────────────────────────

    public function test_verify_after_manual_assignment(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract();

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $this->postJson("/api/assign-plot/{$contract->id}/verify")->assertOk();

        $contract->refresh();
        $this->assertSame(PlotAssignment::STATUS_VERIFIED, $contract->assignment_status);
        $this->assertNotNull($contract->verified_at);
        $this->assertSame($this->rccUser->id, $contract->verified_by);
    }

    // ── Capacity enforcement ────────────────────────────────────────────

    public function test_manual_assign_rejects_full_plot(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot(['capacity' => 1]);
        $c1 = $this->createImportedContract(['id' => 'ctr-full-1']);
        $c2 = $this->createImportedContract(['id' => 'ctr-full-2']);

        $this->postJson("/api/assign-plot/{$c1->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $this->postJson("/api/assign-plot/{$c2->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertStatus(422);
    }

    // ── Stats ───────────────────────────────────────────────────────────

    public function test_stats_reflect_auto_match(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot(['plot_number' => 'S-001']);

        $c1 = $this->createImportedContract([
            'id' => 'ctr-stat-1',
            'legacy_plot_location' => 'S-001',
        ]);
        $c2 = $this->createImportedContract([
            'id' => 'ctr-stat-2',
            'legacy_plot_location' => null,
        ]);

        LegacyPlotMatcher::matchPendingContracts($plot);

        $res = $this->getJson('/api/assign-plot/stats')->assertOk();
        $data = $res->json('data');

        $this->assertGreaterThan(0, $data['total']);
        $this->assertGreaterThan(0, $data['assigned']);
    }

    // ── Imported Complete: Auto-Match transitions to draft (NO auto-release) ──

    public function test_imported_complete_auto_match_transitions_to_draft(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot(['plot_number' => 'S-IMP']);

        $contract = $this->createImportedContract([
            'id' => 'ctr-no-release',
            'import_batch_id' => 'imp-no-release',
            'legacy_plot_location' => 'S-IMP',
            'died_on_old' => '2018-03-10',
            'date_paid' => '2019-06-01',
            'or_number' => 'OR-NO-RELEASE-001',
            'amount_paid' => 12000,
            'total_amount' => 12000,
            'commencement_date' => '2019-06-01',
            'expiration_date' => '2029-06-01',
        ]);

        LegacyPlotMatcher::matchPendingContracts($plot);

        $contract->refresh();
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status, 'Import must NOT auto-release');
        $this->assertSame($plot->id, $contract->plot_id);

        $burial = Burial::where('contract_id', $contract->id)->first();
        $this->assertNull($burial, 'Import must NOT create burial on auto-match');
    }
}
