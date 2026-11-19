<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\EmailLog;
use App\Models\Plot;
use App\Models\SentClientNotification;
use App\Models\User;
use App\Notifications\LeaseRenewalReminder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Lease renewal email stages (spec §20): 30-day, expiration-day, overdue,
 * 14-day overdue cooldown, missing email, transport failure, duplicates.
 *
 * Notifications are dispatched synchronously (spec §19) through the real
 * notification stack with the phpunit array mailer, so every assertion goes
 * through the production EmailLog listeners — except the failure test, which
 * forces the dead-SMTP transport.
 */
class LeaseRenewalReminderTest extends TestCase
{
    use RefreshDatabase;

    private const EMAIL = 'renewal-client@himlayan.test';

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    public function test_thirty_days_before_expiration_sends_due_soon_email(): void
    {
        $this->staffUser();
        $plot = $this->leasePlot(now()->addDays(30), self::EMAIL);

        $this->artisan('reminders:renewal')
            ->expectsOutputToContain('Lease Renewal Reminder Summary')
            ->expectsOutputToContain('30-day reminders:')
            ->expectsOutputToContain('Total processed: 1')
            ->assertExitCode(0);

        $this->assertDatabaseHas('email_logs', [
            'email_type' => EmailLog::TYPE_LEASE_RENEWAL,
            'recipient' => self::EMAIL,
            'status' => EmailLog::STATUS_SENT,
            'subject' => 'Cemetery Lease Renewal Reminder — Plot #'.$plot->plot_number,
            'related_type' => Plot::class,
            'related_id' => $plot->id,
        ]);

        $this->assertDatabaseHas('sent_client_notifications', [
            'client_id' => $plot->contracts()->value('client_id'),
            'type' => 'renewal',
            'channel' => 'database',
            'status' => 'sent',
            'reference_type' => 'plot',
            'reference_id' => $plot->id,
        ]);

        $this->assertDatabaseHas('notifications', ['title' => 'Lease Renewal Due Soon']);

        // Synchronous delivery: nothing may reach the queue (no worker exists).
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_expiration_day_sends_expires_today_email_and_is_not_overdue(): void
    {
        $this->staffUser();
        $plot = $this->leasePlot(now(), self::EMAIL);

        $this->artisan('reminders:renewal')->assertExitCode(0);

        $this->assertDatabaseHas('email_logs', [
            'email_type' => EmailLog::TYPE_LEASE_RENEWAL,
            'recipient' => self::EMAIL,
            'status' => EmailLog::STATUS_SENT,
            'subject' => 'Cemetery Lease Expiration Notice — Plot #'.$plot->plot_number,
        ]);

        $this->assertDatabaseHas('sent_client_notifications', [
            'type' => 'renewal_expires_today',
            'reference_type' => 'plot',
            'reference_id' => $plot->id,
        ]);

        $this->assertDatabaseHas('notifications', ['title' => 'Lease Expiring Today']);

        // Expiration day must never be described as overdue.
        $this->assertDatabaseMissing('notifications', ['title' => 'Lease Renewal Overdue']);
        self::assertStringNotContainsString(
            'Overdue',
            (string) SentClientNotification::where('reference_id', $plot->id)->value('subject'),
        );
    }

    public function test_one_day_overdue_sends_overdue_email(): void
    {
        $this->staffUser();
        $plot = $this->leasePlot(now()->subDay(), self::EMAIL);

        $this->artisan('reminders:renewal')->assertExitCode(0);

        $this->assertDatabaseHas('email_logs', [
            'email_type' => EmailLog::TYPE_LEASE_RENEWAL,
            'recipient' => self::EMAIL,
            'status' => EmailLog::STATUS_SENT,
            'subject' => 'Cemetery Lease Renewal Overdue — Plot #'.$plot->plot_number,
        ]);

        $this->assertDatabaseHas('sent_client_notifications', [
            'type' => 'renewal_overdue',
            'reference_type' => 'plot',
            'reference_id' => $plot->id,
        ]);

        $body = (string) SentClientNotification::where('reference_id', $plot->id)->value('body');
        self::assertStringContainsString('Days Overdue: 1 day', $body);

        $this->assertDatabaseHas('notifications', ['title' => 'Lease Renewal Overdue']);
    }

    public function test_overdue_email_is_suppressed_within_cooldown(): void
    {
        $this->staffUser();
        $plot = $this->leasePlot(now()->subDay(), self::EMAIL);
        $this->seedRenewalReminder($plot, 5);

        $this->artisan('reminders:renewal')->assertExitCode(0);

        $this->assertDatabaseCount('email_logs', 0);
        $this->assertDatabaseCount('sent_client_notifications', 1); // only the seeded row
    }

    public function test_overdue_email_is_sent_again_once_cooldown_expired(): void
    {
        $this->staffUser();
        $plot = $this->leasePlot(now()->subDay(), self::EMAIL);
        $this->seedRenewalReminder($plot, 15);

        $this->artisan('reminders:renewal')->assertExitCode(0);

        $this->assertDatabaseCount('email_logs', 1);
        $this->assertDatabaseHas('email_logs', [
            'email_type' => EmailLog::TYPE_LEASE_RENEWAL,
            'status' => EmailLog::STATUS_SENT,
            'subject' => 'Cemetery Lease Renewal Overdue — Plot #'.$plot->plot_number,
        ]);
        $this->assertDatabaseCount('sent_client_notifications', 2);
    }

    public function test_client_without_email_skips_email_but_keeps_staff_and_activity(): void
    {
        $this->staffUser();
        $plot = $this->leasePlot(now()->addDays(30), null);

        $this->artisan('reminders:renewal')->assertExitCode(0);

        // No email attempted — no EmailLog row at all.
        $this->assertDatabaseCount('email_logs', 0);

        // Staff/in-system notification kept...
        $this->assertDatabaseHas('notifications', ['title' => 'Lease Renewal Due Soon']);

        // ...the in-system client record is still written (portal leg)...
        $this->assertDatabaseHas('sent_client_notifications', [
            'type' => 'renewal',
            'channel' => 'database',
            'status' => 'sent',
            'reference_type' => 'plot',
            'reference_id' => $plot->id,
        ]);

        // ...and the missing address is recorded as an activity, not a failure.
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'RENEWAL_REMINDER_NO_EMAIL',
            'risk_level' => 'medium',
        ]);
        $this->assertDatabaseMissing('activity_logs', ['action' => 'RENEWAL_REMINDER_MAIL_FAILED']);
    }

    public function test_mail_failure_is_logged_and_batch_continues(): void
    {
        config([
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => '127.0.0.1',
            'mail.mailers.smtp.port' => 1,
            'mail.mailers.smtp.timeout' => 1,
        ]);

        $this->staffUser();
        $this->leasePlot(now()->addDays(30), 'first@himlayan.test');
        $this->leasePlot(now()->addDays(30), 'second@himlayan.test');

        // The command must not die on the first failing recipient.
        $this->artisan('reminders:renewal')->assertExitCode(0);

        $this->assertDatabaseCount('email_logs', 2);
        self::assertSame(
            2,
            EmailLog::where('email_type', EmailLog::TYPE_LEASE_RENEWAL)
                ->where('status', EmailLog::STATUS_FAILED)
                ->where('error_code', 'smtp_connection_failed')
                ->count(),
        );

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'RENEWAL_REMINDER_MAIL_FAILED',
            'risk_level' => 'high',
        ]);
        self::assertSame(
            2,
            DB::table('activity_logs')->where('action', 'RENEWAL_REMINDER_MAIL_FAILED')->count(),
        );

        // Both plots still got their staff notification (processed independently).
        $this->assertDatabaseCount('notifications', 2);

        // The failed attempt wrote no portal row, so tomorrow's run retries.
        $this->assertDatabaseCount('sent_client_notifications', 0);

        // Still synchronous: failures never fall back to the queue.
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_running_the_command_twice_sends_no_duplicate_emails(): void
    {
        $this->staffUser();
        $plot = $this->leasePlot(now()->addDays(30), self::EMAIL);

        $this->artisan('reminders:renewal')->assertExitCode(0);
        $this->artisan('reminders:renewal')->assertExitCode(0);

        $this->assertDatabaseCount('email_logs', 1);
        $this->assertDatabaseCount('sent_client_notifications', 1);
        $this->assertDatabaseCount('notifications', 1); // staff not re-flagged either
    }

    public function test_expiration_day_notice_does_not_block_next_day_overdue(): void
    {
        // The spec timeline: expires June 30 → notice on June 30 → first
        // overdue on July 1. The expiry-day row must not trip the overdue
        // cooldown one day later.
        $this->staffUser();
        $plot = $this->leasePlot(now(), self::EMAIL);

        $this->artisan('reminders:renewal')->assertExitCode(0);
        $this->assertDatabaseCount('email_logs', 1);

        Carbon::setTestNow(now()->addDay());

        $this->artisan('reminders:renewal')->assertExitCode(0);

        $this->assertDatabaseCount('email_logs', 2);
        $this->assertDatabaseHas('email_logs', [
            'subject' => 'Cemetery Lease Renewal Overdue — Plot #'.$plot->plot_number,
            'status' => EmailLog::STATUS_SENT,
        ]);
        $this->assertDatabaseHas('sent_client_notifications', [
            'type' => 'renewal_expires_today',
            'reference_id' => $plot->id,
        ]);
        $this->assertDatabaseHas('sent_client_notifications', [
            'type' => 'renewal_overdue',
            'reference_id' => $plot->id,
        ]);
    }

    public function test_notification_exposes_stage_fields(): void
    {
        $plot = $this->leasePlot(now(), self::EMAIL);
        $client = $plot->contracts()->first()->client;

        $dueSoon = new LeaseRenewalReminder($plot, LeaseRenewalReminder::STATUS_DUE_SOON, 30, 1500.0, 'Juan Dela Cruz');
        self::assertSame(30, $dueSoon->daysRemaining());
        self::assertSame(0, $dueSoon->daysOverdue());
        self::assertSame('renewal', $dueSoon->clientType());
        self::assertContains('mail', $dueSoon->via($client));
        self::assertSame(
            'Cemetery Lease Renewal Reminder — Plot #'.$plot->plot_number,
            $dueSoon->toMail($client)->subject,
        );

        $overdue = new LeaseRenewalReminder($plot, LeaseRenewalReminder::STATUS_OVERDUE, -7, null, null);
        self::assertSame(0, $overdue->daysRemaining());
        self::assertSame(7, $overdue->daysOverdue());
        self::assertSame('renewal_overdue', $overdue->clientType());
        self::assertStringNotContainsString(
            'Deceased/Occupant',
            (string) $overdue->toMail($client)->render(),
        );
        self::assertStringNotContainsString(
            'Renewal Fee',
            (string) $overdue->toMail($client)->render(),
        );
    }

    private function staffUser(): User
    {
        return User::factory()->create(['role' => 'cemetery_admin', 'is_active' => true]);
    }

    private function leasePlot(\DateTimeInterface $expiresAt, ?string $email): Plot
    {
        $plot = Plot::factory()->create(['lease_expires_at' => $expiresAt]);

        Contract::factory()->create([
            'plot_id' => $plot->id,
            'client_id' => Client::factory()->create(['email' => $email])->id,
        ]);

        return $plot;
    }

    /** Seed a prior renewal reminder the way the notification channel records it. */
    private function seedRenewalReminder(Plot $plot, int $daysAgo, string $type = 'renewal'): void
    {
        DB::table('sent_client_notifications')->insert([
            'id' => 'scn-'.(string) Str::uuid(),
            'client_id' => $plot->contracts()->value('client_id'),
            'type' => $type,
            'channel' => 'database',
            'subject' => 'Cemetery Lease Renewal Reminder',
            'body' => 'Previously recorded renewal reminder.',
            'reference_type' => 'plot',
            'reference_id' => $plot->id,
            'status' => 'sent',
            'response' => null,
            'created_at' => now()->subDays($daysAgo),
            'updated_at' => now()->subDays($daysAgo),
        ]);
    }
}
