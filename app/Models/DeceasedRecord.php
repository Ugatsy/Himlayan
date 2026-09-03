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
        'inquiry_id',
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

    public function getFullNameAttribute(): ?string
    {
        if ($this->attributes['full_name']) {
            return $this->attributes['full_name'];
        }

        if ($this->attributes['last_name'] && $this->attributes['first_name']) {
            $mi = $this->attributes['middle_initial'] ? ' '.$this->attributes['middle_initial'].'.' : '';
            return "{$this->attributes['last_name']}, {$this->attributes['first_name']}{$mi}";
        }

        return null;
    }
}
