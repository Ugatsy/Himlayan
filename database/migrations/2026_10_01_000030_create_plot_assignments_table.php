<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('plot_assignments', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('contract_id');
            $table->string('plot_id')->nullable();
            $table->string('status', 20)->default('assigned');
            $table->string('reason')->nullable();
            $table->string('assigned_by')->nullable();
            $table->string('verified_by')->nullable();
            $table->string('unassigned_by')->nullable();
            $table->dateTime('assigned_at')->nullable();
            $table->dateTime('verified_at')->nullable();
            $table->dateTime('unassigned_at')->nullable();
            $table->timestamps();

            $table->foreign('contract_id')->references('id')->on('contracts')->cascadeOnDelete();
            $table->foreign('plot_id')->references('id')->on('plots')->nullOnDelete();
            $table->foreign('assigned_by')->references('id')->on('users')->nullOnDelete();
            $table->foreign('verified_by')->references('id')->on('users')->nullOnDelete();
            $table->foreign('unassigned_by')->references('id')->on('users')->nullOnDelete();

            $table->index('contract_id');
            $table->index('plot_id');
            $table->index('status');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('plot_assignments');
    }
};
