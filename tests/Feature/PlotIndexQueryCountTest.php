<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Pins the fix for the N+1 query defect in Plot's appended accessors
 * (occupant_count, held_contracts, has_direct_deceased,
 * direct_deceased_records previously re-queried per plot instead of
 * reusing PlotController::index()'s eager-loaded relations — 540 queries
 * for 100 occupied plots before the fix, 6 after, measured directly against
 * PlotController::index() with no HTTP middleware in the way).
 *
 * The HTTP-level query count also includes a fixed, plot-count-independent
 * block of settings lookups from HandleInertiaRequests::share() (feature
 * flags + public settings) that runs on every request regardless of this
 * endpoint — comparing the query count growth between two plot counts
 * cancels that fixed cost out instead of asserting an absolute ceiling.
 */
class PlotIndexQueryCountTest extends TestCase
{
    use RefreshDatabase;

    private function seedPlots(int $count, int $offset = 0): void
    {
        for ($i = $offset; $i < $offset + $count; $i++) {
            $plot = Plot::create([
                'id' => 'plot-qc-'.$i,
                'plot_number' => 'QC-'.$i,
                'section' => 'A',
                'lot_type' => 'single',
                'lot_kind' => 'individual',
                'capacity' => 1,
                'status' => 'available',
            ]);

            // Every third plot gets an occupying contract (with a deceased
            // record on half of those) so the accessors under test actually
            // have relations to resolve, not just empty collections.
            if ($i % 3 === 0) {
                $client = Client::create([
                    'id' => 'client-qc-'.$i,
                    'full_name' => 'QC Client '.$i,
                ]);
                $contract = Contract::create([
                    'id' => 'ctr-qc-'.$i,
                    'contract_number' => 'HMC-QC-'.$i,
                    'client_id' => $client->id,
                    'plot_id' => $plot->id,
                    'contract_type' => 'new',
                    'total_amount' => 20000,
                    'payment_type' => 'cash',
                    'status' => Contract::STATUS_RELEASED,
                    'amount_paid' => 20000,
                    'balance_remaining' => 0,
                ]);

                if ($i % 6 === 0) {
                    DeceasedRecord::create([
                        'id' => 'dec-qc-'.$i,
                        'full_name' => 'QC Deceased '.$i,
                        'contract_id' => $contract->id,
                    ]);
                }
            } elseif ($i % 5 === 0) {
                // A direct (no-contract) deceased record exercises the
                // has_direct_deceased / direct_deceased_records accessors.
                DeceasedRecord::create([
                    'id' => 'dec-direct-qc-'.$i,
                    'full_name' => 'QC Direct Deceased '.$i,
                    'plot_id' => $plot->id,
                ]);
            }
        }
    }

    private function countQueriesFor(int $limit): int
    {
        $queryCount = 0;
        DB::listen(function () use (&$queryCount) {
            $queryCount++;
        });

        $response = $this->getJson('/api/plots?limit='.$limit);
        $response->assertOk();
        $this->assertCount($limit, $response->json('data'));

        return $queryCount;
    }

    public function test_index_query_count_does_not_scale_with_plot_count(): void
    {
        $this->seedPlots(10, 0);
        $smallCount = $this->countQueriesFor(10);

        $this->seedPlots(10, 10); // brings the DB to 20 plots total
        $largeCount = $this->countQueriesFor(20);

        // Doubling the plot count (and the occupying/deceased rows with it)
        // must not meaningfully increase the query count — a fixed handful
        // of eager-load queries plus the same request-wide middleware
        // overhead for both calls. The regression this guards against added
        // ~5-6 queries PER PLOT, i.e. ~50-60 extra queries for 10 more plots.
        $this->assertLessThan(
            10,
            $largeCount - $smallCount,
            "Doubling the plot count from 10 to 20 added {$largeCount} - {$smallCount} queries; ".
            'expected well under 10 — the N+1 regression in Plot\'s appended accessors is likely back.'
        );
    }

    public function test_computed_fields_match_between_eager_loaded_and_fresh_queries(): void
    {
        $plot = Plot::create([
            'id' => 'plot-qc-cmp',
            'plot_number' => 'QC-CMP',
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 3,
            'status' => 'available',
        ]);

        $client = Client::create(['id' => 'client-qc-cmp', 'full_name' => 'QC Compare Client']);
        $contract = Contract::create([
            'id' => 'ctr-qc-cmp',
            'contract_number' => 'HMC-QC-CMP',
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_type' => 'new',
            'total_amount' => 20000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_RELEASED,
            'amount_paid' => 20000,
            'balance_remaining' => 0,
        ]);
        DeceasedRecord::create([
            'id' => 'dec-qc-cmp',
            'full_name' => 'QC Compare Deceased',
            'contract_id' => $contract->id,
        ]);
        DeceasedRecord::create([
            'id' => 'dec-direct-qc-cmp',
            'full_name' => 'QC Compare Direct Deceased',
            'plot_id' => $plot->id,
        ]);

        $eager = Plot::with(['occupyingContractsWithDeceased', 'nonOccupyingContractsWithDeceased', 'directDeceasedRecordsEagerLoad'])
            ->find($plot->id);
        $fresh = Plot::find($plot->id);

        foreach (['computed_status', 'occupant_count', 'remaining_capacity', 'held_contracts', 'has_direct_deceased', 'direct_deceased_records', 'occupying_contracts'] as $field) {
            $this->assertSame(
                $fresh->{$field},
                $eager->{$field},
                "Accessor '{$field}' must return the same value whether or not its relation was eager-loaded."
            );
        }

        // The property-access comparison above cannot catch a same-named
        // relation overwriting its accessor in toArray()/JSON — Eloquent
        // resolves accessors ahead of relations for plain attribute access,
        // but merges relations *after* (and over) attributes when building
        // the array. Only a toArray() comparison exercises that path, which
        // is exactly how this regression shipped once already: eager-loading
        // `directDeceasedRecords` under its own name silently replaced the
        // sanitized accessor output with the raw DeceasedRecord columns.
        $this->assertSame(
            $fresh->toArray()['direct_deceased_records'],
            $eager->toArray()['direct_deceased_records'],
            'direct_deceased_records in the serialized array must be the sanitized accessor shape, not the raw eager-loaded relation.'
        );

        // The two relations eager-loaded only to feed accessors cheaply must
        // never surface as their own top-level fields — they carry raw
        // Contract/DeceasedRecord columns the API has never exposed.
        $eagerArray = $eager->toArray();
        $this->assertArrayNotHasKey('non_occupying_contracts_with_deceased', $eagerArray);
        $this->assertArrayNotHasKey('direct_deceased_records_eager_load', $eagerArray);
    }
}
