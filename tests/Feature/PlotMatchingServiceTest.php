<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\User;
use App\Services\PlotMatchingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Phase 3/4 of docs/automatic-plot-matching-implementation.md:
 * PlotMatchingService is the new, additive matcher used for block_id /
 * cemetery_id save triggers (previously no matching ran on those changes at
 * all — only plot_number changes triggered LegacyPlotMatcher, which these
 * tests leave untouched).
 */
class PlotMatchingServiceTest extends TestCase
{
    use RefreshDatabase;

    private User $cemeteryAdminUser;

    protected function setUp(): void
    {
        parent::setUp();

        $this->cemeteryAdminUser = User::query()->firstOrCreate(
            ['email' => 'cemetery-admin-matching@himlayan.gov.ph'],
            [
                'id' => 'test-cemetery-admin-matching',
                'name' => 'Test Cemetery Admin Matching',
                'password' => 'Admin@123',
                'role' => 'engineer',
                'is_active' => true,
            ],
        );
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-pm-'.Str::random(6),
            'plot_number' => 'PM-'.Str::random(4),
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
        $client = Client::create([
            'id' => 'cli-pm-'.Str::random(6),
            'full_name' => 'Matching Test Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
        ]);

        return Contract::create(array_merge([
            'id' => 'ctr-pm-'.Str::random(6),
            'contract_number' => 'HMC-PM-'.random_int(1000, 9999),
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
            'deceased_name_new' => 'Pending Match Deceased',
        ], $overrides));
    }

    // ── Normalization ────────────────────────────────────────────────────

    public function test_normalizes_whitespace_and_case_but_not_leading_zeros(): void
    {
        $this->assertSame('A-001', PlotMatchingService::normalizePlotNumber(' a - 001 '));
        $this->assertSame('A-001', PlotMatchingService::normalizePlotNumber('A-001'));
        $this->assertNotSame(
            PlotMatchingService::normalizePlotNumber('A-01'),
            PlotMatchingService::normalizePlotNumber('A-001'),
        );
    }

    // ── cemetery_id / block_id change triggers matching ───────────────────

    public function test_cemetery_id_change_triggers_matching(): void
    {
        $this->actingAs($this->cemeteryAdminUser);

        $contract = $this->createImportedContract(['legacy_plot_location' => 'CEM-027']);
        $plot = $this->createPlot(['plot_number' => 'CEM-027', 'cemetery_id' => null]);

        // plot_number did not change, so LegacyPlotMatcher's existing trigger
        // would not fire — this exercises the new cemetery_id trigger only.
        $res = $this->putJson("/api/plots/{$plot->id}", [
            'cemetery_id' => 'cemetery-2',
        ]);

        $res->assertOk();
        $autoMatched = $res->json('auto_matched');
        $this->assertNotEmpty($autoMatched);
        $this->assertTrue($autoMatched[0]['assigned']);

        $contract->refresh();
        $this->assertSame($plot->id, $contract->plot_id);
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status);
    }

    public function test_block_id_change_triggers_matching(): void
    {
        $this->actingAs($this->cemeteryAdminUser);

        $contract = $this->createImportedContract(['legacy_plot_location' => 'BLK-050']);
        $plot = $this->createPlot(['plot_number' => 'BLK-050', 'block_id' => null]);

        $block = \App\Models\Block::create([
            'id' => 'blk-pm-'.Str::random(6),
            'label' => 'Block PM',
            'section' => 'A',
            'lat' => 16.5,
            'lng' => 121.1,
            'polygon_vertices' => [[0, 0], [0, 1], [1, 1], [1, 0]],
        ]);

        // plot_number did not change, so LegacyPlotMatcher's existing trigger
        // would not fire — this exercises the new block_id trigger only.
        $res = $this->putJson("/api/plots/{$plot->id}", [
            'block_id' => $block->id,
        ]);

        $res->assertOk();
        $autoMatched = $res->json('auto_matched');
        $this->assertNotEmpty($autoMatched);
        $this->assertTrue($autoMatched[0]['assigned']);

        $contract->refresh();
        $this->assertSame($plot->id, $contract->plot_id);
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status);
    }

    public function test_unrelated_field_change_does_not_trigger_matching(): void
    {
        $this->actingAs($this->cemeteryAdminUser);

        $contract = $this->createImportedContract(['legacy_plot_location' => 'NOOP-1']);
        $plot = $this->createPlot(['plot_number' => 'NOOP-1']);

        $res = $this->putJson("/api/plots/{$plot->id}", [
            'notes' => 'just a note, nothing identity-shaped changed',
        ]);

        $res->assertOk();
        $this->assertEmpty($res->json('auto_matched'));

        $contract->refresh();
        $this->assertNull($contract->plot_id, 'A save that does not touch identity fields must not auto-match');
    }

    public function test_plot_number_change_still_uses_legacy_matcher_unaffected(): void
    {
        $this->actingAs($this->cemeteryAdminUser);

        $contract = $this->createImportedContract(['legacy_plot_location' => 'RENAMED-1']);
        $plot = $this->createPlot(['plot_number' => 'OLD-NAME-1']);

        $res = $this->putJson("/api/plots/{$plot->id}", [
            'plot_number' => 'RENAMED-1',
        ]);

        $res->assertOk();
        $autoMatched = $res->json('auto_matched');
        $this->assertNotEmpty($autoMatched);
        $this->assertTrue($autoMatched[0]['assigned']);

        $contract->refresh();
        $this->assertSame($plot->id, $contract->plot_id);
    }

    // ── Ambiguity (Case F) ──────────────────────────────────────────────

    public function test_refuses_to_link_when_plot_number_is_not_unique_system_wide(): void
    {
        $this->actingAs($this->cemeteryAdminUser);

        $contract = $this->createImportedContract(['legacy_plot_location' => 'DUP-1']);

        // Two active plots share the same number (different blocks/cemeteries
        // in a real deployment, but contracts carry no cemetery of their own
        // today — see docs/automatic-plot-matching-implementation.md §0.4).
        $plotA = $this->createPlot(['plot_number' => 'DUP-1']);
        $plotB = $this->createPlot(['plot_number' => 'DUP-1']);

        $result = PlotMatchingService::matchContractsForPlot($plotA);

        $this->assertCount(1, $result);
        $this->assertFalse($result[0]['assigned']);
        $this->assertSame('ambiguous_plot_number', $result[0]['reason']);

        $contract->refresh();
        $this->assertNull($contract->plot_id, 'An ambiguous match must never guess');

        // Keep $plotB referenced so static analysis does not flag it as
        // unused — its mere existence is what makes the match ambiguous.
        $this->assertNotSame($plotA->id, $plotB->id);
    }

    public function test_capacity_exceeded_is_reported_not_silently_dropped(): void
    {
        $plot = $this->createPlot(['plot_number' => 'CAP-1', 'capacity' => 1]);
        $existing = $this->createImportedContract(['legacy_plot_location' => 'CAP-1']);
        $overflow = $this->createImportedContract(['legacy_plot_location' => 'CAP-1']);

        $first = PlotMatchingService::matchContractsForPlot($plot);
        $this->assertCount(2, $first);

        $existing->refresh();
        $overflow->refresh();

        $assigned = collect($first)->where('assigned', true)->values();
        $rejected = collect($first)->where('assigned', false)->values();

        $this->assertCount(1, $assigned);
        $this->assertCount(1, $rejected);
        $this->assertSame('capacity_exceeded', $rejected[0]['reason']);
    }

    public function test_invalid_placeholder_plot_number_is_never_matched(): void
    {
        $this->createImportedContract(['legacy_plot_location' => 'undefined']);
        $plot = $this->createPlot(['plot_number' => 'undefined']);

        $result = PlotMatchingService::matchContractsForPlot($plot);

        $this->assertSame([], $result);
    }

    // ── Task 9 (second follow-up session): audit logging ──────────────────

    public function test_plot_creation_auto_match_is_audit_logged(): void
    {
        $this->actingAs($this->cemeteryAdminUser);
        $this->createImportedContract(['legacy_plot_location' => 'AUDIT-1']);

        $this->postJson('/api/plots', [
            'plot_number' => 'AUDIT-1',
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
        ])->assertOk();

        $log = \App\Models\ActivityLog::where('action', 'CREATE_PLOT')
            ->where('description', 'like', '%AUDIT-1%')
            ->latest('created_at')
            ->first();

        $this->assertNotNull($log);
        $this->assertStringContainsString('auto-linked 1 contract(s)', $log->description);
    }
}
