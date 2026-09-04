<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('plots', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('plot_number');
            $table->string('section', 5);
            $table->string('name')->nullable();
            $table->decimal('lat', 10, 7)->nullable();
            $table->decimal('lng', 10, 7)->nullable();
            $table->enum('lot_type', ['single', 'family', 'apartment'])->default('single');
            $table->enum('lot_kind', ['individual', 'family'])->default('individual');
            $table->enum('lot_view', ['single', 'ground', 'apartment'])->default('single');
            $table->unsignedInteger('capacity')->default(1);
            $table->unsignedTinyInteger('stacks_count')->nullable();
            $table->unsignedInteger('current_occupants')->default(0);
            $table->enum('status', ['available', 'occupied'])->default('available');
            $table->decimal('price', 12, 2)->nullable();
            $table->string('nearest_path_node_id')->nullable();
            $table->text('notes')->nullable();
            $table->decimal('width', 8, 2)->nullable();
            $table->decimal('height', 8, 2)->nullable();
            $table->decimal('rotation', 8, 2)->nullable();
            $table->string('color')->nullable();
            $table->string('cemetery_id')->nullable();
            $table->json('deceased_names')->nullable();
            $table->dateTime('burial_date')->nullable();
            $table->string('burial_time')->nullable();
            $table->string('inquirer_name')->nullable();
            $table->string('deceased_name')->nullable();
            $table->decimal('actual_width_m', 6, 2)->nullable();
            $table->decimal('actual_length_m', 6, 2)->nullable();
            $table->decimal('actual_area_sqm', 8, 2)->nullable();
            $table->decimal('ordinance_price', 12, 2)->nullable();
            $table->string('ordinance_reference')->nullable();
            $table->foreignId('ordinance_id')->nullable()->constrained('ordinances')->nullOnDelete();
            $table->timestamp('lease_started_at')->nullable();
            $table->timestamp('lease_expires_at')->nullable();
            $table->timestamp('last_renewed_at')->nullable();
            $table->timestamps();
            $table->softDeletes();

            $table->index(['section', 'status']);
            $table->index('plot_number');
            $table->index(['status', 'burial_date']);
            $table->foreign('nearest_path_node_id')->references('id')->on('path_nodes')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('plots');
    }
};
