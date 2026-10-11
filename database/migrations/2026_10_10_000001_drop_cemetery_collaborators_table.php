<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Retires the cemetery invitation system.
 *
 * `cemetery_collaborators` was the membership + heartbeat table behind the
 * invite link, the invite popover and the 45s `POST /api/invites/presence`
 * poll. The Engineer header is presence-only now: whoever is in the
 * workspace's realtime channel is shown, and nobody else is. There is no
 * offline roster left to store, so the table has no remaining reader.
 *
 * The original `2026_10_01_000011_create_cemetery_collaborators_table`
 * migration is left untouched — this one only drops what it created, and
 * `down()` puts the exact schema back.
 *
 * The separate staff-invitation system (`user_invites`, `UserInvite`,
 * `UserInviteController`, `config/invite.php`) is unaffected.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::dropIfExists('cemetery_collaborators');
    }

    public function down(): void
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
};
