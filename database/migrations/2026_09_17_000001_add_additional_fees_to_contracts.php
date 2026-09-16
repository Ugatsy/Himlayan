<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->decimal('additional_fees_total', 12, 2)->default(0)->after('balance_remaining');
            $table->dateTime('reapproved_by_treasurer_at')->nullable()->after('approved_by_mayor_at');
            $table->dateTime('reapproved_by_mayor_at')->nullable()->after('reapproved_by_treasurer_at');
        });
    }

    public function down(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->dropColumn(['additional_fees_total', 'reapproved_by_treasurer_at', 'reapproved_by_mayor_at']);
        });
    }
};
