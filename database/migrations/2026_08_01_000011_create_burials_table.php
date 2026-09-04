<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('burials', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('ledger_number')->nullable();
            $table->string('plot_id')->nullable();
            $table->string('contract_id')->nullable();
            $table->string('deceased_name');
            $table->string('deceased_name_new')->nullable();
            $table->date('date_of_birth')->nullable();
            $table->date('date_of_death')->nullable();
            $table->date('date_of_death_new')->nullable();
            $table->string('death_certificate_number')->nullable();
            $table->string('af_number')->nullable();
            $table->date('af_date')->nullable();
            $table->dateTime('burial_date');
            $table->date('date_paid')->nullable();
            $table->string('receipt_number')->nullable();
            $table->decimal('amount_paid', 12, 2)->nullable();
            $table->string('term_begin')->nullable();
            $table->string('term_end')->nullable();
            $table->enum('burial_status', ['scheduled', 'completed', 'cancelled'])->default('scheduled');
            $table->string('scheduled_by')->nullable();
            $table->text('notes')->nullable();
            $table->dateTime('approved_at')->nullable();
            $table->string('tomb_lot_no')->nullable();
            $table->string('tomb_lot_letter')->nullable();
            $table->string('tomb_size')->nullable();
            $table->string('informant_name')->nullable();
            $table->text('informant_address')->nullable();
            $table->string('informant_address_no')->nullable();
            $table->string('informant_address_street')->nullable();
            $table->string('informant_address_brgy')->nullable();
            $table->string('informant_address_town')->nullable();
            $table->text('remarks')->nullable();
            $table->string('section')->nullable();
            $table->timestamps();

            $table->foreign('plot_id')->references('id')->on('plots')->nullOnDelete();
            $table->foreign('contract_id')->references('id')->on('contracts')->nullOnDelete();
            $table->foreign('scheduled_by')->references('id')->on('users')->nullOnDelete();
            $table->index('created_at');
            $table->index('plot_id');
            $table->index('contract_id');
            $table->index('burial_status');
            $table->index('burial_date');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('burials');
    }
};
