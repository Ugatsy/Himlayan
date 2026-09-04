<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ordinances', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->unsignedInteger('start_year')->nullable();
            $table->unsignedInteger('end_year')->nullable();
            $table->decimal('new_lot_fee', 12, 2)->nullable();
            $table->decimal('individual_rate_per_year', 10, 2);
            $table->decimal('individual_decade_rate', 10, 2)->nullable();
            $table->decimal('family_rate_per_sqm', 10, 2);
            $table->boolean('is_active')->default(false);
            $table->timestamps();

            $table->index('end_year');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ordinances');
    }
};
