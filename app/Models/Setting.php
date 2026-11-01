<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Support\Facades\DB;

class Setting extends Model
{
    use HasFactory;

    public $incrementing = false;

    protected $primaryKey = 'key';

    protected $keyType = 'string';

    protected $fillable = ['key', 'value'];

    public static function get(string $key, mixed $default = null): mixed
    {
        return static::where('key', $key)->value('value') ?? $default;
    }

    public static function set(string $key, mixed $value): void
    {
        static::updateOrCreate(['key' => $key], ['value' => (string) $value]);
    }

    public static function incrementCounter(string $key): int
    {
        return DB::transaction(function () use ($key): int {
            DB::table('settings')->insertOrIgnore([
                'key' => $key, 'value' => '0', 'created_at' => now(), 'updated_at' => now(),
            ]);
            static::where('key', $key)->update([
                'value' => DB::raw('CAST(value AS DECIMAL(20, 0)) + 1'),
                'updated_at' => now(),
            ]);

            return (int) static::get($key, 0);
        });
    }
}
