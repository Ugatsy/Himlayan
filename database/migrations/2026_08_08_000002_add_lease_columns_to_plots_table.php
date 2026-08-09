<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Lease/rental lifecycle columns for plots, supporting the LGU ordinance
     * model where plots are rented (₱2,000 / 10 years) rather than sold.
     */
    public function up(): void
    {
        Schema::table('plots', function (Blueprint $table) {
            $table->timestamp('lease_started_at')->nullable()->after('burial_time');
            $table->timestamp('lease_expires_at')->nullable()->after('lease_started_at');
            $table->timestamp('last_renewed_at')->nullable()->after('lease_expires_at');
        });
    }

    public function down(): void
    {
        Schema::table('plots', function (Blueprint $table) {
            $table->dropColumn(['lease_started_at', 'lease_expires_at', 'last_renewed_at']);
        });
    }
};
