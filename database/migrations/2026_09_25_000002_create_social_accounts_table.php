<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('social_accounts', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('user_id');
            $table->string('provider');
            $table->string('provider_id');
            $table->timestamps();

            $table->index('user_id');

            // One row per provider identity, and a provider identity may only
            // ever belong to a single user (guards against duplicate linking).
            $table->unique(['provider', 'provider_id']);
            $table->unique(['provider', 'user_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('social_accounts');
    }
};
