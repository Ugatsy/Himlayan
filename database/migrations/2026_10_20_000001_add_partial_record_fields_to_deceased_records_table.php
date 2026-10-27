<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('deceased_records', function (Blueprint $table) {
            $table->string('data_status')->default('partial')->after('date_of_death');
            $table->boolean('is_verified')->default(false)->after('data_status');
            $table->timestamp('verified_at')->nullable()->after('is_verified');
            $table->string('verified_by')->nullable()->after('verified_at');
            $table->text('notes')->nullable()->after('verified_by');
        });

        // Backfill rows that pre-date the partial-record metadata: every
        // existing deceased record is treated as a complete, verified record.
        DB::table('deceased_records')->update([
            'data_status' => 'complete',
            'is_verified' => true,
            'verified_at' => now(),
        ]);
    }

    public function down(): void
    {
        Schema::table('deceased_records', function (Blueprint $table) {
            $table->dropColumn(['data_status', 'is_verified', 'verified_at', 'verified_by', 'notes']);
        });
    }
};

