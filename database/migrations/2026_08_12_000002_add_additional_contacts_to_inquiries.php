<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Support multiple contact numbers and email addresses on public
     * inquirer form submissions (stored as JSON arrays).
     */
    public function up(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->json('additional_contact_numbers')->nullable()->after('contact_number');
            $table->json('additional_emails')->nullable()->after('email');
        });
    }

    public function down(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->dropColumn(['additional_contact_numbers', 'additional_emails']);
        });
    }
};
