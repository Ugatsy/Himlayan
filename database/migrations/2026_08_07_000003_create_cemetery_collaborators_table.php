<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Cemetery collaboration invites + access grants.
     *
     * A row is created when an engineer invites a co-editor (by link or
     * email). Once the invitee accepts, user_id is set and the row becomes
     * the source of truth for that engineer's access to the cemetery.
     */
    public function up(): void
    {
        Schema::create('cemetery_collaborators', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('cemetery_id')->index();
            $table->string('token')->unique();
            $table->string('inviter_id')->index();
            $table->string('email')->nullable()->index();
            $table->string('user_id')->nullable()->index();
            $table->enum('role', ['editor', 'viewer'])->default('editor');
            $table->enum('status', ['pending', 'accepted', 'revoked'])->default('pending');
            $table->timestamp('expires_at')->nullable();
            $table->timestamp('accepted_at')->nullable();
            $table->timestamp('last_seen_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cemetery_collaborators');
    }
};
