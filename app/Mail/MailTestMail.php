<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * Diagnostic test email for `php artisan mail:test`. Carries the current
 * mailer/host/port/from config so the recipient can confirm which settings
 * produced the delivery. Sent synchronously (Queueable but not ShouldQueue)
 * so the command reports the real send result immediately.
 */
class MailTestMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public string $toEmail,
        public ?string $customSubject = null,
        public array $config = [],
    ) {
    }

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: $this->customSubject ?: 'Himlayan Cemetery — SMTP Test',
        );
    }

    public function content(): Content
    {
        return new Content(
            view: 'emails.mail-test',
            text: 'emails.mail-test-text',
        );
    }
}
