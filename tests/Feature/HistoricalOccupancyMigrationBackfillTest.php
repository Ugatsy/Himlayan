<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Pins migration `2026_11_01_000003_add_historical_occupancy_confirmed_to_deceased_records_table`'s
 * backfill directly (Task 1, fifth follow-up session — "audit existing records and provide safe
 * handling for legacy data"): simulates rows that existed *before* the column was added, runs the
 * migration's down()/up() in isolation to re-exercise the backfill, and asserts exactly the rows
 * the docblock promises are preserved — no more, no less. A legacy already-plot-linked imported
 * standalone deceased record must come out of the backfill as confirmed (preserving whatever
 * occupancy it already represented before this feature existed); every other shape must come out
 * unconfirmed by the new column's own default, never guessed into either state.
 */
class HistoricalOccupancyMigrationBackfillTest extends TestCase
{
    use RefreshDatabase;

    private function migrationInstance(): object
    {
        return require database_path('migrations/2026_11_01_000003_add_historical_occupancy_confirmed_to_deceased_records_table.php');
    }

    public function test_backfill_confirms_only_already_plot_linked_imported_standalone_records(): void
    {
        $plot = Plot::create([
            'id' => 'plot-backfill-1',
            'plot_number' => 'BF-1',
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
        ]);

        // A real contract row — the foreign key on deceased_records.contract_id
        // rejects a placeholder id, and the point of this row is specifically
        // to prove a contract-linked record is left untouched by the backfill.
        $client = Client::create(['id' => 'client-bf-1', 'full_name' => 'Backfill Test Client']);
        $contract = Contract::create([
            'id' => 'ctr-bf-1',
            'contract_number' => 'HMC-BF-1',
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_type' => 'new',
            'total_amount' => 20000,
            'payment_type' => 'cash',
            'status' => Contract::STATUS_RELEASED,
            'amount_paid' => 20000,
            'balance_remaining' => 0,
        ]);

        $migration = $this->migrationInstance();
        // RefreshDatabase already ran this migration's up() once; roll it back
        // to the pre-migration shape, then insert rows as if they already
        // existed before this column was ever added.
        $migration->down();

        $now = now();
        DB::table('deceased_records')->insert([
            [
                // Already plot-linked, imported, no contract — exactly the
                // case the docblock says must be preserved as occupying.
                'id' => 'dr-bf-linked-imported',
                'full_name' => 'Legacy Linked Imported',
                'plot_id' => $plot->id,
                'contract_id' => null,
                'import_batch_id' => 'legacy-batch-1',
                'created_at' => $now,
                'updated_at' => $now,
            ],
            [
                // Imported but never matched to a plot — nothing to preserve,
                // must not be force-confirmed.
                'id' => 'dr-bf-unlinked-imported',
                'full_name' => 'Legacy Unlinked Imported',
                'plot_id' => null,
                'contract_id' => null,
                'import_batch_id' => 'legacy-batch-1',
                'created_at' => $now,
                'updated_at' => $now,
            ],
            [
                // Plot-linked AND imported, but rides on a contract — occupancy
                // for this one comes from the contract's own allocation unit,
                // not this column; must not be touched.
                'id' => 'dr-bf-contract-linked',
                'full_name' => 'Legacy Contract Linked',
                'plot_id' => $plot->id,
                'contract_id' => $contract->id,
                'import_batch_id' => 'legacy-batch-1',
                'created_at' => $now,
                'updated_at' => $now,
            ],
            [
                // Plot-linked, no contract, but NEVER imported (manually
                // created by a Cemetery Admin user) — already unconditionally trusted
                // via import_batch_id IS NULL, so the backfill must leave it
                // alone (it has no reason to need the flag at all).
                'id' => 'dr-bf-manual',
                'full_name' => 'Legacy Manual Direct',
                'plot_id' => $plot->id,
                'contract_id' => null,
                'import_batch_id' => null,
                'created_at' => $now,
                'updated_at' => $now,
            ],
        ]);

        // Re-run the backfill exactly as a real deploy would.
        $migration->up();

        $this->assertTrue(
            (bool) DB::table('deceased_records')->where('id', 'dr-bf-linked-imported')->value('historical_occupancy_confirmed'),
            'An already plot-linked imported standalone deceased record must be backfilled as confirmed, or its existing occupancy silently disappears.'
        );
        $this->assertFalse(
            (bool) DB::table('deceased_records')->where('id', 'dr-bf-unlinked-imported')->value('historical_occupancy_confirmed'),
            'An imported record never linked to a plot has no occupancy to preserve and must not be force-confirmed.'
        );
        $this->assertFalse(
            (bool) DB::table('deceased_records')->where('id', 'dr-bf-contract-linked')->value('historical_occupancy_confirmed'),
            'A contract-linked deceased record is not a direct occupant of this column\'s concern and must not be touched by the backfill.'
        );
        $this->assertFalse(
            (bool) DB::table('deceased_records')->where('id', 'dr-bf-manual')->value('historical_occupancy_confirmed'),
            'A manually created record is unconditionally trusted via import_batch_id IS NULL already — the backfill correctly leaves it at the column default.'
        );
    }

    public function test_backfill_is_idempotent(): void
    {
        $plot = Plot::create([
            'id' => 'plot-backfill-2',
            'plot_number' => 'BF-2',
            'section' => 'A',
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'capacity' => 1,
            'status' => 'available',
        ]);

        $migration = $this->migrationInstance();
        $migration->down();

        DB::table('deceased_records')->insert([
            'id' => 'dr-bf-idem',
            'full_name' => 'Idempotency Check',
            'plot_id' => $plot->id,
            'contract_id' => null,
            'import_batch_id' => 'legacy-batch-2',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $migration->up();
        $first = (bool) DB::table('deceased_records')->where('id', 'dr-bf-idem')->value('historical_occupancy_confirmed');

        // Running the exact same backfill query again (e.g. a redeploy that
        // re-applies migrations in a fresh environment) must not change
        // anything it already confirmed, nor touch anything it did not.
        DB::table('deceased_records')
            ->whereNotNull('plot_id')
            ->whereNull('contract_id')
            ->whereNotNull('import_batch_id')
            ->update(['historical_occupancy_confirmed' => true]);

        $second = (bool) DB::table('deceased_records')->where('id', 'dr-bf-idem')->value('historical_occupancy_confirmed');

        $this->assertTrue($first);
        $this->assertTrue($second);
    }
}
