<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * In-flight password change awaiting out-of-band PIN confirmation. The new
 * hash stays here (never on users.password) until the PIN is verified and
 * the change is applied; expires_at bounds the confirmation window.
 */
#[Fillable(['id', 'user_id', 'pin_hash', 'new_password_hash', 'expires_at'])]
class PendingPasswordChange extends Model
{
    use HasUlids;

    protected $keyType = 'string';

    public $incrementing = false;

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'expires_at' => 'datetime',
        ];
    }

    public function isExpired(): bool
    {
        return $this->expires_at !== null && $this->expires_at->isPast();
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }
}
