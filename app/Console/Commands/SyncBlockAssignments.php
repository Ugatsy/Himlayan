<?php

namespace App\Console\Commands;

use App\Support\BlockAssignment;
use Illuminate\Console\Command;

/**
 * One-off repair for plots whose `block_id` was never written.
 *
 * `plots.block_id` used to be set only by the call that creates the lot, so any
 * block drawn *after* its plots existed left those plots unlinked in the
 * database — visible on the public Memorial Map and in the reports centre until
 * the engineer touched each one. `BlockAssignment` now runs on every block
 * write; this command applies the same recompute to rows that predate it.
 *
 * Safe to run repeatedly: a plot already pointing at the right block is left
 * alone, so a second run reports zero changes.
 */
class SyncBlockAssignments extends Command
{
    protected $signature = 'blocks:sync-assignments
                            {--cemetery= : Limit the pass to one cemetery id}';

    protected $description = 'Recompute plots.block_id from the block polygons (repairs plots placed before their block)';

    public function handle(): int
    {
        $cemeteryId = $this->option('cemetery');

        $changed = $cemeteryId !== null
            ? BlockAssignment::syncForCemetery((string) $cemeteryId)
            : BlockAssignment::syncAll();

        $this->info($changed === 0
            ? 'Block assignments already match the block geometry. Nothing to update.'
            : "Updated block_id on {$changed} plot(s).");

        return self::SUCCESS;
    }
}
