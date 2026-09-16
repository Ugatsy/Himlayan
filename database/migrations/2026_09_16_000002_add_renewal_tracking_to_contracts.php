<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->integer('renewal_count')->default(0)->after('term_status');
            $table->date('original_commencement_date')->nullable()->after('commencement_date');
        });
    }

    public function down(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->dropColumn('renewal_count');
            $table->dropColumn('original_commencement_date');
        });
    }
};
