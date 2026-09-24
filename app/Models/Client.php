<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Notifications\Notifiable;

class Client extends Model
{
    use HasFactory, HasUlids, Notifiable;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id',
        'full_name',
        'first_name',
        'last_name',
        'middle_name',
        'contact_number',
        'email',
        'address',
        'address_no',
        'street',
        'barangay',
        'municipality',
        'id_number',
        'id_type',
        'import_batch_id',
    ];

    /**
     * Display name: prefer normalized name fields ("last, first I."),
     * fall back to the legacy free-text full_name for imported records.
     */
    public function getFullNameAttribute(?string $value): string
    {
        $first = trim((string) ($this->attributes['first_name'] ?? ''));
        $last = trim((string) ($this->attributes['last_name'] ?? ''));

        if ($first !== '' && $last !== '') {
            $initial = \App\Support\NameFormat::middle($this->attributes['middle_name'] ?? null);

            return $initial !== '' ? "{$last}, {$first} {$initial}" : "{$last}, {$first}";
        }

        return (string) ($value ?? '');
    }

    /**
     * Display address: legacy free-text address wins when present,
     * otherwise build from the normalized address columns.
     */
    public function getDisplayAddressAttribute(): string
    {
        $address = trim((string) ($this->attributes['address'] ?? ''));
        if ($address !== '') {
            return $address;
        }

        return collect(['address_no', 'street', 'barangay', 'municipality'])
            ->map(fn (string $key): string => trim((string) ($this->attributes[$key] ?? '')))
            ->filter()
            ->implode(', ');
    }

    public function contracts(): HasMany
    {
        return $this->hasMany(Contract::class);
    }

    public function inquiries(): HasMany
    {
        return $this->hasMany(Inquiry::class);
    }

    public function importBatch(): BelongsTo
    {
        return $this->belongsTo(ImportBatch::class, 'import_batch_id');
    }
}
