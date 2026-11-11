<?php

namespace App\Notifications;

use App\Notifications\Channels\SentClientNotificationChannel;
use App\Support\Money;
use App\Support\OfficeSignature;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * One email per informant listing everything they still owe: each contract's
 * unpaid balance (base price + additional fees − payments) and, for a lease
 * that has expired or is about to, the 10-year renewal fee under the active
 * ordinance. Synchronous like LeaseRenewalReminder: mail leg first, so a
 * transport failure writes no sent_client_notifications row and cannot trip
 * the cooldown.
 */
class BalanceReminder extends Notification
{
    use Queueable;

    public const TYPE = 'balance_reminder';

    /**
     * @param  array<int, array{contract_number: ?string, deceased_name: ?string, plot_number: ?string, balance: float, renewal_fee: float, expiration_date: ?string}>  $contracts
     */
    public function __construct(public array $contracts, public float $totalOwed) {}

    public function via(object $notifiable): array
    {
        return $notifiable->email
            ? ['mail', SentClientNotificationChannel::class]
            : [SentClientNotificationChannel::class];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $mail = (new MailMessage)
            ->subject($this->subject())
            ->greeting('Dear '.$notifiable->full_name.',')
            ->line('Our records show the following amounts due on your cemetery lease account:');

        foreach ($this->contracts as $c) {
            $mail->line($this->contractLine($c));
        }

        return OfficeSignature::apply($mail
            ->line('**Total Amount Due:** '.Money::format($this->totalOwed))
            ->line('Please settle the amount at the '.OfficeSignature::OFFICE_NAME.'. If you have already paid, please bring your official receipt so we can update our records, and kindly disregard this notice.')
            ->line('Thank you.'));
    }

    public function toClient(object $notifiable): array
    {
        return [
            'type' => self::TYPE,
            'subject' => $this->subject(),
            'body' => 'Amounts due on your cemetery lease account: '
                .implode(' ', array_map(fn (array $c): string => strip_tags(str_replace('**', '', $this->contractLine($c))), $this->contracts))
                .' Total Amount Due: '.Money::format($this->totalOwed).'.',
            'reference_type' => 'client',
            'reference_id' => $notifiable->getKey(),
        ];
    }

    private function subject(): string
    {
        return 'Cemetery Lease Payment Reminder — Himlayan Cemetery';
    }

    /** @param  array{contract_number: ?string, deceased_name: ?string, plot_number: ?string, balance: float, renewal_fee: float, expiration_date: ?string}  $c */
    private function contractLine(array $c): string
    {
        $who = array_filter([
            $c['deceased_name'] ? 'for the late '.$c['deceased_name'] : null,
            $c['plot_number'] ? 'Lot '.$c['plot_number'] : null,
        ]);
        $parts = [];
        if ($c['balance'] > 0) {
            $parts[] = 'unpaid balance '.Money::format($c['balance']);
        }
        if ($c['renewal_fee'] > 0) {
            $expires = $c['expiration_date'] ? date('F j, Y', strtotime($c['expiration_date'])) : null;
            $when = $expires === null ? '' : (strtotime($c['expiration_date']) < strtotime('today')
                ? ' (lease expired '.$expires.')'
                : ' (lease expires '.$expires.')');
            $parts[] = '10-year lease renewal fee '.Money::format($c['renewal_fee']).$when;
        }

        return '**Contract No. '.($c['contract_number'] ?? 'N/A').'**'
            .($who === [] ? '' : ' — '.implode(', ', $who))
            .': '.implode('; ', $parts).'.';
    }
}
