<?php

namespace Database\Seeders;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\SentClientNotification;
use App\Services\RentalComputationService;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Ten demo leases for the Renewals tab, covering every reminder state the
 * RCC can see: the three real email stages (30-day, expiration-day,
 * overdue), reminders previously sent (inside the 14-day cooldown), a
 * client with no email on file, and leases that are not yet due any email.
 *
 * Dates are relative to "today" so the tab stays realistic whenever it is
 * re-run. Mail goes to Mailpit (MAIL_HOST=mailpit) — view the delivered
 * messages at http://localhost:8025. After seeding, run:
 *
 *   php artisan reminders:renewal
 *
 * to send the due stage emails through the real command (it skips the
 * plots whose previous reminder is still inside the cooldown).
 *
 * Not wired into DatabaseSeeder — run manually:
 *   php artisan db:seed --class=RenewalDemoSeeder
 */
class RenewalDemoSeeder extends Seeder
{
    /**
     * Per scenario, relative to today (T):
     *  [suffix, plot_number, expiry offset in days, lease term years,
     *   client email (null = none on file), reminder sent N days ago (null = not yet sent)]
     *
     *  1  T+30   expiring_soon · 30-day email sent today (real send)
     *  2  T      expired        · expiration-day email sent today (real send)
     *  3  T-7    expired        · overdue email sent today (real send)
     *  4  T-45   expired        · overdue email sent 3 days ago (cooldown blocks resend)
     *  5  T-120  expired        · overdue email sent 6 days ago
     *  6  T-10   expired        · no email on file → portal row + NO_EMAIL activity
     *  7  T+10   expiring_soon  · staff bell only, no client email stage yet
     *  8  T+45   expiring_soon  · not yet due any reminder
     *  9  T-300  expired        · overdue email sent 10 days ago
     * 10  T-5    expired        · 5-year contract → renewal locked until T+5y
     */
    private const SCENARIOS = [
        ['01', 'A-201', 30, 10, 'lena.manalo@example.com', null],
        ['02', 'A-202', 0, 10, 'ramon.bautista@example.com', null],
        ['03', 'A-203', -7, 10, 'teresa.gonzales@example.com', null],
        ['04', 'A-204', -45, 10, 'alfredo.cruz@example.com', 3],
        ['05', 'A-205', -120, 10, 'maribel.torres@example.com', 6],
        ['06', 'A-206', -10, 10, null, null],
        ['07', 'A-207', 10, 10, 'rosario.dizon@example.com', null],
        ['08', 'A-208', 45, 10, 'felipe.ramos@example.com', null],
        ['09', 'A-209', -300, 10, 'bernardo.lim@example.com', 10],
        ['10', 'A-210', -5, 5, 'cynthia.morales@example.com', 1],
    ];

    /** @var array<string, array{name: string, occupant: string, contact: string}> */
    private const PEOPLE = [
        '01' => ['name' => 'Lena Manalo', 'occupant' => 'Roberto Manalo', 'contact' => '+63 917 555 0101'],
        '02' => ['name' => 'Ramon Bautista', 'occupant' => 'Corazon Bautista', 'contact' => '+63 917 555 0102'],
        '03' => ['name' => 'Teresa Gonzales', 'occupant' => 'Alfredo Gonzales', 'contact' => '+63 917 555 0103'],
        '04' => ['name' => 'Alfredo Cruz', 'occupant' => 'Pilar Cruz', 'contact' => '+63 917 555 0104'],
        '05' => ['name' => 'Maribel Torres', 'occupant' => 'Danilo Torres', 'contact' => '+63 917 555 0105'],
        '06' => ['name' => 'Nestor Aquino', 'occupant' => 'Estrella Aquino', 'contact' => '+63 917 555 0106'],
        '07' => ['name' => 'Rosario Dizon', 'occupant' => 'Eulalia Dizon', 'contact' => '+63 917 555 0107'],
        '08' => ['name' => 'Felipe Ramos', 'occupant' => 'Genoveva Ramos', 'contact' => '+63 917 555 0108'],
        '09' => ['name' => 'Bernardo Lim', 'occupant' => 'Santiago Lim', 'contact' => '+63 917 555 0109'],
        '10' => ['name' => 'Cynthia Morales', 'occupant' => 'Horacio Morales', 'contact' => '+63 917 555 0110'],
    ];

    public function run(): void
    {
        $this->cleanup();

        foreach (self::SCENARIOS as [$suffix, $plotNumber, $expiryOffset, $termYears, $email, $remindedDaysAgo]) {
            $person = self::PEOPLE[$suffix];
            $expiry = now()->startOfDay()->addDays($expiryOffset);
            $contractDate = $expiry->copy()->subYears($termYears);

            $client = Client::create([
                'id' => 'cli-rnl-'.$suffix,
                'full_name' => $person['name'],
                'contact_number' => $person['contact'],
                'email' => $email,
                'address' => 'Solano, Nueva Vizcaya',
            ]);

            Plot::create([
                'id' => 'plot-rnl-'.$suffix,
                'plot_number' => $plotNumber,
                'section' => 'A',
                'lat' => round(16.5179 - ((int) $suffix) * 0.00005, 7),
                'lng' => round(121.2093 + ((int) $suffix) * 0.00005, 7),
                'lot_type' => 'single',
                'lot_kind' => 'individual',
                'lot_view' => 'single',
                'capacity' => 5,
                'status' => 'available',
                'price' => 15000,
                'notes' => "Renewal demo lease — plot #{$plotNumber}",
            ]);

            $contract = Contract::create([
                'id' => 'ctr-rnl-'.$suffix,
                'contract_number' => 'HMC-2026-30'.$suffix,
                'client_id' => $client->id,
                'plot_id' => 'plot-rnl-'.$suffix,
                'contract_date' => $contractDate,
                'contract_type' => 'new',
                'commencement_date' => $contractDate,
                'expiration_date' => $expiry,
                'lot_type' => 'individual',
                'lot_count' => 1,
                'total_amount' => 15000,
                'payment_type' => 'cash',
                'status' => 'released',
                'prepared_by' => 'usr-1',
                'approved_by_superadmin_at' => $contractDate->copy()->addDay()->setTime(10, 0),
                'approved_by_treasurer_at' => $contractDate->copy()->addDay()->setTime(11, 0),
                'approved_by_mayor_at' => $contractDate->copy()->addDays(2)->setTime(8, 0),
                'amount_paid' => 15000,
                'balance_remaining' => 0,
                'date_paid' => $contractDate,
                'deceased_name_new' => $person['occupant'],
                'death_certificate_number' => 'DC-DEMO-'.str_pad((string) ((int) $suffix), 4, '0', STR_PAD_LEFT),
            ]);

            $contract->computeTermStatus();

            DB::table('plots')->where('id', 'plot-rnl-'.$suffix)->update([
                'lease_expires_at' => $expiry->toDateString(),
            ]);

            if ($remindedDaysAgo !== null) {
                $this->recordOverdueReminder($client, 'plot-rnl-'.$suffix, $plotNumber, $expiry, $person, $remindedDaysAgo);
            }
        }

        $this->command?->info('RenewalDemoSeeder:10 renewal demo leases created (plots A-201–A-210).');
        $this->command?->info('Run `php artisan reminders:renewal` to send the emails that are due today.');
    }

    /** Remove a previous run of this seeder so it stays re-runnable. */
    private function cleanup(): void
    {
        $plotIds = Plot::withTrashed()->where('id', 'like', 'plot-rnl-%')->pluck('id');

        SentClientNotification::query()
            ->where('reference_type', 'plot')
            ->whereIn('reference_id', $plotIds)
            ->delete();

        Contract::query()->where('id', 'like', 'ctr-rnl-%')->delete();
        Client::query()->where('id', 'like', 'cli-rnl-%')->delete();

        // Plot uses SoftDeletes: a plain delete() only sets deleted_at and
        // leaves the primary key occupied, so the re-create below would hit
        // a duplicate-key error. Purge hard (withTrashed + forceDelete) —
        // every FK into plots is nullOnDelete, so this cannot orphan rows.
        Plot::withTrashed()->where('id', 'like', 'plot-rnl-%')->forceDelete();
    }

    /**
     * Backdate an overdue reminder exactly the way LeaseRenewalReminder
     * would have written it (portal leg, same type/subject/body), so the
     * RCC sees a genuine "previously emailed" state and the command's
     * 14-day cooldown skips a resend for this plot.
     */
    private function recordOverdueReminder(
        Client $client,
        string $plotId,
        string $plotNumber,
        \Illuminate\Support\Carbon $expiry,
        array $person,
        int $sentDaysAgo,
    ): void {
        $daysOverdue = abs(now()->startOfDay()->diffInDays($expiry->startOfDay(), false));
        $fee = $this->renewalFee();

        $body = 'Dear '.$client->full_name.', the cemetery lease for Plot #'.$plotNumber
            .' expired on '.$expiry->format('F j, Y').' and has not yet been renewed. Days Overdue: '
            .$daysOverdue.' day'.($daysOverdue === 1 ? '' : 's').'.'
            .' Deceased/Occupant: '.$person['occupant'].'.'
            .($fee !== null ? ' Renewal Fee: ₱'.number_format($fee, 2).'.' : '')
            .' Please contact the Himlayan Cemetery Office regarding the renewal of the lease.';

        SentClientNotification::query()->insert([
            'id' => (string) Str::ulid(),
            'client_id' => $client->id,
            'type' => 'renewal_overdue',
            'channel' => 'database',
            'subject' => 'Cemetery Lease Renewal Overdue — Plot #'.$plotNumber,
            'body' => $body,
            'reference_type' => 'plot',
            'reference_id' => $plotId,
            'status' => 'sent',
            'response' => null,
            'created_at' => now()->subDays($sentDaysAgo),
            'updated_at' => now()->subDays($sentDaysAgo),
        ]);
    }

    private function renewalFee(): ?float
    {
        try {
            return (new RentalComputationService())->computeDecadeRenewal('individual');
        } catch (\Throwable $e) {
            report($e);

            return null;
        }
    }
}
