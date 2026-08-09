<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Catalog of cemetery sections, replacing the hardcoded A–D letters with
     * the real sections from the RCC's lot-rental ledger.
     */
    public function up(): void
    {
        Schema::create('cemetery_sections', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('code')->unique();
            $table->string('label');
            $table->string('layout_type')->default('lot');
            $table->integer('sort_order')->default(0);
            $table->timestamps();
        });

        $now = now();

        $sections = [
            ['id' => 'sec-lw', 'code' => 'LW', 'label' => 'Left Wing (Old Cemetery)', 'layout_type' => 'wing', 'sort_order' => 1],
            ['id' => 'sec-rw', 'code' => 'RW', 'label' => 'Right Wing (Old Cemetery)', 'layout_type' => 'wing', 'sort_order' => 2],
            ['id' => 'sec-nmc-north', 'code' => 'NMC-North', 'label' => 'New Municipal Cemetery North', 'layout_type' => 'lot', 'sort_order' => 3],
            ['id' => 'sec-nmc-south', 'code' => 'NMC-South', 'label' => 'New Municipal Cemetery South', 'layout_type' => 'lot', 'sort_order' => 4],
            ['id' => 'sec-nmc-east', 'code' => 'NMC-East', 'label' => 'New Municipal Cemetery East', 'layout_type' => 'lot', 'sort_order' => 5],
            ['id' => 'sec-mlt', 'code' => 'MLT', 'label' => 'Multi-Levelled Tomb (Apartment Type)', 'layout_type' => 'niche', 'sort_order' => 6],
            ['id' => 'sec-curifang', 'code' => 'Curifang', 'label' => 'Curifang Municipal Cemetery', 'layout_type' => 'lot', 'sort_order' => 7],
            ['id' => 'sec-a', 'code' => 'A', 'label' => 'Section A (Legacy)', 'layout_type' => 'lot', 'sort_order' => 8],
            ['id' => 'sec-b', 'code' => 'B', 'label' => 'Section B (Legacy)', 'layout_type' => 'lot', 'sort_order' => 9],
            ['id' => 'sec-c', 'code' => 'C', 'label' => 'Section C (Legacy)', 'layout_type' => 'lot', 'sort_order' => 10],
            ['id' => 'sec-d', 'code' => 'D', 'label' => 'Section D (Legacy)', 'layout_type' => 'lot', 'sort_order' => 11],
        ];

        foreach ($sections as $section) {
            \Illuminate\Support\Facades\DB::table('cemetery_sections')->insert([
                'id' => $section['id'],
                'code' => $section['code'],
                'label' => $section['label'],
                'layout_type' => $section['layout_type'],
                'sort_order' => $section['sort_order'],
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('cemetery_sections');
    }
};
