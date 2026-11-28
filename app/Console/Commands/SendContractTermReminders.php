<?php

namespace App\Console\Commands;

use App\Models\Contract;
use App\Models\SentClientNotification;
use App\Models\User;
use App\Models\UserNotification;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

class SendContractTermReminders extends Command
{
    protected $signature = 'reminders:contract-term';

    protected $description = 'Notify informants (contact + email) 5 months before contract expiration up to 1 year after';

    public function handle(): void
    {
        $fiveMonthsFromNow = now()->addMonths(5);
        $oneYearAfterExpiry = now()->subYear();

        // Contracts approaching expiry (within 5 months) or up to 1 year past expiry
        $contracts = Contract::query()
            ->whereNotNull('expiration_date')
            ->where('expiration_date', '<=', $fiveMonthsFromNow)
            ->where('expiration_date', '>=', $oneYearAfterExpiry)
            ->where('status', '!=', Contract::STATUS_CANCELLED)
            // Already superseded by a newer cycle — its own term is no
            // longer the one that matters.
            ->whereDoesntHave('successors', fn ($s) => $s->where('status', '!=', Contract::STATUS_CANCELLED))
            ->with(['client', 'plot', 'inquiry'])
            ->get();

        $sent = 0;

        foreach ($contracts as $contract) {
            $expiresAt = $contract->expiration_date;
            $overdue = $expiresAt->isPast();
            $daysLeft = (int) now()->startOfDay()->diffInDays($expiresAt->startOfDay(), false);
            $daysText = $overdue
                ? 'expired '.abs($daysLeft).' day(s) ago'
                : 'expires in '.$daysLeft.' day(s)';

            $lotNumber = $contract->plot?->plot_number ?? 'N/A';
            $contractNumber = $contract->contract_number ?? $contract->id;

            // Resolve informant contact (from linked inquiry or client)
            $inquiry = $contract->inquiry;
            $client = $contract->client;

            $inquirerJoined = collect([$inquiry?->inquirer_last_name, $inquiry?->inquirer_first_name])->filter()->implode(', ');
            $informantName = $inquiry?->full_name
                ?? ($inquirerJoined !== '' ? $inquirerJoined : null)
                ?? $client?->full_name
                ?? 'Informant';

            $contactNumber = $inquiry?->contact_number
                ?? $client?->contact_number;

            $email = $inquiry?->email
                ?? $client?->email;

            $subject = $overdue
                ? "Cemetery Contract Expiration Overdue — Lot #{$lotNumber}"
                : "Cemetery Contract Expiration Notice — Lot #{$lotNumber}";

            $body = "Dear {$informantName},\n\n"
                .("This is a reminder that the cemetery lease contract ({$contractNumber}) for Lot #{$lotNumber} {$daysText}.")
                .($overdue
                    ? "\n\nPlease visit the Himlayan Memorial Park office to arrange for contract renewal."
                    :"\n\nPlease coordinate with the Himlayan office before the expiration date to ensure continuity of your lease.")
                ."\n\nThank you,\nHimlayan Memorial Park — Solano, Nueva Vizcaya";

            // Staff notification
            $staffUsers = User::where('is_active', true)
                ->whereIn('role', ['cemetery_admin', 'super_admin'])
                ->get();

            foreach ($staffUsers as $user) {
                UserNotification::create([
                    'id' => 'ntf-'.(string) Str::uuid(),
                    'user_id' => $user->id,
                    'title' => $overdue ? 'Contract Expiration Overdue' : 'Contract Expiration Soon',
                    'body' => "{$informantName} — Lot #{$lotNumber} ({$contractNumber}) {$daysText}.",
                    'type' => 'system',
                    'link' => '/admin/contracts',
                ]);
            }

            // Client/informant notification record
            if ($client && ($contactNumber || $email)) {
                SentClientNotification::create([
                    'id' => 'scn-'.(string) Str::uuid(),
                    'client_id' => $client->id,
                    'type' => 'contract_term',
                    'channel' => 'manual',
                    'subject' => $subject,
                    'body' => $body,
                    'reference_type' => 'contract',
                    'reference_id' => $contract->id,
                    'status' => 'queued',
                    'response' => null,
                ]);
            }

            // Recompute term_status
            $contract->computeTermStatus();

            $sent++;
        }

        $this->info("Contract term reminders generated for {$sent} contract(s).");
    }
}
