<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('deceased_records', function (Blueprint $table) {
            // plots.id is a string primary key (not an auto-increment id), so
            // this must match that type exactly rather than use foreignId().
            $table->string('plot_id')->nullable()->after('contract_id');

            $table->index('plot_id');
            $table->foreign('plot_id')->references('id')->on('plots')
                ->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('deceased_records', function (Blueprint $table) {
            $table->dropForeign(['plot_id']);
            $table->dropIndex(['plot_id']);
            $table->dropColumn('plot_id');
        });
    }
};
