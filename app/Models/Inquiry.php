<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Inquiry extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id',
        'client_id',
        'plot_id',
        'cemetery_id',
        'cemetery_name',
        'certificate_of_death',
        'full_name',
        'contact_number',
        'additional_contact_numbers',
        'email',
        'additional_emails',
        'inquiry_date',
        'requested_burial_date',
        'deceased_name',
        'message',
        'status',
        'processed_by',
        'processed_at',
    ];

    protected function casts(): array
    {
        return [
            'inquiry_date' => 'date',
            'requested_burial_date' => 'datetime',
            'processed_at' => 'datetime',
            'additional_contact_numbers' => 'array',
            'additional_emails' => 'array',
        ];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function plot(): BelongsTo
    {
        return $this->belongsTo(Plot::class);
    }

    public function contract(): HasOne
    {
        return $this->hasOne(Contract::class, 'inquiry_id', 'id');
    }
}
