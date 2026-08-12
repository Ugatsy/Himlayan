<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Add death certificate and AF (application form) reference fields so the
     * RCC can record the death certificate at intake and generate the AF form
     * for Mayor's office signing.
     */
    public function up(): void
    {
        Schema::table('burials', function (Blueprint $table) {
            $table->string('death_certificate_number')->nullable()->after('date_of_death_new');
            $table->string('af_number')->nullable()->after('death_certificate_number');
            $table->date('af_date')->nullable()->after('af_number');
        });
    }

    public function down(): void
    {
        Schema::table('burials', function (Blueprint $table) {
            $table->dropColumn([
                'death_certificate_number',
                'af_number',
                'af_date',
            ]);
        });
    }
};
