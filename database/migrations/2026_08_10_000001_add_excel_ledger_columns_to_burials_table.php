<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Second batch of Excel-mirroring ledger columns so the Deceased Records
     * table matches the RCC spreadsheet: old/new deceased names, old/new death
     * dates, apartment sub-letter for the tomb lot, and split informant address.
     */
    public function up(): void
    {
        Schema::table('burials', function (Blueprint $table) {
            $table->string('deceased_name_new')->nullable()->after('deceased_name');
            $table->date('date_of_death_new')->nullable()->after('date_of_death');
            $table->string('tomb_lot_letter')->nullable()->after('tomb_lot_no');
            $table->string('informant_address_no')->nullable()->after('informant_address');
            $table->string('informant_address_street')->nullable()->after('informant_address_no');
            $table->string('informant_address_brgy')->nullable()->after('informant_address_street');
            $table->string('informant_address_town')->nullable()->after('informant_address_brgy');
        });
    }

    public function down(): void
    {
        Schema::table('burials', function (Blueprint $table) {
            $table->dropColumn([
                'deceased_name_new',
                'date_of_death_new',
                'tomb_lot_letter',
                'informant_address_no',
                'informant_address_street',
                'informant_address_brgy',
                'informant_address_town',
            ]);
        });
    }
};
