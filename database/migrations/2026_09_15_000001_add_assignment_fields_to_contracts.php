<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->string('assignment_status', 20)->nullable()->after('location');
            $table->dateTime('assigned_at')->nullable()->after('assignment_status');
            $table->string('assigned_by')->nullable()->after('assigned_at');
            $table->dateTime('verified_at')->nullable()->after('assigned_by');
            $table->string('verified_by')->nullable()->after('verified_at');

            $table->index('assignment_status');
        });
    }

    public function down(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->dropIndex(['assignment_status']);
            $table->dropColumn([
                'assignment_status',
                'assigned_at',
                'assigned_by',
                'verified_at',
                'verified_by',
            ]);
        });
    }
};
