<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A boundary marker on the cemetery map: cemetery perimeter points
 * and section borders. Blocks now live in their own `blocks` table.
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
        'vertices',
        'color',
    ];

    protected function casts(): array
    {
        return [
            'lat' => 'float',
            'lng' => 'float',
            'sequence' => 'integer',
            'width' => 'float',
            'height' => 'float',
            'rotation' => 'float',
            'vertices' => 'array',
        ];
    }

    public function cemetery(): BelongsTo
    {
        return $this->belongsTo(CemeteryMap::class, 'cemetery_id');
    }
}
