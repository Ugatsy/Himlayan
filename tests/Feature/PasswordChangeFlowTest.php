<?php

namespace Tests\Feature;

use App\Mail\PasswordChangePinMail;
use App\Mail\PasswordChangedNotification;
use App\Models\EmailLog;
use App\Models\PendingPasswordChange;
use App\Models\SocialAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Tests\TestCase;

class PasswordChangeFlowTest extends TestCase
{
    use RefreshDatabase;

    public function test_regular_user_change_requires_pin(): void
    {
        $user = User::factory()->create([
            'email' => 'alice@himlayan.test',
            'auth_method' => 'password',
        ]);

        Mail::fake();

        $response = $this->actingAs($user)->patchJson('/profile/password', [
            'current_password' => 'password',
            'password' => 'NewSecret123!',
            'password_confirmation' => 'NewSecret123!',
        ]);

        $response->assertStatus(202)->assertJson([
            'requires_confirmation' => true,
            'message' => 'Check your email for a 6-digit PIN to confirm.',
        ]);

        // Not applied until the PIN is confirmed.
        self::assertTrue(Hash::check('password', $user->fresh()->password));

        $this->assertDatabaseCount('pending_password_changes', 1);
        $this->assertDatabaseHas('pending_password_changes', [
            'user_id' => $user->id,
        ]);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'PASSWORD_CHANGE_PENDING',
            'risk_level' => 'medium',
        ]);

        Mail::assertSent(PasswordChangePinMail::class);
    }

    public function test_regular_user_change_and_pin_completes(): void
    {
        $user = User::factory()->create([
            'email' => 'alice@himlayan.test',
            'auth_method' => 'password',
        ]);

        Mail::fake();

        $this->actingAs($user)->patchJson('/profile/password', [
            'current_password' => 'password',
            'password' => 'NewSecret123!',
            'password_confirmation' => 'NewSecret123!',
        ])->assertStatus(202);

        $pin = $this->capturePin('alice@himlayan.test');

        $this->actingAs($user)->postJson('/profile/password/confirm', [
            'pin' => $pin,
        ])->assertOk()->assertJson(['message' => 'Password changed.']);

        $fresh = $user->fresh();
        self::assertTrue(Hash::check('NewSecret123!', $fresh->password));
        self::assertFalse($fresh->must_set_password);
        self::assertSame('password', $fresh->auth_method);
        self::assertNotNull($fresh->password_changed_at);

        $this->assertDatabaseCount('pending_password_changes', 0);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'PASSWORD_CHANGED_CONFIRMED',
            'risk_level' => 'medium',
        ]);

        Mail::assertSent(PasswordChangedNotification::class);
    }

    public function test_first_time_set_skips_pin(): void
    {
        $user = User::factory()->create([
            'email' => 'preauth@himlayan.test',
            'password' => null,
            'auth_method' => 'password',
            'must_set_password' => true,
        ]);

        Mail::fake();

        $response = $this->actingAs($user)->patchJson('/profile/password', [
            'password' => 'FirstPass123!',
            'password_confirmation' => 'FirstPass123!',
        ]);

        $response->assertOk()->assertJson(['message' => 'Password set.']);

        self::assertTrue(Hash::check('FirstPass123!', $user->fresh()->password));
        $this->assertDatabaseCount('pending_password_changes', 0);
        $this->assertDatabaseMissing('activity_logs', ['action' => 'PASSWORD_CHANGE_PENDING']);
        $this->assertDatabaseHas('activity_logs', ['action' => 'PASSWORD_CHANGED']);
        Mail::assertSent(PasswordChangedNotification::class);
        Mail::assertNotSent(PasswordChangePinMail::class);
    }

    public function test_change_rate_limit_blocks_after_5_attempts(): void
    {
        $user = User::factory()->create(['auth_method' => 'password']);

        Mail::fake();

        foreach (range(1, 5) as $attempt) {
            $this->actingAs($user)->patchJson('/profile/password', [
                'current_password' => 'password',
                'password' => "Attempt{$attempt}Pass!",
                'password_confirmation' => "Attempt{$attempt}Pass!",
            ])->assertStatus(202);
        }

        $this->actingAs($user)->patchJson('/profile/password', [
            'current_password' => 'password',
            'password' => 'BlockedPass99!',
            'password_confirmation' => 'BlockedPass99!',
        ])->assertStatus(429);

        // Nothing was applied by any attempt.
        self::assertTrue(Hash::check('password', $user->fresh()->password));
    }

    public function test_pin_rate_limit_blocks_after_10_attempts(): void
    {
        $user = User::factory()->create(['auth_method' => 'password']);

        $this->createPending($user, '123456', 'Confirmed123!');

        Mail::fake();

        foreach (range(1, 10) as $attempt) {
            $this->actingAs($user)->postJson('/profile/password/confirm', [
                'pin' => '000000',
            ])->assertStatus(422)->assertJson(['message' => 'Invalid PIN.']);
        }

        // The 11th attempt is blocked even when the PIN is correct.
        $this->actingAs($user)->postJson('/profile/password/confirm', [
            'pin' => '123456',
        ])->assertStatus(429);

        self::assertTrue(Hash::check('password', $user->fresh()->password));
        $this->assertDatabaseCount('pending_password_changes', 1);
    }

    public function test_regular_user_change_fails_with_wrong_current_password(): void
    {
        $user = User::factory()->create([
            'email' => 'alice@himlayan.test',
            'auth_method' => 'password',
        ]);

        Mail::fake();

        $response = $this->actingAs($user)->patchJson('/profile/password', [
            'current_password' => 'totally-wrong',
            'password' => 'NewSecret123!',
            'password_confirmation' => 'NewSecret123!',
        ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors(['current_password']);

        self::assertTrue(Hash::check('password', $user->fresh()->password));
        $this->assertDatabaseMissing('activity_logs', ['action' => 'PASSWORD_CHANGED']);
        Mail::assertNothingSent();
    }

    public function test_user_with_no_password_can_set_one_without_current_password(): void
    {
        $user = User::factory()->create([
            'password' => null,
            'auth_method' => 'google',
            'must_set_password' => true,
        ]);

        SocialAccount::create([
            'user_id' => $user->id,
            'provider' => 'google',
            'provider_id' => 'g-uid-no-pass',
        ]);

        Mail::fake();

        $response = $this->actingAs($user)->patchJson('/profile/password', [
            'password' => 'BrandNew123!',
            'password_confirmation' => 'BrandNew123!',
        ]);

        $response->assertOk()->assertJson(['message' => 'Password set.']);

        $fresh = $user->fresh();
        self::assertTrue(Hash::check('BrandNew123!', $fresh->password));
        self::assertFalse($fresh->must_set_password);
        self::assertSame('both', $fresh->auth_method);
        $this->assertDatabaseCount('pending_password_changes', 0);

        Mail::assertSent(PasswordChangedNotification::class);
        Mail::assertNotSent(PasswordChangePinMail::class);
    }

    public function test_super_admin_change_requires_pin_confirmation(): void
    {
        $admin = User::factory()->create([
            'role' => User::ROLE_SUPER_ADMIN,
            'auth_method' => 'password',
        ]);

        Mail::fake();

        $response = $this->actingAs($admin)->patchJson('/profile/password', [
            'current_password' => 'password',
            'password' => 'AdminNew123!',
            'password_confirmation' => 'AdminNew123!',
        ]);

        $response->assertStatus(202)->assertJson([
            'requires_confirmation' => true,
            'message' => 'Check your email for a 6-digit PIN to confirm.',
        ]);

        self::assertTrue(Hash::check('password', $admin->fresh()->password));

        $this->assertDatabaseCount('pending_password_changes', 1);
        $this->assertDatabaseHas('pending_password_changes', [
            'user_id' => $admin->id,
        ]);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'PASSWORD_CHANGE_PENDING',
            'risk_level' => 'medium',
        ]);

        Mail::assertSent(PasswordChangePinMail::class);
    }

    public function test_super_admin_confirms_with_correct_pin(): void
    {
        $admin = User::factory()->create([
            'role' => User::ROLE_SUPER_ADMIN,
            'auth_method' => 'password',
        ]);

        $this->createPending($admin, '123456', 'Confirmed123!');

        Mail::fake();

        $response = $this->actingAs($admin)->postJson('/profile/password/confirm', [
            'pin' => '123456',
        ]);

        $response->assertOk()->assertJson(['message' => 'Password changed.']);

        $fresh = $admin->fresh();
        self::assertTrue(Hash::check('Confirmed123!', $fresh->password));
        self::assertFalse($fresh->must_set_password);

        $this->assertDatabaseCount('pending_password_changes', 0);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'PASSWORD_CHANGED_CONFIRMED',
            'risk_level' => 'medium',
        ]);

        Mail::assertSent(PasswordChangedNotification::class);
    }

    public function test_super_admin_confirm_fails_with_wrong_pin(): void
    {
        $admin = User::factory()->create([
            'role' => User::ROLE_SUPER_ADMIN,
            'auth_method' => 'password',
        ]);

        $this->createPending($admin, '123456', 'Confirmed123!');

        Mail::fake();

        $response = $this->actingAs($admin)->postJson('/profile/password/confirm', [
            'pin' => '999999',
        ]);

        $response->assertStatus(422)->assertJson(['message' => 'Invalid PIN.']);

        self::assertTrue(Hash::check('password', $admin->fresh()->password));

        $this->assertDatabaseCount('pending_password_changes', 1);
        $this->assertDatabaseMissing('activity_logs', ['action' => 'PASSWORD_CHANGED_CONFIRMED']);
        Mail::assertNothingSent();
    }

    public function test_expired_pin_rejected(): void
    {
        $admin = User::factory()->create([
            'role' => User::ROLE_SUPER_ADMIN,
            'auth_method' => 'password',
        ]);

        $this->createPending($admin, '123456', 'Confirmed123!', now()->subMinute());

        Mail::fake();

        $response = $this->actingAs($admin)->postJson('/profile/password/confirm', [
            'pin' => '123456',
        ]);

        $response->assertStatus(422)->assertJson([
            'message' => 'PIN has expired. Request a new password change.',
        ]);

        self::assertTrue(Hash::check('password', $admin->fresh()->password));

        $this->assertDatabaseCount('pending_password_changes', 0);
        Mail::assertNothingSent();
    }

    public function test_super_admin_confirm_logs_out_other_sessions(): void
    {
        $admin = User::factory()->create([
            'role' => User::ROLE_SUPER_ADMIN,
            'auth_method' => 'password',
        ]);

        $this->createPending($admin, '123456', 'Confirmed123!');

        $sessionRow = fn (string $id, string $userId) => [
            'id' => $id,
            'user_id' => $userId,
            'ip_address' => '10.0.0.1',
            'user_agent' => 'Other Browser',
            'payload' => base64_encode('payload-'.$id),
            'last_activity' => time(),
        ];

        DB::table('sessions')->insert([
            $sessionRow('sess-other-1', $admin->id),
            $sessionRow('sess-other-2', $admin->id),
            $sessionRow('sess-someone-else', 'usr-other-user'),
        ]);

        Mail::fake();

        $response = $this->actingAs($admin)->postJson('/profile/password/confirm', [
            'pin' => '123456',
        ]);

        $response->assertOk()->assertJson(['message' => 'Password changed.']);

        $this->assertDatabaseMissing('sessions', ['id' => 'sess-other-1']);
        $this->assertDatabaseMissing('sessions', ['id' => 'sess-other-2']);
        $this->assertDatabaseHas('sessions', ['id' => 'sess-someone-else']);
    }

    public function test_super_admin_pin_mail_failure_does_not_500(): void
    {
        $admin = User::factory()->create([
            'role' => User::ROLE_SUPER_ADMIN,
            'auth_method' => 'password',
        ]);

        Mail::shouldReceive('to')->andThrow(new \RuntimeException('SMTP down'));

        $response = $this->actingAs($admin)->patchJson('/profile/password', [
            'current_password' => 'password',
            'password' => 'AdminNew123!',
            'password_confirmation' => 'AdminNew123!',
        ]);

        $response->assertStatus(502)->assertJson([
            'code' => 'EMAIL_DELIVERY_FAILED',
            'message' => "We couldn't send the verification code. Please try again later.",
        ]);

        self::assertTrue(Hash::check('password', $admin->fresh()->password));

        $this->assertDatabaseCount('pending_password_changes', 0);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'PASSWORD_CHANGE_MAIL_FAILED',
            'risk_level' => 'high',
        ]);
        $this->assertDatabaseMissing('activity_logs', ['action' => 'PASSWORD_CHANGE_PENDING']);
        $this->assertDatabaseHas('email_logs', [
            'email_type' => EmailLog::TYPE_PASSWORD_CHANGE_PIN,
            'status' => EmailLog::STATUS_FAILED,
            'error_code' => 'mail_transport_error',
            'error_message' => 'SMTP down',
        ]);
    }

    public function test_password_changed_mail_failure_does_not_500(): void
    {
        $user = User::factory()->create([
            'email' => 'alice@himlayan.test',
            'auth_method' => 'password',
        ]);

        $admin = User::factory()->create([
            'role' => User::ROLE_SUPER_ADMIN,
            'auth_method' => 'password',
        ]);

        $this->createPending($admin, '123456', 'Confirmed123!');

        Mail::shouldReceive('to')->andThrow(new \RuntimeException('SMTP down'));

        // PIN-request mail failure (regular user): no silent success — a
        // friendly 502, pending change discarded, failure audited.
        $this->actingAs($user)->patchJson('/profile/password', [
            'current_password' => 'password',
            'password' => 'NewSecret123!',
            'password_confirmation' => 'NewSecret123!',
        ])->assertStatus(502)->assertJson([
            'code' => 'EMAIL_DELIVERY_FAILED',
            'message' => "We couldn't send the verification code. Please try again later.",
        ]);

        self::assertTrue(Hash::check('password', $user->fresh()->password));
        $this->assertDatabaseCount('pending_password_changes', 1);
        $this->assertDatabaseHas('activity_logs', ['action' => 'PASSWORD_CHANGE_MAIL_FAILED']);
        $this->assertDatabaseMissing('activity_logs', ['action' => 'PASSWORD_CHANGE_PENDING']);

        // Confirmation mail failure (super admin): change still applies, no 500.
        $this->actingAs($admin)->postJson('/profile/password/confirm', [
            'pin' => '123456',
        ])->assertOk()->assertJson(['message' => 'Password changed.']);

        self::assertTrue(Hash::check('Confirmed123!', $admin->fresh()->password));
        $this->assertDatabaseHas('activity_logs', ['action' => 'PASSWORD_CHANGED_CONFIRMED']);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'PASSWORD_CHANGED_NOTIFICATION_FAILED',
            'risk_level' => 'medium',
        ]);
        $this->assertDatabaseHas('email_logs', [
            'email_type' => EmailLog::TYPE_PASSWORD_CHANGED,
            'status' => EmailLog::STATUS_FAILED,
        ]);
    }

    /**
     * Extract the 6-digit PIN from the mailable captured by Mail::fake().
     */
    private function capturePin(string $to): string
    {
        $pin = null;

        Mail::assertSent(PasswordChangePinMail::class, function (PasswordChangePinMail $mail) use (&$pin, $to): bool {
            if ($mail->hasTo($to)) {
                $pin = $mail->pin;
            }

            return true;
        });

        self::assertNotNull($pin, 'PIN mail was not sent');

        return $pin;
    }

    private function createPending(
        User $user,
        string $pin,
        string $newPassword,
        ?Carbon $expiresAt = null,
    ): PendingPasswordChange {
        return PendingPasswordChange::create([
            'id' => 'ppc-'.Str::ulid(),
            'user_id' => $user->id,
            'pin_hash' => Hash::make($pin),
            'new_password_hash' => Hash::make($newPassword),
            'expires_at' => $expiresAt ?? now()->addMinutes(10),
        ]);
    }
}
