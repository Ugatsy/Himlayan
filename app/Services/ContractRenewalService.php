<?php

namespace App\Services;

use App\Models\Burial;
use App\Models\Contract;
use App\Models\ContractAdditionalFee;
use App\Models\ContractVerifiedFact;
use App\Models\DeceasedRecord;
use App\Models\Inquiry;
use App\Models\Payment;
use App\Models\User;
use App\Support\Money;
use App\Support\NameFormat;
use Carbon\Carbon;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Contract renewal: chain, pricing, prepaid-coverage credit, and the write.
 *
 * A renewal is a NEW contract linked to its predecessor
 * (contracts.renewed_from_contract_id). The predecessor is never rewritten:
 * it stays Released with its own payments, document, approvals and release.
 *
 * Money is computed in integer centavos — never floats.
 *
 * Policy (see also AGENTS.md "Contract renewal"):
 *  - Renew Only: allowed anytime on the latest released cycle. The extension
 *    starts at the verified paid-through date while coverage is active, or
 *    at the renewal's effective (payment) date once it has lapsed. Lapsed
 *    years are never billed.
 *  - Renew + New Deceased: the new interment date must be on or after the
 *    10th anniversary of the last verified actual interment in the chain.
 *    The term starts on the interment date. Unused prepaid years
 *    (paid-through year − interment year, floored at 0) are credited at the
 *    rate actually paid for each of those years, capped at the new rental.
 *    Prepaid years beyond the new term are carried, not lost.
 *  - Imported cycles: paid-through, last interment and the historical rate
 *    must be Cemetery Admin-verified (contract_verified_facts) before they are used.
 */
class ContractRenewalService
{
    public const KIND_RENEW_ONLY = 'renew_only';

    public const KIND_NEW_DECEASED = 'renew_new_deceased';

    /** Years that must pass after an interment before the grave may be reopened. */
    public const REOPEN_YEARS = 10;

    public const FEE_TYPES = ['penalty', 'surcharge', 'adjustment', 'permit_to_construct', 'other'];

    private const FACT_LABELS = [
        ContractVerifiedFact::PAID_THROUGH => 'Paid-through date',
        ContractVerifiedFact::LAST_INTERMENT => 'Actual interment date',
        ContractVerifiedFact::ANNUAL_RATE => 'Annual rental rate paid',
    ];

    // ── Chain ────────────────────────────────────────────────────────────

    /**
     * Every cycle in the contract's renewal chain, oldest first. Follows the
     * predecessor link only — contracts that merely share a plot are not in it.
     *
     * @return Collection<int, Contract>
     */
    public function chain(Contract $contract): Collection
    {
        $root = $contract;
        for ($i = 0; $i < 100 && $root->renewed_from_contract_id; $i++) {
            $parent = Contract::find($root->renewed_from_contract_id);
            if (! $parent) {
                break;
            }
            $root = $parent;
        }

        $members = collect([$root]);
        $frontier = [$root->id];
        for ($i = 0; $i < 100 && $frontier !== []; $i++) {
            $children = Contract::whereIn('renewed_from_contract_id', $frontier)
                ->orderBy('created_at')->orderBy('id')->get();
            $members = $members->concat($children);
            $frontier = $children->pluck('id')->all();
        }

        return $members->values();
    }

    /**
     * Cancelled cycles drop out of every calculation: their term, credit and
     * interment are void, so the cycle before them is the latest again and
     * its prepaid coverage is whole (never stranded, never counted twice).
     *
     * @param  Collection<int, Contract>  $chain
     * @return Collection<int, Contract>
     */
    private function activeCycles(Collection $chain): Collection
    {
        return $chain->filter(fn (Contract $c) => $c->status !== Contract::STATUS_CANCELLED)->values();
    }

    /** The newest cycle that has not been cancelled — the only one that may be renewed. */
    public function latestActive(Collection $chain): ?Contract
    {
        return $chain->last(fn (Contract $c) => $c->status !== Contract::STATUS_CANCELLED);
    }

    // ── Verified facts ───────────────────────────────────────────────────

    public function verifyFact(Contract $contract, string $fact, string $value, string $evidence, ?User $user): ContractVerifiedFact
    {
        return ContractVerifiedFact::updateOrCreate(
            ['contract_id' => $contract->id, 'fact' => $fact],
            [
                'id' => ContractVerifiedFact::where('contract_id', $contract->id)->where('fact', $fact)->value('id')
                    ?? 'cvf-'.Str::uuid(),
                'value' => $value,
                'evidence' => $evidence,
                'verified_by' => $user?->id,
                'verified_at' => now(),
            ],
        );
    }

    /**
     * @param  Collection<int, Contract>  $chain
     * @return array<string, array<string, string>> contract id => fact => value
     */
    private function facts(Collection $chain): array
    {
        $facts = [];
        foreach (ContractVerifiedFact::whereIn('contract_id', $chain->pluck('id'))->get() as $row) {
            $facts[$row->contract_id][$row->fact] = $row->value;
        }

        return $facts;
    }

    // ── Coverage ─────────────────────────────────────────────────────────

    /**
     * Verified paid-through date of one cycle. A Cemetery Admin-verified fact always
     * wins; a system-computed expiration is trusted; an imported one is not
     * (the importer defaults it to commencement + 10 years).
     */
    private function paidThroughOf(Contract $c, array $facts): ?Carbon
    {
        $verified = $facts[$c->id][ContractVerifiedFact::PAID_THROUGH] ?? null;
        if ($verified !== null) {
            return Carbon::parse($verified)->startOfDay();
        }

        if ($c->isHistoricalImportCycle() || $c->expiration_date === null) {
            return null;
        }

        return Carbon::parse($c->expiration_date->toDateString());
    }

    /** Annual rental rate actually paid for a cycle's own coverage, in centavos (null = unknown). */
    private function annualRateOf(Contract $c, array $facts): ?int
    {
        $verified = $facts[$c->id][ContractVerifiedFact::ANNUAL_RATE] ?? null;
        if ($verified !== null) {
            return self::cents($verified);
        }

        if ($c->rental_annual_rate !== null) {
            return self::cents($c->rental_annual_rate);
        }

        // An imported OR total may include fees, so it never yields a rate.
        if ($c->import_batch_id !== null || ! $c->commencement_date || ! $c->expiration_date) {
            return null;
        }

        $years = $c->expiration_date->year - $c->commencement_date->year;
        $total = self::cents($c->total_amount);

        return $years > 0 && $total > 0 ? intdiv($total, $years) : null;
    }

    /**
     * Coverage periods a cycle contributes: [{from, to, rate (centavos|null), source}].
     *
     * @return array<int, array{from: string, to: string, rate: int|null, source: string}>
     */
    private function periodsOf(Contract $c, array $facts): array
    {
        if (is_array($c->coverage_periods) && $c->coverage_periods !== []) {
            return array_map(fn (array $p) => [
                'from' => $p['from'],
                'to' => $p['to'],
                'rate' => isset($p['annual_rate']) ? self::cents($p['annual_rate']) : null,
                'source' => $p['source_contract_id'] ?? $c->id,
            ], $c->coverage_periods);
        }

        $to = $this->paidThroughOf($c, $facts);
        if (! $c->commencement_date || ! $to) {
            return [];
        }

        return [[
            'from' => $c->commencement_date->toDateString(),
            'to' => $to->toDateString(),
            'rate' => $this->annualRateOf($c, $facts),
            'source' => $c->id,
        ]];
    }

    /**
     * Coverage still standing for the chain. A Renew + New Deceased cycle
     * restarts the term and absorbs whatever was prepaid before it (applied
     * as credit or carried in its own coverage_periods), so nothing older
     * than the latest such cycle can ever be credited again.
     *
     * @param  Collection<int, Contract>  $chain
     * @return array<int, array{from: string, to: string, rate: int|null, source: string}>
     */
    private function standingCoverage(Collection $chain, array $facts): array
    {
        $active = $this->activeCycles($chain);
        $resetAt = 0;
        foreach ($active as $i => $c) {
            if ($c->renewal_kind === self::KIND_NEW_DECEASED) {
                $resetAt = $i;
            }
        }

        $periods = [];
        foreach ($active->slice($resetAt) as $c) {
            $periods = array_merge($periods, $this->periodsOf($c, $facts));
        }

        return $periods;
    }

    /**
     * Latest verified ACTUAL interment in the chain's burial space. A
     * contract, payment or death date is not an interment: only an interment
     * date recorded by this system, a completed burial record of a
     * non-imported cycle, or a Cemetery Admin-verified fact counts.
     *
     * @param  Collection<int, Contract>  $chain
     */
    private function lastInterment(Collection $chain, array $facts): ?Carbon
    {
        // A cancelled cycle's interment never happened under this chain.
        $chain = $this->activeCycles($chain);
        $dates = [];

        $recorded = DeceasedRecord::whereIn('contract_id', $chain->pluck('id'))->max('interment_date');
        if ($recorded) {
            $dates[] = Carbon::parse($recorded)->startOfDay();
        }

        $burialContracts = $chain->filter(fn (Contract $c) => $c->renewal_kind === self::KIND_NEW_DECEASED
            || ($c->import_batch_id === null && $c->renewed_from_contract_id === null && $c->workflow_reset_at === null));
        $burial = Burial::whereIn('contract_id', $burialContracts->pluck('id'))
            ->where('burial_status', 'completed')->max('burial_date');
        if ($burial) {
            $dates[] = Carbon::parse($burial)->startOfDay();
        }

        foreach ($chain as $c) {
            $verified = $facts[$c->id][ContractVerifiedFact::LAST_INTERMENT] ?? null;
            if ($verified !== null) {
                $dates[] = Carbon::parse($verified)->startOfDay();
            }
        }

        return $dates === [] ? null : collect($dates)->max();
    }

    // ── Quote ────────────────────────────────────────────────────────────

    /**
     * Price a renewal. Read-only; renew() calls this again inside its
     * transaction, so the preview and the write can never disagree.
     *
     * @param  array{add_deceased?: bool, term_years?: int, payment_date?: string|null, interment_date?: string|null, fees?: array<int, array{fee_type: string, amount: float|string, description?: string|null}>}  $input
     * @return array<string, mixed>
     */
    public function quote(Contract $source, array $input): array
    {
        $source->loadMissing('plot');
        $kind = ! empty($input['add_deceased']) ? self::KIND_NEW_DECEASED : self::KIND_RENEW_ONLY;
        $termYears = (int) ($input['term_years'] ?? 10);
        $effective = Carbon::parse($input['payment_date'] ?? now()->toDateString())->startOfDay();
        $interment = ! empty($input['interment_date']) ? Carbon::parse($input['interment_date'])->startOfDay() : null;

        $chain = $this->chain($source);
        $facts = $this->facts($chain);
        $latest = $this->latestActive($chain);

        $blockers = [];
        $needs = [];
        $addNeed = function (string $fact, Contract $on) use (&$needs): void {
            $needs[$fact.'|'.$on->id] = [
                'fact' => $fact,
                'label' => self::FACT_LABELS[$fact],
                'contract_id' => $on->id,
                'contract_number' => $on->contract_number,
                'current_value' => null,
            ];
        };

        if ($latest !== null && $latest->id !== $source->id) {
            $blockers[] = [
                'code' => 'SUPERSEDED',
                'message' => "A newer cycle ({$latest->contract_number}) already continues this contract. Open it instead.",
                'contract_id' => $latest->id,
            ];
        } elseif (! $this->isReleasedCycle($source)) {
            $blockers[] = ['code' => 'NOT_RELEASED', 'message' => 'Only a released contract can be renewed.'];
        }

        $plot = $source->plot;
        if ($plot === null) {
            $blockers[] = ['code' => 'NO_PLOT', 'message' => 'Assign a plot before renewing this contract.'];
        }

        // ── Rental at the ordinance rate in force ──
        $lotType = $plot?->lot_type === 'family' ? 'family' : 'individual';
        $area = $lotType === 'family' ? (float) $plot?->capacity : null;
        $annual = self::cents((new RentalComputationService())->computeForwardRenewal($lotType, $area, $termYears)['annual']);
        $gross = $annual * $termYears;

        $paidThrough = $latest ? $this->paidThroughOf($latest, $facts) : null;
        if ($latest && $paidThrough === null) {
            $addNeed(ContractVerifiedFact::PAID_THROUGH, $latest);
        }

        $begin = null;
        $end = null;
        $creditYears = 0;
        $carriedYears = 0;
        $credit = 0;
        $sources = [];
        $coverage = [];
        $lastInterment = null;
        $earliestInterment = null;

        if ($kind === self::KIND_RENEW_ONLY) {
            if ($paidThrough !== null) {
                // Active coverage is extended from where it ends; lapsed
                // coverage restarts today and the gap is not billed.
                $begin = $paidThrough->greaterThan($effective) ? $paidThrough->copy() : $effective->copy();
                $end = $begin->copy()->addYears($termYears);
                $coverage[] = ['from' => $begin->toDateString(), 'to' => $end->toDateString(), 'annual_rate' => $annual / 100, 'kind' => 'purchased'];
            }
        } else {
            $lastInterment = $this->lastInterment($chain, $facts);
            if ($lastInterment === null) {
                $addNeed(ContractVerifiedFact::LAST_INTERMENT, $chain->first());
            } else {
                $earliestInterment = $lastInterment->copy()->addYears(self::REOPEN_YEARS);
            }

            if ($interment === null) {
                $blockers[] = ['code' => 'INTERMENT_DATE_REQUIRED', 'message' => 'Enter the interment date of the new deceased.'];
            } elseif ($earliestInterment !== null && $interment->lessThan($earliestInterment)) {
                $blockers[] = [
                    'code' => 'REOPEN_TOO_EARLY',
                    'message' => 'The grave can be reopened only '.self::REOPEN_YEARS.' years after the last interment ('
                        .$lastInterment->toDateString().'). Earliest interment date: '.$earliestInterment->toDateString().'.',
                ];
            }

            if ($plot !== null && $plot->remaining_capacity <= 0) {
                $blockers[] = [
                    'code' => 'PLOT_FULL',
                    'message' => 'Plot has reached its maximum capacity ('.$plot->occupant_count.'/'.$plot->capacity.' occupied). Cannot add another deceased person.',
                ];
            }

            if ($interment !== null) {
                $begin = $interment->copy();
                $naturalEnd = $begin->copy()->addYears($termYears);
                $end = $naturalEnd->copy();
                $coverage[] = ['from' => $begin->toDateString(), 'to' => $naturalEnd->toDateString(), 'annual_rate' => $annual / 100, 'kind' => 'purchased'];

                if ($paidThrough !== null && $paidThrough->greaterThan($begin)) {
                    $standing = $this->standingCoverage($chain, $facts);
                    $byId = $chain->keyBy('id');

                    for ($year = $begin->year; $year < $paidThrough->year; $year++) {
                        $period = collect($standing)->last(fn (array $p) => (int) substr($p['from'], 0, 4) <= $year && $year < (int) substr($p['to'], 0, 4));
                        $owner = $byId->get($period['source'] ?? '') ?? $latest;
                        $applied = $year < $begin->year + $termYears;

                        if ($applied && ($period === null || $period['rate'] === null)) {
                            $addNeed(ContractVerifiedFact::ANNUAL_RATE, $owner);

                            continue;
                        }

                        if ($applied) {
                            $creditYears++;
                            $credit += $period['rate'];
                            $sources[$owner->id.'|'.$period['rate']] ??= [
                                'contract_id' => $owner->id,
                                'contract_number' => $owner->contract_number,
                                'annual_rate' => $period['rate'] / 100,
                                'years' => 0,
                                'amount' => 0,
                            ];
                            $sources[$owner->id.'|'.$period['rate']]['years']++;
                            $sources[$owner->id.'|'.$period['rate']]['amount'] += $period['rate'];
                        } else {
                            // Prepaid beyond the new term: carried forward at its own rate.
                            $carriedYears++;
                            $from = $naturalEnd->copy()->year($year);
                            $to = $year + 1 >= $paidThrough->year ? $paidThrough->copy() : $naturalEnd->copy()->year($year + 1);
                            $coverage[] = [
                                'from' => $from->toDateString(),
                                'to' => $to->toDateString(),
                                'annual_rate' => $period && $period['rate'] !== null ? $period['rate'] / 100 : null,
                                'source_contract_id' => $owner->id,
                                'kind' => 'carried',
                            ];
                        }
                    }

                    if ($paidThrough->greaterThan($naturalEnd)) {
                        $end = $paidThrough->copy();
                    }
                }
            }
        }

        // The credit can never exceed the rental it is applied to.
        $creditCapped = $credit > $gross;
        $credit = min($credit, $gross);

        $fees = [];
        $feesTotal = 0;
        foreach ($input['fees'] ?? [] as $fee) {
            $amount = self::cents($fee['amount']);
            $feesTotal += $amount;
            $fees[] = [
                'fee_type' => $fee['fee_type'],
                'amount' => $amount / 100,
                'description' => $fee['description'] ?? null,
            ];
        }

        $rentalDue = $gross - $credit;
        $totalDue = $rentalDue + $feesTotal;
        $needs = array_values($needs);

        return [
            'kind' => $kind,
            'ready' => $blockers === [] && $needs === [] && $begin !== null,
            'blockers' => $blockers,
            'needs_verification' => $needs,
            'term_years' => $termYears,
            'effective_date' => $effective->toDateString(),
            'term' => ['begin' => $begin?->toDateString(), 'end' => $end?->toDateString()],
            'paid_through' => $paidThrough?->toDateString(),
            'last_interment' => $lastInterment?->toDateString(),
            'earliest_interment' => $earliestInterment?->toDateString(),
            'annual_rate' => $annual / 100,
            'gross_rental' => $gross / 100,
            'credit_years' => $creditYears,
            'credit' => $credit / 100,
            'credit_capped' => $creditCapped,
            'credit_sources' => array_values(array_map(
                fn (array $s) => ['amount' => $s['amount'] / 100] + $s,
                $sources,
            )),
            'carried_years' => $carriedYears,
            'rental_due' => $rentalDue / 100,
            'fees' => $fees,
            'fees_total' => $feesTotal / 100,
            'total_due' => $totalDue / 100,
            'breakdown' => $this->breakdown($termYears, $annual, $gross, $creditYears, $credit, $feesTotal, $totalDue),
            'coverage_periods' => $coverage,
        ];
    }

    private function breakdown(int $years, int $annual, int $gross, int $creditYears, int $credit, int $fees, int $total): string
    {
        $parts = [$years.' yrs × '.Money::format($annual / 100).' = '.Money::format($gross / 100)];
        if ($credit > 0) {
            $parts[] = '− '.Money::format($credit / 100).' prepaid credit ('.$creditYears.' yrs)';
        }
        if ($fees > 0) {
            $parts[] = '+ '.Money::format($fees / 100).' additional fees';
        }

        return implode(' ', $parts).' = '.Money::format($total / 100);
    }

    /** Released, or an imported historical cycle that has its plot (assumed historically released). */
    public function isReleasedCycle(Contract $c): bool
    {
        if ($c->status === Contract::STATUS_CANCELLED) {
            return false;
        }

        return $c->isHistoricalImportCycle()
            ? $c->plot_id !== null
            : $c->status === Contract::STATUS_RELEASED;
    }

    // ── Write ────────────────────────────────────────────────────────────

    /**
     * Create the renewal contract and settle it, atomically.
     *
     * @param  array<string, mixed>  $input  validated request payload
     * @return array{contract: Contract, replayed: bool}
     *
     * @throws RenewalRejected when the renewal cannot proceed
     */
    public function renew(Contract $source, array $input, ?User $user): array
    {
        $key = (string) $input['idempotency_key'];

        try {
            return DB::transaction(function () use ($source, $input, $user, $key): array {
                // Serialises concurrent confirmations for the same contract.
                $locked = Contract::query()->lockForUpdate()->findOrFail($source->id);

                if ($replay = Contract::where('renewal_request_key', $key)->first()) {
                    return ['contract' => $replay, 'replayed' => true];
                }

                $quote = $this->quote($locked, $input);

                if (! $quote['ready']) {
                    $first = $quote['blockers'][0] ?? null;
                    throw new RenewalRejected(
                        $first['message'] ?? 'Needs verification: '.implode(', ', array_column($quote['needs_verification'], 'label')).'.',
                        $first['code'] ?? 'NEEDS_VERIFICATION',
                        ($first['code'] ?? null) === 'SUPERSEDED' ? 409 : 422,
                        $quote,
                    );
                }

                // The clerk confirmed a specific total; if coverage, rates or
                // fees moved since the preview, they must review the new one.
                if (self::cents($input['expected_total_due']) !== self::cents($quote['total_due'])) {
                    throw new RenewalRejected(
                        'The amount due changed since the preview. Review the updated breakdown and confirm again.',
                        'QUOTE_CHANGED',
                        409,
                        $quote,
                    );
                }

                $settledByCredit = self::cents($quote['total_due']) === 0;
                if (! $settledByCredit && blank($input['receipt_number'] ?? null)) {
                    throw new RenewalRejected('An OR number is required to record the renewal payment.', 'OR_REQUIRED', 422, $quote);
                }

                $this->applyClientEdits($locked, $input);

                return ['contract' => $this->createCycle($locked, $input, $quote, $user, $key, $settledByCredit), 'replayed' => false];
            });
        } catch (UniqueConstraintViolationException $e) {
            // Lost a race on renewal_request_key: the other request created it.
            $replay = Contract::where('renewal_request_key', $key)->first();
            if (! $replay) {
                throw $e;
            }

            return ['contract' => $replay, 'replayed' => true];
        }
    }

    private function createCycle(Contract $source, array $input, array $quote, ?User $user, string $key, bool $settledByCredit): Contract
    {
        $newDeceased = $quote['kind'] === self::KIND_NEW_DECEASED;
        $previous = $source->deceasedRecord;
        $previousName = $previous?->full_name ?? $source->deceased_name_new ?? $source->deceased_name_old;
        $previousDod = $previous?->date_of_death ?? $source->died_on_new ?? $source->died_on_old;

        $deceased = $newDeceased ? $this->deceasedAttributes($input) : null;
        $id = 'ctr-'.Str::uuid();
        $coverage = array_map(
            fn (array $p) => $p + ['source_contract_id' => $id],
            $quote['coverage_periods'],
        );

        $contract = Contract::create([
            'id' => $id,
            'contract_number' => $this->newContractNumber(),
            'client_id' => $source->client_id,
            'plot_id' => $source->plot_id,
            'space_number' => $source->space_number,
            'contract_date' => $quote['effective_date'],
            'contract_type' => 'renewal',
            'renewed_from_contract_id' => $source->id,
            'renewal_kind' => $quote['kind'],
            'term_years' => $quote['term_years'],
            'rental_annual_rate' => $quote['annual_rate'],
            'gross_rental' => $quote['gross_rental'],
            'prepaid_credit_years' => $quote['credit_years'],
            'prepaid_credit_amount' => $quote['credit'],
            'prepaid_credit_sources' => $quote['credit_sources'] ?: null,
            'coverage_periods' => $coverage,
            'renewal_request_key' => $key,
            'commencement_date' => $quote['term']['begin'],
            'expiration_date' => $quote['term']['end'],
            // What is actually payable for the rental: gross less prepaid credit.
            'total_amount' => $quote['rental_due'],
            'additional_fees_total' => $quote['fees_total'],
            'amount_paid' => $quote['total_due'],
            'balance_remaining' => 0,
            'payment_type' => 'cash',
            'ordinance_period' => '2013_present',
            'lot_type' => $source->lot_type,
            'lot_view' => $source->lot_view,
            'lot_area' => $source->lot_area,
            'dimension' => $source->dimension,
            'lot_count' => $source->lot_count ?? 1,
            'location' => $source->location,
            'status' => Contract::STATUS_PAID,
            'term_status' => 'active',
            'renewal_count' => (int) $source->renewal_count + 1,
            'prepared_by' => $user?->id ?? $source->prepared_by,
            'prepared_by_name' => $user?->name ?? $source->prepared_by_name,
            'prepared_by_title' => $source->prepared_by_title,
            'deceased_name_new' => $newDeceased ? $deceased['full_name'] : $previousName,
            'died_on_new' => $newDeceased ? $deceased['date_of_death'] : $previousDod,
            'deceased_name_old' => $newDeceased ? $previousName : null,
            'died_on_old' => $newDeceased ? $previousDod : null,
            'or_number' => $settledByCredit ? null : $input['receipt_number'],
            'date_paid' => $quote['effective_date'],
            'collected_by' => $input['collected_by'] ?? $user?->id,
        ]);

        foreach ($quote['fees'] as $fee) {
            ContractAdditionalFee::create([
                'id' => 'cfee-'.Str::uuid(),
                'contract_id' => $contract->id,
                'fee_type' => $fee['fee_type'],
                'amount' => $fee['amount'],
                'description' => $fee['description'],
                'added_by' => $user?->id,
            ]);
        }

        if ($newDeceased) {
            [$status, $verified] = DeceasedRecord::deriveStatus(
                $deceased['full_name'], $deceased['first_name'], $deceased['last_name'],
                $deceased['date_of_birth'], $deceased['date_of_death'],
            );
            DeceasedRecord::create($deceased + [
                'id' => 'dr-'.Str::uuid(),
                'contract_id' => $contract->id,
                'interment_date' => $input['interment_date'],
                'sort_order' => DeceasedRecord::whereIn('contract_id', $this->chain($source)->pluck('id'))->count(),
                'data_status' => $status,
                'is_verified' => $verified,
            ]);
        }

        $clientContacts = array_filter([
            'contact_numbers' => $input['client_contact_numbers'] ?? [],
            'emails' => $input['client_emails'] ?? [],
        ], static fn (array $v): bool => $v !== []);

        $note = $quote['term_years'].' yrs'.($quote['credit_years'] > 0
            ? ', '.$quote['credit_years'].' prepaid yrs credited ('.Money::format($quote['credit']).')'
            : '');

        // A fully credited renewal still gets a ₱0 settlement entry (no OR,
        // not cash) so the cycle carries its informants and an audit trail.
        Payment::create([
            'id' => 'pay-'.Str::uuid(),
            'contract_id' => $contract->id,
            'amount' => $quote['total_due'],
            'payment_date' => $quote['effective_date'],
            'payment_method' => $settledByCredit ? 'other' : ($input['payment_method'] ?? 'cash'),
            'receipt_number' => $settledByCredit ? null : $input['receipt_number'],
            'collected_by' => $input['collected_by'] ?? $user?->id,
            'informants' => $input['informants'] ?? null,
            'client_contacts' => $clientContacts !== [] ? $clientContacts : null,
            'notes' => ($settledByCredit ? 'Renewal settled by prepaid credit — no cash collected' : 'Renewal payment')
                .' ('.$note.')'.(($input['notes'] ?? null) ? ': '.$input['notes'] : ''),
        ]);

        return $contract->refresh();
    }

    /** @return array{full_name: ?string, first_name: string, last_name: string, middle_initial: ?string, gender: ?string, date_of_birth: ?string, date_of_death: ?string} */
    private function deceasedAttributes(array $input): array
    {
        $first = trim((string) ($input['deceased_first_name'] ?? ''));
        $last = trim((string) ($input['deceased_last_name'] ?? ''));
        $rawMiddle = (string) ($input['deceased_middle_initial'] ?? '');
        $mi = NameFormat::middle($rawMiddle);
        $full = trim($mi !== '' ? "{$first} {$mi} {$last}" : "{$first} {$last}");

        return [
            'full_name' => $full === '' ? null : $full,
            'first_name' => $first,
            'last_name' => $last,
            'middle_initial' => $rawMiddle ?: null,
            'gender' => $input['deceased_gender'] ?? null,
            'date_of_birth' => $input['deceased_date_of_birth'] ?? null,
            'date_of_death' => $input['deceased_date_of_death'] ?? null,
        ];
    }

    /** Client edits from the renew form — the client is shared by every cycle in the chain. */
    private function applyClientEdits(Contract $source, array $input): void
    {
        $attributes = array_intersect_key($input, array_flip(['full_name', 'address', 'contact_number', 'email']));
        if ($source->client && $attributes !== []) {
            $source->client->update($attributes);
        }

        if ($source->inquiry_id && ! empty($input['client']) && ($inquiry = Inquiry::find($source->inquiry_id))) {
            $c = $input['client'];
            $inquiry->update(array_filter([
                'inquirer_last_name' => $c['last_name'] ?? null,
                'inquirer_first_name' => $c['first_name'] ?? null,
                'inquirer_middle_initial' => $c['middle_initial'] ?? null,
                'inquirer_gender' => $c['gender'] ?? null,
                'contact_number' => $c['contact_number'] ?? null,
                'email' => $c['email'] ?? null,
                'informant_address_no' => $c['address_no'] ?? null,
                'informant_address_street' => $c['street'] ?? null,
                'informant_address_town' => $c['municipality'] ?? null,
                'informant_address_brgy' => $c['barangay'] ?? null,
            ], static fn ($v) => $v !== null));
        }
    }

    private function newContractNumber(): string
    {
        do {
            $number = 'HMC-'.now()->year.'-'.random_int(1000, 9999);
        } while (Contract::where('contract_number', $number)->exists());

        return $number;
    }

    // ── History ──────────────────────────────────────────────────────────

    /**
     * Contract & Renewal History rows for the whole chain, newest first —
     * identical from any cycle's workspace apart from `is_current`.
     *
     * @return array<int, array<string, mixed>>
     */
    public function history(Contract $current, ContractWorkspaceService $workspace): array
    {
        $chain = $this->chain($current);
        $paid = Payment::whereIn('contract_id', $chain->pluck('id'))
            ->selectRaw('contract_id, sum(amount) as total')->groupBy('contract_id')->pluck('total', 'contract_id');

        return $chain->reverse()->values()->map(function (Contract $c) use ($current, $workspace, $paid): array {
            $historical = $c->isHistoricalImportCycle();

            return [
                'id' => $c->id,
                'contract_number' => $c->contract_number,
                'cycle_type' => match (true) {
                    $c->renewal_kind === self::KIND_NEW_DECEASED => 'renew_new_deceased',
                    $c->renewal_kind === self::KIND_RENEW_ONLY => 'renew_only',
                    default => 'original',
                },
                'is_historical_import' => $historical,
                'term_begin' => $c->commencement_date?->toDateString(),
                'term_end' => $c->expiration_date?->toDateString(),
                'amount_paid' => (float) ($paid[$c->id] ?? $c->amount_paid),
                'prepaid_credit' => (float) $c->prepaid_credit_amount,
                'or_number' => $c->or_number,
                'status' => $c->status,
                'status_label' => $this->statusLabel($c, $historical, $workspace),
                'is_current' => $c->id === $current->id,
            ];
        })->all();
    }

    private function statusLabel(Contract $c, bool $historical, ContractWorkspaceService $workspace): string
    {
        if ($c->status === Contract::STATUS_CANCELLED) {
            return 'Cancelled';
        }

        if ($historical) {
            return $c->plot_id !== null ? 'Released · Historical' : 'Historical · Plot not assigned';
        }

        $label = [
            Contract::STATUS_PAID => 'Paid',
            Contract::STATUS_PENDING_APPROVAL => 'Awaiting approval',
            Contract::STATUS_APPROVED => 'Approved',
            Contract::STATUS_RELEASED => 'Released',
            Contract::STATUS_RENTAL_COMPUTED => 'Unpaid',
            Contract::STATUS_DRAFT => 'Draft',
        ][$c->status] ?? ucfirst(str_replace('_', ' ', (string) $c->status));

        $next = [
            'edit_contract' => 'Contract details next',
            'assign_plot' => 'Plot next',
            'record_payment' => 'Payment next',
            'generate_contract' => 'Print next',
            'approve_treasurer' => 'Treasurer approval next',
            'approve_mayor' => 'Mayor approval next',
            'finalize_release' => 'Release next',
        ][$workspace->nextActionFor($c)['key'] ?? ''] ?? null;

        return $next ? $label.' · '.$next : $label;
    }

    /** Exact centavos from a decimal amount (string or float from a decimal column). */
    public static function cents(float|int|string|null $amount): int
    {
        return (int) round(((float) $amount) * 100);
    }
}
