<?php

namespace App\Notifications;

use App\Models\Plot;
use App\Notifications\Channels\SentClientNotificationChannel;
use App\Support\Money;
use App\Support\OfficeSignature;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Client-facing lease renewal reminder. Deliberately synchronous (no
 * ShouldQueue): the scheduler already runs the command, the client
 * population is small, and no queue worker is provisioned — a queued email
 * would silently strand in the jobs table (see RENEWAL_EMAIL_PLAN.md).
 *
 * One class covers the three renewal stages, distinguished by $status:
 *   RENEWAL_DUE_SOON     — exactly 30 days before lease_expires_at
 *   RENEWAL_EXPIRES_TODAY — the expiration date itself (never "overdue")
 *   RENEWAL_OVERDUE      — the day after expiration onward
 */
class LeaseRenewalReminder extends Notification
{
    use Queueable;

    public const STATUS_DUE_SOON = 'RENEWAL_DUE_SOON';

    public const STATUS_EXPIRES_TODAY = 'RENEWAL_EXPIRES_TODAY';

    public const STATUS_OVERDUE = 'RENEWAL_OVERDUE';

    /**
     * @param  Plot  $plot  the lease being renewed
     * @param  string  $status  one of the STATUS_* constants
     * @param  int  $days  signed days until expiration (positive = future, 0 = today, negative = overdue)
     * @param  float|null  $fee  10-year renewal fee, when computable
     * @param  string|null  $occupant  deceased/occupant name, when known
     */
    public function __construct(
        public Plot $plot,
        public string $status,
        public int $days,
        public ?float $fee = null,
        public ?string $occupant = null,
    ) {}

    /**
     * The dedupe key stored in sent_client_notifications.type for a stage.
     * The command uses the same mapping before sending, so what it skips on
     * and what the row records can never drift apart.
     */
    public static function clientTypeForStatus(string $status): string
    {
        return match ($status) {
            self::STATUS_DUE_SOON => 'renewal',
            self::STATUS_EXPIRES_TODAY => 'renewal_expires_today',
            self::STATUS_OVERDUE => 'renewal_overdue',
        };
    }

    public function clientType(): string
    {
        return self::clientTypeForStatus($this->status);
    }

    public function daysRemaining(): int
    {
        return $this->status === self::STATUS_DUE_SOON ? max($this->days, 0) : 0;
    }

    public function daysOverdue(): int
    {
        return $this->status === self::STATUS_OVERDUE ? abs($this->days) : 0;
    }

    public function via(object $notifiable): array
    {
        // Mail first: if SMTP fails the portal row below is never written,
        // so the command's cooldown cannot mask the failure — tomorrow's
        // scheduled run will retry. Clients without an email get the portal
        // row only (existing house pattern: PaymentReceived et al.).
        $channels = [];

        if ($notifiable->email) {
            $channels[] = 'mail';
        }

        $channels[] = SentClientNotificationChannel::class;

        return $channels;
    }

    public function toMail(object $notifiable): MailMessage
    {
        $number = $this->plot->plot_number;
        $expires = $this->plot->lease_expires_at->format('F j, Y');

        $mail = (new MailMessage)
            ->subject($this->subject())
            ->greeting('Dear '.$notifiable->full_name.',');

        match ($this->status) {
            self::STATUS_DUE_SOON => $mail->line(
                'This is a reminder that the cemetery lease for Plot #'.$number
                    .' is scheduled to expire on '.$expires.'.'
            ),
            self::STATUS_EXPIRES_TODAY => $mail->line(
                'Please be informed that the cemetery lease for Plot #'.$number
                    .' expires today, '.$expires.'.'
            ),
            self::STATUS_OVERDUE => $mail
                ->line(
                    'Our records indicate that the cemetery lease for Plot #'.$number
                        .' expired on '.$expires.' and has not yet been renewed.'
                )
                ->line('**Days Overdue:** '.$this->daysOverdue().' day'.($this->daysOverdue() === 1 ? '' : 's')),
        };

        if ($this->occupant !== null) {
            $mail->line('**Deceased/Occupant:** '.$this->occupant);
        }

        if ($this->fee !== null) {
            $mail->line('**Renewal Fee:** '.Money::format($this->fee));
        }

        $mail->line(
            $this->status === self::STATUS_DUE_SOON
                ? 'Please visit the '.OfficeSignature::OFFICE_NAME.' to process the renewal.'
                : 'Please visit the '.OfficeSignature::OFFICE_NAME.' regarding the renewal of the lease.'
        );

        return OfficeSignature::apply($mail->line('Thank you.'));
    }

    public function toClient(object $notifiable): array
    {
        return [
            'type' => $this->clientType(),
            'subject' => $this->subject(),
            'body' => $this->bodyText($notifiable),
            'reference_type' => 'plot',
            'reference_id' => $this->plot->id,
        ];
    }

    private function subject(): string
    {
        $suffix = ' — Plot #'.$this->plot->plot_number;

        return match ($this->status) {
            self::STATUS_DUE_SOON => 'Cemetery Lease Renewal Reminder'.$suffix,
            self::STATUS_EXPIRES_TODAY => 'Cemetery Lease Expiration Notice'.$suffix,
            self::STATUS_OVERDUE => 'Cemetery Lease Renewal Overdue'.$suffix,
        };
    }

    private function bodyText(object $notifiable): string
    {
        $number = $this->plot->plot_number;
        $expires = $this->plot->lease_expires_at->format('F j, Y');
        $name = filled($notifiable->full_name) ? $notifiable->full_name : 'the client';

        $text = match ($this->status) {
            self::STATUS_DUE_SOON => 'Dear '.$name.', the cemetery lease for Plot #'
                .$number.' is scheduled to expire on '.$expires.'.',
            self::STATUS_EXPIRES_TODAY => 'Dear '.$name.', the cemetery lease for Plot #'
                .$number.' expires today, '.$expires.'.',
            self::STATUS_OVERDUE => 'Dear '.$name.', the cemetery lease for Plot #'
                .$number.' expired on '.$expires.' and has not yet been renewed. Days Overdue: '
                .$this->daysOverdue().' day'.($this->daysOverdue() === 1 ? '' : 's').'.',
        };

        if ($this->occupant !== null) {
            $text .= ' Deceased/Occupant: '.$this->occupant.'.';
        }

        if ($this->fee !== null) {
            $text .= ' Renewal Fee: '.Money::format($this->fee).'.';
        }

        return $text.' Please visit the '.OfficeSignature::OFFICE_NAME.' regarding the renewal of the lease.';
    }
}
