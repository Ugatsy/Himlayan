<?php

namespace App\Models;

use App\Support\NameFormat;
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
        'lot_type',
        'lot_count',
        'quoted_price',
        'certificate_of_death',
        'full_name',
        'inquirer_first_name',
        'inquirer_last_name',
        'inquirer_middle_initial',
        'inquirer_gender',
        'contact_number',
        'additional_contact_numbers',
        'email',
        'additional_emails',
        'informant_address_no',
        'informant_address_street',
        'informant_address_brgy',
        'informant_address_town',
        'inquiry_date',
        'requested_burial_date',
        'deceased_name',
        'deceased_first_name',
        'deceased_last_name',
        'deceased_middle_initial',
        'deceased_gender',
        'deceased_date_of_birth',
        'deceased_date_of_death',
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
            'lot_count' => 'integer',
            'quoted_price' => 'float',
            'deceased_date_of_birth' => 'date',
            'deceased_date_of_death' => 'date',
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

    public function deceasedRecord(): HasOne
    {
        return $this->hasOne(DeceasedRecord::class);
    }

    public function getInquirerFullNameAttribute(): string
    {
        if ($this->inquirer_last_name && $this->inquirer_first_name) {
            $mi = NameFormat::middle($this->inquirer_middle_initial);
            $mi = $mi !== '' ? ' '.$mi : '';
            return "{$this->inquirer_last_name}, {$this->inquirer_first_name}{$mi}";
        }

        return $this->full_name ?? '';
    }

    public function getDeceasedFullNameAttribute(): string
    {
        if ($this->deceased_last_name && $this->deceased_first_name) {
            $mi = NameFormat::middle($this->deceased_middle_initial);
            $mi = $mi !== '' ? ' '.$mi : '';
            return "{$this->deceased_last_name}, {$this->deceased_first_name}{$mi}";
        }

        return $this->deceased_name ?? '';
    }
}
