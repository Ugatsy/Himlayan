<?php

namespace App\Mail;

use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * Out-of-band confirmation PIN for a password change (all users). Shows the
 * requesting IP and device/browser so suspicious requests are visible.
 * Sent synchronously (Queueable but not ShouldQueue) so the PIN arrives
 * while the confirmation dialog is still open.
 */
class PasswordChangePinMail extends Mailable
{
    use Queueable, SerializesModels;

    public User $user;

    public string $pin;

    public string $ip;

    public string $userAgent;

    public function __construct(User $user, string $pin, string $ip = '', string $userAgent = '')
    {
        $this->user = $user;
        $this->pin = $pin;
        $this->ip = $ip;
        $this->userAgent = $userAgent !== '' ? $userAgent : 'Unknown device';
    }

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: 'Your password change PIN',
        );
    }

    public function content(): Content
    {
        return new Content(
            view: 'emails.password-change-pin',
        );
    }
}
