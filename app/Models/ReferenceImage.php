<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

class ReferenceImage extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id',
        'cemetery_id',
        'name',
        'image_path',
        'center_lat',
        'center_lng',
        'width_m',
        'height_m',
        'rotation',
        'opacity',
        'locked',
        'visible',
        'public_visible',
        'z_index',
        'flip_horizontal',
        'flip_vertical',
    ];

    protected function casts(): array
    {
        return [
            'center_lat' => 'float',
            'center_lng' => 'float',
            'width_m' => 'float',
            'height_m' => 'float',
            'rotation' => 'float',
            'opacity' => 'float',
            'locked' => 'boolean',
            'visible' => 'boolean',
            'public_visible' => 'boolean',
            'z_index' => 'integer',
            'flip_horizontal' => 'boolean',
            'flip_vertical' => 'boolean',
        ];
    }

    public function cemetery(): BelongsTo
    {
        return $this->belongsTo(CemeteryMap::class, 'cemetery_id');
    }

    public static function generateId(): string
    {
        return 'refimg-'.Str::uuid();
    }
}
