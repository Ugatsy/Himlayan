<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Mirrors contracts.legacy_plot_location. Needed so a standalone (contract-
 * less) deceased record imported from a historical ledger can preserve its
 * original lot reference for later matching — before this, only a
 * contract-linked deceased record could ever be matched to a plot by
 * reference; a bare deceased record had nothing but plot_id (set manually)
 * or a name, and matching by name alone is explicitly disallowed (see
 * docs/automatic-plot-matching-implementation.md Phase 5).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('deceased_records', function (Blueprint $table) {
            $table->string('legacy_plot_location')->nullable()->after('plot_id');
            $table->index('legacy_plot_location');
        });
    }

    public function down(): void
    {
        Schema::table('deceased_records', function (Blueprint $table) {
            $table->dropIndex(['legacy_plot_location']);
            $table->dropColumn('legacy_plot_location');
        });
    }
};
