<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('deceased_records', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('import_batch_id', 50)->nullable();
            $table->string('full_name')->nullable();
            $table->string('first_name')->nullable();
            $table->string('last_name')->nullable();
            $table->string('middle_initial')->nullable();
            $table->string('gender')->nullable();
            $table->date('date_of_birth')->nullable();
            $table->date('date_of_death')->nullable();
            $table->string('contract_id')->nullable();
            $table->integer('sort_order')->default(0);
            $table->string('inquiry_id')->nullable();
            $table->timestamps();

            $table->foreign('contract_id')->references('id')->on('contracts')->nullOnDelete();
            $table->foreign('inquiry_id')->references('id')->on('inquiries')->nullOnDelete();
            $table->index('import_batch_id');
            $table->index('contract_id');
            $table->index('inquiry_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('deceased_records');
    }
};
