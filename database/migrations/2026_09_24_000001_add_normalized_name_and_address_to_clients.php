<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('clients', function (Blueprint $table) {
            $table->string('first_name', 100)->nullable()->after('full_name');
            $table->string('last_name', 100)->nullable()->after('first_name');
            $table->string('middle_name', 100)->nullable()->after('last_name');
            $table->string('address_no', 50)->nullable()->after('address');
            $table->string('street', 255)->nullable()->after('address_no');
            $table->string('barangay', 255)->nullable()->after('street');
            $table->string('municipality', 255)->nullable()->after('barangay');
        });
    }

    public function down(): void
    {
        Schema::table('clients', function (Blueprint $table) {
            $table->dropColumn([
                'first_name',
                'last_name',
                'middle_name',
                'address_no',
                'street',
                'barangay',
                'municipality',
            ]);
        });
    }
};
