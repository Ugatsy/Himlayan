<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('cemetery_collaborators', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('cemetery_id');
            $table->string('token')->unique();
            $table->string('inviter_id');
            $table->string('email')->nullable();
            $table->string('user_id')->nullable();
            $table->enum('role', ['editor', 'viewer'])->default('editor');
            $table->enum('status', ['pending', 'accepted', 'revoked'])->default('pending');
            $table->timestamp('expires_at')->nullable();
            $table->timestamp('accepted_at')->nullable();
            $table->timestamp('last_seen_at')->nullable();
            $table->timestamps();

            $table->index('cemetery_id');
            $table->index('inviter_id');
            $table->index('email');
            $table->index('user_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cemetery_collaborators');
    }
};
