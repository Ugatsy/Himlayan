<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * Municipal ordinance schedule — the authoritative pricing reference.
 *
 * Each row is one ordinance period (e.g. "2013 - Present"). Family lot sale
 * prices are computed from the ACTIVE row (end_year null) as
 * area x contract years x family_rate_per_sqm; individual lots use the
 * active row's new_lot_fee. Plots store ordinance_id alongside their price
 * snapshot so every charge traces back to the exact schedule that set it.
 */
class Ordinance extends Model
{
    protected $fillable = [
        'name',
        'start_year',
        'end_year',
        'new_lot_fee',
        'individual_rate_per_year',
        'individual_decade_rate',
        'family_rate_per_sqm',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'start_year' => 'integer',
            'end_year' => 'integer',
            'new_lot_fee' => 'float',
            'individual_rate_per_year' => 'float',
            'individual_decade_rate' => 'float',
            'family_rate_per_sqm' => 'float',
            'is_active' => 'boolean',
        ];
    }

    /** The ordinance currently in force (open-ended period). */
    public static function active(): ?self
    {
        return static::query()
            ->where('is_active', true)
            ->orderByDesc('start_year')
            ->first();
    }

    /** Human label mirroring RentalComputationService::ORDINANCE_PERIODS. */
    public function periodLabel(): string
    {
        if ($this->end_year === null) {
            return $this->start_year !== null ? "{$this->start_year} - Present" : 'Current';
        }

        return ($this->start_year !== null ? "{$this->start_year}" : 'Before') . " - {$this->end_year}";
    }
}
