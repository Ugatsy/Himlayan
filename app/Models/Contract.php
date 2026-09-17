<?php

namespace App\Models;

use App\Models\Burial;
use App\Models\ContractAdditionalFee;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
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
        'commencement_date',
        'original_commencement_date',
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
        'assignment_status',
        'assigned_at',
        'assigned_by',
        'verified_at',
        'verified_by',
    ];

    protected function casts(): array
    {
        return [
            'contract_date' => 'date',
            'commencement_date' => 'date',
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

    public function deceasedRecord(): HasOne
    {
        return $this->hasOne(DeceasedRecord::class);
    }

    public function assignedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_by');
    }

    public function verifiedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'verified_by');
    }

    public function plotAssignments(): HasMany
    {
        return $this->hasMany(PlotAssignment::class);
    }

    public function additionalFees(): HasMany
    {
        return $this->hasMany(ContractAdditionalFee::class);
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
    }

    /**
     * Add an additional fee (penalty, surcharge, adjustment) to this contract.
     *
     * Updates the fees total, refreshes payment totals, and reverts the
     * contract to rental_computed if the fee creates an outstanding balance
     * on a contract that was already paid/approved/released.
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

        if (in_array($this->status, [self::STATUS_PAID, self::STATUS_APPROVED, self::STATUS_RELEASED], true)) {
            if ($this->balance_remaining > 0 && $this->canTransitionTo(self::STATUS_RENTAL_COMPUTED)) {
                $this->markRentalComputed();
            }
        }

        return $fee;
    }

    private const TRANSITIONS = [
        self::STATUS_DRAFT => [self::STATUS_FOR_PLOT_ASSIGNMENT],
        self::STATUS_PERMIT_ISSUED => [self::STATUS_DRAFT],
        self::STATUS_RENTAL_COMPUTED => [self::STATUS_DRAFT, self::STATUS_PERMIT_ISSUED, self::STATUS_PAID, self::STATUS_APPROVED, self::STATUS_RELEASED],
        self::STATUS_PAID => [self::STATUS_PERMIT_ISSUED, self::STATUS_RENTAL_COMPUTED],
        self::STATUS_PENDING_APPROVAL => [self::STATUS_RENTAL_COMPUTED, self::STATUS_PAID],
        self::STATUS_APPROVED => [self::STATUS_PENDING_APPROVAL],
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

    /**
     * Determine if this is an imported historical contract that is already complete.
     *
     * Imported contracts carry all historical data (client, deceased, payment, dates)
     * from the legacy source. The only missing piece is the cemetery plot assignment.
     * Once a plot is assigned, the contract should be released directly without
     * going through the normal RCC approval workflow.
     */
    public function isImportedComplete(): bool
    {
        return $this->import_batch_id !== null;
    }

    /**
     * Create a Burial record for this contract if one does not already exist.
     *
     * This is idempotent: calling it multiple times for the same contract
     * will not create duplicate records.
     *
     * Uses historical dates from the imported data when available.
     * Does NOT fabricate approval timestamps or current dates for historical fields.
     */
    public function ensureBurialCreated(?string $userId = null): Burial
    {
        $existing = $this->burials()->first();
        if ($existing) {
            return $existing;
        }

        $dr = $this->deceasedRecord;

        return Burial::create([
            'id' => 'bur-'.\Illuminate\Support\Str::uuid(),
            'contract_id' => $this->id,
            'plot_id' => $this->plot_id,
            'deceased_name' => $dr?->full_name ?? $this->deceased_name_old ?? $this->client?->full_name ?? 'Unknown',
            'deceased_name_new' => $dr?->full_name ?? $this->deceased_name_new,
            'date_of_death' => $this->died_on_old,
            'date_of_death_new' => $dr?->date_of_death ?? $this->died_on_new,
            'burial_date' => now(),
            'burial_status' => 'completed',
            'scheduled_by' => $userId,
            'notes' => "Released via plot assignment for imported contract {$this->contract_number}",
            'tomb_lot_no' => $this->plot?->plot_number,
            'section' => $this->plot?->section,
            'date_paid' => $this->date_paid,
            'receipt_number' => $this->or_number,
            'amount_paid' => $this->amount_paid,
            'term_begin' => $this->commencement_date ? $this->commencement_date->format('Y') : null,
            'term_end' => $this->expiration_date ? $this->expiration_date->format('Y') : null,
            'death_certificate_number' => $this->death_certificate_number,
        ]);
    }

    /**
     * Complete an imported historical contract after plot assignment.
     *
     * Derives missing fields (ordinance_period, lot_type), creates the
     * burial record (idempotent), and marks the contract as released.
     * Does NOT fabricate approval timestamps or go through the normal
     * RCC approval workflow.
     *
     * Called by both manual plot assignment (AssignPlotController) and
     * automatic plot matching (LegacyPlotMatcher).
     */
    public function completeImportedContractAfterPlotAssignment(Plot $plot, ?string $userId = null): void
    {
        // Derive ordinance_period from commencement_date if not set.
        if (! $this->ordinance_period) {
            $date = $this->commencement_date ?? $this->contract_date;
            if ($date) {
                $year = \Carbon\Carbon::parse($date)->year;
                $ordinancePeriod = match (true) {
                    $year < 2002  => 'pre_2002',
                    $year <= 2013 => '2002_2013',
                    default       => '2013_present',
                };
                $this->update(['ordinance_period' => $ordinancePeriod]);
            }
        }

        // Derive lot_type from assigned plot if not set.
        if (! $this->lot_type && $plot->lot_type) {
            $lotType = $plot->lot_type === 'family' ? 'family' : 'individual';
            $this->update(['lot_type' => $lotType]);
        }

        // Create burial record (idempotent) and release directly.
        $this->ensureBurialCreated($userId);
        $this->markReleased();
    }

    public function isReleased(): bool
    {
        return $this->status === self::STATUS_RELEASED;
    }

    /**
     * Compute and persist the term_status based on commencement/expiration dates.
     *
     * Returns one of:
     *   'active'        — within the contract term
     *   'expiring_soon' — within 5 months of expiration_date
     *   'expired'       — past expiration_date
     *   'renewed'       — expiration_date is more than 1 year past (already renewed)
     */
    public function computeTermStatus(): string
    {
        if (! $this->commencement_date || ! $this->expiration_date) {
            return $this->term_status;
        }

        $now = Carbon::now();
        $expiresAt = $this->expiration_date;
        $fiveMonthsFromNow = $now->copy()->addMonths(5);
        $oneYearAfterExpiry = $expiresAt->copy()->addYear();

        if ($now->gt($oneYearAfterExpiry)) {
            $status = 'renewed';
        } elseif ($now->gt($expiresAt)) {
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
