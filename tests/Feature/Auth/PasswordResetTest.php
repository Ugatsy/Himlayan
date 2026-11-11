<?php

namespace Tests\Feature\Auth;

use App\Models\EmailLog;
use App\Models\User;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class PasswordResetTest extends TestCase
{
    use RefreshDatabase;

    public function test_reset_password_link_screen_can_be_rendered(): void
    {
        $response = $this->get('/forgot-password');

        $response->assertStatus(200);
    }

    public function test_reset_password_link_can_be_requested(): void
    {
        Notification::fake();

        $user = User::factory()->create();

        $this->post('/forgot-password', ['email' => $user->email]);

        Notification::assertSentTo($user, ResetPassword::class);
    }

    public function test_reset_password_screen_can_be_rendered(): void
    {
        Notification::fake();

        $user = User::factory()->create();

        $this->post('/forgot-password', ['email' => $user->email]);

        Notification::assertSentTo($user, ResetPassword::class, function ($notification) {
            $response = $this->get('/reset-password/'.$notification->token);

            $response->assertStatus(200);

            return true;
        });
    }

    public function test_reset_email_uses_himlayan_template(): void
    {
        Notification::fake();

        $user = User::factory()->create();

        $this->post('/forgot-password', ['email' => $user->email]);

        Notification::assertSentTo($user, ResetPassword::class, function ($notification) use ($user) {
            $mail = $notification->toMail($user);
            $html = (string) $mail->render();

            $this->assertSame('Reset your Himlayan password', $mail->subject);
            $this->assertStringContainsString('Himlayan Cemetery', $html);
            $this->assertStringContainsString('/reset-password/'.$notification->token, $html);

            return true;
        });
    }

    public function test_password_can_be_reset_with_valid_token(): void
    {
        Notification::fake();

        $user = User::factory()->create();

        $this->post('/forgot-password', ['email' => $user->email]);

        Notification::assertSentTo($user, ResetPassword::class, function ($notification) use ($user) {
            $response = $this->post('/reset-password', [
                'token' => $notification->token,
                'email' => $user->email,
                'password' => 'password',
                'password_confirmation' => 'password',
            ]);

            $response
                ->assertSessionHasNoErrors()
                ->assertRedirect(route('login'));

            return true;
        });
    }

    public function test_successful_reset_clears_must_set_password(): void
    {
        Notification::fake();

        $user = User::factory()->create([
            'password' => null,
            'must_set_password' => true,
        ]);

        $this->post('/forgot-password', ['email' => $user->email]);

        Notification::assertSentTo($user, ResetPassword::class, function ($notification) use ($user) {
            $response = $this->post('/reset-password', [
                'token' => $notification->token,
                'email' => $user->email,
                'password' => 'FreshPass123!',
                'password_confirmation' => 'FreshPass123!',
            ]);

            $response
                ->assertSessionHasNoErrors()
                ->assertRedirect(route('login'));

            return true;
        });

        $fresh = $user->fresh();
        self::assertFalse($fresh->must_set_password);
        self::assertNotNull($fresh->password);
        self::assertNotNull($fresh->password_changed_at);
    }

    public function test_reset_password_smtp_failure_shows_friendly_error_and_is_audited(): void
    {
        $user = User::factory()->create(['email' => 'carol@himlayan.test']);

        config([
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => '127.0.0.1',
            'mail.mailers.smtp.port' => 1,
            'mail.mailers.smtp.timeout' => 1,
        ]);

        $response = $this->from('/forgot-password')
            ->post('/forgot-password', ['email' => $user->email]);

        $response->assertRedirect('/forgot-password');
        $response->assertSessionHasErrors('email');

        $error = session('errors')->first('email');
        self::assertStringContainsString("couldn't send", $error);
        self::assertStringNotContainsString('127.0.0.1', $error);
        self::assertStringNotContainsString('Exception', $error);
        self::assertStringNotContainsString('Connection', $error);

        $this->assertDatabaseHas('email_logs', [
            'email_type' => EmailLog::TYPE_PASSWORD_RESET,
            'recipient' => 'carol@himlayan.test',
            'status' => EmailLog::STATUS_FAILED,
            'error_code' => 'smtp_connection_failed',
        ]);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'PASSWORD_RESET_MAIL_FAILED',
            'risk_level' => 'high',
        ]);
    }

    public function test_reset_password_success_records_sent_email_log(): void
    {
        $user = User::factory()->create(['email' => 'dave@himlayan.test']);

        $this->from('/forgot-password')
            ->post('/forgot-password', ['email' => $user->email])
            ->assertRedirect('/forgot-password')
            ->assertSessionHasNoErrors();

        $this->assertDatabaseHas('email_logs', [
            'email_type' => EmailLog::TYPE_PASSWORD_RESET,
            'recipient' => 'dave@himlayan.test',
            'status' => EmailLog::STATUS_SENT,
        ]);

        $this->assertDatabaseMissing('activity_logs', ['action' => 'PASSWORD_RESET_MAIL_FAILED']);
    }
}
