<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Stores the Google profile picture URL for a linked identity.
 *
 * Kept separate from users.avatar on purpose: users.avatar holds a file the
 * person deliberately uploaded (stored on the public disk via
 * ProfileController), and a Google sign-in must never silently overwrite that
 * choice. The shell prefers the upload and falls back to this value.
 *
 * Nullable and never trusted for authorization — it is display-only.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('social_accounts', function (Blueprint $table) {
            $table->string('avatar_url')->nullable()->after('provider_id');
        });
    }

    public function down(): void
    {
        Schema::table('social_accounts', function (Blueprint $table) {
            $table->dropColumn('avatar_url');
        });
    }
};
