<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('blocks', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('cemetery_id')->nullable();
            $table->string('border_id')->nullable();
            $table->string('label')->nullable();
            $table->string('section')->nullable();
            $table->decimal('lat', 10, 7);
            $table->decimal('lng', 10, 7);
            $table->json('polygon_vertices')->nullable();
            $table->string('color')->nullable();
            $table->integer('capacity')->default(100);
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index('cemetery_id');
            $table->index('border_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('blocks');
    }
};
