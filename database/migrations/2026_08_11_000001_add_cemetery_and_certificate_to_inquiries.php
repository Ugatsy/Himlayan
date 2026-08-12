<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Add the selected cemetery and the uploaded certificate of death to
     * inquiries so the inquirer form can attach both to a submission.
     */
    public function up(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->string('cemetery_id')->nullable();
            $table->string('cemetery_name')->nullable();
            $table->string('certificate_of_death')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('inquiries', function (Blueprint $table) {
            $table->dropColumn(['cemetery_id', 'cemetery_name', 'certificate_of_death']);
        });
    }
};
