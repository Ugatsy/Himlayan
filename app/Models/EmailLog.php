<?php

namespace App\Models;

use App\Notifications\BurialScheduled;
use App\Notifications\ContractApproved;
use App\Notifications\ContractReleased;
use App\Notifications\InstallmentReminder;
use App\Notifications\LeaseRenewalReminder;
use App\Notifications\PaymentReceived;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Str;

/**
 * One row per delivery attempt: "did the system try to send this email, and
 * did it succeed?" Never stores passwords, App Passwords, reset tokens, PINs,
 * or message bodies — only recipient, type, subject, a safe error category,
 * and a scrubbed/limited provider message.
 */
class EmailLog extends Model
{
    protected $keyType = 'string';

    public $incrementing = false;

    public const STATUS_SENDING = 'sending';

    public const STATUS_QUEUED = 'queued';

    public const STATUS_SENT = 'sent';

    public const STATUS_FAILED = 'failed';

    public const TYPE_PASSWORD_RESET = 'PASSWORD_RESET';

    public const TYPE_PASSWORD_CHANGE_PIN = 'PASSWORD_CHANGE_PIN';

    public const TYPE_PASSWORD_CHANGED = 'PASSWORD_CHANGED';

    public const TYPE_USER_INVITE = 'USER_INVITE';

    public const TYPE_PAYMENT_RECEIVED = 'PAYMENT_RECEIVED';

    public const TYPE_CONTRACT_APPROVED = 'CONTRACT_APPROVED';

    public const TYPE_CONTRACT_RELEASED = 'CONTRACT_RELEASED';

    public const TYPE_BURIAL_SCHEDULED = 'BURIAL_SCHEDULED';

    public const TYPE_INSTALLMENT_REMINDER = 'INSTALLMENT_REMINDER';

    public const TYPE_LEASE_RENEWAL = 'LEASE_RENEWAL';

    public const TYPE_MAIL_TEST = 'MAIL_TEST';

    /** Client emailed a PDF copy of the contract when the printable document was generated. */
    public const TYPE_CONTRACT_DOCUMENT_CREATED = 'CONTRACT_DOCUMENT_CREATED';

    /** Client emailed the final PDF of the officially released contract. */
    public const TYPE_CONTRACT_DOCUMENT_RELEASED = 'CONTRACT_DOCUMENT_RELEASED';

    /** Client emailed the PDF of the contract for the new renewal cycle. */
    public const TYPE_CONTRACT_DOCUMENT_RENEWED = 'CONTRACT_DOCUMENT_RENEWED';

    protected $fillable = [
        'id',
        'recipient',
        'email_type',
        'subject',
        'status',
        'provider_message_id',
        'related_type',
        'related_id',
        'error_code',
        'error_message',
        'attempts',
        'sent_at',
        'failed_at',
    ];

    protected $casts = [
        'sent_at' => 'datetime',
        'failed_at' => 'datetime',
    ];

    public function hasFailed(): bool
    {
        return $this->status === self::STATUS_FAILED;
    }

    /** @return Builder<EmailLog> */
    public function scopeOfType(Builder $query, string $type): Builder
    {
        return $query->where('email_type', $type);
    }

    /**
     * Record a successful delivery attempt.
     *
     * @param  \Illuminate\Database\Eloquent\Model|null  $related  e.g. the User or Contract involved.
     */
    public static function sent(
        string $emailType,
        string $recipient,
        ?string $subject = null,
        ?\Illuminate\Database\Eloquent\Model $related = null,
    ): self {
        return self::create([
            'id' => 'eml-'.Str::ulid(),
            'recipient' => $recipient,
            'email_type' => $emailType,
            'subject' => $subject,
            'status' => self::STATUS_SENT,
            'related_type' => $related !== null ? $related::class : null,
            'related_id' => $related?->getKey(),
            'attempts' => 1,
            'sent_at' => now(),
        ]);
    }

    /**
     * Record a failed delivery attempt with a safe error category.
     */
    public static function failed(
        string $emailType,
        string $recipient,
        ?string $subject = null,
        ?\Illuminate\Database\Eloquent\Model $related = null,
        ?\Throwable $error = null,
    ): self {
        return self::create([
            'id' => 'eml-'.Str::ulid(),
            'recipient' => $recipient,
            'email_type' => $emailType,
            'subject' => $subject,
            'status' => self::STATUS_FAILED,
            'related_type' => $related !== null ? $related::class : null,
            'related_id' => $related?->getKey(),
            'error_code' => $error !== null ? self::classify($error) : 'mail_transport_error',
            'error_message' => $error !== null ? self::scrub($error->getMessage()) : null,
            'attempts' => 1,
            'failed_at' => now(),
        ]);
    }

    /**
     * Map a transport/provider exception to a stable, credential-free category.
     */
    public static function classify(\Throwable $error): string
    {
        $message = $error->getMessage();

        if (preg_match('/535|failed to authenticate|username and password not accepted|authentication failed/i', $message)) {
            return 'smtp_auth_failed';
        }

        if (preg_match('/550|does not exist|mailbox unavailable|invalid recipient|user unknown|address rejected/i', $message)) {
            return 'invalid_recipient';
        }

        if (preg_match('/connection could not be established|could not connect|connection refused|stream_socket_client|unable to connect/i', $message)) {
            return 'smtp_connection_failed';
        }

        if (preg_match('/timed out|timeout/i', $message)) {
            return 'smtp_timeout';
        }

        return 'mail_transport_error';
    }

    /**
     * "alice@example.com" -> "a***@example.com".
     */
    public static function maskAddress(string $address): string
    {
        if (! str_contains($address, '@')) {
            return '***';
        }

        $local = Str::before($address, '@');
        $domain = Str::after($address, '@');

        return substr($local, 0, 1).'***@'.$domain;
    }

    /**
     * Remove the configured mail password (if any) from a provider message
     * and cap the length so logs stay safe and bounded.
     */
    public static function scrub(string $message): string
    {
        $secret = (string) config('mail.mailers.smtp.password');

        if ($secret !== '' && str_contains($message, $secret)) {
            $message = str_replace($secret, '•••', $message);
        }

        return Str::limit($message, 480);
    }

    /**
     * Map a notification instance to its email_types row value.
     */
    public static function typeForNotification(object $notification): string
    {
        return match (true) {
            $notification instanceof ResetPassword => self::TYPE_PASSWORD_RESET,
            $notification instanceof PaymentReceived => self::TYPE_PAYMENT_RECEIVED,
            $notification instanceof ContractApproved => self::TYPE_CONTRACT_APPROVED,
            $notification instanceof ContractReleased => self::TYPE_CONTRACT_RELEASED,
            $notification instanceof BurialScheduled => self::TYPE_BURIAL_SCHEDULED,
            $notification instanceof InstallmentReminder => self::TYPE_INSTALLMENT_REMINDER,
            $notification instanceof LeaseRenewalReminder => self::TYPE_LEASE_RENEWAL,
            default => 'OTHER',
        };
    }

    /**
     * The business record a notification is about (for related_type/related_id).
     */
    public static function relatedForNotification(object $notification): ?\Illuminate\Database\Eloquent\Model
    {
        return match (true) {
            $notification instanceof PaymentReceived => $notification->payment,
            $notification instanceof ContractApproved,
            $notification instanceof ContractReleased => $notification->contract,
            $notification instanceof BurialScheduled => $notification->burial,
            $notification instanceof InstallmentReminder => $notification->installment,
            $notification instanceof LeaseRenewalReminder => $notification->plot,
            default => null,
        };
    }

    /**
     * Best-effort subject for a notification; never throws (toMail may fail
     * for the very reason the send failed).
     */
    public static function subjectFor(object $notification, object $notifiable): ?string
    {
        try {
            return $notification->toMail($notifiable)->subject ?? null;
        } catch (\Throwable) {
            return null;
        }
    }
}
