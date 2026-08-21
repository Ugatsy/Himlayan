<?php

namespace Database\Seeders;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Payment;
use App\Models\Plot;
use Illuminate\Database\Seeder;
use Illuminate\Support\Str;

/**
 * Idempotent mock data for the Contracts and Payments pages.
 *
 * Run explicitly (not part of DatabaseSeeder::run) because the live DB is
 * already populated with real imported clients/plots that use UUID ids:
 *
 *   php artisan db:seed --class=ContractPaymentMockSeeder
 */
class ContractPaymentMockSeeder extends Seeder
{
    public function run(): void
    {
        $clients = Client::query()
            ->whereIn('id', ['cli-1', 'cli-2', 'cli-3'])
            ->pluck('id', 'id');

        $plots = Plot::query()
            ->where('status', 'available')
            ->orderBy('plot_number')
            ->limit(3)
            ->get();

        if ($clients->isEmpty() || $plots->isEmpty()) {
            $this->command?->error('Missing seeded clients (cli-1/2/3) or available plots. Run DatabaseSeeder first.');

            return;
        }

        $clientIds = $clients->values()->all();
        $plotIds = $plots->pluck('id')->all();

        $contracts = [
            [
                'id' => 'ctr-mock-1',
                'contract_number' => 'HMC-2026-1201',
                'client_id' => $clientIds[0],
                'plot_id' => $plotIds[0],
                'inquiry_id' => 'inq-1',
                'contract_date' => '2026-07-21',
                'contract_type' => 'new',
                'commencement_date' => '2026-07-21',
                'expiration_date' => '2056-07-21',
                'total_amount' => 20000,
                'payment_type' => 'installment',
                'ordinance_period' => '2013_present',
                'lot_type' => 'individual',
                'lot_area' => 6.25,
                'dimension' => '2.5m x 2.5m',
                'status' => 'paid',
                'prepared_by' => 'usr-1',
                'af_51_number' => 'AF51-2026-0458',
                'af_51_date' => '2026-07-22',
                'death_certificate_number' => 'DC-2026-0312',
                'amount_paid' => 20000,
                'balance_remaining' => 0,
            ],
            [
                'id' => 'ctr-mock-2',
                'contract_number' => 'HMC-2026-1202',
                'client_id' => $clientIds[1],
                'plot_id' => $plotIds[1],
                'inquiry_id' => 'inq-2',
                'contract_date' => '2026-07-23',
                'contract_type' => 'new',
                'commencement_date' => '2026-07-23',
                'expiration_date' => '2076-07-23',
                'total_amount' => 35000,
                'payment_type' => 'installment',
                'ordinance_period' => '2013_present',
                'lot_type' => 'family',
                'lot_area' => 12.5,
                'dimension' => '5.0m x 2.5m',
                'status' => 'rental_computed',
                'prepared_by' => 'usr-1',
                'amount_paid' => 0,
                'balance_remaining' => 35000,
            ],
            [
                'id' => 'ctr-mock-3',
                'contract_number' => 'HMC-2026-1203',
                'client_id' => $clientIds[2],
                'plot_id' => $plotIds[2],
                'contract_date' => '2026-07-25',
                'contract_type' => 'new',
                'commencement_date' => '2026-07-25',
                'expiration_date' => '2056-07-25',
                'total_amount' => 15000,
                'payment_type' => 'cash',
                'ordinance_period' => '2013_present',
                'lot_type' => 'individual',
                'lot_area' => 6.25,
                'dimension' => '2.5m x 2.5m',
                'status' => 'released',
                'prepared_by' => 'usr-1',
                'af_51_number' => 'AF51-2026-0471',
                'af_51_date' => '2026-07-25',
                'approved_by_superadmin_at' => '2026-07-26T09:00:00Z',
                'approved_by_treasurer_at' => '2026-07-26T10:00:00Z',
                'approved_by_mayor_at' => '2026-07-27T08:00:00Z',
                'death_certificate_number' => 'DC-2026-0329',
                'amount_paid' => 15000,
                'balance_remaining' => 0,
            ],
        ];

        foreach ($contracts as $data) {
            Contract::updateOrCreate(['id' => $data['id']], $data);
        }

        $payments = [
            ['pay-mock-1', 'ctr-mock-1', 5000, '2026-07-22', 'cash', 'OR-2026-01521', 'AF51-2026-0458', 'Downpayment for Family Lot B-05'],
            ['pay-mock-2', 'ctr-mock-1', 15000, '2026-08-05', 'cash', 'OR-2026-01588', 'AF51-2026-0458', 'Full settlement of balance'],
            ['pay-mock-3', 'ctr-mock-3', 15000, '2026-07-25', 'cash', 'OR-2026-01540', 'AF51-2026-0471', 'Full payment for plot'],
        ];

        foreach ($payments as [$id, $contractId, $amount, $date, $method, $receipt, $af51, $notes]) {
            Payment::updateOrCreate(
                ['id' => $id],
                [
                    'contract_id' => $contractId,
                    'amount' => $amount,
                    'payment_date' => $date,
                    'payment_method' => $method,
                    'receipt_number' => $receipt,
                    'af_51_number' => $af51,
                    'collected_by' => 'usr-1',
                    'notes' => $notes,
                ]
            );
        }

        $this->command?->info('Seeded 3 mock contracts and 3 mock payments.');
    }
}