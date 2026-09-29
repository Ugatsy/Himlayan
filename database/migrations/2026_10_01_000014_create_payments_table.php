<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payments', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('import_batch_id', 50)->nullable();
            $table->string('contract_id');
            $table->decimal('amount', 12, 2);
            $table->date('payment_date');
            $table->enum('payment_method', ['cash', 'check', 'bank_transfer', 'gcash', 'installment', 'other'])->default('cash');
            $table->string('receipt_number')->nullable();
            $table->string('af_51_number')->nullable();
            $table->string('collected_by')->nullable();
            $table->json('informants')->nullable();
            $table->json('client_contacts')->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->foreign('contract_id')->references('id')->on('contracts')->cascadeOnDelete();
            $table->foreign('collected_by')->references('id')->on('users')->nullOnDelete();
            $table->index('receipt_number');
            $table->index('created_at');
            $table->index('contract_id');
            $table->index('import_batch_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payments');
    }
};
