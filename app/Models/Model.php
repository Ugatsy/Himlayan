<?php

namespace App\Models;

use DateTimeInterface;
use Illuminate\Database\Eloquent\Model as BaseModel;
use Illuminate\Support\Carbon;

/**
 * Base Eloquent model.
 *
 * Serializes dates in the application timezone (Asia/Manila) instead of
 * Carbon's default UTC "Z" rendering. Carbon's toJSON() always converts to
 * UTC, which would shift date-only casts (e.g. date_paid "2026-08-26"
 * stored as Manila midnight) back to the previous calendar day in API
 * responses — breaking date-string consumers that take .slice(0, 10).
 */
abstract class Model extends BaseModel
{
    protected function serializeDate(DateTimeInterface $date): string
    {
        return Carbon::instance($date)
            ->setTimezone(config('app.timezone'))
            ->format('Y-m-d\TH:i:s.uP');
    }
}
