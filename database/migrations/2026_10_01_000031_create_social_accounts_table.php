<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Marks SocialAccount rows created by the profile page's self-service Google
 * link flow (GoogleAuthController::handleGoogleLinkCallback).
 *
 * Self-linked rows are NOT the old open auto-provisioning flow, so the
 * auth-method backfill must never flag them is_legacy_sso. Rows created by
 * the login flow's email-match link (Case 2) stay false - they were
 * established by first sign-in, not the profile flow either way.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('social_accounts', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('user_id');
            $table->string('provider');
            $table->string('provider_id');
            $table->boolean('google_self_linked')->default(false);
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
