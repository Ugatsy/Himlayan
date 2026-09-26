<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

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

    protected $appends = ['full_name'];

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
     * Display name accessor shared by the auth pages (name) and
     * the admin user-management pages (full_name).
     */
    public function getFullNameAttribute(): string
    {
        return $this->name;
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
