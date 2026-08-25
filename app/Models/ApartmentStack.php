<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One stack position inside an apartment structure. Each stack is an
 * independently assignable individual burial space with its own number
 * (e.g. APT-A-03), occupancy status, and deceased record.
 */
class ApartmentStack extends Model
{
    protected $fillable = [
        'plot_id',
        'stack_number',
        'space_number',
        'capacity',
        'status',
        'deceased_name',
        'deceased_names',
        'burial_date',
        'ordinance_price',
        'ordinance_id',
    ];

    protected function casts(): array
    {
        return [
            'stack_number' => 'integer',
            'capacity' => 'integer',
            'deceased_names' => 'array',
            'burial_date' => 'datetime',
            'ordinance_price' => 'float',
            'ordinance_id' => 'integer',
        ];
    }

    /** Number of deceased currently recorded on this stack. */
    public function occupiedCount(): int
    {
        $names = $this->deceased_names ?? [];

        return collect($names)->filter(fn ($n) => is_string($n) && trim($n) !== '')->count();
    }

    public function plot(): BelongsTo
    {
        return $this->belongsTo(Plot::class, 'plot_id');
    }
}
