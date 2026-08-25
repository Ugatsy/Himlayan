<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A boundary marker on the cemetery map: cemetery perimeter points,
 * section borders, and legacy block rectangles (block_border).
 */
class BorderNode extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id',
        'cemetery_id',
        'section',
        'border_type',
        'label',
        'sequence',
        'lat',
        'lng',
        'width',
        'height',
        'rotation',
        'color',
    ];

    protected function casts(): array
    {
        return [
            'lat' => 'float',
            'lng' => 'float',
            'sequence' => 'integer',
            'width' => 'integer',
            'height' => 'integer',
            'rotation' => 'integer',
        ];
    }

    public function cemetery(): BelongsTo
    {
        return $this->belongsTo(CemeteryMap::class, 'cemetery_id');
    }
}
