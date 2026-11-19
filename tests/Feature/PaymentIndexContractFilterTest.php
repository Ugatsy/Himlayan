<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Payment;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * GET /api/payments — `contract_id` must filter server-side. The contract
 * workspace and edit form both send the param; before the fix every caller
 * downloaded the whole payments table and filtered in the browser.
 */
class PaymentIndexContractFilterTest extends TestCase
{
    use RefreshDatabase;

    private ?User $cemeteryAdmin = null;

    private function cemeteryAdmin(): User
    {
        return $this->cemeteryAdmin ??= User::create([
            'id' => 'test-cemetery-admin-payment-index',
            'name' => 'Payment Index Cemetery Admin',
            'email' => 'payment-index-cemetery-admin@himlayan.gov.ph',
            'password' => 'Admin@123',
            'role' => 'cemetery_admin',
            'is_active' => true,
        ]);
    }

    private function makeContract(string $suffix): Contract
    {
        $client = Client::create([
            'id' => 'cli-pay-'.$suffix,
            'full_name' => 'Payment Client '.$suffix,
            'first_name' => 'Payment',
            'last_name' => 'Client '.$suffix,
            'contact_number' => '0917000500'.substr($suffix, -1),
            'email' => 'payment-'.$suffix.'@example.com',
        ]);

        return Contract::create([
            'id' => 'ctr-pay-'.$suffix,
            'contract_number' => 'HMC-PAY-'.$suffix,
            'client_id' => $client->id,
            'plot_id' => null,
            'contract_date' => now()->subYear(),
            'contract_type' => 'new',
            'commencement_date' => now()->subYear(),
            'expiration_date' => now()->addYears(9),
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'status' => 'paid',
            'amount_paid' => 15000,
            'balance_remaining' => 0,
        ]);
    }

    private function makePayment(string $suffix, Contract $contract): Payment
    {
        return Payment::create([
            'id' => 'pay-test-'.$suffix,
            'contract_id' => $contract->id,
            'amount' => 5000,
            'payment_date' => now()->subMonth(),
            'payment_method' => 'cash',
            'receipt_number' => 'OR-PAY-'.$suffix,
        ]);
    }

    public function test_index_returns_every_payment_without_the_param(): void
    {
        $one = $this->makeContract('one');
        $two = $this->makeContract('two');
        $this->makePayment('a', $one);
        $this->makePayment('b', $one);
        $this->makePayment('c', $two);

        $res = $this->actingAs($this->cemeteryAdmin())->getJson('/api/payments')->assertOk();

        $this->assertTrue($res->json('success'));
        $this->assertCount(3, $res->json('data'));
    }

    public function test_contract_id_param_filters_to_that_contract(): void
    {
        $one = $this->makeContract('one');
        $two = $this->makeContract('two');
        $this->makePayment('a', $one);
        $this->makePayment('b', $one);
        $this->makePayment('c', $two);

        $res = $this->actingAs($this->cemeteryAdmin())
            ->getJson('/api/payments?contract_id='.$one->id)
            ->assertOk();

        $this->assertCount(2, $res->json('data'));
        $this->assertSame(
            [$one->id, $one->id],
            array_column($res->json('data'), 'contract_id'),
        );

        $empty = $this->actingAs($this->cemeteryAdmin())
            ->getJson('/api/payments?contract_id=ctr-pay-missing')
            ->assertOk();
        $this->assertCount(0, $empty->json('data'));
    }
}
