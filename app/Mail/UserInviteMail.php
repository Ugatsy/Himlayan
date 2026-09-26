<?php

namespace App\Mail;

use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Carbon;

/**
 * Delivered out-of-band with a single-use token: the link opens the
 * set-password page for a pre-authorized account.
 */
class UserInviteMail extends Mailable
{
    use Queueable, SerializesModels;

    public User $user;

    public string $inviteUrl;

    public Carbon $expiresAt;

    public int $expiresIn;

    public function __construct(User $user, string $inviteUrl, Carbon $expiresAt)
    {
        $this->user = $user;
        $this->inviteUrl = $inviteUrl;
        $this->expiresAt = $expiresAt;
        $this->expiresIn = (int) ceil(now()->diffInHours($expiresAt));
    }

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: "You've been invited to Himlayan Cemetery Management",
        );
    }

    public function content(): Content
    {
        return new Content(
            view: 'emails.user-invite',
            text: 'emails.user-invite-text',
        );
    }
}
