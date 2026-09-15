<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PlotAssignment extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

    public const STATUS_ASSIGNED = 'assigned';
    public const STATUS_UNASSIGNED = 'unassigned';
    public const STATUS_VERIFIED = 'verified';

    protected $fillable = [
        'id',
        'contract_id',
        'plot_id',
        'status',
        'reason',
        'assigned_by',
        'unassigned_by',
        'verified_by',
        'assigned_at',
        'unassigned_at',
        'verified_at',
    ];

    protected function casts(): array
    {
        return [
            'assigned_at' => 'datetime',
            'unassigned_at' => 'datetime',
            'verified_at' => 'datetime',
        ];
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(Contract::class);
    }

    public function plot(): BelongsTo
    {
        return $this->belongsTo(Plot::class);
    }

    public function assignedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_by');
    }

    public function unassignedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'unassigned_by');
    }

    public function verifiedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'verified_by');
    }

    public static function generateId(): string
    {
        return 'pa-'.now()->format('YmdHis').'-'.substr((string) uniqid(), -4);
    }
}
