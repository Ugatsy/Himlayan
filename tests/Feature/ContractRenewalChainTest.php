<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Renewal chain end to end: a renewal is a new linked contract. Covers Renew
 * Only, the 10-year reopening rule, prepaid credit, legacy verification,
 * idempotency, the new cycle workflow and the chain history.
 */
class ContractRenewalChainTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Support\RenewsContracts;

    private User $cemeteryAdminUser;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);

        $this->cemeteryAdminUser = User::query()->firstOrCreate(
            ['email' => 'cemetery-admin-ten-year-gate@himlayan.gov.ph'],
            [
                'id' => 'test-cemetery-admin-ten-year-gate',
                'name' => 'Test Cemetery Admin Ten Year Gate',
                'password' => 'Admin@123',
                'role' => 'cemetery_admin',
                'is_active' => true,
            ],
        );
    }

    private function createPlot(array $overrides = []): Plot
    {
        return Plot::create(array_merge([
            'id' => 'plot-tyg-'.Str::random(6),
            'plot_number' => 'TYG-'.Str::random(4),
            'section' => 'A',
            'lot_type' => 'family',
            'lot_kind' => 'family',
            'capacity' => 5,
            'status' => 'available',
            'ordinance_price' => 2000,
        ], $overrides));
    }

    private function createClient(array $overrides = []): Client
    {
        return Client::create(array_merge([
            'id' => 'cli-tyg-'.Str::random(6),
            'full_name' => 'Ten Year Gate Client',
            'contact_number' => '0917000'.random_int(10000, 99999),
            'address' => 'Barangay Centro, Solano, Nueva Vizcaya',
        ], $overrides));
    }

    /**
     * Released current-cycle contract with complete workspace stages, so
     * nextAction reaches Priority 7 (renew) when the gate allows it.
     */
    private function createReleasedContract(array $overrides = []): Contract
    {
        $plot = $this->createPlot();

        return Contract::create(array_merge([
            'id' => 'ctr-tyg-'.Str::random(6),
            'contract_number' => 'HMC-TYG-'.random_int(1000, 9999),
            'client_id' => $this->createClient()->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'status' => Contract::STATUS_RELEASED,
            'term_status' => 'active',
            'commencement_date' => now()->subYears(2)->toDateString(),
            'expiration_date' => now()->addYears(8)->toDateString(),
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'amount_paid' => 15000,
            'balance_remaining' => 0,
            'approved_by_treasurer_at' => now(),
            'approved_by_mayor_at' => now(),
            'deceased_name_new' => 'Juan Dela Cruz',
            'died_on_new' => now()->subYears(3)->toDateString(),
        ], $overrides));
    }

    /** Historical imported cycle with plot assigned (legacy renew path). */
    private function createHistoricalContract(array $overrides = []): Contract
    {
        $plot = $this->createPlot();

        return Contract::create(array_merge([
            'id' => 'ctr-tyg-h-'.Str::random(6),
            'contract_number' => 'HMC-TYGH-'.random_int(1000, 9999),
            'client_id' => $this->createClient()->id,
            'plot_id' => $plot->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'status' => Contract::STATUS_APPROVED,
            'total_amount' => 15000,
            'payment_type' => 'cash',
            'amount_paid' => 15000,
            'balance_remaining' => 0,
            'import_batch_id' => 'imp-tyg-'.Str::random(6),
            'deceased_name_new' => 'Juan Dela Cruz',
            'died_on_new' => now()->subYears(4)->toDateString(),
        ], $overrides));
    }

    private function workspace(string $contractId): array
    {
        $res = $this->actingAs($this->cemeteryAdminUser)
            ->getJson("/api/contracts/{$contractId}/workspace");

        $res->assertOk()->assertJson(['success' => true]);

        return $res->json('data');
    }

    private function annual(): float
    {
        return (float) (new \App\Services\RentalComputationService())->computeForwardRenewal('family', 5.0, 10)['annual'];
    }

    /** A system contract that interred someone on $interred and is paid through $paidThrough. */
    private function contractInterredOn(string $interred, string $paidThrough, array $overrides = []): Contract
    {
        $contract = $this->createReleasedContract($overrides + [
            'contract_date' => $interred,
            'commencement_date' => $interred,
            'expiration_date' => $paidThrough,
        ]);
        \App\Models\Burial::create([
            'id' => 'bur-'.Str::uuid(),
            'contract_id' => $contract->id,
            'plot_id' => $contract->plot_id,
            'deceased_name' => 'Juan Dela Cruz',
            'burial_date' => $interred,
            'burial_status' => 'completed',
        ]);

        return $contract;
    }

    // ── 1. Renew Only ────────────────────────────────────────────────────

    public function test_early_renew_only_extends_from_the_paid_through_date_and_keeps_occupancy(): void
    {
        $contract = $this->createReleasedContract(); // paid through today + 8 years
        $plot = $contract->plot;
        $usedBefore = \App\Services\PlotOccupancyService::usedCapacity($plot);

        $this->assertTrue($this->workspace($contract->id)['can_renew'], 'Renew Only is allowed before the term expires');

        $quote = $this->renewalQuote($this->cemeteryAdminUser, $contract, ['term_years' => 20]);
        $this->assertTrue($quote['ready']);
        $this->assertEqualsWithDelta($this->annual() * 20, $quote['total_due'], 0.001);
        $this->assertSame(0, $quote['credit_years']);

        $renewal = $this->renewContract($this->cemeteryAdminUser, $contract, ['term_years' => 20]);

        $this->assertSame($contract->id, $renewal->renewed_from_contract_id);
        $this->assertSame('renew_only', $renewal->renewal_kind);
        $this->assertSame(now()->addYears(8)->toDateString(), $renewal->commencement_date->toDateString());
        $this->assertSame(now()->addYears(28)->toDateString(), $renewal->expiration_date->toDateString());

        // The original keeps its own record; nothing about the burial space changed.
        $original = $contract->fresh();
        $this->assertSame(Contract::STATUS_RELEASED, $original->status);
        $this->assertSame(now()->addYears(8)->toDateString(), $original->expiration_date->toDateString());
        $this->assertSame($usedBefore, \App\Services\PlotOccupancyService::usedCapacity($plot->fresh()));
        $this->assertSame(0, \App\Models\DeceasedRecord::where('contract_id', $renewal->id)->count());
        $this->assertSame(0, \App\Models\Burial::where('contract_id', $renewal->id)->count());
    }

    public function test_term_must_be_a_ten_year_block_and_expired_coverage_restarts_without_back_billing(): void
    {
        $contract = $this->createReleasedContract([
            'commencement_date' => now()->subYears(13)->toDateString(),
            'expiration_date' => now()->subYears(3)->toDateString(),
        ]);

        $this->postRenewal($this->cemeteryAdminUser, $contract, ['term_years' => 15, 'expected_total_due' => 1])->assertStatus(422);

        $quote = $this->renewalQuote($this->cemeteryAdminUser, $contract);
        $this->assertSame(now()->toDateString(), $quote['term']['begin'], 'Lapsed coverage restarts on the effective date');
        $this->assertEqualsWithDelta($this->annual() * 10, $quote['total_due'], 0.001, 'The 3 lapsed years are not billed');
    }

    // ── 2. Renew + New Deceased: the 10-year reopening rule ──────────────

    public function test_new_deceased_is_blocked_one_day_before_the_tenth_anniversary_and_allowed_on_it(): void
    {
        $interred = now()->subYears(10)->toDateString();
        $contract = $this->contractInterredOn($interred, now()->subDay()->toDateString());

        $early = $this->renewalQuote($this->cemeteryAdminUser, $contract, $this->newDeceasedInput(now()->subDay()->toDateString()));
        $this->assertFalse($early['ready']);
        $this->assertSame('REOPEN_TOO_EARLY', $early['blockers'][0]['code']);
        $this->assertSame($interred, $early['last_interment']);
        $this->assertSame(now()->toDateString(), $early['earliest_interment']);

        $this->postRenewal($this->cemeteryAdminUser, $contract, $this->newDeceasedInput(now()->subDay()->toDateString()))
            ->assertStatus(422)->assertJsonPath('code', 'REOPEN_TOO_EARLY');
        $this->assertSame(0, Contract::where('renewed_from_contract_id', $contract->id)->count());

        $renewal = $this->renewContract($this->cemeteryAdminUser, $contract, $this->newDeceasedInput());
        $this->assertSame('renew_new_deceased', $renewal->renewal_kind);
        $this->assertSame(now()->toDateString(), $renewal->commencement_date->toDateString());

        $deceased = \App\Models\DeceasedRecord::where('contract_id', $renewal->id)->sole();
        $this->assertSame(now()->toDateString(), $deceased->interment_date->toDateString());
        $this->assertSame(now()->subDays(3)->toDateString(), $deceased->date_of_death->toDateString(), 'Date of death stays separate from interment');
    }

    public function test_an_intervening_renew_only_does_not_reset_the_interment_clock(): void
    {
        $interred = now()->subYears(10)->toDateString();
        $contract = $this->contractInterredOn($interred, now()->addYear()->toDateString());

        $extension = $this->renewContract($this->cemeteryAdminUser, $contract);
        $extension->update(['status' => Contract::STATUS_RELEASED]);

        $quote = $this->renewalQuote($this->cemeteryAdminUser, $extension, $this->newDeceasedInput());
        $this->assertSame($interred, $quote['last_interment'], 'The extension is not an interment');
        $this->assertTrue($quote['ready']);

        // …and once someone IS interred, the clock restarts from that date.
        $second = $this->renewContract($this->cemeteryAdminUser, $extension, $this->newDeceasedInput());
        $second->update(['status' => Contract::STATUS_RELEASED]);

        $again = $this->renewalQuote($this->cemeteryAdminUser, $second, $this->newDeceasedInput());
        $this->assertSame('REOPEN_TOO_EARLY', $again['blockers'][0]['code']);
        $this->assertSame(now()->addYears(10)->toDateString(), $again['earliest_interment']);
    }

    // ── 3 & 4. Prepaid credit ────────────────────────────────────────────

    /** Owner's example: interred 2000, paid through 2020 at ₱200/yr, second interment 2012. */
    public function test_the_2000_2020_example_credits_eight_years_and_adds_fees_in_full(): void
    {
        $this->travelTo('2012-06-15');
        $contract = $this->contractInterredOn('2000-03-01', '2020-03-01', [
            'total_amount' => 4000, 'amount_paid' => 4000, // 20 years × ₱200
        ]);
        // Price the new term at the same ₱200/yr the example uses.
        $contract->plot->update(['lot_type' => 'single']);
        $annual = (float) (new \App\Services\RentalComputationService())->computeForwardRenewal('individual', null, 10)['annual'];

        $input = $this->newDeceasedInput('2012-06-15') + [
            'fees' => [['fee_type' => 'other', 'amount' => 150.50, 'description' => 'Reopening fee']],
        ];
        $quote = $this->renewalQuote($this->cemeteryAdminUser, $contract, $input);

        $this->assertSame(['begin' => '2012-06-15', 'end' => '2022-06-15'], $quote['term']);
        $this->assertSame(8, $quote['credit_years']);
        $this->assertEqualsWithDelta(1600.00, $quote['credit'], 0.001, '8 unused years at the ₱200/yr actually paid');
        $this->assertEqualsWithDelta($annual * 10, $quote['gross_rental'], 0.001);
        $this->assertEqualsWithDelta($annual * 10 - 1600, $quote['rental_due'], 0.001);
        $this->assertEqualsWithDelta($annual * 10 - 1600 + 150.50, $quote['total_due'], 0.001, 'Fees are payable in full');
        $this->assertSame($contract->id, $quote['credit_sources'][0]['contract_id']);

        $renewal = $this->renewContract($this->cemeteryAdminUser, $contract, $input);

        $this->assertEqualsWithDelta(1600.00, $renewal->prepaid_credit_amount, 0.001);
        $this->assertSame($contract->id, $renewal->prepaid_credit_sources[0]['contract_id']);
        $this->assertEqualsWithDelta(150.50, $renewal->additional_fees_total, 0.001);
        $this->assertEqualsWithDelta($quote['total_due'], $renewal->payments()->sum('amount'), 0.001);
        $this->assertEqualsWithDelta(0, $renewal->balanceSummary()['balance'], 0.001);

        if ($annual === 200.0) {
            $this->assertEqualsWithDelta(400.00, $quote['rental_due'], 0.001);
        }
    }

    public function test_expired_coverage_gives_no_credit_and_the_year_boundary_uses_year_minus_year(): void
    {
        $this->travelTo('2026-12-31');

        $expired = $this->contractInterredOn('2010-01-01', '2026-06-30');
        $quote = $this->renewalQuote($this->cemeteryAdminUser, $expired, $this->newDeceasedInput('2026-12-31'));
        $this->assertSame(0, $quote['credit_years'], 'Coverage that already ended is worth nothing');
        $this->assertEqualsWithDelta($quote['gross_rental'], $quote['rental_due'], 0.001);

        // One day of coverage left, but it crosses the year: 2027 − 2026 = 1 credit year.
        $boundary = $this->contractInterredOn('2010-01-01', '2027-01-01', ['total_amount' => 1700, 'amount_paid' => 1700]);
        $quote = $this->renewalQuote($this->cemeteryAdminUser, $boundary, $this->newDeceasedInput('2026-12-31'));
        $this->assertSame(1, $quote['credit_years']);
        $this->assertEqualsWithDelta(100.00, $quote['credit'], 0.001, '₱1,700 over 17 years = ₱100/yr');
    }

    public function test_fully_credited_renewal_settles_without_cash_or_an_or_and_carries_the_remainder(): void
    {
        $paidThrough = now()->addYears(15)->toDateString();
        $annual = $this->annual();
        // 30 years bought at today's rate: 15 of them are still unused.
        $contract = $this->contractInterredOn(now()->subYears(15)->toDateString(), $paidThrough, [
            'total_amount' => $annual * 30, 'amount_paid' => $annual * 30,
        ]);

        $quote = $this->renewalQuote($this->cemeteryAdminUser, $contract, $this->newDeceasedInput());
        $this->assertSame(10, $quote['credit_years']);
        $this->assertSame(5, $quote['carried_years']);
        $this->assertEqualsWithDelta(0, $quote['total_due'], 0.001);
        $this->assertSame($paidThrough, $quote['term']['end'], 'Prepaid coverage beyond the new term is never shortened');

        $renewal = $this->renewContract($this->cemeteryAdminUser, $contract, $this->newDeceasedInput() + ['receipt_number' => null]);

        $this->assertNull($renewal->or_number, 'No fictitious OR');
        $settlement = $renewal->payments()->sole();
        $this->assertEqualsWithDelta(0, $settlement->amount, 0.001);
        $this->assertNull($settlement->receipt_number);
        $this->assertNotSame('cash', $settlement->payment_method);
        $this->assertSame('generate_contract', $this->workspace($renewal->id)['nextAction']['key']);

        // The 5 carried years stay traceable to the contract that paid for them…
        $carried = collect($renewal->coverage_periods)->where('kind', 'carried');
        $this->assertCount(5, $carried);
        $this->assertSame([$contract->id], $carried->pluck('source_contract_id')->unique()->values()->all());

        // …and can be credited exactly once more, from the new cycle only.
        $renewal->update(['status' => Contract::STATUS_RELEASED]);
        $this->travel(11)->years();
        $next = $this->renewalQuote($this->cemeteryAdminUser, $renewal, $this->newDeceasedInput());
        $this->assertSame(4, $next['credit_years'], '15 prepaid − 11 elapsed');
        $this->assertSame($contract->id, $next['credit_sources'][0]['contract_id']);
    }

    // ── 5. Legacy imports ────────────────────────────────────────────────

    public function test_legacy_import_names_the_missing_evidence_then_renews_into_an_active_workflow(): void
    {
        $contract = $this->createHistoricalContract([
            'contract_date' => now()->subYears(12)->toDateString(),
            'commencement_date' => now()->subYears(12)->toDateString(),
            'expiration_date' => now()->subYears(2)->toDateString(),
            'or_number' => '7671494',
        ]);
        $raw = $contract->fresh()->only(['expiration_date', 'total_amount', 'or_number', 'import_batch_id']);

        $renewOnly = $this->renewalQuote($this->cemeteryAdminUser, $contract);
        $this->assertFalse($renewOnly['ready']);
        $this->assertSame(['paid_through_date'], array_column($renewOnly['needs_verification'], 'fact'), 'Renew Only never asks for an interment date');

        $withDeceased = $this->renewalQuote($this->cemeteryAdminUser, $contract, $this->newDeceasedInput());
        $this->assertEqualsCanonicalizing(
            ['paid_through_date', 'last_interment_date'],
            array_column($withDeceased['needs_verification'], 'fact'),
            'An imported contract/death date is not an interment',
        );

        $this->postRenewal($this->cemeteryAdminUser, $contract)->assertStatus(422)->assertJsonPath('code', 'NEEDS_VERIFICATION');

        $this->verifyFact($this->cemeteryAdminUser, $contract, 'paid_through_date', now()->subYears(2)->toDateString());
        $this->verifyFact($this->cemeteryAdminUser, $contract, 'last_interment_date', now()->subYears(12)->toDateString());

        // A verified, already-expired paid-through means zero credit — no historical rate needed.
        $verified = $this->renewalQuote($this->cemeteryAdminUser, $contract, $this->newDeceasedInput());
        $this->assertTrue($verified['ready']);
        $this->assertSame(0, $verified['credit_years']);

        $fact = \App\Models\ContractVerifiedFact::where('contract_id', $contract->id)->where('fact', 'paid_through_date')->sole();
        $this->assertSame($this->cemeteryAdminUser->id, $fact->verified_by);
        $this->assertSame('Ledger book 3, page 41', $fact->evidence);
        $this->assertNotNull($fact->verified_at);

        $renewal = $this->renewContract($this->cemeteryAdminUser, $contract, $this->newDeceasedInput());

        $this->assertEquals($raw, $contract->fresh()->only(array_keys($raw)), 'The raw import is never rewritten');
        // Both new mutation endpoints are audited.
        $this->assertDatabaseHas('activity_logs', ['action' => 'VERIFY_CONTRACT_FACT', 'module' => 'Contracts']);
        $this->assertDatabaseHas('activity_logs', ['action' => 'RENEW_CONTRACT', 'module' => 'Contracts']);
        $this->assertTrue($contract->fresh()->isHistoricalImportCycle());

        $ws = $this->workspace($renewal->id);
        $this->assertFalse($ws['is_historical_cycle']);
        $this->assertSame(['complete', 'complete', 'complete', 'not_started'], [
            $ws['stages']['contract'], $ws['stages']['plot'], $ws['stages']['payment'], $ws['stages']['print'],
        ]);
        $this->assertSame('historical', $this->workspace($contract->id)['stages']['print']);
    }

    public function test_unused_imported_coverage_needs_a_verified_rate_before_it_is_credited(): void
    {
        $contract = $this->createHistoricalContract(['commencement_date' => now()->subYears(12)->toDateString()]);
        $this->verifyFact($this->cemeteryAdminUser, $contract, 'paid_through_date', now()->addYears(3)->toDateString());
        $this->verifyFact($this->cemeteryAdminUser, $contract, 'last_interment_date', now()->subYears(12)->toDateString());

        $quote = $this->renewalQuote($this->cemeteryAdminUser, $contract, $this->newDeceasedInput());
        $this->assertSame(['annual_rate'], array_column($quote['needs_verification'], 'fact'), 'An imported OR total may include fees');

        $this->verifyFact($this->cemeteryAdminUser, $contract, 'annual_rate', '200');
        $quote = $this->renewalQuote($this->cemeteryAdminUser, $contract, $this->newDeceasedInput());
        $this->assertTrue($quote['ready']);
        $this->assertEqualsWithDelta(600.00, $quote['credit'], 0.001, '3 years at the verified ₱200/yr');
    }

    // ── 6. Retries, concurrency, changed quotes ──────────────────────────

    public function test_a_repeated_confirmation_cannot_duplicate_the_renewal_payment_or_credit(): void
    {
        $contract = $this->contractInterredOn(now()->subYears(12)->toDateString(), now()->addYears(4)->toDateString());
        $input = $this->newDeceasedInput() + [
            'idempotency_key' => 'retry-key-0001',
            'receipt_number' => 'OR-RETRY-1',
            'expected_total_due' => $this->renewalQuote($this->cemeteryAdminUser, $contract, $this->newDeceasedInput())['total_due'],
        ];

        $first = $this->postRenewal($this->cemeteryAdminUser, $contract, $input)->assertOk();
        $retry = $this->postRenewal($this->cemeteryAdminUser, $contract, $input)->assertOk()->assertJsonPath('replayed', true);
        $this->assertSame($first->json('data.id'), $retry->json('data.id'));

        // A second, different confirmation from the now-superseded contract is refused.
        $this->postRenewal($this->cemeteryAdminUser, $contract, ['expected_total_due' => 1])
            ->assertStatus(409)->assertJsonPath('code', 'SUPERSEDED');

        $this->assertSame(1, Contract::where('renewed_from_contract_id', $contract->id)->count());
        $renewal = Contract::findOrFail($first->json('data.id'));
        $this->assertSame(1, $renewal->payments()->count());
        $this->assertSame(1, \App\Models\DeceasedRecord::where('contract_id', $renewal->id)->count());
        $this->assertSame(4, $renewal->prepaid_credit_years);

        $ws = $this->workspace($contract->id);
        $this->assertFalse($ws['can_renew']);
        $this->assertSame('open_newer_cycle', $ws['nextAction']['key']);
        $this->assertSame($renewal->id, $ws['renewal']['newer_cycle']['id']);
        $this->assertTrue($ws['renewal']['newer_cycle']['in_progress']);
    }

    public function test_cancelling_a_renewal_restores_the_predecessor_without_stranding_its_credit(): void
    {
        $contract = $this->contractInterredOn(now()->subYears(12)->toDateString(), now()->addYears(4)->toDateString());
        $before = $this->renewalQuote($this->cemeteryAdminUser, $contract, $this->newDeceasedInput());

        $renewal = $this->renewContract($this->cemeteryAdminUser, $contract, $this->newDeceasedInput());
        $this->assertFalse($this->workspace($contract->id)['can_renew']);

        $renewal->update(['status' => Contract::STATUS_CANCELLED]);

        // The original is the latest cycle again, with the same credit and the same interment clock.
        $this->assertTrue($this->workspace($contract->id)['can_renew']);
        $after = $this->renewalQuote($this->cemeteryAdminUser, $contract, $this->newDeceasedInput());
        $this->assertTrue($after['ready']);
        $this->assertSame($before['credit_years'], $after['credit_years']);
        $this->assertEqualsWithDelta($before['credit'], $after['credit'], 0.001);
        $this->assertSame($before['last_interment'], $after['last_interment'], 'The cancelled interment does not restart the 10 years');

        $rows = $this->workspace($contract->id)['renewal']['history'];
        $this->assertSame('Cancelled', $rows[0]['status_label'], 'The cancelled cycle stays visible in the history');
    }

    public function test_a_stale_total_is_refused_with_the_refreshed_breakdown(): void
    {
        $contract = $this->createReleasedContract();

        $response = $this->postRenewal($this->cemeteryAdminUser, $contract, ['expected_total_due' => 1.00])
            ->assertStatus(409)->assertJsonPath('code', 'QUOTE_CHANGED');

        $this->assertEqualsWithDelta($this->annual() * 10, $response->json('quote.total_due'), 0.001);
        $this->assertSame(0, Contract::where('renewed_from_contract_id', $contract->id)->count());
    }

    // ── 7. The new cycle runs the normal workflow ────────────────────────

    public function test_confirmation_opens_the_new_cycle_at_print_then_approvals_then_release(): void
    {
        $contract = $this->createReleasedContract();
        $renewal = $this->renewContract($this->cemeteryAdminUser, $contract);
        $next = fn () => $this->workspace($renewal->id)['nextAction']['key'] ?? null;

        $this->assertSame(Contract::STATUS_PAID, $renewal->status);
        $this->assertSame('generate_contract', $next());

        $this->actingAs($this->cemeteryAdminUser)->postJson("/api/contracts/{$renewal->id}/generate")->assertOk();
        $this->assertSame('approve_treasurer', $next());

        // Mayor cannot sign before the Treasurer.
        $this->actingAs($this->cemeteryAdminUser)->postJson("/api/contracts/{$renewal->id}/approve-mayor")->assertStatus(422);
        $this->actingAs($this->cemeteryAdminUser)->postJson("/api/contracts/{$renewal->id}/approve-treasurer")->assertOk();
        $this->assertSame('approve_mayor', $next());
        $this->actingAs($this->cemeteryAdminUser)->postJson("/api/contracts/{$renewal->id}/approve-mayor")->assertOk();
        $this->assertSame('finalize_release', $next());

        $this->assertSame(Contract::STATUS_RELEASED, $contract->fresh()->status, 'The original stays Released throughout');
        $this->assertNotSame(Contract::STATUS_RELEASED, $renewal->fresh()->status);

        $this->actingAs($this->cemeteryAdminUser)->postJson("/api/contracts/{$renewal->id}/finalize")->assertOk();
        $this->assertSame(Contract::STATUS_RELEASED, $renewal->fresh()->status);
        $this->assertSame(0, \App\Models\Burial::where('contract_id', $renewal->id)->count(), 'A rental extension is not a burial');
        $this->assertTrue($this->workspace($renewal->id)['can_renew'], 'The released renewal is now the cycle that can be renewed');
    }

    public function test_releasing_a_new_deceased_cycle_records_the_burial_on_the_interment_date(): void
    {
        $contract = $this->contractInterredOn(now()->subYears(11)->toDateString(), now()->subYear()->toDateString());
        $interment = now()->subDays(2)->toDateString();
        $renewal = $this->renewContract($this->cemeteryAdminUser, $contract, $this->newDeceasedInput($interment));

        foreach (['generate', 'approve-treasurer', 'approve-mayor', 'finalize'] as $step) {
            $this->actingAs($this->cemeteryAdminUser)->postJson("/api/contracts/{$renewal->id}/{$step}")->assertOk();
        }

        $burial = \App\Models\Burial::where('contract_id', $renewal->id)->sole();
        $this->assertSame($interment, $burial->burial_date->toDateString());
    }

    // ── 8. History ───────────────────────────────────────────────────────

    public function test_history_is_the_same_from_every_cycle_and_excludes_other_contracts_on_the_plot(): void
    {
        $contract = $this->createReleasedContract(['or_number' => 'OR-ORIGINAL']);
        $neighbour = $this->createReleasedContract(['plot_id' => $contract->plot_id]); // same family plot, unrelated
        $renewal = $this->renewContract($this->cemeteryAdminUser, $contract);

        $fromOriginal = $this->workspace($contract->id)['renewal']['history'];
        $fromRenewal = $this->workspace($renewal->id)['renewal']['history'];

        $strip = fn (array $rows) => array_map(fn (array $r) => array_diff_key($r, ['is_current' => 0]), $rows);
        $this->assertSame($strip($fromOriginal), $strip($fromRenewal));

        $this->assertSame([$renewal->id, $contract->id], array_column($fromRenewal, 'id'), 'Newest first');
        $this->assertNotContains($neighbour->id, array_column($fromRenewal, 'id'));
        $this->assertSame([true, false], array_column($fromRenewal, 'is_current'));
        $this->assertSame([false, true], array_column($fromOriginal, 'is_current'));

        $this->assertSame('renew_only', $fromRenewal[0]['cycle_type']);
        $this->assertSame('Paid · Print next', $fromRenewal[0]['status_label']);
        $this->assertSame('original', $fromRenewal[1]['cycle_type']);
        $this->assertSame('Released', $fromRenewal[1]['status_label']);
        $this->assertSame('OR-ORIGINAL', $fromRenewal[1]['or_number']);

        // "View Contract" opens the exact cycle.
        $this->actingAs($this->cemeteryAdminUser)->getJson("/api/contracts/{$renewal->id}")
            ->assertOk()->assertJsonPath('data.renewed_from_contract_id', $contract->id);
    }

    public function test_history_labels_an_imported_original_as_historical(): void
    {
        $contract = $this->createHistoricalContract();
        $this->verifyFact($this->cemeteryAdminUser, $contract, 'paid_through_date', now()->subYear()->toDateString());
        $renewal = $this->renewContract($this->cemeteryAdminUser, $contract);

        $rows = $this->workspace($renewal->id)['renewal']['history'];
        $this->assertTrue($rows[1]['is_historical_import']);
        $this->assertSame('Released · Historical', $rows[1]['status_label']);
    }
}
