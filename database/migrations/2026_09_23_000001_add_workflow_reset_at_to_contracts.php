<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            // Marks when a contract entered a current-system workflow cycle
            // via renewal. Null = still on the original (possibly imported)
            // historical cycle. import_batch_id remains permanent provenance.
            $table->timestamp('workflow_reset_at')->nullable()->after('renewal_count');
        });
    }

    public function down(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->dropColumn('workflow_reset_at');
        });
    }
};
