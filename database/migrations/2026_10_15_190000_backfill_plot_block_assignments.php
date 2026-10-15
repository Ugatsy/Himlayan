<?php

use App\Support\BlockAssignment;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Schema;

/**
 * Backfills `plots.block_id` for plots that predate the server-side sync.
 *
 * Until now the column was written by exactly one call — the `POST /api/plots`
 * that creates a lot — so the order the engineer worked in decided whether a
 * plot was linked to its block at all. Blocks drawn over existing lots were
 * never persisted, and every one of those plots read as belonging to nothing on
 * the public Memorial Map, in Reports, and after any reload.
 *
 * `BlockController` now re-derives the column on every block create / reshape /
 * move / delete, and `blocks:sync-assignments` does the same on demand. This
 * migration exists only so an install that already has the bad rows is repaired
 * once, on deploy, without anyone having to remember the command. It only
 * writes rows whose value is wrong, so it is a no-op on a healthy database and
 * safe to re-run.
 */
return new class extends Migration
{
    public function up(): void
    {
        // An empty database (fresh CI install, `migrate` before any seed) has
        // nothing to reconcile, and `Block::query()` would throw on a missing
        // table in a partial-schema environment.
        if (! Schema::hasTable('blocks') || ! Schema::hasTable('plots')) {
            return;
        }

        BlockAssignment::syncAll();
    }

    public function down(): void
    {
        // Nothing to undo. The recompute is derived state: re-running it is what
        // restores any value, and `blocks:sync-assignments` still does.
    }
};
