<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\EmailLog;
use App\Models\Plot;
use App\Models\SentClientNotification;
use App\Models\User;
use App\Services\RentalComputationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Renewals module payload + manual reminder endpoint (redesign spec §6/§10):
 * index gate/fee/eligibility fields, renewal-preview composition, and the
 * manual send's stage / cooldown / no-email contract.
 */
class ContractRenewalWorkflowTest extends TestCase
{
    use RefreshDatabase;

    private function cemeteryAdminUser(): User
    {
        return User::create([
            'id' => 'test-cemetery-admin-renewal-workflow',
            'name' => 'Test Cemetery Admin Clerk',
            'email' => 'test-cemetery-admin-renewal-workflow@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
            'is_active' => true,
        ]);
    }

    private function createContract(string $suffix, array $overrides = []): Contract
    {
        $client = Client::create([
            'id' => 'cli-renewal-wf-'.$suffix,
            'full_name' => 'Renewal Workflow Client '.$suffix,
            'contact_number' => '0917000100'.$suffix,
            'email' => array_key_exists('email', $overrides) ? $overrides['email'] : 'client-'.$suffix.'@example.com',
        ]);
        unset($overrides['email']);

        $plot = Plot::create([
            'id' => 'plot-renewal-wf-'.$suffix,
            'plot_number' => 'RWF-'.$suffix,
            'section' => 'A',
            'lat' => 16.5,
            'lng' => 121.17,
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'capacity' => 5,
            'status' => 'available',
            'lease_expires_at' => array_key_exists('lease_expires_at', $overrides)
                ? $overrides['lease_expires_at']
                : now()->subDays(5),
        ]);
        unset($overrides['lease_expires_at']);

        return Contract::create(array_merge([
            'id' => 'ctr-renewal-wf-'.$suffix,
            'contract_number' => 'HMC-RWF-'.$suffix,
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->subYears(12),
            'contract_type' => 'new',
            'commencement_date' => now()->subYears(12),
            'expiration_date' => now()->subMonths(2),
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => 'released',
            'amount_paid' => 15000,
            'balance_remaining' => 0,
        ], $overrides));
    }

    private function recordRenewalNotice(Contract $contract, string $type, int $daysAgo): void
    {
        SentClientNotification::query()->insert([
            'id' => (string) Str::ulid(),
            'client_id' => $contract->client_id,
            'type' => $type,
            'channel' => 'database',
            'subject' => 'Cemetery Lease Renewal Reminder — Plot #'.$contract->plot_id,
            'body' => 'Previous reminder body.',
            'reference_type' => 'plot',
            'reference_id' => $contract->plot_id,
            'status' => 'sent',
            'response' => null,
            'created_at' => now()->subDays($daysAgo),
            'updated_at' => now()->subDays($daysAgo),
        ]);
    }

    private function indexRowFor(Contract $contract): array
    {
        $response = $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/contracts?per_page=100')
            ->assertOk();

        foreach ($response->json('data') as $row) {
            if (($row['data']['id'] ?? null) === $contract->id) {
                return $row['data'];
            }
        }

        $this->fail('Contract '.$contract->id.' missing from /api/contracts payload.');
    }

    public function test_index_returns_renewal_gate_fee_and_eligibility(): void
    {
        $contract = $this->createContract('1');
        $row = $this->indexRowFor($contract);

        $this->assertSame(
            $contract->renewalAvailableAt()->toDateString(),
            $row['renewal_available_at'],
        );
        $this->assertTrue($row['can_renew']);
        $this->assertEquals(
            (new RentalComputationService())->computeForwardRenewal('individual')['fee'],
            $row['renewal_fee'],
        );
    }

    /** A Renew Only (advance payment) is allowed anytime; the date only marks when renewal is due. */
    public function test_index_keeps_young_contracts_renewable_and_reports_the_due_date(): void
    {
        $contract = $this->createContract('2', ['contract_date' => now()]);
        $row = $this->indexRowFor($contract);

        $this->assertSame(
            $contract->renewalAvailableAt()->toDateString(),
            $row['renewal_available_at'],
        );
        $this->assertGreaterThan(now()->toDateString(), $row['renewal_available_at']);
        $this->assertTrue($row['can_renew']);
    }

    public function test_renewal_preview_composes_fee_term_and_reminders_newest_first(): void
    {
        $contract = $this->createContract('3', ['expiration_date' => now()->addDays(60)]);
        $this->recordRenewalNotice($contract, 'renewal', 10);
        $this->recordRenewalNotice($contract, 'renewal_overdue', 1);

        $response = $this->actingAs($this->cemeteryAdminUser())
            ->getJson('/api/contracts/'.$contract->id.'/renewal-preview')
            ->assertOk();

        $data = $response->json('data');

        $this->assertTrue($data['can_renew']);
        $this->assertSame($contract->renewalAvailableAt()->toDateString(), $data['renewal_available_at']);
        $this->assertEquals(2000, $data['fee']['amount']);
        $this->assertStringContainsString('10 yrs', $data['fee']['breakdown']);
        $this->assertArrayHasKey('ordinance', $data['fee']);
        $this->assertGreaterThan(0, $data['term']['days']);
        $this->assertSame($contract->expiration_date->toDateString(), $data['term']['end']);
        $this->assertTrue($data['email_on_file']);
        $this->assertCount(2, $data['reminders']);
        $this->assertSame('renewal_overdue', $data['reminders'][0]['type']);
        $this->assertSame('renewal', $data['reminders'][1]['type']);
        $this->assertTrue($data['reminders'][0]['email_on_file']);
    }

    public function test_manual_reminder_sends_overdue_email_and_records_it(): void
    {
        $contract = $this->createContract('4');

        $response = $this->actingAs($this->cemeteryAdminUser())
            ->postJson('/api/contracts/'.$contract->id.'/renewal-reminder')
            ->assertOk();

        $this->assertSame('renewal_overdue', $response->json('data.type'));
        $this->assertSame('sent', $response->json('data.status'));

        $this->assertDatabaseHas('email_logs', [
            'email_type' => EmailLog::TYPE_LEASE_RENEWAL,
            'recipient' => 'client-4@example.com',
            'status' => EmailLog::STATUS_SENT,
        ]);
        $this->assertDatabaseHas('sent_client_notifications', [
            'client_id' => $contract->client_id,
            'type' => 'renewal_overdue',
            'reference_type' => 'plot',
            'reference_id' => $contract->plot_id,
            'status' => 'sent',
        ]);
    }

    public function test_manual_reminder_uses_due_soon_template_for_a_future_lease(): void
    {
        $contract = $this->createContract('5', ['lease_expires_at' => now()->addDays(10)]);

        $response = $this->actingAs($this->cemeteryAdminUser())
            ->postJson('/api/contracts/'.$contract->id.'/renewal-reminder')
            ->assertOk();

        $this->assertSame('renewal', $response->json('data.type'));
        $this->assertDatabaseHas('sent_client_notifications', [
            'type' => 'renewal',
            'reference_id' => $contract->plot_id,
            'status' => 'sent',
        ]);
    }

    public function test_manual_reminder_respects_the_cooldown_window(): void
    {
        $contract = $this->createContract('6');
        $this->recordRenewalNotice($contract, 'renewal_overdue', 0);

        $response = $this->actingAs($this->cemeteryAdminUser())
            ->postJson('/api/contracts/'.$contract->id.'/renewal-reminder')
            ->assertStatus(422);

        $this->assertSame('REMINDER_COOLDOWN', $response->json('code'));
        $this->assertNotNull($response->json('last_sent_at'));
        $this->assertDatabaseCount('email_logs', 0);
        $this->assertDatabaseCount('sent_client_notifications', 1);
    }

    public function test_manual_reminder_never_pretends_it_sent_without_an_email(): void
    {
        $contract = $this->createContract('7', ['email' => null]);

        $response = $this->actingAs($this->cemeteryAdminUser())
            ->postJson('/api/contracts/'.$contract->id.'/renewal-reminder')
            ->assertStatus(422);

        $this->assertSame('NO_EMAIL', $response->json('code'));
        $this->assertNotNull($response->json('error'));
        $this->assertDatabaseCount('sent_client_notifications', 0);
        $this->assertDatabaseCount('email_logs', 0);
    }

    public function test_manual_reminder_requires_a_lease_expiration_date(): void
    {
        $contract = $this->createContract('8', ['lease_expires_at' => null]);

        $response = $this->actingAs($this->cemeteryAdminUser())
            ->postJson('/api/contracts/'.$contract->id.'/renewal-reminder')
            ->assertStatus(422);

        $this->assertSame('NO_LEASE_DATE', $response->json('code'));
        $this->assertDatabaseCount('email_logs', 0);
    }
}
