<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('apartment_stacks', function (Blueprint $table) {
            $table->id();
            $table->string('plot_id')->nullable();
            $table->unsignedTinyInteger('stack_number');
            $table->unsignedTinyInteger('capacity')->default(8);
            $table->string('space_number')->unique();
            $table->enum('status', ['available', 'reserved', 'occupied'])->default('available');
            $table->string('deceased_name')->nullable();
            $table->json('deceased_names')->nullable();
            $table->dateTime('burial_date')->nullable();
            $table->decimal('ordinance_price', 12, 2)->nullable();
            $table->foreignId('ordinance_id')->nullable()->constrained('ordinances')->nullOnDelete();
            $table->timestamps();

            $table->foreign('plot_id')->references('id')->on('plots')->nullOnDelete();
            $table->unique(['plot_id', 'stack_number']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('apartment_stacks');
    }
};
