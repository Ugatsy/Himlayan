<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Narrows the historical-draft occupancy carve-out added in the prior
 * session: a past date of death on an imported draft contract is NOT, by
 * itself, proof of physical interment in the specific plot it is linked
 * to — a general contract/rental ledger row can carry an incidental death
 * date for reasons unrelated to burial location. This column is the
 * explicit, auditable signal that an import source was declared a verified
 * historical grave-occupancy register (set at import time via an explicit
 * request flag — never inferred from the date of death itself). See
 * docs/automatic-plot-matching-implementation.md Task 1 (second follow-up
 * session).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->boolean('historical_occupancy_confirmed')->default(false)->after('import_batch_id');
        });
    }

    public function down(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->dropColumn('historical_occupancy_confirmed');
        });
    }
};
