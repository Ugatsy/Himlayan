<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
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
        'contract_id',
        'sort_order',
        'inquiry_id',
        'import_batch_id',
    ];

    protected function casts(): array
    {
        return [
            'date_of_birth' => 'date',
            'date_of_death' => 'date',
        ];
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(Contract::class);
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
