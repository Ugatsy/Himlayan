<?php

namespace Tests\Feature;

use App\Mail\MailTestMail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class MailTestCommandTest extends TestCase
{
    use RefreshDatabase;

    public function test_mail_test_command_sends_email_via_mailable(): void
    {
        Mail::fake();

        $this->artisan('mail:test', ['email' => 'test@example.com'])
            ->expectsOutputToContain('Test email sent successfully via')
            ->assertExitCode(0);

        Mail::assertSent(
            MailTestMail::class,
            fn (MailTestMail $mail) => $mail->hasTo('test@example.com')
                && $mail->envelope()->subject === 'Himlayan Cemetery — SMTP Test'
        );

        $this->assertDatabaseHas('email_logs', [
            'email_type' => 'MAIL_TEST',
            'recipient' => 'test@example.com',
            'status' => 'sent',
        ]);
    }

    public function test_mail_test_command_never_prints_the_mail_password(): void
    {
        Mail::fake();
        config(['mail.mailers.smtp.password' => 'super-secret-app-password']);

        $this->artisan('mail:test', ['email' => 'test@example.com'])
            ->expectsOutputToContain('********')
            ->doesntExpectOutputToContain('super-secret-app-password')
            ->assertExitCode(0);
    }

    public function test_mail_test_command_warns_when_mailer_is_log(): void
    {
        config(['mail.default' => 'log']);

        $this->artisan('mail:test', ['email' => 'test@example.com'])
            ->expectsOutputToContain('will NOT be delivered')
            ->assertExitCode(0);
    }

    public function test_mail_test_command_warns_on_example_from_address(): void
    {
        config(['mail.from.address' => 'hello@example.com']);

        $this->artisan('mail:test', ['email' => 'test@example.com'])
            ->expectsOutputToContain('looks unconfigured')
            ->assertExitCode(0);
    }

    public function test_mail_test_command_handles_send_failure(): void
    {
        Mail::shouldReceive('to')->andThrow(new \RuntimeException('SMTP down'));

        $this->artisan('mail:test', ['email' => 'test@example.com'])
            ->expectsOutputToContain('SMTP down')
            ->assertExitCode(1);

        $this->assertDatabaseHas('email_logs', [
            'email_type' => 'MAIL_TEST',
            'recipient' => 'test@example.com',
            'status' => 'failed',
            'error_message' => 'SMTP down',
        ]);
    }

    public function test_mail_test_command_validates_email_format(): void
    {
        $this->artisan('mail:test', ['email' => 'not-an-email'])
            ->expectsOutputToContain('Invalid email address')
            ->assertExitCode(1);
    }
}
