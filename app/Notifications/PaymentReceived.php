<?php

namespace App\Notifications;

use App\Models\Payment;
use App\Notifications\Channels\SentClientNotificationChannel;
use App\Support\Money;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

class PaymentReceived extends Notification implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    /** @var array<int, int> */
    public array $backoff = [30, 120];

    public function __construct(public Payment $payment) {}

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
        return (new MailMessage)
            ->subject('Payment Received - HIMLAYAN')
            ->greeting('Dear '.$notifiable->full_name.',')
            ->line('We have received your payment:')
            ->line('**Amount:** '.Money::format($this->payment->amount))
            ->line('**Receipt #:** '.($this->payment->receipt_number ?? 'N/A'))
            ->line('**Date:** '.$this->payment->payment_date->format('M d, Y'))
            ->line('**Contract #:** '.$this->payment->contract_id)
            ->action('View Contract', url('/rcc/contracts'))
            ->line('Thank you for your payment.');
    }

    public function toClient(object $notifiable): array
    {
        return [
            'type' => 'payment_received',
            'subject' => 'Payment Received: '.Money::format($this->payment->amount),
            'body' => 'Payment of '.Money::format($this->payment->amount)
                .' received - Receipt #: '.($this->payment->receipt_number ?? 'N/A'),
            'reference_type' => 'payment',
            'reference_id' => $this->payment->id,
        ];
    }
}
