<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use App\Models\User;
use App\Models\ApartmentStack;
use App\Services\UserNotifier;

class Plot extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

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
        'current_occupants',
        'status',
        'price',
        'nearest_path_node_id',
        'notes',
        'width',
        'height',
        'rotation',
        'color',
        'cemetery_id',
        'deceased_names',
        'burial_date',
        'burial_time',
        'inquirer_name',
        'deceased_name',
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
            'current_occupants' => 'integer',
            'capacity' => 'integer',
            'stacks_count' => 'integer',
            'deceased_names' => 'array',
            'burial_date' => 'datetime',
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

    /**
     * Individual burial spaces inside an apartment structure. The apartment
     * plot row is the visual/map container; stacks are the assignable lots.
     */
    public function stacks(): HasMany
    {
        return $this->hasMany(ApartmentStack::class, 'plot_id')->orderBy('stack_number');
    }

    /** Canonical space number for a stack position (e.g. APT-A-03). */
    public function spaceNumberFor(int $stackNumber): string
    {
        return sprintf('%s-%02d', $this->plot_number, $stackNumber);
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
                ['space_number' => $this->spaceNumberFor($n), 'capacity' => max(1, min(8, $defaultCapacity))]
            );
        }
    }

    public function contracts(): HasMany
    {
        return $this->hasMany(Contract::class);
    }

    public function inquiries(): HasMany
    {
        return $this->hasMany(Inquiry::class);
    }

    public function burials(): HasMany
    {
        return $this->hasMany(Burial::class);
    }

    /**
     * Transition reserved plots with an elapsed burial date to occupied.
     */
    public static function syncReservedToOccupied(): void
    {
        $now = now();

        $base = static::query()
            ->where('status', 'reserved')
            ->whereNotNull('burial_date')
            ->where('burial_date', '<=', $now);

        if (! $base->exists()) {
            return;
        }

        $base->get()->each(function (Plot $plot) {
            $plot->status = 'occupied';
            $plot->current_occupants = max(1, (int) $plot->current_occupants);
            $plot->save();

            UserNotifier::notifyRole(
                User::ROLE_ENGINEER,
                'occupation',
                'Lot Fully Occupied',
                "Plot {$plot->plot_number} in Section {$plot->section} has been fully occupied and is no longer available for reservation.",
                '/engineer/workspace'
            );
        });
    }
}
