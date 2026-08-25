<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Allow mixed endpoints in plot_connections.
 *
 * The map editor draws connection lines between burial plots and path /
 * entrance nodes ("this lot connects to the walkway here"). Those pairs have
 * one endpoint outside `plots`, so the strict foreign keys on
 * from_plot_id / to_plot_id must go. Referential hygiene is handled by the
 * application layer (workspace sync filters to live ids; node deletion
 * cascades connections).
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('plot_connections', function (Blueprint $table) {
            $table->dropForeign(['from_plot_id']);
            $table->dropForeign(['to_plot_id']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('plot_connections', function (Blueprint $table) {
            $table->foreign('from_plot_id')->references('id')->on('plots')->cascadeOnDelete();
            $table->foreign('to_plot_id')->references('id')->on('plots')->cascadeOnDelete();
        });
    }
};
