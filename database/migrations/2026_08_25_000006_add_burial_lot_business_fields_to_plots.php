<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Separate the real-world burial lot (business) dimensions from the OSM map's
 * visual footprint.
 *
 * `plots.width` / `plots.height` remain the MAP-ONLY visual dimensions in
 * meters — resizing on the editor never touches the burial records below.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('plots', function (Blueprint $table) {
            // Business classification, independent of the visual structure.
            $table->enum('lot_kind', ['individual', 'family'])->default('individual');
            $table->enum('lot_view', ['single', 'ground', 'apartment'])->default('single');

            // Authoritative burial lot dimensions (business data).
            $table->decimal('actual_width_m', 6, 2)->nullable();
            $table->decimal('actual_length_m', 6, 2)->nullable();
            $table->decimal('actual_area_sqm', 8, 2)->nullable();

            // Price snapshot taken from the active municipal ordinance at
            // assignment time, with the reference that produced it.
            $table->decimal('ordinance_price', 12, 2)->nullable();
            $table->string('ordinance_reference')->nullable();
        });

        // Backfill kind/view from the legacy lot_type column.
        DB::table('plots')->orderBy('id')->chunkById(500, function ($rows): void {
            foreach ($rows as $row) {
                $map = match ($row->lot_type) {
                    'family' => ['kind' => 'family', 'view' => 'ground'],
                    'apartment' => ['kind' => 'family', 'view' => 'apartment'],
                    default => ['kind' => 'individual', 'view' => 'single'],
                };
                DB::table('plots')
                    ->where('id', $row->id)
                    ->update([
                        'lot_kind' => $map['kind'],
                        'lot_view' => $map['view'],
                    ]);
            }
        });
    }

    public function down(): void
    {
        Schema::table('plots', function (Blueprint $table) {
            $table->dropColumn([
                'lot_kind',
                'lot_view',
                'actual_width_m',
                'actual_length_m',
                'actual_area_sqm',
                'ordinance_price',
                'ordinance_reference',
            ]);
        });
    }
};
