<?php

namespace App\Notifications;

use App\Models\Contract;
use App\Notifications\Channels\SentClientNotificationChannel;
use App\Support\OfficeSignature;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

class ContractApproved extends Notification implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    /** @var array<int, int> */
    public array $backoff = [30, 120];

    public function __construct(public Contract $contract, public string $stage) {}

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
        $stageLabel = $this->stage === 'treasurer' ? 'Treasurer' : 'Mayor';

        return OfficeSignature::apply((new MailMessage)
            ->subject('Cemetery Lease Contract — '.$stageLabel.'\'s Signature Recorded')
            ->greeting('Dear '.$notifiable->full_name.',')
            ->line('The '.$stageLabel.'\'s signature on your Cemetery Lease Contract No. '.($this->contract->contract_number ?? 'N/A').' has been verified and recorded.')
            ->line('**Lot:** '.($this->contract->plot?->plot_number ?? 'N/A'))
            ->line('**Contract Date:** '.($this->contract->contract_date?->format('F j, Y') ?? 'N/A'))
            ->line('We will notify you once the contract is released.'));
    }

    public function toClient(object $notifiable): array
    {
        $stageLabel = $this->stage === 'treasurer' ? 'Treasurer' : 'Mayor';

        return [
            'type' => 'contract_approved',
            'subject' => $stageLabel.' Signature Verified',
            'body' => 'Your contract No. '.($this->contract->contract_number ?? 'N/A').' for lot '
                .($this->contract->plot?->plot_number ?? 'N/A')
                .' - the '.$stageLabel.' physical signature has been verified.',
            'reference_type' => 'contract',
            'reference_id' => $this->contract->id,
        ];
    }
}
