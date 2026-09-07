<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Migrate existing block_border rows from border_nodes into the new
 * blocks table, then remove them from border_nodes.
 */
return new class extends Migration
{
    public function up(): void
    {
        $blockBorders = DB::table('border_nodes')
            ->where('border_type', 'block_border')
            ->get();

        foreach ($blockBorders as $row) {
            DB::table('blocks')->insert([
                'id' => 'blk-'.Str::uuid(),
                'cemetery_id' => $row->cemetery_id,
                'label' => $row->label,
                'section' => $row->section,
                'lat' => $row->lat,
                'lng' => $row->lng,
                'polygon_vertices' => $row->vertices,
                'color' => $row->color,
                'capacity' => 100,
                'created_at' => $row->created_at,
                'updated_at' => $row->updated_at,
            ]);
        }

        DB::table('border_nodes')
            ->where('border_type', 'block_border')
            ->delete();
    }

    public function down(): void
    {
        $blocks = DB::table('blocks')->get();

        foreach ($blocks as $row) {
            DB::table('border_nodes')->insert([
                'id' => $row->id,
                'cemetery_id' => $row->cemetery_id,
                'label' => $row->label,
                'section' => $row->section,
                'border_type' => 'block_border',
                'lat' => $row->lat,
                'lng' => $row->lng,
                'vertices' => $row->polygon_vertices,
                'color' => $row->color,
                'created_at' => $row->created_at,
                'updated_at' => $row->updated_at,
            ]);
        }

        DB::table('blocks')->delete();
    }
};
