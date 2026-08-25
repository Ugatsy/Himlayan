<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Complete the geometry set on path nodes so every map marker — plots,
 * border/blocks, and path/entrance nodes alike — persists size, shape, and
 * styling, and therefore survives the export / import round trip.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('path_nodes', function (Blueprint $table) {
            $table->unsignedInteger('width')->nullable();
            $table->unsignedInteger('height')->nullable();
            $table->string('color')->nullable();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('path_nodes', function (Blueprint $table) {
            $table->dropColumn(['width', 'height', 'color']);
        });
    }
};
