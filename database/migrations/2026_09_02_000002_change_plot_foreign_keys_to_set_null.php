<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->dropForeign(['plot_id']);
            $table->foreign('plot_id')->references('id')->on('plots')->nullOnDelete();
        });

        Schema::table('burials', function (Blueprint $table) {
            $table->dropForeign(['plot_id']);
            $table->foreign('plot_id')->references('id')->on('plots')->nullOnDelete();
        });

        // apartment_stacks.plot_id must be nullable before ON DELETE SET NULL can work
        Schema::table('apartment_stacks', function (Blueprint $table) {
            $table->dropForeign(['plot_id']);
            $table->string('plot_id')->nullable()->change();
        });
        Schema::table('apartment_stacks', function (Blueprint $table) {
            $table->foreign('plot_id')->references('id')->on('plots')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->dropForeign(['plot_id']);
            $table->foreign('plot_id')->references('id')->on('plots')->cascadeOnDelete();
        });

        Schema::table('burials', function (Blueprint $table) {
            $table->dropForeign(['plot_id']);
            $table->foreign('plot_id')->references('id')->on('plots')->cascadeOnDelete();
        });

        Schema::table('apartment_stacks', function (Blueprint $table) {
            $table->dropForeign(['plot_id']);
            $table->string('plot_id')->nullable(false)->change();
        });
        Schema::table('apartment_stacks', function (Blueprint $table) {
            $table->foreign('plot_id')->references('id')->on('plots')->cascadeOnDelete();
        });
    }
};
