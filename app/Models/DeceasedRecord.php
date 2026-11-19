<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DeceasedRecord extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id',
        'full_name',
        'first_name',
        'last_name',
        'middle_initial',
        'gender',
        'date_of_birth',
        'date_of_death',
        'interment_date',
        'contract_id',
        'plot_id',
        'legacy_plot_location',
        'sort_order',
        'inquiry_id',
        'import_batch_id',
        'historical_occupancy_confirmed',
        'data_status',
        'is_verified',
        'verified_at',
        'verified_by',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'date_of_birth' => 'date',
            'date_of_death' => 'date',
            'interment_date' => 'date',
            'is_verified' => 'boolean',
            'historical_occupancy_confirmed' => 'boolean',
            'verified_at' => 'datetime',
        ];
    }

    /**
     * Derive the data_status for a deceased record from the fields that are
     * actually present. Server-side only — client-supplied values are ignored.
     *
     * @return array{0: string, 1: bool} [data_status, is_verified]
     */
    public static function deriveStatus(
        ?string $fullName,
        ?string $firstName,
        ?string $lastName,
        $dateOfBirth,
        $dateOfDeath,
    ): array {
        $hasName = filled($fullName) || filled($firstName) || filled($lastName);
        $hasBorn = filled($dateOfBirth);
        $hasDied = filled($dateOfDeath);

        if ($hasName && $hasBorn && $hasDied) {
            return ['complete', true];
        }

        if ($hasName && ($hasBorn || $hasDied)) {
            return ['partial', false];
        }
        return ['missing', false];
    }

    protected static function booted(): void
    {
        static::creating(function (self $record): void {
            [$status, $verified] = self::deriveStatus(
                $record->full_name,
                $record->first_name,
                $record->last_name,
                $record->date_of_birth,
                $record->date_of_death,
            );

            $record->data_status = $status;
            $record->is_verified = $verified;

            if ($status === 'complete') {
                $record->verified_at = now();
                $record->verified_by = auth()->id();
            }
        });

        static::updating(function (self $record): void {
            [$status, $verified] = self::deriveStatus(
                $record->full_name,
                $record->first_name,
                $record->last_name,
                $record->date_of_birth,
                $record->date_of_death,
            );

            $record->data_status = $status;
            $record->is_verified = $verified;

            if ($status === 'complete' && $record->getOriginal('data_status') !== 'complete') {
                $record->verified_at = now();
                $record->verified_by = auth()->id();
            }
        });
    }


    public function contract(): BelongsTo
    {
        return $this->belongsTo(Contract::class);
    }

    public function plot(): BelongsTo
    {
        return $this->belongsTo(Plot::class);
    }

    public function inquiry(): BelongsTo
    {
        return $this->belongsTo(Inquiry::class);
    }

    public function importBatch(): BelongsTo
    {
        return $this->belongsTo(ImportBatch::class, 'import_batch_id');
    }

    public function getFullNameAttribute(): ?string
    {
        $first = $this->attributes['first_name'] ?? '';
        $mi = \App\Support\NameFormat::middle($this->attributes['middle_initial'] ?? null);
        $mi = $mi !== '' ? ' '.$mi : '';
        $last = $this->attributes['last_name'] ?? '';

        if ($first || $last) {
            return trim("{$first}{$mi} {$last}");
        }

        return $this->attributes['full_name'] ?? null;
    }
}
