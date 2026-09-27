<?php

namespace App\Console\Commands;

use App\Mail\MailTestMail;
use App\Models\EmailLog;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Mail;

/**
 * Send one test email in isolation so mail config can be verified without
 * running a full user flow (invite, forgot-password, PIN, ...).
 *
 * Never sends real credentials anywhere — it only reads config and hands the
 * mailable to the configured mailer, so a misconfigured .env fails loudly
 * with troubleshooting hints instead of a silent drop.
 */
class MailTestCommand extends Command
{
    protected $signature = 'mail:test
        {email : Destination email address}
        {--subject= : Optional custom subject}';

    protected $description = 'Send a test email to verify mail configuration in isolation';

    public function handle(): int
    {
        $email = (string) $this->argument('email');

        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            $this->error("Invalid email address: {$email}");
            $this->line('   Provide a valid address, e.g. php artisan mail:test you@example.com');

            return self::FAILURE;
        }

        $mailer = (string) config('mail.default');
        $isSmtp = $mailer === 'smtp';
        $host = $isSmtp ? ((string) config('mail.mailers.smtp.host') ?: '—') : '—';
        $port = $isSmtp ? ((string) config('mail.mailers.smtp.port') ?: '—') : '—';
        // This app's config/mail.php reads MAIL_SCHEME (no MAIL_ENCRYPTION key).
        // Unset means auto: port 465 → implicit SSL (smtps), otherwise STARTTLS.
        $scheme = (string) (config('mail.mailers.smtp.scheme') ?: config('mail.mailers.smtp.encryption') ?: '');
        $encryption = $isSmtp ? ($scheme !== '' ? $scheme : 'auto (465=SSL, else STARTTLS)') : '—';
        $username = $isSmtp ? ((string) config('mail.mailers.smtp.username') ?: '(none)') : '—';
        $fromAddress = (string) config('mail.from.address');
        $fromName = (string) config('mail.from.name');

        $this->info('Current mail configuration');
        $this->line("   Mailer:     {$mailer}");
        $this->line("   Host:       {$host}");
        $this->line("   Port:       {$port}");
        $this->line("   Encryption: {$encryption}");
        $this->line("   Username:   {$username}");
        $this->line('   Password:   ********');
        $this->line("   From:       {$fromAddress} <{$fromName}>");
        $this->newLine();

        if (in_array($mailer, ['log', 'array'], true)) {
            $this->warn("⚠️  MAIL_MAILER is set to '{$mailer}' — emails will NOT be delivered.");
            $this->warn('        Set MAIL_MAILER=smtp in .env to enable real delivery.');
            $this->newLine();
        }

        if ($fromAddress === '' || str_contains($fromAddress, 'example.com')) {
            $this->warn("⚠️  MAIL_FROM_ADDRESS looks unconfigured: {$fromAddress}");
            $this->warn('        Set MAIL_FROM_ADDRESS to an address on a domain you control.');
            $this->newLine();
        }

        $subject = (string) ($this->option('subject') ?: 'Himlayan Cemetery — SMTP Test');

        try {
            Mail::to($email)->send(new MailTestMail(
                toEmail: $email,
                customSubject: $subject,
                config: [
                    'mailer' => $mailer,
                    'host' => $host,
                    'port' => $port,
                    'from' => "{$fromAddress} <{$fromName}>",
                    'timestamp' => now()->toDateTimeString().' ('.now()->timezoneName.')',
                    'app_url' => (string) config('app.url'),
                ],
            ));
        } catch (\Throwable $e) {
            try {
                EmailLog::failed(EmailLog::TYPE_MAIL_TEST, $email, $subject, null, $e);
            } catch (\Throwable $logError) {
                report($logError);
            }

            $this->error($e->getMessage());
            $this->newLine();
            $this->line('Troubleshooting hints:');

            foreach ($this->hintsFor($e->getMessage()) as $hint) {
                $this->line("   - {$hint}");
            }

            return self::FAILURE;
        }

        try {
            EmailLog::sent(EmailLog::TYPE_MAIL_TEST, $email, $subject);
        } catch (\Throwable $logError) {
            report($logError);
        }

        $this->info("✅ Test email sent successfully via {$mailer} to {$email}.");
        $this->line('   Check the inbox (and spam folder) within 1-2 minutes.');

        if ($mailer === 'log') {
            $this->line("   (Mailer is 'log' — email was written to storage/logs/laravel.log instead.)");
        }

        return self::SUCCESS;
    }

    /**
     * Map a transport exception to actionable .env guidance.
     *
     * @return array<int, string>
     */
    private function hintsFor(string $message): array
    {
        $lower = strtolower($message);
        $hints = [];

        if (str_contains($lower, 'connection could not be established') || str_contains($lower, 'could not connect') || str_contains($lower, 'connection refused')) {
            $hints[] = 'Check MAIL_HOST and MAIL_PORT';
        }

        if (str_contains($lower, 'failed to authenticate') || str_contains($lower, '535')) {
            $hints[] = 'Check MAIL_USERNAME and MAIL_PASSWORD. For Gmail, use an App Password, not your account password.';
        }

        if (str_contains($lower, 'stream_socket_client')) {
            $hints[] = 'Firewall blocking outbound SMTP? Try port 587 (TLS) or 465 (SSL).';
        }

        if (str_contains($lower, 'timed out') || str_contains($lower, 'timeout')) {
            $hints[] = 'Increase MAIL_TIMEOUT or check network.';
        }

        if ($hints === []) {
            $hints[] = 'Check MAIL_* values in .env, then run: php artisan config:clear';
        }

        return $hints;
    }
}
