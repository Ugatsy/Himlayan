<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Add the Municipal Cemetery Lot Rental Contract (MTO.F.004) fields
     * so the RCC form and printed paper match the official document.
     */
    public function up(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->unsignedInteger('lot_count')->default(1)->after('inquiry_id');
            $table->string('location')->nullable()->after('lot_count');
            $table->string('deceased_name_new')->nullable()->after('location');
            $table->string('deceased_name_old')->nullable()->after('deceased_name_new');
            $table->date('died_on_new')->nullable()->after('deceased_name_old');
            $table->date('died_on_old')->nullable()->after('died_on_new');
            $table->string('or_number')->nullable()->after('af_51_date');
            $table->date('date_paid')->nullable()->after('or_number');
            $table->string('collected_by')->nullable()->after('date_paid');
        });
    }

    public function down(): void
    {
        Schema::table('contracts', function (Blueprint $table) {
            $table->dropColumn([
                'lot_count',
                'location',
                'deceased_name_new',
                'deceased_name_old',
                'died_on_new',
                'died_on_old',
                'or_number',
                'date_paid',
                'collected_by',
            ]);
        });
    }
};