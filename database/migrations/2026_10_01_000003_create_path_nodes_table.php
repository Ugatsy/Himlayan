<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('path_nodes', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->decimal('lat', 10, 7);
            $table->decimal('lng', 10, 7);
            $table->string('node_label')->nullable();
            $table->boolean('is_accessible')->default(true);
            $table->string('cemetery_id')->nullable()->index();
            $table->enum('node_type', ['path', 'entrance'])->default('path');
            $table->decimal('rotation', 8, 2)->nullable();
            $table->decimal('width', 8, 2)->nullable();
            $table->decimal('height', 8, 2)->nullable();
            $table->string('color')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('path_nodes');
    }
};
