<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('contract_additional_fees', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('contract_id')->foreignId('contract_id')->constrained()->cascadeOnDelete();
            $table->string('fee_type');
            $table->decimal('amount', 12, 2);
            $table->text('description')->nullable();
            $table->string('added_by')->nullable()->foreignId('added_by')->nullable()->constrained('users');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('contract_additional_fees');
    }
};
