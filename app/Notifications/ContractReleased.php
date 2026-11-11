<?php

namespace App\Notifications;

use App\Models\Contract;
use App\Notifications\Channels\SentClientNotificationChannel;
use App\Support\OfficeSignature;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

class ContractReleased extends Notification implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    /** @var array<int, int> */
    public array $backoff = [30, 120];

    public function __construct(public Contract $contract) {}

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
        // The old "Complete Satisfaction Form" button pointed at the staff console;
        // there is no client-facing CSF page, so the line and button are gone.
        return OfficeSignature::apply((new MailMessage)
            ->subject('Cemetery Lease Contract Released — Himlayan Cemetery')
            ->greeting('Dear '.$notifiable->full_name.',')
            ->line('Your Cemetery Lease Contract No. '.($this->contract->contract_number ?? 'N/A').' has been released and is now in effect.')
            ->line('**Lot:** '.($this->contract->plot?->plot_number ?? 'N/A'))
            ->line('**Contract Date:** '.($this->contract->contract_date?->format('F j, Y') ?? 'N/A'))
            ->line('For questions about your contract, please contact the '.OfficeSignature::OFFICE_NAME.'.'));
    }

    public function toClient(object $notifiable): array
    {
        return [
            'type' => 'contract_released',
            'subject' => 'Contract Released',
            'body' => 'Your contract No. '.($this->contract->contract_number ?? 'N/A').' for lot '
                .($this->contract->plot?->plot_number ?? 'N/A')
                .' has been released and is now in effect.',
            'reference_type' => 'contract',
            'reference_id' => $this->contract->id,
        ];
    }
}
