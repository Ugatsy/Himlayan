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

    protected $appends = ['full_name', 'google_avatar_url', 'display_avatar_url', 'profile_color'];

    public const ROLE_SUPER_ADMIN = 'super_admin';

    public const ROLE_CEMETERY_ADMIN = 'cemetery_admin';

    public const ROLE_ENGINEER = 'engineer';

    public const ROLES = [
        self::ROLE_SUPER_ADMIN,
        self::ROLE_CEMETERY_ADMIN,
        self::ROLE_ENGINEER,
    ];

    /**
     * Deterministic avatar outline colours for the realtime collaborator
     * cursors, keyed off the account id so a user never changes colour
     * between sessions.
     *
     * Seven entries, one per distinct hue — never two shades of the same
     * hue, which would collapse back into "which indigo is that?" once two
     * cursors overlap. Ordered cyan to pink around the wheel, then orange:
     * every other hue in the pink-to-cyan gap is already carrying meaning
     * elsewhere in the workspace — red (full/occupied plot statuses, error
     * banners), amber/yellow (the same statuses' second stage), emerald /
     * green (the "online" status dot and the walkway network), teal
     * (#14b8a6, the entrance marker), and slate/grey (neutral plots and
     * disabled controls). Orange (#ea580c, orange-600) is the one hue left
     * in that gap: it sits ~32deg from red and ~17deg from amber, so it reads
     * as neither. The route blue is #1d4ed8 (blue-700); #3b82f6 is a full
     * stop lighter and is only ever drawn as a person, never as a line.
     * See resources/js/constants/geo.ts.
     */
    public const PROFILE_COLORS = [
        '#0891b2', // cyan-600
        '#3b82f6', // blue-500
        '#4f46e5', // indigo-600
        '#7c3aed', // violet-600
        '#c026d3', // fuchsia-600
        '#db2777', // pink-600
        '#ea580c', // orange-600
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
            // Carbon for UpdateLastSeen's throttle check and for the ISO
            // rendering the Admin status badge reads.
            'last_seen_at' => 'datetime',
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
        return $this->name ?? '';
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

    /**
     * Stable per-account outline colour for the realtime collaborator cursors
     * in the Engineer Workspace.
     *
     * Derived from a hash of the account id so it needs no column and no
     * migration, and so it can never be set from a request payload. The hex
     * prefix is parsed as a base-16 integer (crc32's result varies by
     * platform for inputs above 0x7FFFFFFF) before being wrapped to the
     * palette length.
     */
    public function getProfileColorAttribute(): string
    {
        $bucket = hexdec(substr(hash('sha256', (string) $this->id), 0, 4));

        return self::PROFILE_COLORS[$bucket % count(self::PROFILE_COLORS)];
    }

    public function isSuperAdmin(): bool
    {
        return $this->role === self::ROLE_SUPER_ADMIN;
    }

    public function isCemeteryAdmin(): bool
    {
        return $this->role === self::ROLE_CEMETERY_ADMIN;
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
