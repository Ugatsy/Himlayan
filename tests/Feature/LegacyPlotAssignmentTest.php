<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\PlotAssignment;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class LegacyPlotAssignmentTest extends TestCase
{
    use RefreshDatabase;

    private User $rccUser;

    protected function setUp(): void
    {
        parent::setUp();

        $this->rccUser = User::query()->firstOrCreate(
            ['email' => 'rcc-assign@himlayan.gov.ph'],
            [
                'id' => 'test-rcc-assign',
                'name' => 'Test RCC Assign',
                'password' => 'Admin@123',
                'role' => 'rcc',
                'is_active' => true,
            ],
        );
    }

    private function createClient(array $overrides = []): Client
    {
        return Client::create(array_merge([
            'id' => 'cli-la-'.Str::random(6),
            'full_name' => 'Legacy Assign Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
        ], $overrides));
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-la-'.Str::random(6),
            'plot_number' => 'LA-'.Str::random(4),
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
            'id' => 'ctr-la-'.Str::random(6),
            'contract_number' => 'HMC-LA-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => null,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_FOR_PLOT_ASSIGNMENT,
            'amount_paid' => 0,
            'balance_remaining' => 15000,
            'location' => '12',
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

    public function test_imported_contract_with_blank_location(): void
    {
        $contract = $this->createImportedContract(['location' => null]);

        $this->assertNull($contract->plot_id);
        $this->assertNull($contract->location);
    }

    public function test_imported_contract_with_undefined_location(): void
    {
        $contract = $this->createImportedContract(['location' => 'undefined']);

        $this->assertSame('undefined', $contract->location);
        $this->assertNull($contract->plot_id);
    }

    public function test_imported_contract_preserves_legacy_location(): void
    {
        $contract = $this->createImportedContract(['location' => 'A-027']);

        $this->assertSame('A-027', $contract->location);
        $this->assertNull($contract->plot_id);
    }

    // ── Assign endpoint ──────────────────────────────────────────────────

    public function test_assign_unassigned_contract(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract();

        $res = $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ]);

        $res->assertOk()->assertJson(['success' => true]);

        $contract->refresh();
        $this->assertSame($plot->id, $contract->plot_id);
        $this->assertSame(PlotAssignment::STATUS_ASSIGNED, $contract->assignment_status);
        $this->assertNotNull($contract->assigned_at);
        $this->assertSame($this->rccUser->id, $contract->assigned_by);
        // Non-imported contracts transition through draft → rental_computed
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status);
    }

    public function test_assign_preserves_legacy_location(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract(['location' => '12']);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        $this->assertSame('12', $contract->location, 'Legacy location must not be overwritten');
        $this->assertSame($plot->id, $contract->plot_id);
    }

    public function test_assign_creates_history_record(): void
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
        $this->assertNotNull($assignment->assigned_at);
        $this->assertSame($this->rccUser->id, $assignment->assigned_by);
    }

    public function test_assign_rejects_already_assigned_contract(): void
    {
        $this->actingAs($this->rccUser);
        $plot1 = $this->createPlot(['plot_number' => 'P1']);
        $plot2 = $this->createPlot(['plot_number' => 'P2']);
        $contract = $this->createImportedContract();

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot1->id,
        ])->assertOk();

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot2->id,
        ])->assertStatus(422);
    }

    public function test_assign_rejects_full_plot(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot(['capacity' => 1]);
        $contract1 = $this->createImportedContract(['id' => 'ctr-full-1']);
        $contract2 = $this->createImportedContract(['id' => 'ctr-full-2']);

        $this->postJson("/api/assign-plot/{$contract1->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $this->postJson("/api/assign-plot/{$contract2->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertStatus(422);
    }

    public function test_assign_rejects_nonexistent_plot(): void
    {
        $this->actingAs($this->rccUser);
        $contract = $this->createImportedContract();

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => 'plot-nonexistent',
        ])->assertStatus(422);
    }

    public function test_assign_rejects_soft_deleted_plot(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $plot->delete();
        $contract = $this->createImportedContract();

        // In SQLite (test DB), exists:plots,id may pass for soft-deleted records
        // because the global SoftDeletes scope isn't applied to raw exists queries.
        // Plot::find() then returns null, producing a 404.
        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertStatus(404);
    }

    // ── Verify endpoint ──────────────────────────────────────────────────

    public function test_verify_assigned_contract(): void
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

        $assignment = PlotAssignment::where('contract_id', $contract->id)
            ->where('status', PlotAssignment::STATUS_VERIFIED)
            ->first();
        $this->assertNotNull($assignment);
        $this->assertNotNull($assignment->verified_at);
        $this->assertSame($this->rccUser->id, $assignment->verified_by);
    }

    public function test_verify_rejects_unassigned_contract(): void
    {
        $this->actingAs($this->rccUser);
        $contract = $this->createImportedContract();

        $this->postJson("/api/assign-plot/{$contract->id}/verify")->assertStatus(422);
    }

    public function test_verify_rejects_already_verified(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract();

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $this->postJson("/api/assign-plot/{$contract->id}/verify")->assertOk();
        $this->postJson("/api/assign-plot/{$contract->id}/verify")->assertStatus(422);
    }

    // ── Unassign endpoint ────────────────────────────────────────────────

    public function test_unassign_clears_plot_and_reverts_status(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract();

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $this->postJson("/api/assign-plot/{$contract->id}/unassign")->assertOk();

        $contract->refresh();
        $this->assertNull($contract->plot_id);
        $this->assertNull($contract->assignment_status);
        $this->assertNull($contract->assigned_at);
        $this->assertNull($contract->assigned_by);
        $this->assertNull($contract->verified_at);
        $this->assertNull($contract->verified_by);
        // for_plot_assignment contracts revert to for_plot_assignment
        $this->assertSame(Contract::STATUS_FOR_PLOT_ASSIGNMENT, $contract->status);
    }

    public function test_unassign_creates_history_record(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract();

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $this->postJson("/api/assign-plot/{$contract->id}/unassign", [
            'reason' => 'Wrong location',
        ])->assertOk();

        // The unassign creates a NEW history record with the reason.
        // The original assign record is updated to unassigned but without reason.
        $unassignRecord = PlotAssignment::where('contract_id', $contract->id)
            ->where('status', PlotAssignment::STATUS_UNASSIGNED)
            ->whereNotNull('reason')
            ->first();
        $this->assertNotNull($unassignRecord, 'Expected a new unassign history record with reason');
        $this->assertSame($plot->id, $unassignRecord->plot_id);
        $this->assertSame('Wrong location', $unassignRecord->reason);
        $this->assertNotNull($unassignRecord->unassigned_at);
        $this->assertSame($this->rccUser->id, $unassignRecord->unassigned_by);
    }

    public function test_unassign_preserves_legacy_location(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract(['location' => '12']);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $this->postJson("/api/assign-plot/{$contract->id}/unassign")->assertOk();

        $contract->refresh();
        $this->assertSame('12', $contract->location, 'Legacy location must survive unassign');
    }

    public function test_unassign_rejects_unassigned_contract(): void
    {
        $this->actingAs($this->rccUser);
        $contract = $this->createImportedContract();

        $this->postJson("/api/assign-plot/{$contract->id}/unassign")->assertStatus(422);
    }

    // ── Reassignment ─────────────────────────────────────────────────────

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

        // History should have 3 records: assigned(p1), unassigned(p1), assigned(p2)
        $history = PlotAssignment::where('contract_id', $contract->id)->get();
        $this->assertCount(3, $history);
    }

    // ── Capacity enforcement ─────────────────────────────────────────────

    public function test_assign_respects_capacity(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot(['capacity' => 2]);

        $c1 = $this->createImportedContract(['id' => 'ctr-cap-1']);
        $c2 = $this->createImportedContract(['id' => 'ctr-cap-2']);
        $c3 = $this->createImportedContract(['id' => 'ctr-cap-3']);

        $this->postJson("/api/assign-plot/{$c1->id}/assign", ['plot_id' => $plot->id])->assertOk();
        $this->postJson("/api/assign-plot/{$c2->id}/assign", ['plot_id' => $plot->id])->assertOk();
        $this->postJson("/api/assign-plot/{$c3->id}/assign", ['plot_id' => $plot->id])->assertStatus(422);
    }

    // ── History endpoint ─────────────────────────────────────────────────

    public function test_history_returns_assignments(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract();

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $res = $this->getJson("/api/assign-plot/{$contract->id}/history")->assertOk();
        $data = $res->json('data');

        $this->assertCount(1, $data);
        $this->assertSame(PlotAssignment::STATUS_ASSIGNED, $data[0]['status']);
        $this->assertSame($plot->id, $data[0]['plot_id']);
    }

    // ── Stats endpoint ───────────────────────────────────────────────────

    public function test_stats_returns_correct_counts(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();

        $c1 = $this->createImportedContract(['id' => 'ctr-stat-1']);
        $c2 = $this->createImportedContract(['id' => 'ctr-stat-2']);

        $this->postJson("/api/assign-plot/{$c1->id}/assign", ['plot_id' => $plot->id])->assertOk();

        $res = $this->getJson('/api/assign-plot/stats')->assertOk();
        $data = $res->json('data');

        $this->assertGreaterThan(0, $data['total']);
        $this->assertGreaterThan(0, $data['assigned']);
    }

    // ── Occupancy consistency ────────────────────────────────────────────

    public function test_for_plot_assignment_does_not_occupy_plot(): void
    {
        $plot = $this->createPlot(['capacity' => 5]);

        $this->createImportedContract([
            'id' => 'ctr-occ-test',
            'plot_id' => null,
        ]);

        $plot->refresh();
        $this->assertSame('available', $plot->status);
        $this->assertSame(0, $plot->occupant_count);
        $this->assertSame(5, $plot->remaining_capacity);
    }

    // ── Imported complete contract → NO auto-release on plot assignment ──

    public function test_imported_complete_contract_not_released_after_plot_assignment(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract([
            'import_batch_id' => 'imp-test-batch',
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'lot_type' => 'individual',
            'ordinance_period' => '2013_present',
        ]);

        $res = $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ]);

        $res->assertOk()->assertJson(['success' => true]);

        $contract->refresh();
        $this->assertSame($plot->id, $contract->plot_id);
        // Imported plot assign marks the legacy cycle historically complete → approved.
        $this->assertSame(Contract::STATUS_APPROVED, $contract->status);
        $this->assertSame(PlotAssignment::STATUS_ASSIGNED, $contract->assignment_status);
    }

    public function test_imported_complete_no_burial_created_on_plot_assignment(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract([
            'import_batch_id' => 'imp-burial-test',
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'lot_type' => 'individual',
            'ordinance_period' => '2013_present',
            'deceased_name_new' => 'Juan Dela Cruz',
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        $burialCount = \App\Models\Burial::where('contract_id', $contract->id)->count();
        $this->assertSame(0, $burialCount, 'Import must NOT create burial on plot assignment');
    }

    public function test_imported_complete_no_burial_created_idempotent(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract([
            'import_batch_id' => 'imp-idempotent-test',
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'lot_type' => 'individual',
            'ordinance_period' => '2013_present',
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $burialCount = \App\Models\Burial::where('contract_id', $contract->id)->count();
        $this->assertSame(0, $burialCount, 'Import must NOT create burial records');
    }

    public function test_imported_complete_no_fabricated_approval_timestamps(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract([
            'import_batch_id' => 'imp-no-approval-test',
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'lot_type' => 'individual',
            'ordinance_period' => '2013_present',
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        $this->assertNull($contract->approved_by_treasurer_at);
        $this->assertNull($contract->approved_by_mayor_at);
    }

    public function test_normal_contract_not_released_on_assignment(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract([
            // No import_batch_id — this is a normal contract
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        // Non-imported contracts now transition to rental_computed after plot assignment
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status);
        $this->assertNotSame(Contract::STATUS_RELEASED, $contract->status);
    }

    public function test_imported_complete_rejects_full_plot(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot(['capacity' => 1]);
        $c1 = $this->createImportedContract([
            'id' => 'ctr-imp-full-1',
            'import_batch_id' => 'imp-full-test',
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'lot_type' => 'individual',
            'ordinance_period' => '2013_present',
        ]);
        $c2 = $this->createImportedContract([
            'id' => 'ctr-imp-full-2',
            'import_batch_id' => 'imp-full-test',
        ]);

        $this->postJson("/api/assign-plot/{$c1->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $c1->refresh();
        $this->assertSame(Contract::STATUS_APPROVED, $c1->status, 'Imported plot assign marks the legacy cycle approved');

        $this->postJson("/api/assign-plot/{$c2->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertStatus(422);
    }

    public function test_imported_complete_derives_ordinance_period(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createImportedContract([
            'import_batch_id' => 'imp-ordinance-test',
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'ordinance_period' => null,
            'commencement_date' => '2010-06-15',
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        $this->assertSame('2002_2013', $contract->ordinance_period);
        $this->assertSame(Contract::STATUS_APPROVED, $contract->status, 'Imported plot assign marks the legacy cycle approved');
    }

    public function test_imported_complete_derives_lot_type_from_plot(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot(['lot_type' => 'family']);
        $contract = $this->createImportedContract([
            'import_batch_id' => 'imp-lottype-test',
            'amount_paid' => 15000,
            'total_amount' => 15000,
            'lot_type' => null,
            'ordinance_period' => '2013_present',
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        $this->assertSame('family', $contract->lot_type);
        $this->assertSame(Contract::STATUS_APPROVED, $contract->status, 'Imported plot assign marks the legacy cycle approved');
    }

    // ── Walk-in (non-imported) plot assignment ─────────────────────────

    private function createWalkInContract(array $overrides = []): Contract
    {
        $client = $this->createClient();

        return Contract::create(array_merge([
            'id' => 'ctr-wk-'.Str::random(6),
            'contract_number' => 'HMC-WK-'.random_int(1000, 9999),
            'client_id' => $client->id,
            'plot_id' => null,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'total_amount' => 0,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_FOR_PLOT_ASSIGNMENT,
            'amount_paid' => 0,
            'balance_remaining' => 0,
            'deceased_name_new' => 'Juan Dela Cruz',
            'died_on_new' => now()->subYear()->toDateString(),
        ], $overrides));
    }

    public function test_walkin_assign_derives_total_amount_from_plot(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot([
            'lot_kind' => 'individual',
            // plots.lot_type enum is single|family|apartment ("individual" is
            // contract-only and fails MySQL's strict enum check).
            'lot_type' => 'single',
            'actual_width_m' => 3,
            'actual_length_m' => 4,
            'ordinance_price' => 5000,
        ]);
        $contract = $this->createWalkInContract([
            'total_amount' => 0,
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        $this->assertGreaterThan(0, (float) $contract->total_amount, 'total_amount must be derived from plot');
        $this->assertSame('individual', $contract->lot_type);
        $this->assertNotNull($contract->ordinance_period);
    }

    public function test_walkin_assign_transitions_to_rental_computed(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot([
            'lot_kind' => 'individual',
            'actual_width_m' => 3,
            'actual_length_m' => 4,
            'ordinance_price' => 5000,
        ]);
        $contract = $this->createWalkInContract([
            'total_amount' => 0,
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        $this->assertSame(Contract::STATUS_RENTAL_COMPUTED, $contract->status);
    }

    public function test_walkin_assign_no_auto_release(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createWalkInContract();

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        $this->assertNotSame(Contract::STATUS_RELEASED, $contract->status);
        $this->assertNotSame(Contract::STATUS_APPROVED, $contract->status);
        $this->assertNotSame(Contract::STATUS_PENDING_APPROVAL, $contract->status);
        $this->assertNull($contract->approved_by_treasurer_at);
        $this->assertNull($contract->approved_by_mayor_at);
    }

    public function test_walkin_assign_no_burial_created(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot();
        $contract = $this->createWalkInContract([
            'deceased_name_new' => 'Juan Dela Cruz',
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $burialCount = \App\Models\Burial::where('contract_id', $contract->id)->count();
        $this->assertSame(0, $burialCount, 'Walk-in must NOT create burial on plot assignment');
    }

    public function test_walkin_assign_refreshes_payment_totals(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot([
            'lot_kind' => 'individual',
            'actual_width_m' => 3,
            'actual_length_m' => 4,
            'ordinance_price' => 5000,
        ]);
        $contract = $this->createWalkInContract([
            'amount_paid' => 0,
            'total_amount' => 0,
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        $this->assertGreaterThan(0, (float) $contract->total_amount);
        // refreshPaymentTotals sums from the payments() table,
        // so without Payment records, amount_paid resets to 0
        // and balance = total_amount.
        $this->assertEqualsWithDelta(
            $contract->total_amount,
            $contract->balance_remaining,
            0.01,
            'balance_remaining must equal total_amount when no payments exist',
        );
    }

    public function test_walkin_existing_total_amount_not_overwritten(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot([
            'lot_kind' => 'individual',
            'actual_width_m' => 3,
            'actual_length_m' => 4,
            'ordinance_price' => 5000,
        ]);
        $contract = $this->createWalkInContract([
            'total_amount' => 99999,
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        $this->assertEquals(99999, $contract->total_amount, 'Existing total_amount must not be overwritten');
    }

    public function test_imported_assign_no_auto_derive_payment_fields(): void
    {
        $this->actingAs($this->rccUser);
        $plot = $this->createPlot([
            'lot_kind' => 'individual',
            // plots.lot_type enum is single|family|apartment ("individual" is
            // contract-only and fails MySQL's strict enum check).
            'lot_type' => 'single',
            'actual_width_m' => 3,
            'actual_length_m' => 4,
            'ordinance_price' => 5000,
        ]);
        $contract = $this->createImportedContract([
            'import_batch_id' => 'imp-no-derive',
            'total_amount' => 0,
            'lot_type' => null,
            'ordinance_period' => null,
        ]);

        $this->postJson("/api/assign-plot/{$contract->id}/assign", [
            'plot_id' => $plot->id,
        ])->assertOk();

        $contract->refresh();
        // Imported contracts must NOT have total_amount auto-derived.
        // lot_type and ordinance_period are filled by existing import logic (acceptable).
        $this->assertEquals(0, (float) $contract->total_amount, 'Imported contracts must NOT have total_amount auto-derived');
        $this->assertSame(Contract::STATUS_APPROVED, $contract->status, 'Imported plot assign marks the legacy cycle approved');
        $this->assertNull($contract->approved_by_treasurer_at);
        $this->assertNull($contract->approved_by_mayor_at);
    }
}
