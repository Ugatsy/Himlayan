<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Burial extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id',
        'plot_id',
        'contract_id',
        'deceased_name',
        'deceased_name_new',
        'date_of_birth',
        'date_of_death',
        'date_of_death_new',
        'burial_date',
        'burial_status',
        'scheduled_by',
        'approved_at',
        'notes',
        'ledger_number',
        'tomb_lot_no',
        'tomb_lot_letter',
        'tomb_size',
        'date_paid',
        'receipt_number',
        'amount_paid',
        'term_begin',
        'term_end',
        'informant_name',
        'informant_address',
        'informant_address_no',
        'informant_address_street',
        'informant_address_brgy',
        'informant_address_town',
        'remarks',
        'section',
        'death_certificate_number',
        'af_number',
        'af_date',
    ];

    protected function casts(): array
    {
        return [
            'date_of_birth' => 'date',
            'date_of_death' => 'date',
            'date_of_death_new' => 'date',
            'burial_date' => 'datetime',
            'approved_at' => 'datetime',
            'date_paid' => 'date',
            'af_date' => 'date',
            'amount_paid' => 'decimal:2',
        ];
    }

    public function plot(): BelongsTo
    {
        return $this->belongsTo(Plot::class);
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(Contract::class);
    }
}
