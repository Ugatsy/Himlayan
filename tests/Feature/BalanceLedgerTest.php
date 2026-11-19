<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Payment;
use App\Models\Plot;
use App\Models\SentClientNotification;
use App\Models\User;
use App\Notifications\BalanceReminder;
use App\Services\RenewalReminderService;
use App\Support\OfficeSignature;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Contracts → Balances tab: unpaid balance (fees included) + renewal fee
 * only, historical imports surfaced through the renewal fee, RBAC, and the
 * reminder email's skip rules.
 */
class BalanceLedgerTest extends TestCase
{
    use RefreshDatabase;

    private function user(string $role): User
    {
        return User::firstOrCreate(['email' => 'test-bal-'.$role.'@himlayan.gov.ph'], [
            'name' => 'Test '.$role,
            'password' => 'Admin@123',
            'role' => $role,
            'is_active' => true,
        ]);
    }

    /** @param  array<string, mixed>  $overrides */
    private function contract(string $suffix, array $overrides = [], ?string $email = 'informant@example.com'): Contract
    {
        $client = Client::create([
            'id' => 'cli-bal-'.$suffix,
            'full_name' => 'Informant '.$suffix,
            'contact_number' => '09170000000',
            'email' => $email,
        ]);
        $plot = Plot::create([
            'id' => 'plot-bal-'.$suffix,
            'plot_number' => 'BAL-'.$suffix,
            'section' => 'A',
            'lat' => 16.5,
            'lng' => 121.17,
            'lot_type' => 'single',
            'lot_kind' => 'individual',
            'capacity' => 1,
            'status' => 'available',
        ]);

        return Contract::create(array_merge([
            'id' => 'ctr-bal-'.$suffix,
            'contract_number' => 'HMC-BAL-'.$suffix,
            'client_id' => $client->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->subYears(2),
            'contract_type' => 'new',
            'commencement_date' => now()->subYears(2),
            'expiration_date' => now()->addYears(8),
            'deceased_name_new' => 'Deceased '.$suffix,
            'total_amount' => 2000,
            'payment_type' => 'cash',
            'status' => 'released',
            'amount_paid' => 2000,
            'balance_remaining' => 0,
        ], $overrides));
    }

    /** @return array<int, array<string, mixed>> */
    private function rows(string $query = ''): array
    {
        return $this->actingAs($this->user('cemetery_admin'))
            ->getJson('/api/balances'.$query)
            ->assertOk()
            ->json('data');
    }

    public function test_unpaid_balance_includes_additional_fees_and_ignores_paid_up_contracts(): void
    {
        $owing = $this->contract('owe', ['additional_fees_total' => 500, 'amount_paid' => 0, 'balance_remaining' => 2500]);
        Payment::create([
            'id' => 'pay-bal-1',
            'contract_id' => $owing->id,
            'amount' => 1000,
            'payment_date' => now()->toDateString(),
            'payment_method' => 'cash',
            'receipt_number' => 'OR-1',
        ]);
        $this->contract('paid');

        $rows = $this->rows();

        $this->assertCount(1, $rows);
        $this->assertSame('cli-bal-owe', $rows[0]['client']['id']);
        $this->assertEquals(1500, $rows[0]['balance_total']);
        $this->assertEquals(0, $rows[0]['renewal_total']);
        $this->assertEquals(1500, $rows[0]['total_owed']);
    }

    public function test_expired_historical_lease_owes_the_ordinance_renewal_fee_only(): void
    {
        // Importer default: blank amount_paid = total, so the stored balance is 0.
        $contract = $this->contract('hist', [
            'import_batch_id' => 'imp-bal-1',
            'total_amount' => 0,
            'amount_paid' => 0,
            'balance_remaining' => 0,
            'contract_date' => now()->subYears(25),
            'commencement_date' => now()->subYears(25),
            'expiration_date' => now()->subYears(15),
        ]);
        $expectedFee = app(RenewalReminderService::class)->renewalFeeFor($contract->plot);

        $rows = $this->rows();

        $this->assertCount(1, $rows);
        $this->assertGreaterThan(0, $expectedFee);
        $this->assertEquals($expectedFee, $rows[0]['renewal_total']);
        $this->assertEquals($expectedFee, $rows[0]['total_owed']);
        $this->assertTrue($rows[0]['needs_cleanup']);
        $this->assertCount(1, $this->rows('?filter=cleanup'));
        $this->assertCount(0, $this->rows('?filter=balance'));
    }

    public function test_engineers_cannot_see_or_send_balances(): void
    {
        $engineer = $this->user('engineer');

        $this->actingAs($engineer)->getJson('/api/balances')->assertForbidden();
        $this->actingAs($engineer)->postJson('/api/balances/remind', ['client_ids' => ['x']])->assertForbidden();
    }

    public function test_remind_sends_to_owing_informants_and_reports_every_skip(): void
    {
        Notification::fake();
        $this->contract('send', ['amount_paid' => 500, 'balance_remaining' => 1500]);
        $this->contract('noemail', ['amount_paid' => 0, 'balance_remaining' => 2000], null);
        $this->contract('cool', ['amount_paid' => 0, 'balance_remaining' => 2000]);
        $this->contract('paid');
        SentClientNotification::query()->insert([
            'id' => (string) Str::ulid(),
            'client_id' => 'cli-bal-cool',
            'type' => BalanceReminder::TYPE,
            'channel' => 'database',
            'subject' => 'Reminder',
            'status' => 'sent',
            'created_at' => now()->subDays(3),
            'updated_at' => now()->subDays(3),
        ]);

        $response = $this->actingAs($this->user('cemetery_admin'))->postJson('/api/balances/remind', [
            'client_ids' => ['cli-bal-send', 'cli-bal-noemail', 'cli-bal-cool', 'cli-bal-paid'],
        ])->assertOk();

        $this->assertSame(['cli-bal-send'], array_column($response->json('sent'), 'client_id'));
        $this->assertEqualsCanonicalizing(
            ['cli-bal-noemail', 'cli-bal-cool', 'cli-bal-paid'],
            array_column($response->json('skipped'), 'client_id'),
        );
        Notification::assertSentTo(
            Client::find('cli-bal-send'),
            BalanceReminder::class,
            fn (BalanceReminder $n): bool => $n->totalOwed === 1500.0,
        );
        Notification::assertCount(1);
        $this->assertDatabaseHas('activity_logs', ['action' => 'BALANCE_REMINDER_SENT']);
    }

    public function test_reminder_email_names_the_office_once_and_lists_the_amounts(): void
    {
        $client = Client::create(['id' => 'cli-bal-mail', 'full_name' => 'Dela Cruz, Juan', 'email' => 'j@example.com']);
        $mail = (new BalanceReminder([[
            'contract_number' => 'HMC-2026-0001',
            'deceased_name' => 'Maria Dela Cruz',
            'plot_number' => 'A-113',
            'balance' => 500.0,
            'renewal_fee' => 2000.0,
            'expiration_date' => now()->subYear()->toDateString(),
        ]], 2500.0))->toMail($client);

        $body = implode("\n", [...$mail->introLines, ...$mail->outroLines]);

        $this->assertStringContainsString('Contract No. HMC-2026-0001', $body);
        $this->assertStringContainsString('for the late Maria Dela Cruz, Lot A-113', $body);
        $this->assertStringContainsString('lease expired', $body);
        $this->assertStringContainsString('2,500.00', $body);
        $this->assertStringStartsWith('Respectfully,  '."\n".OfficeSignature::OFFICE_NAME, (string) $mail->salutation);
    }
}
