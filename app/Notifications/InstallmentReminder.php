<?php

namespace App\Notifications;

use App\Models\InstallmentSchedule;
use App\Notifications\Channels\SentClientNotificationChannel;
use App\Support\Money;
use App\Support\OfficeSignature;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

class InstallmentReminder extends Notification implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    /** @var array<int, int> */
    public array $backoff = [30, 120];

    public function __construct(public InstallmentSchedule $installment) {}

    public function via(object $notifiable): array
    {
        $channels = [SentClientNotificationChannel::class];
        if ($notifiable->email) {
            $channels[] = 'mail';
        }

        return $channels;
    }

    public function toMail(object $notifiable): MailMessage
    {
        $contract = $this->installment->contract;

        // No action button: /cemetery-admin/* is the staff console, which a client cannot open.
        return OfficeSignature::apply((new MailMessage)
            ->subject('Installment Payment Reminder — Himlayan Cemetery')
            ->greeting('Dear '.$notifiable->full_name.',')
            ->line('This is a reminder of your upcoming installment payment:')
            ->line('**Amount Due:** '.Money::format($this->installment->amount_due))
            ->line('**Due Date:** '.$this->installment->due_date->format('F j, Y'))
            ->line('**Contract No.:** '.($contract?->contract_number ?? 'N/A'))
            ->line('**Lot:** '.($contract?->plot?->plot_number ?? 'N/A'))
            ->line('Please settle your payment at the '.OfficeSignature::OFFICE_NAME.' on or before the due date. If you have already paid, please disregard this notice.'));
    }

    public function toClient(object $notifiable): array
    {
        return [
            'type' => 'installment_reminder',
            'subject' => 'Installment Due: '.Money::format($this->installment->amount_due),
            'body' => 'Installment payment of '.Money::format($this->installment->amount_due)
                .' due on '.$this->installment->due_date->format('M d, Y'),
            'reference_type' => 'installment',
            'reference_id' => $this->installment->id,
        ];
    }
}
