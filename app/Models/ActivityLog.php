<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Request;

class ActivityLog extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id',
        'user_id',
        'user_email',
        'action',
        'module',
        'description',
        'ip_address',
        'risk_level',
        'attempted_url',
    ];

    /**
     * Persist an activity log entry.
     *
     * Records are kept permanently — security evidence must never be
     * silently pruned by volume. Consumers should filter/paginate instead
     * (see AuditController).
     *
     * @param  string|null  $riskLevel  e.g. 'high' for blocked access attempts.
     */
    public static function record(
        string $action,
        string $module,
        string $description,
        ?\Illuminate\Http\Request $request = null,
        ?string $riskLevel = null,
    ): void {
        $user = $request?->user();

        static::create([
            'id' => 'act-'.now()->format('YmdHis').'-'.substr((string) uniqid(), -4),
            'user_id' => $user?->id,
            'user_email' => $user?->email,
            'action' => $action,
            'module' => $module,
            'description' => $description,
            'ip_address' => $request?->ip() ?? Request::ip() ?? '127.0.0.1',
            'risk_level' => $riskLevel,
            'attempted_url' => $request !== null
                ? substr($request->method().' '.$request->getRequestUri(), 0, 255)
                : null,
        ]);
    }
}
