<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A cemetery block — an organizational/section boundary drawn as an
 * arbitrary polygon on the GIS map.
 */
class Block extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id',
        'cemetery_id',
        'label',
        'section',
        'lat',
        'lng',
        'polygon_vertices',
        'color',
        'capacity',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'lat' => 'float',
            'lng' => 'float',
            'polygon_vertices' => 'array',
            'capacity' => 'integer',
        ];
    }

    public function cemetery(): BelongsTo
    {
        return $this->belongsTo(CemeteryMap::class, 'cemetery_id');
    }
}
