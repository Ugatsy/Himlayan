<?php

use App\Models\Contract;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Schema;

/**
 * Recomputes `contracts.term_status` for every row with a commencement and
 * expiration date.
 *
 * Two bugs predate this migration: imported rows never had term_status
 * computed at all (it was only set by the manual plot-assignment path, not
 * the auto-match path or the bulk import insert), and computeTermStatus()
 * used to classify anything more than a year past expiration as 'renewed' —
 * wrong under the current model, where a renewal is a NEW linked contract
 * and the old cycle's own term is simply 'expired'. Both left rows invisible
 * to the Renewals tab. Derived state — re-running it (or calling
 * Contract::computeTermStatus() again) is what fixes any value, so this is
 * safe to re-run and there is nothing to roll back.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('contracts')) {
            return;
        }

        Contract::query()
            ->whereNotNull('commencement_date')
            ->whereNotNull('expiration_date')
            ->chunkById(500, function ($contracts) {
                foreach ($contracts as $contract) {
                    $contract->computeTermStatus();
                }
            });
    }

    public function down(): void
    {
        // Nothing to undo — derived state, see the class docblock.
    }
};
