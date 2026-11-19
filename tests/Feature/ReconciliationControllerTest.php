<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Phase 6 of docs/automatic-plot-matching-implementation.md: bulk
 * reconciliation of existing unassigned records (imported before their
 * grave was plotted) against plots drawn since, without re-uploading the
 * original XLSX.
 */
class ReconciliationControllerTest extends TestCase
{
    use RefreshDatabase;

    private function cemeteryAdminUser(): User
    {
        return User::create([
            'id' => 'test-cemetery-admin-reconcile',
            'name' => 'Test Cemetery Admin Reconcile',
            'email' => 'test-cemetery-admin-reconcile@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
            'is_active' => true,
        ]);
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-recon-'.Str::random(6),
            'plot_number' => 'RECON-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function createPendingContract(array $overrides = []): Contract
    {
        $client = Client::create([
            'id' => 'cli-recon-'.Str::random(6),
            'full_name' => 'Reconcile Test Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
        ]);

        return Contract::create(array_merge([
            'id' => 'ctr-recon-'.Str::random(6),
            'contract_number' => 'HMC-RECON-'.random_int(1000, 9999),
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
        ], $overrides));
    }

    public function test_preview_finds_import_before_plot_candidates_without_writing(): void
    {
        $plot = $this->createPlot(['plot_number' => 'RECON-1']);
        $contract = $this->createPendingContract(['legacy_plot_location' => 'RECON-1']);

        $res = $this->actingAs($this->cemeteryAdminUser())->postJson('/api/reconciliation/preview');

        $res->assertOk()
            ->assertJsonPath('preview', true)
            ->assertJsonPath('summary.matched_contracts', 1);

        $this->assertNull($contract->refresh()->plot_id, 'Preview must never write');

        // Keep $plot referenced — its existence is what makes the row MATCHED.
        $this->assertNotNull($plot->id);
    }

    public function test_confirm_persists_the_matches_preview_showed(): void
    {
        $plot = $this->createPlot(['plot_number' => 'RECON-2']);
        $contract = $this->createPendingContract(['legacy_plot_location' => 'RECON-2']);
        $record = DeceasedRecord::create([
            'id' => 'dr-recon-2',
            'full_name' => 'Reconciled Standalone Deceased',
            'legacy_plot_location' => 'RECON-2-ALT',
        ]);
        $plot2 = $this->createPlot(['plot_number' => 'RECON-2-ALT']);

        $res = $this->actingAs($this->cemeteryAdminUser())->postJson('/api/reconciliation/confirm');

        $res->assertOk()
            ->assertJsonPath('preview', false)
            ->assertJsonPath('summary.matched_contracts', 1)
            ->assertJsonPath('summary.matched_deceased', 1);

        $this->assertSame($plot->id, $contract->refresh()->plot_id);
        $this->assertSame($plot2->id, $record->refresh()->plot_id);
    }

    public function test_confirm_is_idempotent(): void
    {
        $this->createPlot(['plot_number' => 'RECON-3']);
        $contract = $this->createPendingContract(['legacy_plot_location' => 'RECON-3']);

        $user = $this->cemeteryAdminUser();

        $first = $this->actingAs($user)->postJson('/api/reconciliation/confirm');
        $first->assertOk()->assertJsonPath('summary.matched_contracts', 1);

        $plotIdAfterFirst = $contract->refresh()->plot_id;
        $this->assertNotNull($plotIdAfterFirst);

        // Second run finds nothing left to do — the contract is no longer
        // "pending" (plot_id is set), so it is not a candidate at all.
        $second = $this->actingAs($user)->postJson('/api/reconciliation/confirm');
        $second->assertOk()->assertJsonPath('summary.total_candidates', 0);

        $this->assertSame($plotIdAfterFirst, $contract->refresh()->plot_id, 'A second run must not re-touch an already-matched record');
    }

    public function test_unmatched_and_ambiguous_records_are_reported_not_guessed(): void
    {
        $this->createPendingContract(['legacy_plot_location' => 'RECON-NO-PLOT-YET']);

        $this->createPlot(['plot_number' => 'RECON-DUP']);
        $this->createPlot(['plot_number' => 'RECON-DUP']);
        $this->createPendingContract(['legacy_plot_location' => 'RECON-DUP']);

        $res = $this->actingAs($this->cemeteryAdminUser())->postJson('/api/reconciliation/preview');

        $res->assertOk()
            ->assertJsonPath('summary.unmatched', 1)
            ->assertJsonPath('summary.ambiguous', 1)
            ->assertJsonPath('summary.matched_contracts', 0);
    }

    public function test_verified_assignment_is_not_disturbed_by_reconciliation(): void
    {
        // A contract that already has plot_id set is not "pending" at all,
        // so it never appears as a reconciliation candidate in the first
        // place — the strongest form of "leave verified assignments alone".
        $plot = $this->createPlot(['plot_number' => 'RECON-VERIFIED']);
        $contract = $this->createPendingContract([
            'legacy_plot_location' => 'RECON-VERIFIED',
            'plot_id' => $plot->id,
            'status' => Contract::STATUS_APPROVED,
        ]);

        $res = $this->actingAs($this->cemeteryAdminUser())->postJson('/api/reconciliation/confirm');

        $res->assertOk()->assertJsonPath('summary.total_candidates', 0);
        $this->assertSame($plot->id, $contract->refresh()->plot_id);
        $this->assertSame(Contract::STATUS_APPROVED, $contract->refresh()->status);
    }

    public function test_capacity_conflicts_are_reported_in_the_summary(): void
    {
        $this->createPlot(['plot_number' => 'RECON-CAP', 'capacity' => 1]);
        $this->createPendingContract(['id' => 'ctr-recon-cap-1', 'legacy_plot_location' => 'RECON-CAP']);
        $this->createPendingContract(['id' => 'ctr-recon-cap-2', 'legacy_plot_location' => 'RECON-CAP']);

        $res = $this->actingAs($this->cemeteryAdminUser())->postJson('/api/reconciliation/confirm');

        $res->assertOk()
            ->assertJsonPath('summary.matched_contracts', 1)
            ->assertJsonPath('summary.capacity_conflicts', 1);
    }

    public function test_requires_authentication(): void
    {
        $this->postJson('/api/reconciliation/preview')->assertUnauthorized();
        $this->postJson('/api/reconciliation/confirm')->assertUnauthorized();
    }

    public function test_engineer_cannot_preview_or_confirm_contract_matching_even_with_missing_permission_flags(): void
    {
        $engineer = User::factory()->create(['role' => 'engineer', 'is_active' => true]);
        $this->actingAs($engineer)->postJson('/api/reconciliation/preview')->assertForbidden();
        $this->postJson('/api/reconciliation/confirm')->assertForbidden();
        $this->postJson('/api/import/contracts/preview', ['rows' => []])->assertForbidden();
        $this->postJson('/api/import/contracts', ['rows' => []])->assertForbidden();
        $this->getJson('/api/import-batches')->assertForbidden();
    }

    public function test_disabled_contract_permission_blocks_cemetery_admin_but_admin_can_reconcile(): void
    {
        \App\Models\Setting::set('role.cemetery_admin.contracts', '0');
        $this->actingAs($this->cemeteryAdminUser())->postJson('/api/reconciliation/preview')->assertForbidden();
        $admin = User::factory()->create(['role' => 'super_admin', 'is_active' => true]);
        $this->actingAs($admin)->postJson('/api/reconciliation/preview')->assertOk();
        $this->postJson('/api/reconciliation/confirm')->assertOk();
        $this->assertDatabaseHas('activity_logs', ['action' => 'RECONCILE_PLOT_MATCHES']);
    }

    // ── Task 5: preview/confirmation consistency ───────────────────────────

    public function test_soft_deleted_plots_are_never_matched(): void
    {
        $plot = $this->createPlot(['plot_number' => 'RECON-SOFT']);
        $contract = $this->createPendingContract(['legacy_plot_location' => 'RECON-SOFT']);
        $plot->delete();

        $preview = $this->actingAs($this->cemeteryAdminUser())->postJson('/api/reconciliation/preview');
        $preview->assertOk()->assertJsonPath('summary.unmatched', 1);

        $confirm = $this->postJson('/api/reconciliation/confirm');
        $confirm->assertOk()->assertJsonPath('summary.matched_contracts', 0);

        $this->assertNull($contract->refresh()->plot_id, 'A soft-deleted plot must never be matched');
    }

    public function test_confirm_revalidates_rather_than_trusting_a_stale_preview(): void
    {
        // Simulates a concurrent change between preview and confirm: preview
        // shows the row as eligible, but by the time confirm runs the plot
        // has genuinely filled up from a different action. Confirm must
        // re-check live state and report the conflict instead of forcing it.
        $plot = $this->createPlot(['plot_number' => 'RECON-STALE', 'capacity' => 1]);
        $contract = $this->createPendingContract(['legacy_plot_location' => 'RECON-STALE']);

        $preview = $this->actingAs($this->cemeteryAdminUser())->postJson('/api/reconciliation/preview');
        $preview->assertOk()->assertJsonPath('summary.matched_contracts', 1);

        // A different action fills the plot in the meantime (e.g. a manual
        // Contract workspace assignment).
        $other = $this->createPendingContract(['legacy_plot_location' => null, 'plot_id' => $plot->id, 'status' => Contract::STATUS_APPROVED]);

        $confirm = $this->postJson('/api/reconciliation/confirm');
        $confirm->assertOk()->assertJsonPath('summary.capacity_conflicts', 1);

        $this->assertNull($contract->refresh()->plot_id, 'Confirm must not force an assignment that preview-time state no longer supports');
        $this->assertSame($plot->id, $other->refresh()->plot_id);
    }
}
