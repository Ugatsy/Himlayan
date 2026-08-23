<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->string('inquirer_first_name')->nullable()->after('full_name');
            $table->string('inquirer_last_name')->nullable()->after('inquirer_first_name');
            $table->string('inquirer_middle_initial')->nullable()->after('inquirer_last_name');
            $table->string('inquirer_gender')->nullable()->after('inquirer_middle_initial');
            $table->string('deceased_first_name')->nullable()->after('deceased_name');
            $table->string('deceased_last_name')->nullable()->after('deceased_first_name');
            $table->string('deceased_middle_initial')->nullable()->after('deceased_last_name');
            $table->string('deceased_gender')->nullable()->after('deceased_middle_initial');
        });
    }

    public function down(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->dropColumn([
                'inquirer_first_name', 'inquirer_last_name', 'inquirer_middle_initial', 'inquirer_gender',
                'deceased_first_name', 'deceased_last_name', 'deceased_middle_initial', 'deceased_gender',
            ]);
        });
    }
};
