<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Mirrors contracts.historical_occupancy_confirmed for standalone
 * (contract-less) deceased records: an imported deceased-only row is not,
 * by itself, proof of physical interment — only an import source
 * explicitly declared a verified historical grave-occupancy register
 * earns that. A MANUALLY created direct deceased record (import_batch_id
 * NULL — an authorized Cemetery Admin user affirmatively recording a burial) is
 * unconditionally trusted regardless of this column; see
 * PlotOccupancyService's updated direct-deceased-count logic. See
 * docs/automatic-plot-matching-implementation.md Task 1 (fourth follow-up
 * session).
 *
 * Backfills TRUE for every already-plot-linked imported standalone record
 * that exists at migration time, so this additive column cannot silently
 * flip any existing linked record's occupancy contribution — going
 * forward, new imported rows default to unconfirmed and must be
 * explicitly verified.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('deceased_records', function (Blueprint $table) {
            $table->boolean('historical_occupancy_confirmed')->default(false)->after('import_batch_id');
        });

        DB::table('deceased_records')
            ->whereNotNull('plot_id')
            ->whereNull('contract_id')
            ->whereNotNull('import_batch_id')
            ->update(['historical_occupancy_confirmed' => true]);
    }

    public function down(): void
    {
        Schema::table('deceased_records', function (Blueprint $table) {
            $table->dropColumn('historical_occupancy_confirmed');
        });
    }
};
