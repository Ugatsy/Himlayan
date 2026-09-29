<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('users', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('name');
            $table->string('title')->nullable();
            $table->string('email')->unique();
            $table->enum('role', ['super_admin', 'rcc', 'engineer'])->default('rcc');
            $table->boolean('is_active')->default(true);
            $table->string('department')->nullable();
            $table->string('phone')->nullable();
            $table->string('address')->nullable();
            $table->text('avatar')->nullable();
            $table->timestamp('email_verified_at')->nullable();
            $table->string('password')->nullable();
            $table->rememberToken();
            $table->timestamps();
            $table->timestamp('last_login_at')->nullable();
            // Which onboarding path this pre-authorized account may use.
            $table->enum('auth_method', ['google', 'password', 'both'])->default('both');
            // True until the user has set/confirmed their own password.
            $table->boolean('must_set_password')->default(false);
            // Admin who pre-authorized this account (self-referencing FK —
            // added for non-sqlite drivers by 000035, which also owns the
            // lower(email) unique index).
            $table->string('authorized_by_user_id')->nullable();
            $table->timestamp('authorized_at')->nullable();
            // Flags accounts created by the old open Google auto-provisioning
            // flow so administrators can audit them.
            $table->boolean('is_legacy_sso')->default(false);
            $table->timestamp('password_changed_at')->nullable();

            $table->index('authorized_by_user_id');
        });

        Schema::create('password_reset_tokens', function (Blueprint $table) {
            $table->string('email')->primary();
            $table->string('token');
            $table->timestamp('created_at')->nullable();
        });

        Schema::create('sessions', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('user_id')->nullable()->index();
            $table->string('ip_address', 45)->nullable();
            $table->text('user_agent')->nullable();
            $table->longText('payload');
            $table->integer('last_activity')->index();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sessions');
        Schema::dropIfExists('password_reset_tokens');
        Schema::dropIfExists('users');
    }
};
