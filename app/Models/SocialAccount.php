<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Links an external OAuth identity (e.g. Google) to a local user so the
 * same users table keeps serving both password and SSO sign-ins.
 */
#[Fillable(['user_id', 'provider', 'provider_id', 'avatar_url', 'google_self_linked'])]
class SocialAccount extends Model
{
    use HasUlids;

    protected $keyType = 'string';

    public $incrementing = false;

    /**
     * Provider name used by this application's Google integration.
     */
    public const PROVIDER_GOOGLE = 'google';

    /**
     * Display-only Google profile picture, when the provider supplied one.
     */
    public function googleAvatarUrl(): ?string
    {
        $url = $this->avatar_url;

        return is_string($url) && trim($url) !== '' ? $url : null;
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'google_self_linked' => 'boolean',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }
}
