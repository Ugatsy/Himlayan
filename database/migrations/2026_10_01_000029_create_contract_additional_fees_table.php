<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('contract_additional_fees', function (Blueprint $table) {
            $table->string('id', 50)->primary();
            $table->string('contract_id', 50);
            $table->foreign('contract_id')->references('id')->on('contracts')->cascadeOnDelete();
            $table->string('fee_type');
            $table->decimal('amount', 12, 2);
            $table->text('description')->nullable();
            $table->string('added_by')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('contract_additional_fees');
    }
};
