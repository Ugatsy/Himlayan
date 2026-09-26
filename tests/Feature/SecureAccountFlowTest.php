<?php

namespace Tests\Feature;

use App\Mail\PasswordChangePinMail;
use App\Mail\PasswordChangedNotification;
use App\Models\User;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\URL;
use Tests\TestCase;

class SecureAccountFlowTest extends TestCase
{
    use RefreshDatabase;

    public function test_authenticated_user_can_secure_account(): void
    {
        $user = User::factory()->create(['email' => 'alice@himlayan.test']);

        DB::table('sessions')->insert([
            $this->sessionRow('sess-a', $user->id),
            $this->sessionRow('sess-b', $user->id),
        ]);

        Notification::fake();

        $url = URL::temporarySignedRoute('secure-account', now()->addHours(24), [
            'user' => $user->id,
        ]);

        $response = $this->actingAs($user)->get($url);

        $response->assertRedirect(route('login'));
        $response->assertSessionHas(
            'status',
            'Your account has been secured. Check your email to reset your password.'
        );

        $this->assertDatabaseMissing('sessions', ['id' => 'sess-a']);
        $this->assertDatabaseMissing('sessions', ['id' => 'sess-b']);

        self::assertTrue($user->fresh()->must_set_password);

        Notification::assertSentTo($user, ResetPassword::class);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'ACCOUNT_SECURED',
            'risk_level' => 'high',
        ]);
    }

    public function test_guest_with_valid_signed_url_can_secure_account(): void
    {
        $user = User::factory()->create(['email' => 'bob@himlayan.test']);

        DB::table('sessions')->insert([
            $this->sessionRow('sess-a', $user->id),
            $this->sessionRow('sess-b', $user->id),
        ]);

        Notification::fake();

        $url = URL::temporarySignedRoute('secure-account', now()->addHours(24), [
            'user' => $user->id,
        ]);

        $response = $this->get($url);

        $response->assertRedirect(route('login'));
        $response->assertSessionHas(
            'status',
            'Your account has been secured. Check your email to reset your password.'
        );

        $this->assertDatabaseMissing('sessions', ['id' => 'sess-a']);
        $this->assertDatabaseMissing('sessions', ['id' => 'sess-b']);

        self::assertTrue($user->fresh()->must_set_password);

        Notification::assertSentTo($user, ResetPassword::class);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'ACCOUNT_SECURED',
            'risk_level' => 'high',
        ]);
    }

    public function test_guest_with_invalid_signature_is_rejected(): void
    {
        $user = User::factory()->create(['email' => 'alice@himlayan.test']);

        DB::table('sessions')->insert([$this->sessionRow('sess-a', $user->id)]);

        Notification::fake();

        $url = URL::temporarySignedRoute('secure-account', now()->addHours(24), [
            'user' => $user->id,
        ]);

        // Tampering with the query string invalidates the signature.
        $response = $this->get($url.'&tampered=1');

        $response->assertStatus(403);

        self::assertFalse($user->fresh()->must_set_password);
        $this->assertDatabaseHas('sessions', ['id' => 'sess-a']);
        Notification::assertNothingSent();
        $this->assertDatabaseMissing('activity_logs', ['action' => 'ACCOUNT_SECURED']);
    }

    public function test_authenticated_user_ignores_query_param_and_secures_self(): void
    {
        $userA = User::factory()->create(['email' => 'a@himlayan.test']);
        $userB = User::factory()->create(['email' => 'b@himlayan.test']);

        DB::table('sessions')->insert([
            $this->sessionRow('sess-a', $userA->id),
            $this->sessionRow('sess-b', $userB->id),
        ]);

        Notification::fake();

        // Signed link for B, but the caller is authenticated as A.
        $url = URL::temporarySignedRoute('secure-account', now()->addHours(24), [
            'user' => $userB->id,
        ]);

        $response = $this->actingAs($userA)->get($url);

        $response->assertRedirect(route('login'));

        // A is secured; B is untouched.
        self::assertTrue($userA->fresh()->must_set_password);
        self::assertFalse($userB->fresh()->must_set_password);

        $this->assertDatabaseMissing('sessions', ['id' => 'sess-a']);
        $this->assertDatabaseHas('sessions', ['id' => 'sess-b']);

        Notification::assertSentTo($userA, ResetPassword::class);
        Notification::assertNotSentTo($userB, ResetPassword::class);
    }

    public function test_password_changed_notification_contains_signed_url(): void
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

        $pin = null;
        Mail::assertSent(PasswordChangePinMail::class, function (PasswordChangePinMail $mail) use (&$pin): bool {
            $pin = $mail->pin;

            return true;
        });

        $this->actingAs($user)->postJson('/profile/password/confirm', [
            'pin' => $pin,
        ])->assertOk();

        Mail::assertSent(PasswordChangedNotification::class, function (PasswordChangedNotification $mail): bool {
            $content = $mail->render();

            return str_contains($content, '/secure-account/')
                && str_contains($content, 'signature=')
                && str_contains($content, 'secure your account');
        });
    }

    public function test_authenticated_user_can_secure_via_profile_button(): void
    {
        $user = User::factory()->create(['email' => 'carol@himlayan.test']);

        DB::table('sessions')->insert([$this->sessionRow('sess-a', $user->id)]);

        Notification::fake();

        $response = $this->actingAs($user)->post('/profile/secure');

        $response->assertRedirect(route('login'));
        $response->assertSessionHas(
            'status',
            'Your account has been secured. Check your email to reset your password.'
        );

        $this->assertDatabaseMissing('sessions', ['id' => 'sess-a']);

        self::assertTrue($user->fresh()->must_set_password);

        Notification::assertSentTo($user, ResetPassword::class);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'ACCOUNT_SECURED',
            'risk_level' => 'high',
        ]);
    }

    private function sessionRow(string $id, string $userId): array
    {
        return [
            'id' => $id,
            'user_id' => $userId,
            'ip_address' => '10.0.0.1',
            'user_agent' => 'Other Browser',
            'payload' => base64_encode('payload-'.$id),
            'last_activity' => time(),
        ];
    }
}
