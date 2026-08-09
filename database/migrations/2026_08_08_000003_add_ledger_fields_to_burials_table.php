<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Ledger fields mirroring the RCC's Excel lot-rental registry so the
     * Deceased Records table can render exactly what the spreadsheet holds.
     */
    public function up(): void
    {
        Schema::table('burials', function (Blueprint $table) {
            $table->string('ledger_number')->nullable()->after('id');
            $table->string('tomb_lot_no')->nullable()->after('deceased_name');
            $table->string('tomb_size')->nullable()->after('tomb_lot_no');
            $table->date('date_paid')->nullable()->after('burial_date');
            $table->string('receipt_number')->nullable()->after('date_paid');
            $table->decimal('amount_paid', 12, 2)->nullable()->after('receipt_number');
            $table->string('term_begin')->nullable()->after('amount_paid');
            $table->string('term_end')->nullable()->after('term_begin');
            $table->string('informant_name')->nullable()->after('term_end');
            $table->text('informant_address')->nullable()->after('informant_name');
            $table->text('remarks')->nullable()->after('informant_address');
            $table->string('section')->nullable()->after('remarks');
        });
    }

    public function down(): void
    {
        Schema::table('burials', function (Blueprint $table) {
            $table->dropColumn([
                'ledger_number',
                'tomb_lot_no',
                'tomb_size',
                'date_paid',
                'receipt_number',
                'amount_paid',
                'term_begin',
                'term_end',
                'informant_name',
                'informant_address',
                'remarks',
                'section',
            ]);
        });
    }
};
