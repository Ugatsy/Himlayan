<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('reference_images', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('cemetery_id')->nullable();
            $table->string('name')->default('Reference Image');
            $table->string('image_path');
            $table->decimal('width_m', 10, 4)->nullable();
            $table->decimal('height_m', 10, 4)->nullable();
            $table->decimal('center_lat', 10, 7)->nullable();
            $table->decimal('center_lng', 10, 7)->nullable();
            $table->decimal('rotation', 8, 2)->default(0);
            $table->decimal('opacity', 5, 2)->default(50);
            $table->boolean('locked')->default(false);
            $table->boolean('visible')->default(true);
            $table->unsignedInteger('z_index')->default(0);
            $table->boolean('flip_horizontal')->default(false);
            $table->boolean('flip_vertical')->default(false);
            $table->timestamps();

            $table->index('cemetery_id');
            $table->index(['cemetery_id', 'visible']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('reference_images');
    }
};
