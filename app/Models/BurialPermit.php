<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * AF 58 — City/Municipal Burial Permit and Fee Receipt. One permit per
 * contract; the system assigns the AF58-XXXXXX serial on issue.
 */
class BurialPermit extends Model
{
    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id',
        'contract_id',
        'permit_number',
        'deceased_name',
        'date_of_birth',
        'date_of_death',
        'death_certificate_number',
        'burial_permit_fee',
        'status',
        'issued_by',
        'issued_at',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'date_of_birth' => 'date',
            'date_of_death' => 'date',
            'burial_permit_fee' => 'float',
            'issued_at' => 'datetime',
        ];
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(Contract::class);
    }
}
