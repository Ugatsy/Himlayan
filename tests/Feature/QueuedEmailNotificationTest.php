<?php

namespace Tests\Feature;

use App\Models\Contract;
use App\Models\EmailLog;
use App\Notifications\ContractApproved;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class QueuedEmailNotificationTest extends TestCase
{
    use RefreshDatabase;

    public function test_queued_email_notification_carries_retry_policy(): void
    {
        $contract = $this->contractWithDeadSmtp();

        Notification::send($contract->client, new ContractApproved($contract, 'treasurer'));

        // One job per channel (SentClientNotificationChannel + mail).
        $this->assertDatabaseCount('jobs', 2);

        $mailJob = DB::table('jobs')->where('payload', 'like', '%s:4:\"mail\"%')->first();
        self::assertNotNull($mailJob);

        $payload = json_decode($mailJob->payload, true);

        self::assertStringContainsString('SendQueuedNotifications', (string) $payload['data']['command']);
        self::assertStringContainsString('ContractApproved', (string) $payload['data']['command']);
        self::assertSame(3, $payload['maxTries']);
        self::assertSame('30,120', $payload['backoff']);
    }

    public function test_failed_queued_email_attempt_is_recorded_in_email_logs(): void
    {
        $contract = $this->contractWithDeadSmtp();

        Notification::send($contract->client, new ContractApproved($contract, 'treasurer'));

        DB::table('jobs')->where('payload', 'not like', '%s:4:\"mail\"%')->delete();

        $this->artisan('queue:work', ['--once' => true])->assertExitCode(0);

        $this->assertDatabaseHas('email_logs', [
            'email_type' => EmailLog::TYPE_CONTRACT_APPROVED,
            'recipient' => 'queued@himlayan.test',
            'status' => EmailLog::STATUS_FAILED,
            'error_code' => 'smtp_connection_failed',
        ]);

        $this->assertDatabaseCount('failed_jobs', 0);
        $this->assertDatabaseMissing('activity_logs', ['action' => 'QUEUED_EMAIL_FAILED']);
    }

    public function test_exhausted_queued_email_records_queued_email_failed_activity(): void
    {
        $contract = $this->contractWithDeadSmtp();

        Notification::send($contract->client, new ContractApproved($contract, 'treasurer'));

        // Force permanent failure on the next attempt so the test does not
        // have to wait out the real 30s/120s backoff between retries.
        DB::table('jobs')->where('payload', 'not like', '%s:4:\"mail\"%')->delete();

        $job = DB::table('jobs')->first();
        $payload = json_decode($job->payload, true);
        $payload['maxTries'] = 1;
        unset($payload['backoff']);
        DB::table('jobs')->where('id', $job->id)->update(['payload' => json_encode($payload)]);

        $this->artisan('queue:work', ['--once' => true])->assertExitCode(0);

        $this->assertDatabaseCount('failed_jobs', 1);
        self::assertStringContainsString(
            'ContractApproved',
            (string) DB::table('failed_jobs')->value('payload'),
        );

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'QUEUED_EMAIL_FAILED',
            'risk_level' => 'medium',
        ]);

        $this->assertDatabaseHas('email_logs', [
            'email_type' => EmailLog::TYPE_CONTRACT_APPROVED,
            'recipient' => 'queued@himlayan.test',
            'status' => EmailLog::STATUS_FAILED,
        ]);
    }

    private function contractWithDeadSmtp(): Contract
    {
        config([
            'queue.default' => 'database',
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => '127.0.0.1',
            'mail.mailers.smtp.port' => 1,
            'mail.mailers.smtp.timeout' => 1,
        ]);

        $contract = Contract::factory()->create();
        $contract->client->forceFill(['email' => 'queued@himlayan.test'])->save();

        return $contract;
    }
}
