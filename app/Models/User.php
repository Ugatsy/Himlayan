<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Database\Factories\UserFactory;
use DateTimeInterface;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Carbon;

// is_legacy_sso is intentionally NOT fillable — admin tooling only sets it
// via forceFill() so request payloads can never flag/clear legacy accounts.
#[Fillable(['name', 'title', 'email', 'password', 'role', 'is_active', 'department', 'phone', 'address', 'avatar', 'auth_method', 'must_set_password', 'authorized_by_user_id', 'authorized_at'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, HasUlids, Notifiable;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $appends = ['full_name', 'google_avatar_url', 'display_avatar_url'];

    public const ROLE_SUPER_ADMIN = 'super_admin';

    public const ROLE_RCC = 'rcc';

    public const ROLE_ENGINEER = 'engineer';

    public const ROLES = [
        self::ROLE_SUPER_ADMIN,
        self::ROLE_RCC,
        self::ROLE_ENGINEER,
    ];

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'last_login_at' => 'datetime',
            'is_active' => 'boolean',
            'must_set_password' => 'boolean',
            'password_changed_at' => 'datetime',
            'is_legacy_sso' => 'boolean',
            'authorized_at' => 'datetime',
        ];
    }

    /**
     * Serialize dates in the application timezone (Asia/Manila) instead of
     * Carbon's default UTC "Z" rendering — mirrors App\Models\Model, which
     * this model cannot extend because it already extends Authenticatable.
     */
    protected function serializeDate(DateTimeInterface $date): string
    {
        return Carbon::instance($date)
            ->setTimezone(config('app.timezone'))
            ->format('Y-m-d\TH:i:s.uP');
    }

    /**
     * Display name accessor shared by the auth pages (name) and
     * the admin user-management pages (full_name).
     */
    public function getFullNameAttribute(): string
    {
        return $this->name;
    }

    /**
     * Google profile picture for this account, when Google is linked.
     *
     * Display-only and never used for authorization. Returns null unless the
     * relation is already loaded, so appending this to $appends can never
     * introduce an N+1 on bulk serialisation (for example the admin
     * user list). Callers that need it load the relation first — see
     * HandleInertiaRequests, which eager-loads it for auth.user.
     *
     * The uploaded photo in `avatar` still wins in the UI: a file the person
     * chose deliberately should not be replaced by whatever their provider
     * currently serves.
     */
    public function getGoogleAvatarUrlAttribute(): ?string
    {
        if (! $this->relationLoaded('socialAccounts')) {
            return null;
        }

        return $this->socialAccounts
            ->firstWhere('provider', SocialAccount::PROVIDER_GOOGLE)
            ?->googleAvatarUrl();
    }

    /**
     * The best available profile image: the uploaded photo if there is one,
     * otherwise the linked Google picture.
     */
    public function getDisplayAvatarUrlAttribute(): ?string
    {
        $uploaded = $this->avatar;

        if (is_string($uploaded) && trim($uploaded) !== '') {
            return $uploaded;
        }

        return $this->google_avatar_url;
    }

    public function isSuperAdmin(): bool
    {
        return $this->role === self::ROLE_SUPER_ADMIN;
    }

    public function isRcc(): bool
    {
        return $this->role === self::ROLE_RCC;
    }

    public function isEngineer(): bool
    {
        return $this->role === self::ROLE_ENGINEER;
    }

    /**
     * True when the account has a local password (pre-authorized and set).
     * A bcrypt hash is never an empty string, so null is the only falsy
     * case — hence !is_null() instead of !empty().
     */
    public function hasPassword(): bool
    {
        return ! is_null($this->password);
    }

    /**
     * True when a Google OAuth identity is linked to this account.
     */
    public function hasGoogleLinked(): bool
    {
        return $this->socialAccounts()->where('provider', 'google')->exists();
    }

    public function activityLogs(): HasMany
    {
        return $this->hasMany(ActivityLog::class, 'user_id');
    }

    public function socialAccounts(): HasMany
    {
        return $this->hasMany(SocialAccount::class, 'user_id');
    }

    public function invites(): HasMany
    {
        return $this->hasMany(UserInvite::class, 'user_id');
    }

    public function pendingPasswordChange(): HasOne
    {
        return $this->hasOne(PendingPasswordChange::class, 'user_id');
    }
}
