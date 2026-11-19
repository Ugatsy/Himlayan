<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use App\Models\ApartmentStack;

class Plot extends Model
{
    use HasFactory, SoftDeletes;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $appends = ['computed_status', 'occupant_count', 'remaining_capacity', 'occupying_contracts', 'held_contracts', 'has_direct_deceased', 'direct_deceased_records'];

    /**
     * Eager-loaded only to make the appended accessors above cheap — never
     * meant to appear as their own top-level fields. `nonOccupyingContractsWithDeceased`
     * carries raw Contract rows (amounts, payment type) that `held_contracts`
     * already exposes sanitized; `directDeceasedRecordsEagerLoad` exists
     * solely so its name doesn't collide with the `direct_deceased_records`
     * attribute (see that relation's docblock).
     */
    // Hidden by their relation method name, not its snake-cased array key:
    // Eloquent's getArrayableRelations() filters $this->relations (keyed by
    // the camelCase name passed to with()) against $hidden *before*
    // relationsToArray() snake-cases it for output, unlike $appends, which
    // is already snake-cased when $hidden is checked against it.
    protected $hidden = ['nonOccupyingContractsWithDeceased', 'directDeceasedRecordsEagerLoad'];

    protected $fillable = [
        'id',
        'plot_number',
        'name',
        'section',
        'lat',
        'lng',
        'lot_type',
        'lot_kind',
        'lot_view',
        'actual_width_m',
        'actual_length_m',
        'actual_area_sqm',
        'ordinance_price',
        'ordinance_reference',
        'ordinance_id',
        'capacity',
        'stacks_count',
        'status',
        'price',
        'nearest_path_node_id',
        'notes',
        'width',
        'height',
        'rotation',
        'color',
        'cemetery_id',
        'block_id',
        'lease_started_at',
        'lease_expires_at',
        'last_renewed_at',
    ];

    protected function casts(): array
    {
        return [
            'lat' => 'float',
            'lng' => 'float',
            'width' => 'float',
            'height' => 'float',
            'rotation' => 'float',
            'price' => 'float',
            'ordinance_price' => 'float',
            'ordinance_id' => 'integer',
            'actual_width_m' => 'float',
            'actual_length_m' => 'float',
            'actual_area_sqm' => 'float',
            'capacity' => 'integer',
            'stacks_count' => 'integer',
            'lease_started_at' => 'datetime',
            'lease_expires_at' => 'datetime',
            'last_renewed_at' => 'datetime',
        ];
    }

    /**
     * Recompute the authoritative burial-lot area from its actual dimensions.
     * Never derived from map geometry.
     */
    public function recomputeActualArea(): void
    {
        $this->actual_area_sqm = ($this->actual_width_m !== null && $this->actual_length_m !== null)
            ? round(((float) $this->actual_width_m) * ((float) $this->actual_length_m), 2)
            : null;
    }

    /**
     * Legacy `lot_type` mirror of lot_view so existing queries/filters keep
     * working: single -> single, ground -> family, apartment -> apartment.
     */
    public function syncLegacyLotType(): void
    {
        $this->lot_type = match ($this->lot_view) {
            'ground' => 'family',
            'apartment' => 'apartment',
            default => 'single',
        };
    }

    public function nearestPathNode(): BelongsTo
    {
        return $this->belongsTo(PathNode::class, 'nearest_path_node_id');
    }

    public function block(): BelongsTo
    {
        return $this->belongsTo(Block::class, 'block_id');
    }

    /**
     * Individual burial spaces inside an apartment structure. The apartment
     * plot row is the visual/map container; stacks are the assignable lots.
     */
    public function stacks(): HasMany
    {
        return $this->hasMany(ApartmentStack::class, 'plot_id')->orderBy('stack_number');
    }

    /** Canonical stack reference, with its section last (e.g. NMC-NICHES-1A). */
    public function spaceNumberFor(int $stackNumber): string
    {
        return $this->apartmentBaseNumber().chr(64 + $stackNumber);
    }

    public function apartmentBaseNumber(): string
    {
        return preg_replace('/(?<=\d)'.preg_quote($this->section, '/').'$/iu', '', $this->plot_number);
    }

    /**
     * (Re)generate the apartment's stack positions up to the given count,
     * preserving existing data for kept numbers. New stacks default to the
     * per-stack capacity policy (8 deceased).
     */
    public function syncStacks(int $count, int $defaultCapacity = 8): void
    {
        $count = max(1, min(8, $count));

        for ($n = 1; $n <= $count; $n++) {
            ApartmentStack::firstOrCreate(
                ['plot_id' => $this->id, 'stack_number' => $n],
                ['section' => chr(64 + $n), 'space_number' => $this->spaceNumberFor($n), 'capacity' => max(1, min(8, $defaultCapacity))]
            );
        }
    }

    public function contracts(): HasMany
    {
        return $this->hasMany(Contract::class);
    }

    /**
     * Deceased records attached directly to this plot (via plot_id).
     *
     * A contract-linked record also gets plot_id derived server-side so the
     * two links stay in sync, but only a record with no contract counts as a
     * "direct" plot occupant. Otherwise every contract record would be listed
     * twice in the Cemetery Admin panel.
     */
    public function deceasedRecords(): HasMany
    {
        return $this->hasMany(DeceasedRecord::class, 'plot_id');
    }

    public function directDeceasedRecords(): HasMany
    {
        return $this->deceasedRecords()->whereNull('contract_id');
    }

    /**
     * Eager-loadable alias of directDeceasedRecords(), under a name that
     * does not collide with the `direct_deceased_records` appended attribute.
     *
     * Eloquent snake-cases a loaded relation's name for array/JSON output
     * (`directDeceasedRecords` -> `direct_deceased_records`) and merges
     * relations *after* attributes in toArray(), so eager-loading the
     * same-named relation silently overwrote the sanitized
     * getDirectDeceasedRecordsAttribute() shape with the raw DeceasedRecord
     * rows (every column, including import/verification metadata) in the
     * actual API response — invisible to a plain property-access comparison
     * since accessors win over relations there, only visible in toArray().
     */
    public function directDeceasedRecordsEagerLoad(): HasMany
    {
        return $this->directDeceasedRecords();
    }

    /**
     * Contracts that hold a slot on this plot — excludes draft, cancelled,
     * and for_plot_assignment (which always has plot_id = null), EXCEPT a
     * draft imported contract with a confirmed past date of death (a
     * historical interment the automatic matchers deliberately leave in
     * draft forever) — see PlotOccupancyService::applyOccupyingContractScope().
     */
    public function occupyingContracts(): HasMany
    {
        $relation = $this->contracts();
        \App\Services\PlotOccupancyService::applyOccupyingContractScope($relation);

        return $relation;
    }

    /**
     * Eager-loadable variant for API index responses.
     */
    public function occupyingContractsWithDeceased(): HasMany
    {
        return $this->occupyingContracts()->with('deceasedRecord');
    }

    /**
     * Eager-loadable variant of the "held but not occupying" contract set
     * used by getHeldContractsAttribute() (draft / cancelled /
     * for_plot_assignment) — named separately from heldContracts(), which
     * is a different set (occupying contracts plus drafts).
     */
    public function nonOccupyingContractsWithDeceased(): HasMany
    {
        return $this->contracts()
            ->whereIn('status', [
                Contract::STATUS_DRAFT,
                Contract::STATUS_CANCELLED,
                Contract::STATUS_FOR_PLOT_ASSIGNMENT,
            ])
            ->with('deceasedRecord');
    }

    public function inquiries(): HasMany
    {
        return $this->hasMany(Inquiry::class);
    }

    public function burials(): HasMany
    {
        return $this->hasMany(Burial::class);
    }

    // ── Computed occupancy helpers ──────────────────────────────────────

    /**
     * Number of used spaces: qualifying contracts plus direct (contract-less)
     * deceased records — each direct record is a real physical occupant, not
     * merely a flag. See PlotOccupancyService::usedCapacity().
     */
    public function getOccupantCountAttribute(): int
    {
        return \App\Services\PlotOccupancyService::usedCapacity($this);
    }

    /**
     * Remaining capacity before the plot is full (derived occupancy only —
     * drafts do not count).
     */
    public function getRemainingCapacityAttribute(): int
    {
        return max(0, (int) $this->capacity - $this->occupant_count);
    }

    /**
     * Contracts that hold a slot against the plot: active occupants plus
     * drafts. A draft reserves its slot server-side from creation until
     * cancellation so a second booking is rejected even before the
     * contract advances.
     */
    public function heldContracts(): HasMany
    {
        return $this->contracts()
            ->whereNull('renewed_from_contract_id')
            ->whereNotIn('status', [
                Contract::STATUS_CANCELLED,
                Contract::STATUS_FOR_PLOT_ASSIGNMENT,
            ]);
    }

    /**
     * Slots still bookable — accounts for held (incl. draft) contracts,
     * unlike remaining_capacity which mirrors the derived plot status.
     */
    public function getFreeSlotsAttribute(): int
    {
        $allocated = \App\Services\PlotMatchingService::seedOccupyingCounts([$this->id])[$this->id] ?? 0;

        return max(0, (int) $this->capacity - $allocated);
    }

    /**
     * List of occupants with their contract references, padded with
     * "Available" slots up to capacity.
     *
     * @return array<int, array{label: string, contract_id?: string, contract_number?: string}>
     */
    public function getOccupantsListAttribute(): array
    {
        $occupants = [];

        // Use eager-loaded relation if available, otherwise query.
        $contracts = $this->relationLoaded('occupyingContractsWithDeceased')
            ? $this->getRelation('occupyingContractsWithDeceased')
            : $this->occupyingContracts()->with('deceasedRecord')->get();

        foreach ($contracts as $contract) {
            $name = $contract->deceasedRecord?->full_name
                ?? $contract->deceased_name_new
                ?? $contract->deceased_name_old
                ?? 'Unknown';

            $occupants[] = [
                'label' => $name,
                'contract_id' => $contract->id,
                'contract_number' => $contract->contract_number,
            ];
        }

        $capacity = (int) $this->capacity;
        $remaining = $capacity - count($occupants);

        for ($i = 0; $i < $remaining; $i++) {
            $occupants[] = [
                'label' => 'Available',
            ];
        }

        return $occupants;
    }

    /**
     * Full list of occupying contracts with their deceased records.
     * Provides the structured data the frontend needs to display
     * contract details alongside deceased information.
     *
     * @return array<int, array{id: string, contract_number?: string, status: string, section?: string|null, deceased?: array{full_name?: string|null, date_of_birth?: string|null, date_of_death?: string|null}|null}>
     */
    public function getOccupyingContractsAttribute(): array
    {
        $contracts = $this->relationLoaded('occupyingContractsWithDeceased')
            ? $this->getRelation('occupyingContractsWithDeceased')
            : $this->occupyingContracts()->with('deceasedRecord')->get();

        $isApartment = ($this->lot_view ?? $this->lot_type) === 'apartment';

        return $contracts->map(function ($contract) use ($isApartment) {
            $deceased = $contract->deceasedRecord;
            return [
                'id' => $contract->id,
                'contract_number' => $contract->contract_number,
                'status' => $contract->status,
                // Which apartment stack (niche) this contract occupies, so a
                // searched name's "other occupants" can be narrowed to its own
                // stack instead of every stack in the whole structure. Null for
                // a non-apartment lot, where there is only one "section".
                'section' => $isApartment
                    ? \App\Services\PlotMatchingService::stackForReference($this, $contract->legacy_plot_location ?? $contract->space_number)?->section
                    : null,
                'deceased' => $deceased ? [
                    'id' => $deceased->id,
                    'full_name' => $deceased->full_name,
                    'date_of_birth' => $deceased->date_of_birth,
                    'date_of_death' => $deceased->date_of_death,
                    'data_status' => $deceased->data_status,
                ] : null,
            ];
        })->toArray();
    }

    /**
     * Contracts that are NOT occupying a slot (draft / cancelled /
     * for_plot_assignment). Used by the Cemetery Admin map UI to distinguish a
     * plot with no contracts at all from one that only has held/draft
     * contracts (which cannot yet carry deceased records).
     */
    public function getHeldContractsAttribute(): array
    {
        $contracts = $this->relationLoaded('nonOccupyingContractsWithDeceased')
            ? $this->getRelation('nonOccupyingContractsWithDeceased')
            : $this->contracts()
                ->whereIn('status', [
                    Contract::STATUS_DRAFT,
                    Contract::STATUS_CANCELLED,
                    Contract::STATUS_FOR_PLOT_ASSIGNMENT,
                ])
                ->with('deceasedRecord')
                ->get();

        return $contracts->map(function ($contract) {
            $deceased = $contract->deceasedRecord;
            return [
                'id' => $contract->id,
                'contract_number' => $contract->contract_number,
                'status' => $contract->status,
                'deceased' => $deceased ? [
                    'id' => $deceased->id,
                    'full_name' => $deceased->full_name,
                ] : null,
            ];
        })->toArray();
    }

    /**
     * True when a deceased record is attached directly to this plot with no
     * contract (an informal burial recorded before paperwork existed).
     */
    public function getHasDirectDeceasedAttribute(): bool
    {
        return $this->relationLoaded('directDeceasedRecordsEagerLoad')
            ? $this->getRelation('directDeceasedRecordsEagerLoad')->isNotEmpty()
            : $this->directDeceasedRecords()->exists();
    }

    /**
     * Directly linked deceased records for the Cemetery Admin sidebar. Contract-linked
     * records are exposed through occupying_contracts instead.
     *
     * @return array<int, array{id: string, full_name: string|null, first_name: string|null, last_name: string|null, date_of_birth: string|null, date_of_death: string|null, data_status: string|null, is_verified: bool, section?: string|null}>
     */
    public function getDirectDeceasedRecordsAttribute(): array
    {
        $records = $this->relationLoaded('directDeceasedRecordsEagerLoad')
            ? $this->getRelation('directDeceasedRecordsEagerLoad')
            : $this->directDeceasedRecords()->get();

        $isApartment = ($this->lot_view ?? $this->lot_type) === 'apartment';

        return $records
            ->map(fn ($r) => [
                'id' => $r->id,
                'full_name' => $r->full_name,
                'first_name' => $r->first_name,
                'last_name' => $r->last_name,
                'date_of_birth' => $r->date_of_birth,
                'date_of_death' => $r->date_of_death,
                'data_status' => $r->data_status,
                'is_verified' => $r->is_verified,
                // See getOccupyingContractsAttribute()'s matching field.
                'section' => $isApartment
                    ? \App\Services\PlotMatchingService::stackForReference($this, $r->legacy_plot_location)?->section
                    : null,
            ])
            ->toArray();
    }

    /**
     * Computed status derived from contracts plus direct plot-linked deceased
     * records. This is the authoritative value — the raw DB `status` column
     * is a denormalized cache that may be stale, and the contract-only
     * observer does not know about direct records.
     */
    public function getComputedStatusAttribute(): string
    {
        return \App\Services\PlotOccupancyService::computeStatus($this);
    }

    /**
     * Structured occupancy breakdown for the Engineer relationship panel —
     * deceased_count, qualifying_contract_count, historically_confirmed_draft_count,
     * direct_deceased_count, occupying_direct_deceased_count, occupied_spaces,
     * allocated_or_reserved_spaces, used_capacity, remaining_capacity,
     * capacity, computed_status (see PlotOccupancyService::summary()).
     *
     * Deliberately NOT in $appends — summary() runs several queries
     * (historicallyConfirmedDraftCount, heldContracts, contractLinkedDeceased)
     * that are not covered by the eager-loaded relations the bulk list
     * endpoint already carries, so appending it unconditionally would
     * reintroduce an N+1 on every plot in a list response
     * (PlotCemeteryFilterTest::test_cemetery_filtered_results_still_eager_load_relations_without_an_n_plus_1
     * caught exactly this). PlotController::show() opts a single instance
     * in via ->append('occupancy_summary') instead — on-demand, one plot
     * at a time, which is the only place this is currently consumed.
     *
     * @return array<string, mixed>
     */
    public function getOccupancySummaryAttribute(): array
    {
        return \App\Services\PlotOccupancyService::summary($this);
    }

    // ── Occupancy query scopes ─────────────────────────────────────────
    // Single source of truth for occupancy filtering lives in
    // PlotOccupancyService — these delegate to it so every existing caller
    // (ReportController, API filters, tests) keeps working unchanged while
    // gaining direct-deceased-record parity with the computed_status accessor.

    public static function activeContractCountSql(): string
    {
        return \App\Services\PlotOccupancyService::activeContractCountSql();
    }

    /**
     * SQL fragment: 1 when the plot row has a direct (contract-less)
     * deceased record, 0 otherwise.
     */
    public static function hasDirectDeceasedSql(): string
    {
        return \App\Services\PlotOccupancyService::hasDirectDeceasedSql();
    }

    /**
     * Filter plots by computed occupancy status (available / occupied / full).
     * Derived from live contract relationships plus direct deceased records,
     * not the cached plots.status column.
     */
    public function scopeWherePlotStatus($query, string $status): void
    {
        \App\Services\PlotOccupancyService::wherePlotStatus($query, $status);
    }

    /**
     * Shorthand: plots with zero active contracts.
     */
    public function scopeWhereAvailable($query): void
    {
        $query->wherePlotStatus('available');
    }

    /**
     * Shorthand: plots where active contracts >= capacity.
     */
    public function scopeWhereFull($query): void
    {
        $query->wherePlotStatus('full');
    }

    /**
     * Shorthand: plots where 0 < active contracts < capacity.
     */
    public function scopeWhereOccupied($query): void
    {
        $query->wherePlotStatus('occupied');
    }
}
