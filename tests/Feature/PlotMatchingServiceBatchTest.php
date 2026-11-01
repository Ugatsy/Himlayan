<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Services\PlotMatchingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Phase 5's batch matchers (the inverse, contract/deceased-centric direction
 * used by import + future bulk reconciliation): matchPendingContractsBatch()
 * and matchStandaloneDeceasedRecordsBatch(). See
 * docs/automatic-plot-matching-implementation.md Phase 5.
 */
class PlotMatchingServiceBatchTest extends TestCase
{
    use RefreshDatabase;

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-pmb-'.Str::random(6),
            'plot_number' => 'PMB-'.Str::random(4),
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
            'id' => 'cli-pmb-'.Str::random(6),
            'full_name' => 'Batch Test Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
        ]);

        return Contract::create(array_merge([
            'id' => 'ctr-pmb-'.Str::random(6),
            'contract_number' => 'HMC-PMB-'.random_int(1000, 9999),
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

    public function test_batch_matches_unique_contract_and_syncs_deceased_plot_id(): void
    {
        $plot = $this->createPlot(['plot_number' => 'BATCH-1']);
        $contract = $this->createPendingContract(['legacy_plot_location' => 'BATCH-1']);
        $deceased = DeceasedRecord::create([
            'id' => 'dr-pmb-1',
            'full_name' => 'Batch Deceased',
            'contract_id' => $contract->id,
            'plot_id' => null,
        ]);

        $results = PlotMatchingService::matchPendingContractsBatch(collect([$contract]));

        $this->assertCount(1, $results);
        $this->assertSame('MATCHED', $results[0]['result']);
        $this->assertTrue($results[0]['assigned']);

        $contract->refresh();
        $this->assertSame($plot->id, $contract->plot_id);
        $this->assertSame(Contract::STATUS_DRAFT, $contract->status);

        $deceased->refresh();
        $this->assertSame($plot->id, $deceased->plot_id, 'Contract-linked deceased plot_id must sync on auto-match');
    }

    public function test_batch_never_overwrites_a_record_assigned_since_it_was_loaded(): void
    {
        $plot = $this->createPlot(['plot_number' => 'STALE-SOURCE']);
        $other = $this->createPlot(['plot_number' => 'MANUAL-ASSIGNMENT']);
        $contract = $this->createPendingContract(['legacy_plot_location' => $plot->plot_number]);
        Contract::whereKey($contract->id)->update(['plot_id' => $other->id, 'status' => Contract::STATUS_DRAFT]);
        $record = DeceasedRecord::create([
            'id' => 'dr-stale-source', 'full_name' => 'Stale Source', 'legacy_plot_location' => $plot->plot_number,
        ]);
        DeceasedRecord::whereKey($record->id)->update(['plot_id' => $other->id]);

        $contracts = PlotMatchingService::matchPendingContractsBatch(collect([$contract]));
        $deceased = PlotMatchingService::matchStandaloneDeceasedRecordsBatch(collect([$record]));

        foreach ([$contracts[0], $deceased[0]] as $row) {
            $this->assertFalse($row['assigned']);
            $this->assertSame('record_no_longer_pending', $row['reason']);
        }
        $this->assertSame($other->id, $contract->refresh()->plot_id);
        $this->assertSame($other->id, $record->refresh()->plot_id);
    }

    public function test_batch_reports_ambiguous_without_linking(): void
    {
        $this->createPlot(['plot_number' => 'BATCH-DUP']);
        $this->createPlot(['plot_number' => 'BATCH-DUP']);
        $contract = $this->createPendingContract(['legacy_plot_location' => 'BATCH-DUP']);

        $results = PlotMatchingService::matchPendingContractsBatch(collect([$contract]));

        $this->assertSame('AMBIGUOUS', $results[0]['result']);
        $this->assertFalse($results[0]['assigned']);

        $this->assertNull($contract->refresh()->plot_id);
    }

    public function test_batch_reports_unmatched_when_no_plot_exists_yet(): void
    {
        $contract = $this->createPendingContract(['legacy_plot_location' => 'NOT-DRAWN-YET']);

        $results = PlotMatchingService::matchPendingContractsBatch(collect([$contract]));

        $this->assertSame('UNMATCHED', $results[0]['result']);
        $this->assertFalse($results[0]['assigned']);
        $this->assertNull($contract->refresh()->plot_id);
    }

    public function test_contract_batch_does_not_report_success_when_locked_recheck_rejects_stale_capacity(): void
    {
        $plot = $this->createPlot(['plot_number' => 'STALE-CONTRACT', 'capacity' => 1]);
        $this->createPendingContract(['plot_id' => $plot->id, 'status' => Contract::STATUS_DRAFT]);
        $pending = $this->createPendingContract(['legacy_plot_location' => $plot->plot_number]);
        $staleCounts = [$plot->id => 0];

        $rows = PlotMatchingService::matchPendingContractsBatch(collect([$pending]), false, $staleCounts);

        $this->assertSame('CAPACITY_EXCEEDED', $rows[0]['result']);
        $this->assertFalse($rows[0]['assigned']);
        $this->assertSame(1, $rows[0]['used_capacity_after']);
        $this->assertNull($pending->refresh()->plot_id);
    }

    public function test_deceased_batch_rechecks_stale_capacity_under_the_plot_lock(): void
    {
        $plot = $this->createPlot(['plot_number' => 'STALE-DECEASED', 'capacity' => 1]);
        $this->createPendingContract(['plot_id' => $plot->id, 'status' => Contract::STATUS_DRAFT]);
        $pending = DeceasedRecord::create([
            'id' => 'dr-stale-capacity', 'full_name' => 'Pending Historical Record',
            'legacy_plot_location' => $plot->plot_number,
        ]);
        $staleCounts = [$plot->id => 0];

        $rows = PlotMatchingService::matchStandaloneDeceasedRecordsBatch(collect([$pending]), false, $staleCounts);

        $this->assertSame('CAPACITY_EXCEEDED', $rows[0]['result']);
        $this->assertFalse($rows[0]['assigned']);
        $this->assertSame(1, $rows[0]['used_capacity_after']);
        $this->assertNull($pending->refresh()->plot_id);
    }

    public function test_batch_handles_multiple_contracts_against_one_capacity_limited_plot(): void
    {
        $plot = $this->createPlot(['plot_number' => 'BATCH-CAP', 'capacity' => 2]);
        $contracts = collect([
            $this->createPendingContract(['id' => 'ctr-cap-a', 'legacy_plot_location' => 'BATCH-CAP']),
            $this->createPendingContract(['id' => 'ctr-cap-b', 'legacy_plot_location' => 'BATCH-CAP']),
            $this->createPendingContract(['id' => 'ctr-cap-c', 'legacy_plot_location' => 'BATCH-CAP']),
        ]);

        $results = PlotMatchingService::matchPendingContractsBatch($contracts);

        $matched = collect($results)->where('result', 'MATCHED')->values();
        $exceeded = collect($results)->where('result', 'CAPACITY_EXCEEDED')->values();

        $this->assertCount(2, $matched);
        $this->assertCount(1, $exceeded);
        // The third row to process a capacity-2 plot sees 2 already used.
        $this->assertSame(2, $exceeded[0]['used_capacity_before']);
        $this->assertSame(2, $exceeded[0]['used_capacity_after'], 'Projected count must not advance past the actual plot capacity');

        // The matching capacity gate counts all non-cancelled contracts
        // (including draft, to prevent over-assignment), but a matched
        // contract is deliberately left in 'draft' (never auto-released —
        // see linkContractToPlot()), and 'draft' is excluded from
        // computed_status/occupancy itself, exactly like LegacyPlotMatcher's
        // own matching (LegacyPlotAutoMatchTest::test_auto_match_updates_occupancy).
        // The map stays "available" until the contract progresses past draft.
        $plot->refresh();
        $this->assertSame('available', $plot->computed_status);
    }

    public function test_dry_run_does_not_mutate_but_still_simulates_capacity(): void
    {
        $this->createPlot(['plot_number' => 'BATCH-DRY', 'capacity' => 1]);
        $contracts = collect([
            $this->createPendingContract(['id' => 'ctr-dry-a', 'legacy_plot_location' => 'BATCH-DRY']),
            $this->createPendingContract(['id' => 'ctr-dry-b', 'legacy_plot_location' => 'BATCH-DRY']),
        ]);

        $results = PlotMatchingService::matchPendingContractsBatch($contracts, dryRun: true);

        $this->assertSame('MATCHED', $results[0]['result']);
        $this->assertSame('CAPACITY_EXCEEDED', $results[1]['result']);

        // Nothing was actually written.
        $this->assertNull(Contract::find('ctr-dry-a')->plot_id);
        $this->assertNull(Contract::find('ctr-dry-b')->plot_id);
    }

    public function test_invalid_placeholder_reference_is_never_matched_in_batch(): void
    {
        $this->createPlot(['plot_number' => 'undefined']);
        $contract = $this->createPendingContract(['legacy_plot_location' => 'undefined']);

        $results = PlotMatchingService::matchPendingContractsBatch(collect([$contract]));

        $this->assertSame('INVALID_REFERENCE', $results[0]['result']);
        $this->assertNull($contract->refresh()->plot_id);
    }

    // ── Standalone deceased ───────────────────────────────────────────────

    public function test_standalone_deceased_batch_matches_and_counts_as_capacity(): void
    {
        $plot = $this->createPlot(['plot_number' => 'STANDALONE-1', 'capacity' => 1]);
        $record = DeceasedRecord::create([
            'id' => 'dr-standalone-1',
            'full_name' => 'Standalone Historical Deceased',
            'contract_id' => null,
            'plot_id' => null,
            'legacy_plot_location' => 'STANDALONE-1',
        ]);

        $results = PlotMatchingService::matchStandaloneDeceasedRecordsBatch(collect([$record]));

        $this->assertSame('MATCHED', $results[0]['result']);
        $record->refresh();
        $this->assertSame($plot->id, $record->plot_id);

        $plot->refresh();
        $this->assertSame('full', $plot->computed_status, 'One direct deceased record on a capacity-1 plot must read full');
        $this->assertSame(1, $plot->occupant_count);
    }

    public function test_standalone_deceased_batch_respects_existing_contract_occupancy(): void
    {
        $plot = $this->createPlot(['plot_number' => 'STANDALONE-2', 'capacity' => 1]);
        $this->createPendingContract([
            'legacy_plot_location' => null,
            'plot_id' => $plot->id,
            'status' => Contract::STATUS_APPROVED,
        ]);

        $record = DeceasedRecord::create([
            'id' => 'dr-standalone-2',
            'full_name' => 'Standalone Historical Deceased 2',
            'contract_id' => null,
            'plot_id' => null,
            'legacy_plot_location' => 'STANDALONE-2',
        ]);

        $results = PlotMatchingService::matchStandaloneDeceasedRecordsBatch(collect([$record]));

        $this->assertSame('CAPACITY_EXCEEDED', $results[0]['result']);
        $this->assertNull($record->refresh()->plot_id);
    }
}
