<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One Cemetery Admin-verified fact about a contract (paid-through date, last actual
 * interment, annual rental rate actually paid), with the evidence it rests
 * on. Sits beside the contract — the raw imported values are never edited.
 */
class ContractVerifiedFact extends Model
{
    public const PAID_THROUGH = 'paid_through_date';

    public const LAST_INTERMENT = 'last_interment_date';

    public const ANNUAL_RATE = 'annual_rate';

    public const FACTS = [self::PAID_THROUGH, self::LAST_INTERMENT, self::ANNUAL_RATE];

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = ['id', 'contract_id', 'fact', 'value', 'evidence', 'verified_by', 'verified_at'];

    protected function casts(): array
    {
        return ['verified_at' => 'datetime'];
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(Contract::class);
    }

    public function verifier(): BelongsTo
    {
        return $this->belongsTo(User::class, 'verified_by');
    }
}
