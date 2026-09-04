<?php

namespace App\Console\Commands;

use App\Models\Plot;
use App\Models\SentClientNotification;
use App\Models\User;
use App\Models\UserNotification;
use App\Services\RentalComputationService;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

class SendLeaseRenewalReminders extends Command
{
    protected $signature = 'reminders:renewal {--days=60 : How many days ahead to flag plots}';

    protected $description = 'Notify staff (and linked clients) when a plot lease is due for its 10-year rental renewal';

    public function handle(): void
    {
        $daysAhead = (int) $this->option('days');
        $windowEnd = now()->addDays($daysAhead);

        $plots = Plot::query()
            ->whereNotNull('lease_expires_at')
            ->where('lease_expires_at', '<=', $windowEnd)
            ->with(['contracts.client'])
            ->get();

        $sent = 0;

        foreach ($plots as $plot) {
            $expiresAt = $plot->lease_expires_at;
            $overdue = $expiresAt->isPast();
            $daysLeft = (int) now()->startOfDay()->diffInDays($expiresAt->startOfDay(), false);

            $lotType = $plot->lot_type === 'family' ? 'family' : 'individual';
            $area = $plot->lot_type === 'family' ? $plot->capacity : null;
            $fee = (new RentalComputationService())->computeDecadeRenewal($lotType, $area);

            $deceasedName = $plot->occupyingContracts()
                ->with('deceasedRecord')
                ->get()
                ->map(fn ($c) => $c->deceasedRecord?->full_name ?? $c->deceased_name_new ?? $c->deceased_name_old)
                ->filter()
                ->first()
                ?? 'the occupant';

            $staffUsers = User::where('is_active', true)
                ->whereIn('role', ['rcc', 'super_admin'])
                ->get();

            foreach ($staffUsers as $user) {
                UserNotification::create([
                    'id' => 'ntf-'.(string) Str::uuid(),
                    'user_id' => $user->id,
                    'title' => $overdue ? 'Lease Renewal Overdue' : 'Lease Renewal Due Soon',
                    'body' => $deceasedName.' — plot #'.$plot->plot_number
                        .' lease expires '.$expiresAt->format('M d, Y')
                        .($overdue ? ' (overdue)' : ' in '.$daysLeft.' days')
                        .'. Renewal fee: ₱'.number_format($fee, 2).' (10-year ordinance term).',
                    'type' => 'system',
                    'link' => '/admin/plots',
                ]);
            }

            $client = $plot->contracts->first()?->client;

            if ($client && ($client->contact_number || $client->email)) {
                SentClientNotification::create([
                    'id' => 'scn-'.(string) Str::uuid(),
                    'client_id' => $client->id,
                    'type' => 'renewal',
                    'channel' => 'manual',
                    'subject' => $overdue ? 'Cemetery Lease Renewal Overdue' : 'Cemetery Lease Renewal Notice',
                    'body' => 'Dear '.$client->full_name.', the 10-year rental lease for plot #'
                        .$plot->plot_number.' expires on '.$expiresAt->format('F j, Y')
                        .'. Please settle the renewal fee of ₱'.number_format($fee, 2)
                        .' at the Himlayan office within 60 days.',
                    'reference_type' => 'plot',
                    'reference_id' => $plot->id,
                    'status' => 'queued',
                    'response' => null,
                ]);
            }

            $sent++;
        }

        $this->info("Lease renewal reminders generated for {$sent} plot(s).");
    }
}
