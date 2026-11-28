<?php

namespace App\Models;

use App\Models\Burial;
use App\Models\ContractAdditionalFee;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Carbon;

class Contract extends Model
{
    use HasFactory;

    public const STATUS_DRAFT = 'draft';
    public const STATUS_FOR_PLOT_ASSIGNMENT = 'for_plot_assignment';
    public const STATUS_PERMIT_ISSUED = 'permit_issued';
    public const STATUS_RENTAL_COMPUTED = 'rental_computed';
    public const STATUS_PAID = 'paid';
    public const STATUS_PENDING_APPROVAL = 'pending_approval';
    public const STATUS_APPROVED = 'approved';
    public const STATUS_RELEASED = 'released';
    public const STATUS_CANCELLED = 'cancelled';

    /**
     * Values of the `assignment_status` column, written when a plot is
     * attached from the Contract workspace. `verified` is only reachable by
     * re-checking an assignment in place — there is no separate verify screen.
     */
    public const ASSIGNMENT_ASSIGNED = 'assigned';
    public const ASSIGNMENT_UNASSIGNED = 'unassigned';
    public const ASSIGNMENT_VERIFIED = 'verified';

    /** First assignments and records detached while redrawing a plot. */
    public function scopeAwaitingPlotMatch(Builder $query): void
    {
        $query->whereNull('plot_id')->where(function (Builder $pending): void {
            $pending->where('status', self::STATUS_FOR_PLOT_ASSIGNMENT)
                ->orWhere('assignment_status', self::ASSIGNMENT_UNASSIGNED);
        });
    }

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id',
        'contract_number',
        'client_id',
        'plot_id',
        'space_number',
        'inquiry_id',
        'contract_date',
        'contract_type',
        'renewed_from_contract_id',
        'renewal_kind',
        'term_years',
        'rental_annual_rate',
        'gross_rental',
        'prepaid_credit_years',
        'prepaid_credit_amount',
        'prepaid_credit_sources',
        'coverage_periods',
        'renewal_request_key',
        'commencement_date',
        'original_commencement_date',
        'original_expiration_date',
        'expiration_date',
        'total_amount',
        'payment_type',
        'ordinance_period',
        'lot_type',
        'lot_view',
        'lot_area',
        'dimension',
        'status',
        'term_status',
        'renewal_count',
        'workflow_reset_at',
        'prepared_by',
        'prepared_by_name',
        'prepared_by_title',
        'approved_by_superadmin_at',
        'death_certificate_number',
        'approved_by_treasurer_at',
        'approved_by_mayor_at',
        'reapproved_by_treasurer_at',
        'reapproved_by_mayor_at',
        'amount_paid',
        'balance_remaining',
        'additional_fees_total',
        'lot_count',
        'location',
        'legacy_plot_location',
        'deceased_name_new',
        'deceased_name_old',
        'died_on_new',
        'died_on_old',
        'born_on_new',
        'or_number',
        'date_paid',
        'collected_by',
        'import_batch_id',
        'historical_occupancy_confirmed',
        'assignment_status',
        'assigned_at',
        'assigned_by',
        'verified_at',
        'verified_by',
    ];

    protected function casts(): array
    {
        return [
            'historical_occupancy_confirmed' => 'boolean',
            'contract_date' => 'date',
            'term_years' => 'integer',
            'rental_annual_rate' => 'float',
            'gross_rental' => 'float',
            'prepaid_credit_years' => 'integer',
            'prepaid_credit_amount' => 'float',
            'prepaid_credit_sources' => 'array',
            'coverage_periods' => 'array',
            'commencement_date' => 'date',
            'original_commencement_date' => 'date',
            'original_expiration_date' => 'date',
            'expiration_date' => 'date',
            'total_amount' => 'float',
            'amount_paid' => 'float',
            'balance_remaining' => 'float',
            'lot_area' => 'float',
            'lot_count' => 'integer',
            'died_on_new' => 'date',
            'died_on_old' => 'date',
            'born_on_new' => 'date',
            'date_paid' => 'date',
            'approved_by_superadmin_at' => 'datetime',
            'approved_by_treasurer_at' => 'datetime',
            'approved_by_mayor_at' => 'datetime',
            'reapproved_by_treasurer_at' => 'datetime',
            'reapproved_by_mayor_at' => 'datetime',
            'workflow_reset_at' => 'datetime',
            'assigned_at' => 'datetime',
            'verified_at' => 'datetime',
            'additional_fees_total' => 'float',
        ];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function importBatch(): BelongsTo
    {
        return $this->belongsTo(ImportBatch::class, 'import_batch_id');
    }

    public function preparedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'prepared_by');
    }

    public function plot(): BelongsTo
    {
        return $this->belongsTo(Plot::class);
    }

    public function inquiry(): BelongsTo
    {
        return $this->belongsTo(Inquiry::class);
    }

    public function payments(): HasMany
    {
        return $this->hasMany(Payment::class);
    }

    public function burials(): HasMany
    {
        return $this->hasMany(Burial::class);
    }

    public function installmentSchedules(): HasMany
    {
        return $this->hasMany(InstallmentSchedule::class);
    }

    public function burialPermit(): HasOne
    {
        return $this->hasOne(BurialPermit::class);
    }

    public function deceasedRecords(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(DeceasedRecord::class)->orderBy('sort_order');
    }

    public function deceasedRecord(): \Illuminate\Database\Eloquent\Relations\HasOne
    {
        return $this->hasOne(DeceasedRecord::class)->latest('sort_order');
    }

    public function assignedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_by');
    }

    public function verifiedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'verified_by');
    }

    public function additionalFees(): HasMany
    {
        return $this->hasMany(ContractAdditionalFee::class);
    }

    /** The contract this one renews (null = root of its renewal chain). */
    public function predecessor(): BelongsTo
    {
        return $this->belongsTo(self::class, 'renewed_from_contract_id');
    }

    /** Renewal cycles started from this contract. */
    public function successors(): HasMany
    {
        return $this->hasMany(self::class, 'renewed_from_contract_id');
    }

    public function verifiedFacts(): HasMany
    {
        return $this->hasMany(ContractVerifiedFact::class);
    }

    /**
     * True when a newer, non-cancelled cycle already renews this contract —
     * it can then no longer be renewed itself. Reads the
     * `active_successor_count` withCount column when a list query loaded it.
     */
    public function hasActiveSuccessor(): bool
    {
        if (array_key_exists('active_successor_count', $this->attributes)) {
            return (int) $this->attributes['active_successor_count'] > 0;
        }

        return $this->successors()->where('status', '!=', self::STATUS_CANCELLED)->exists();
    }

    /** A renewal cycle rides on its chain's burial space; only the root occupies it. */
    public function isRenewalCycle(): bool
    {
        return $this->renewed_from_contract_id !== null;
    }

    /**
     * Financial model — the single source of truth for the Contract Workspace
     * and the Balances tab:
     *   Total Due   = total_amount + additional_fees_total
     *   Amount Paid = sum of recorded payments (falls back to the denormalized
     *                 amount_paid column when no Payment rows exist — imported rows)
     *   Balance     = max(Total Due - Amount Paid, 0)
     * Imported rows can have total_amount=0 while payments exist — the original
     * price is unknown, not free, so the stored balance is reported instead.
     *
     * Reads `payments_sum_amount` when the query used withSum('payments',
     * 'amount') (list endpoints), otherwise the payments relation.
     *
     * @return array{total_amount: float, additional_fees_total: float, total_due: float, amount_paid: float, total_due_known: bool, balance: float}
     */
    public function balanceSummary(): array
    {
        $paymentsSum = array_key_exists('payments_sum_amount', $this->attributes)
            ? $this->attributes['payments_sum_amount']
            : ($this->payments->isNotEmpty() ? $this->payments->sum('amount') : null);

        $amountPaid = $paymentsSum !== null ? (float) $paymentsSum : (float) $this->amount_paid;
        $totalAmount = (float) $this->total_amount;
        $feesTotal = (float) ($this->additional_fees_total ?? 0);
        $totalDue = $totalAmount + $feesTotal;
        $totalDueKnown = $totalAmount > 0 || $amountPaid <= 0;

        return [
            'total_amount' => $totalAmount,
            'additional_fees_total' => $feesTotal,
            'total_due' => $totalDue,
            'amount_paid' => $amountPaid,
            'total_due_known' => $totalDueKnown,
            'balance' => $totalDueKnown ? max(0, $totalDue - $amountPaid) : (float) $this->balance_remaining,
        ];
    }

    /**
     * Recompute the paid / remaining amounts from the recorded payments.
     * Includes additional fees in the effective amount due.
     */
    public function refreshPaymentTotals(): void
    {
        $paid = (float) $this->payments()->sum('amount');
        $this->amount_paid = $paid;
        $this->balance_remaining = max(0, (float) $this->total_amount + (float) $this->additional_fees_total - $paid);
        $this->save();
        $this->autoAdvanceStatus();
    }

    /**
     * Auto-advance the contract status based on current data.
     *
     * This is the single source of truth for data-driven status transitions.
     * Uses the SAME stage-completion rules as ContractWorkspaceService to
     * ensure the database status always matches the workspace UI.
     *
     * Called from refreshPaymentTotals(), data-mutation controllers
     * (ContractController, AssignPlotController), and read-only endpoints
     * (workspace GET, ContractEditController).
     *
     * Status flow:
     *   for_plot_assignment → draft          (plot stage complete)
     *   draft → rental_computed              (contract + plot stages complete)
     *
     * rental_computed → paid is intentionally NOT auto-applied here: only an
     * explicit payment that settles the balance marks the contract paid
     * (PaymentController).
     */
    public function autoAdvanceStatus(): void
    {
        $this->loadMissing(['client', 'deceasedRecords', 'plot']);

        $contractComplete = $this->isContractStageComplete();
        $plotComplete = $this->isPlotStageComplete();

        // Phase 1: for_plot_assignment → draft (plot stage complete)
        if ($this->status === self::STATUS_FOR_PLOT_ASSIGNMENT && $plotComplete) {
            if ($this->canTransitionTo(self::STATUS_DRAFT)) {
                $this->markDraft();
                $this->refresh();
            }
        }

        // Phase 2: draft → rental_computed (contract + plot stages complete)
        if ($this->status === self::STATUS_DRAFT && $contractComplete && $plotComplete) {
            if ($this->canTransitionTo(self::STATUS_RENTAL_COMPUTED)) {
                $this->markRentalComputed();
                $this->refresh();
            }
        }
    }

    /**
     * Contract stage: client + deceased information.
     *
     * Mirrors ContractWorkspaceService::contractStage().
     * Complete if ANY of: client name, address, deceased name, or date of death has data.
     */
    private function isContractStageComplete(): bool
    {
        $hasClient = $this->client_id !== null
            && trim($this->client?->full_name ?? '') !== '';
        $hasAddress = trim($this->client?->address ?? '') !== '';
        $hasDeceased = trim($this->deceased_record?->full_name ?? $this->deceased_name_new ?? '') !== '';
        $hasDod = $this->deceased_record?->date_of_death !== null
            || $this->died_on_new !== null
            || $this->died_on_old !== null;

        return $hasClient || $hasAddress || $hasDeceased || $hasDod;
    }

    /**
     * Plot stage: plot assignment.
     *
     * Mirrors ContractWorkspaceService::plotStage().
     */
    private function isPlotStageComplete(): bool
    {
        return $this->plot_id !== null && $this->plot !== null;
    }

    /**
     * Add an additional fee (penalty, surcharge, adjustment) to this contract.
     *
     * Updates the fees total and refreshes payment totals. If the contract
     * was settled (paid / approved / released), the new balance reverts it
     * to rental_computed so the Cemetery Admin can collect the outstanding amount;
     * approval timestamps are preserved.
     */
    public function addFee(string $feeType, float $amount, ?string $description, ?string $addedBy): ContractAdditionalFee
    {
        $fee = ContractAdditionalFee::create([
            'id' => 'cfee-'.\Illuminate\Support\Str::uuid(),
            'contract_id' => $this->id,
            'fee_type' => $feeType,
            'amount' => $amount,
            'description' => $description,
            'added_by' => $addedBy,
        ]);

        $this->additional_fees_total = $this->additionalFees()->sum('amount');
        $this->save();

        $this->refreshPaymentTotals();

        if (in_array($this->status, [self::STATUS_PAID, self::STATUS_APPROVED, self::STATUS_RELEASED], true)
            && $this->balance_remaining > 0
            && $this->canTransitionTo(self::STATUS_RENTAL_COMPUTED)
        ) {
            $this->markRentalComputed();

            // The reopened balance needs a fresh Treasurer/Mayor signature.
            // The ORIGINAL approved_by_*_at stays as permanent audit history;
            // only the re-approval slate is cleared, so approveTreasurer()/
            // approveMayor() do not immediately refuse as "already recorded"
            // on the next round (and a third round works the same way).
            $this->reapproved_by_treasurer_at = null;
            $this->reapproved_by_mayor_at = null;
            $this->save();
        }

        return $fee;
    }

    private const TRANSITIONS = [
        self::STATUS_DRAFT => [self::STATUS_FOR_PLOT_ASSIGNMENT],
        self::STATUS_PERMIT_ISSUED => [self::STATUS_DRAFT],
        self::STATUS_RENTAL_COMPUTED => [self::STATUS_DRAFT, self::STATUS_PERMIT_ISSUED, self::STATUS_PAID, self::STATUS_APPROVED, self::STATUS_RELEASED],
        self::STATUS_PAID => [self::STATUS_PERMIT_ISSUED, self::STATUS_RENTAL_COMPUTED],
        self::STATUS_PENDING_APPROVAL => [self::STATUS_RENTAL_COMPUTED, self::STATUS_PAID],
        self::STATUS_APPROVED => [self::STATUS_PENDING_APPROVAL, self::STATUS_FOR_PLOT_ASSIGNMENT],
        self::STATUS_RELEASED => [self::STATUS_APPROVED, self::STATUS_FOR_PLOT_ASSIGNMENT],
    ];

    /**
     * Transition the contract to a new lifecycle status.
     *
     * @throws \RuntimeException when the transition is not legal
     */
    private function transition(string $target): void
    {
        if ($this->status === $target) {
            return;
        }

        if (! $this->canTransitionTo($target)) {
            throw new \RuntimeException(
                "Cannot move contract {$this->id} from status '{$this->status}' to '{$target}'."
            );
        }

        $this->status = $target;
        $this->save();
    }

    public function canTransitionTo(string $target): bool
    {
        return in_array($this->status, self::TRANSITIONS[$target] ?? [], true);
    }

    public function markPermitIssued(): void
    {
        $this->transition(self::STATUS_PERMIT_ISSUED);
    }

    public function markRentalComputed(): void
    {
        $this->transition(self::STATUS_RENTAL_COMPUTED);
    }

    public function markPaid(): void
    {
        $this->transition(self::STATUS_PAID);
    }

    public function submitForApproval(): void
    {
        $this->transition(self::STATUS_PENDING_APPROVAL);
    }

    public function markApproved(): void
    {
        $this->transition(self::STATUS_APPROVED);
    }

    public function markReleased(): void
    {
        $this->transition(self::STATUS_RELEASED);
    }

    /**
     * Transition from for_plot_assignment to draft after plot is assigned.
     */
    public function markDraft(): void
    {
        $this->transition(self::STATUS_DRAFT);
    }

    public function isReleased(): bool
    {
        return $this->status === self::STATUS_RELEASED;
    }

    /**
     * True while the contract is still on its original imported historical
     * cycle (import provenance with no system renewal/workflow reset yet).
     *
     * import_batch_id is permanent audit provenance — it must NOT force
     * every future cycle to remain historical. workflow_reset_at is set by
     * renew() and marks the start of a current-system workflow cycle.
     */
    public function isHistoricalImportCycle(): bool
    {
        return $this->import_batch_id !== null && $this->workflow_reset_at === null;
    }

    /**
     * True once the contract is on a current-system workflow cycle
     * (either never imported, or imported and subsequently renewed).
     */
    public function isCurrentWorkflowCycle(): bool
    {
        return ! $this->isHistoricalImportCycle();
    }

    /**
     * Minimum age of a contract (in years) before it may be renewed.
     */
    public const RENEWAL_YEARS = 10;

    /**
     * The earliest date this contract may be renewed: 10 years after the
     * contract date. renew() resets contract_date to the renewal payment
     * date, so the gate naturally re-applies 10 years after each cycle.
     */
    public function renewalAvailableAt(): ?Carbon
    {
        return $this->contract_date?->copy()->addYears(self::RENEWAL_YEARS);
    }


    /**
     * "Due for renewal": 10 years have passed since the contract was made.
     * Drives the dashboard count, Renewals filters and the next-action
     * suggestion — NOT permission: a Renew Only is allowed anytime.
     * Rows without a contract_date (legacy) are not blocked.
     */
    public function isRenewalUnlocked(): bool
    {
        $availableAt = $this->renewalAvailableAt();

        return $availableAt === null || ! $availableAt->isFuture();
    }

    /**
     * Query-side mirror of {@see isRenewalUnlocked()}: the 10-year gate has
     * passed (rows with no contract_date are legacy and never blocked).
     *
     * Kept here — next to the single-contract rule — so aggregate callers do
     * not have to restate it.
     *
     * @param  \Illuminate\Database\Eloquent\Builder<static>  $query
     */
    public function scopeRenewalUnlocked($query): void
    {
        $query->where(function ($q) {
            $q->whereNull('contract_date')
                ->orWhere('contract_date', '<=', Carbon::now()->subYears(self::RENEWAL_YEARS));
        });
    }

    /**
     * Query-side mirror of ContractWorkspaceService::canRenew().
     *
     * A contract is renewable when the 10-year gate has passed AND either:
     *   - it is a historical import cycle with a plot assigned
     *     (import_batch_id set, workflow_reset_at still null — status is not
     *     consulted on this branch, exactly as canRenew() does), or
     *   - it is on a current workflow cycle and is approved or released.
     *
     * Cancelled contracts are never renewable.
     *
     * @param  \Illuminate\Database\Eloquent\Builder<static>  $query
     */
    public function scopeRenewable($query): void
    {
        $query->renewalUnlocked()
            ->whereNotIn('status', [self::STATUS_CANCELLED])
            // Only the latest cycle of a chain can be renewed.
            ->whereDoesntHave('successors', fn ($s) => $s->where('status', '!=', self::STATUS_CANCELLED))
            ->where(function ($q) {
                $q->where(function ($historical) {
                    $historical->whereNotNull('import_batch_id')
                        ->whereNull('workflow_reset_at')
                        ->whereNotNull('plot_id');
                })->orWhere(function ($current) {
                    $current->where(function ($cycle) {
                        $cycle->whereNull('import_batch_id')
                            ->orWhereNotNull('workflow_reset_at');
                    })->where('status', self::STATUS_RELEASED);
                });
            });
    }

    /**
     * Compute and persist the term_status based on commencement/expiration dates.
     *
     * Returns one of:
     *   'active'        — within the contract term
     *   'expiring_soon' — within 5 months of expiration_date
     *   'expired'       — past expiration_date (including long-lapsed; a
     *                     renewal is a NEW linked contract, so this cycle's
     *                     own term does not stop being "expired" just
     *                     because time passed — see AGENTS.md)
     */
    public function computeTermStatus(): string
    {
        if (! $this->commencement_date || ! $this->expiration_date) {
            return $this->term_status;
        }

        $now = Carbon::now();
        $expiresAt = $this->expiration_date;
        $fiveMonthsFromNow = $now->copy()->addMonths(5);

        if ($now->gt($expiresAt)) {
            $status = 'expired';
        } elseif ($fiveMonthsFromNow->gte($expiresAt)) {
            $status = 'expiring_soon';
        } else {
            $status = 'active';
        }

        if ($this->term_status !== $status) {
            $this->term_status = $status;
            $this->saveQuietly();
        }

        return $status;
    }
}
