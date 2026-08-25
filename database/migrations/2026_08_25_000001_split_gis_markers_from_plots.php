<?php

use App\Support\Migrations\RebuildsEnumCheck;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Split GIS markers out of the plots table.
 *
 * Only `single`, `family` and `apartment` are real, sellable burial lots.
 * Border markers move to a dedicated `border_nodes` table, path/entrance
 * markers gain proper identity columns on `path_nodes`, and the routing
 * edge table is renamed `path_edges` -> `path_connections` to make clear
 * it is unrelated to `plot_connections` (plot-to-plot adjacency).
 */
return new class extends Migration
{
    use RebuildsEnumCheck;

    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // 1. Dedicated boundary-marker table. Geometry columns keep legacy
        //    block rectangles (block_border) renderable after the move.
        Schema::create('border_nodes', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('cemetery_id')->nullable()->index();
            $table->string('section')->nullable();
            $table->enum('border_type', ['cemetery_boundary', 'block_border', 'section_border'])->default('section_border');
            $table->string('label')->nullable();
            $table->unsignedInteger('sequence')->default(0);
            $table->decimal('lat', 10, 7);
            $table->decimal('lng', 10, 7);
            $table->unsignedInteger('width')->nullable();
            $table->unsignedInteger('height')->nullable();
            $table->unsignedInteger('rotation')->nullable();
            $table->string('color')->nullable();
            $table->timestamps();

            $table->index(['cemetery_id', 'border_type', 'sequence']);
        });

        // 2. Path nodes gain cemetery scoping + entrance/path distinction.
        Schema::table('path_nodes', function (Blueprint $table) {
            $table->string('cemetery_id')->nullable()->index();
            $table->enum('node_type', ['path', 'entrance'])->default('path');
        });

        // 3. Rename the routing edge table.
        if (Schema::hasTable('path_edges') && ! Schema::hasTable('path_connections')) {
            Schema::rename('path_edges', 'path_connections');
        }

        // 4. Move existing GIS markers out of plots (same string ids are kept
        //    so any external references survive the move).
        DB::table('plots')
            ->whereIn('lot_type', ['border', 'block'])
            ->orderBy('id')
            ->chunkById(500, function ($rows): void {
                foreach ($rows as $row) {
                    DB::table('border_nodes')->updateOrInsert(
                        ['id' => $row->id],
                        [
                            'cemetery_id' => $row->cemetery_id,
                            'section' => $row->section ?: 'A',
                            'border_type' => $row->lot_type === 'block' ? 'block_border' : 'cemetery_boundary',
                            'label' => $row->plot_number,
                            'sequence' => 0,
                            'lat' => $row->lat ?? 0,
                            'lng' => $row->lng ?? 0,
                            'width' => $row->width,
                            'height' => $row->height,
                            'rotation' => $row->rotation,
                            'color' => $row->color,
                            'created_at' => $row->created_at,
                            'updated_at' => $row->updated_at,
                        ]
                    );
                }
            });

        DB::table('plots')
            ->whereIn('lot_type', ['path', 'entrance'])
            ->orderBy('id')
            ->chunkById(500, function ($rows): void {
                foreach ($rows as $row) {
                    DB::table('path_nodes')->updateOrInsert(
                        ['id' => $row->id],
                        [
                            'lat' => $row->lat ?? 0,
                            'lng' => $row->lng ?? 0,
                            'node_label' => $row->plot_number,
                            'is_accessible' => true,
                            'cemetery_id' => $row->cemetery_id,
                            'node_type' => $row->lot_type === 'entrance' ? 'entrance' : 'path',
                            'created_at' => $row->created_at,
                            'updated_at' => $row->updated_at,
                        ]
                    );
                }
            });

        // Connections that pointed at GIS markers die with the plot rows
        // (cascade); they are redrawn against the new tables going forward.
        DB::table('plots')->whereIn('lot_type', ['border', 'block', 'path', 'entrance'])->delete();

        // 5. Plots are burial inventory only now.
        $this->replaceEnumValues('plots', 'lot_type', ['single', 'family', 'apartment'], 'single');
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        // Fold border nodes / path nodes back into plots before restoring the
        // wider lot_type list.
        $this->replaceEnumValues('plots', 'lot_type', ['single', 'family', 'apartment', 'path', 'border', 'entrance', 'block'], 'single');

        DB::table('border_nodes')->orderBy('id')->chunkById(500, function ($rows): void {
            foreach ($rows as $row) {
                DB::table('plots')->insert([
                    'id' => $row->id,
                    'plot_number' => $row->label ?? $row->id,
                    'section' => substr((string) ($row->section ?? 'A'), 0, 5),
                    'lat' => $row->lat,
                    'lng' => $row->lng,
                    'lot_type' => $row->border_type === 'block_border' ? 'block' : 'border',
                    'width' => $row->width,
                    'height' => $row->height,
                    'rotation' => $row->rotation,
                    'color' => $row->color,
                    'cemetery_id' => $row->cemetery_id,
                    'created_at' => $row->created_at,
                    'updated_at' => $row->updated_at,
                ]);
            }
        });

        DB::table('path_nodes')->orderBy('id')->chunkById(500, function ($rows): void {
            foreach ($rows as $row) {
                if (DB::table('plots')->where('id', $row->id)->exists()) {
                    continue;
                }
                DB::table('plots')->insert([
                    'id' => $row->id,
                    'plot_number' => $row->node_label ?? $row->id,
                    'section' => 'A',
                    'lat' => $row->lat,
                    'lng' => $row->lng,
                    'lot_type' => $row->node_type === 'entrance' ? 'entrance' : 'path',
                    'cemetery_id' => $row->cemetery_id,
                    'created_at' => $row->created_at,
                    'updated_at' => $row->updated_at,
                ]);
            }
        });

        Schema::dropIfExists('border_nodes');

        if (Schema::hasTable('path_connections') && ! Schema::hasTable('path_edges')) {
            Schema::rename('path_connections', 'path_edges');
        }

        Schema::table('path_nodes', function (Blueprint $table) {
            $table->dropIndex(['cemetery_id']);
            $table->dropColumn(['cemetery_id', 'node_type']);
        });
    }
};
