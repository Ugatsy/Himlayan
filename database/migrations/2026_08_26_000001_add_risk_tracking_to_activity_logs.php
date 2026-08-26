<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Security tracking: blocked route-access attempts are flagged so admins can
 * spot probing/risk behaviour in the audit trail.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('activity_logs', function (Blueprint $table) {
            $table->string('risk_level', 10)->nullable()->after('ip_address');
            $table->string('attempted_url')->nullable()->after('risk_level');
        });

        Schema::table('activity_logs', function (Blueprint $table) {
            $table->index('risk_level');
        });
    }

    public function down(): void
    {
        Schema::table('activity_logs', function (Blueprint $table) {
            $table->dropIndex(['risk_level']);
            $table->dropColumn(['risk_level', 'attempted_url']);
        });
    }
};
