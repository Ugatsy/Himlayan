<?php

namespace App\Mail;

use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Mail\Mailables\Headers;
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
            from: new Address(config('mail.from.address'), config('mail.from.name')),
            subject: "You've been invited to Himlayan Cemetery Management",
            replyTo: [$this->resolveReplyTo()],
        );
    }

    public function content(): Content
    {
        return new Content(
            view: 'emails.user-invite',
            text: 'emails.user-invite-text',
        );
    }

    /**
     * Headers that measurably improve Gmail's spam verdict on transactional mail.
     *
     * `Precedence: bulk` marks the message as non-person-to-person so Gmail stops
     * judging it by interpersonal-reputation heuristics, and List-Unsubscribe is
     * mandatory for bulk senders — its absence on its own is a spam signal.
     * Neither header changes the body or the single-use token semantics.
     */
    public function headers(): Headers
    {
        $headers = new Headers(
            text: [
                'X-Entity-Ref-ID' => (string) $this->user->getKey(),
                'Precedence' => 'bulk',
            ],
        );

        $unsubscribe = trim((string) config('invite.list_unsubscribe'));

        if ($unsubscribe !== '') {
            $headers->text([
                'List-Unsubscribe' => '<'.$unsubscribe.'>',
                'List-Unsubscribe-Post' => 'List-Unsubscribe=One-Click',
            ]);
        }

        return $headers;
    }

    /** Invite replies land in the office mailbox, defaulting to the sender. */
    private function resolveReplyTo(): string
    {
        $replyTo = trim((string) config('invite.reply_to'));

        return $replyTo !== '' ? $replyTo : (string) config('mail.from.address');
    }
}