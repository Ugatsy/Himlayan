<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Apartment structures are visual/map containers; each vertical stack is an
 * independently numbered and assignable burial SPACE with its own occupancy
 * record (e.g. APT-A -> APT-A-01 .. APT-A-08). Pricing per stack follows the
 * individual-lot ordinance rules.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('apartment_stacks', function (Blueprint $table) {
            $table->id();
            $table->string('plot_id'); // parent apartment structure
            $table->unsignedTinyInteger('stack_number'); // 1..8
            $table->string('space_number')->unique(); // e.g. APT-A-03
            $table->enum('status', ['available', 'reserved', 'occupied'])->default('available');
            $table->string('deceased_name')->nullable();
            $table->dateTime('burial_date')->nullable();
            $table->decimal('ordinance_price', 12, 2)->nullable();
            $table->foreignId('ordinance_id')->nullable()->constrained('ordinances')->nullOnDelete();
            $table->timestamps();

            $table->foreign('plot_id')->references('id')->on('plots')->cascadeOnDelete();
            $table->unique(['plot_id', 'stack_number']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('apartment_stacks');
    }
};
