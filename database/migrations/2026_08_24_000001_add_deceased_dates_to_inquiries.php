<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->date('deceased_date_of_birth')->nullable()->after('deceased_gender');
            $table->date('deceased_date_of_death')->nullable()->after('deceased_date_of_birth');
        });
    }

    public function down(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->dropColumn(['deceased_date_of_birth', 'deceased_date_of_death']);
        });
    }
};
