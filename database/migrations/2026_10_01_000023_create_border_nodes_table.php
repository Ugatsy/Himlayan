<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('border_nodes', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('cemetery_id')->nullable();
            $table->string('section')->nullable();
            $table->enum('border_type', ['cemetery_boundary', 'block_border', 'section_border'])->default('section_border');
            $table->string('label')->nullable();
            $table->unsignedInteger('sequence')->default(0);
            $table->decimal('lat', 10, 7);
            $table->decimal('lng', 10, 7);
            $table->decimal('width', 8, 2)->nullable();
            $table->decimal('height', 8, 2)->nullable();
            $table->decimal('rotation', 8, 2)->nullable();
            $table->string('color')->nullable();
            $table->json('vertices')->nullable();
            $table->timestamps();

            $table->index('cemetery_id');
            $table->index(['cemetery_id', 'border_type', 'sequence']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('border_nodes');
    }
};
