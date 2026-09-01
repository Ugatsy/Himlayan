<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('border_nodes', function (Blueprint $table) {
            $table->decimal('width', 8, 2)->nullable()->change();
            $table->decimal('height', 8, 2)->nullable()->change();
            $table->decimal('rotation', 8, 2)->nullable()->change();
        });

        Schema::table('path_nodes', function (Blueprint $table) {
            $table->decimal('width', 8, 2)->nullable()->change();
            $table->decimal('height', 8, 2)->nullable()->change();
            $table->decimal('rotation', 8, 2)->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('border_nodes', function (Blueprint $table) {
            $table->unsignedInteger('width')->nullable()->change();
            $table->unsignedInteger('height')->nullable()->change();
            $table->unsignedInteger('rotation')->nullable()->change();
        });

        Schema::table('path_nodes', function (Blueprint $table) {
            $table->unsignedInteger('width')->nullable()->change();
            $table->unsignedInteger('height')->nullable()->change();
            $table->unsignedInteger('rotation')->nullable()->change();
        });
    }
};
