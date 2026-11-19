<?php

namespace Tests\Support;

use App\Models\Contract;
use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;

/**
 * Drives the renewal API the way the modal does: quote first, then confirm
 * the quoted Total Due with an idempotency key.
 */
trait RenewsContracts
{
    /** @return array<string, mixed> the server quote */
    protected function renewalQuote(User $user, Contract $contract, array $input = []): array
    {
        return $this->actingAs($user)
            ->postJson("/api/contracts/{$contract->id}/renewal-quote", $input + ['add_deceased' => false])
            ->assertOk()
            ->json('data');
    }

    /** Confirm a renewal without asserting the outcome. */
    protected function postRenewal(User $user, Contract $contract, array $input = []): TestResponse
    {
        $input += ['add_deceased' => false, 'payment_date' => now()->toDateString()];

        if (! array_key_exists('expected_total_due', $input)) {
            $input['expected_total_due'] = $this->actingAs($user)
                ->postJson("/api/contracts/{$contract->id}/renewal-quote", array_intersect_key(
                    $input,
                    array_flip(['add_deceased', 'term_years', 'payment_date', 'interment_date', 'fees']),
                ))->json('data.total_due') ?? 0;
        }

        return $this->actingAs($user)->postJson("/api/contracts/{$contract->id}/renew", $input + [
            'idempotency_key' => (string) Str::uuid(),
            'receipt_number' => 'OR-'.Str::upper(Str::random(8)),
            'payment_method' => 'cash',
        ]);
    }

    /** Confirm a renewal and return the NEW cycle. */
    protected function renewContract(User $user, Contract $contract, array $input = []): Contract
    {
        $response = $this->postRenewal($user, $contract, $input);
        $response->assertOk()->assertJsonPath('success', true);

        return Contract::findOrFail($response->json('data.id'));
    }

    protected function newDeceasedInput(?string $intermentDate = null): array
    {
        return [
            'add_deceased' => true,
            'interment_date' => $intermentDate ?? now()->toDateString(),
            'deceased_first_name' => 'Maria',
            'deceased_last_name' => 'Dela Cruz',
            'deceased_date_of_death' => \Carbon\Carbon::parse($intermentDate ?? now())->subDays(3)->toDateString(),
        ];
    }

    protected function verifyFact(User $user, Contract $contract, string $fact, string $value): void
    {
        $this->actingAs($user)->putJson("/api/contracts/{$contract->id}/verified-facts", [
            'fact' => $fact,
            'value' => $value,
            'evidence' => 'Ledger book 3, page 41',
        ])->assertOk();
    }
}
