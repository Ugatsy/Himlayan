<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('import_batch_logs', function (Blueprint $table) {
            $table->string('id', 50)->primary();
            $table->string('import_batch_id', 50);
            $table->string('user_id');
            $table->string('action');
            $table->string('entity_type');
            $table->string('entity_id', 50)->nullable();
            $table->json('changes')->nullable();
            $table->text('summary')->nullable();
            $table->timestamp('performed_at');
            $table->timestamps();

            $table->index('import_batch_id');
            $table->index('user_id');
            $table->index(['import_batch_id', 'entity_type']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('import_batch_logs');
    }
};
