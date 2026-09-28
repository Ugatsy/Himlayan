<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\SentClientNotification;
use App\Models\User;
use Database\Seeders\UserSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class ContractRenewalEmailPayloadTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(UserSeeder::class);
    }

    private function rccUser(): User
    {
        return User::create([
            'id' => 'test-rcc-renewal-email',
            'name' => 'Test RCC Clerk',
            'email' => 'test-rcc-renewal-email@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'rcc',
            'is_active' => true,
        ]);
    }

    private function createContract(string $suffix, ?string $clientEmail): Contract
    {
        $client = Client::create([
            'id' => 'cli-renewal-email-'.$suffix,
            'full_name' => 'Renewal Client '.$suffix,
            'contact_number' => '0917000000'.$suffix,
            'email' => $clientEmail,
        ]);

        $plot = Plot::create([
            'id' => 'plot-renewal-email-'.$suffix,
            'plot_number' => 'REM-'.$suffix,
            'section' => 'A',
            'lat' => 16.5,
            'lng' => 121.17,
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'capacity' => 5,
            'status' => 'available',
        ]);

        return Contract::create([
            'id' => 'ctr-renewal-email-'.$suffix,
            'contract_number' => 'HMC-RNL-'.$suffix,
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->subYears(10),
            'contract_type' => 'new',
            'commencement_date' => now()->subYears(10),
            'expiration_date' => now()->addMonths(2),
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => 'released',
            'amount_paid' => 15000,
            'balance_remaining' => 0,
        ]);
    }

    private function recordRenewalNotice(Contract $contract, string $type, int $daysAgo): void
    {
        SentClientNotification::query()->insert([
            'id' => (string) Str::ulid(),
            'client_id' => $contract->client_id,
            'type' => $type,
            'channel' => 'database',
            'subject' => 'Cemetery Lease Renewal Reminder — Plot #'.$contract->plot_id,
            'body' => 'Demo reminder body.',
            'reference_type' => 'plot',
            'reference_id' => $contract->plot_id,
            'status' => 'sent',
            'response' => null,
            'created_at' => now()->subDays($daysAgo),
            'updated_at' => now()->subDays($daysAgo),
        ]);
    }

    private function payloadFor(Contract $contract): ?array
    {
        $response = $this->actingAs($this->rccUser())
            ->getJson('/api/contracts')
            ->assertOk();

        foreach ($response->json('data') as $row) {
            if ($row['id'] === $contract->id) {
                return $row['renewal_email'] ?? null;
            }
        }

        $this->fail('Contract '.$contract->id.' missing from /api/contracts payload.');
    }

    public function test_index_returns_latest_renewal_reminder_for_the_plots_contract(): void
    {
        $contract = $this->createContract('1', 'client@example.com');

        // An older 30-day row and a newer overdue row — the payload must
        // surface the most recent one.
        $this->recordRenewalNotice($contract, 'renewal', 12);
        $this->recordRenewalNotice($contract, 'renewal_overdue', 2);

        $payload = $this->payloadFor($contract);

        $this->assertNotNull($payload);
        $this->assertSame('renewal_overdue', $payload['type']);
        $this->assertSame('sent', $payload['status']);
        $this->assertTrue($payload['email_on_file']);
        $this->assertNotNull($payload['sent_at']);
    }

    public function test_index_returns_null_when_no_renewal_reminder_was_ever_sent(): void
    {
        $contract = $this->createContract('2', 'client@example.com');

        $this->assertNull($this->payloadFor($contract));
    }

    public function test_index_flags_recorded_reminders_for_clients_without_an_email_on_file(): void
    {
        $contract = $this->createContract('3', null);
        $this->recordRenewalNotice($contract, 'renewal_overdue', 1);

        $payload = $this->payloadFor($contract);

        $this->assertNotNull($payload);
        $this->assertFalse($payload['email_on_file']);
    }
}
