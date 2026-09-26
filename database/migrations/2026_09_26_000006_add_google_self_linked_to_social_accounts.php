<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Marks SocialAccount rows created by the profile page's self-service Google
 * link flow (GoogleAuthController::handleGoogleLinkCallback).
 *
 * Self-linked rows are NOT the old open auto-provisioning flow, so the
 * auth-method backfill migration must never flag them is_legacy_sso.
 * Rows created by the login flow's email-match link (Case 2) stay false -
 * they were established by first sign-in, not the profile flow either way.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('social_accounts', function (Blueprint $table): void {
            $table->boolean('google_self_linked')->default(false)->after('provider_id');
        });
    }

    public function down(): void
    {
        Schema::table('social_accounts', function (Blueprint $table): void {
            $table->dropColumn('google_self_linked');
        });
    }
};
