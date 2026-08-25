<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Path / entrance nodes are rendered as rotated boxes on the map editor;
 * without this column their rotation silently reverted on every reload.
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('path_nodes', function (Blueprint $table) {
            $table->unsignedInteger('rotation')->nullable();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('path_nodes', function (Blueprint $table) {
            $table->dropColumn('rotation');
        });
    }
};
