<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PathNode extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'id',
        'lat',
        'lng',
        'node_label',
        'is_accessible',
        'cemetery_id',
        'node_type',
        'rotation',
        'width',
        'height',
        'color',
    ];

    protected function casts(): array
    {
        return [
            'lat' => 'float',
            'lng' => 'float',
            'is_accessible' => 'boolean',
            'node_type' => 'string',
            'rotation' => 'integer',
            'width' => 'integer',
            'height' => 'integer',
        ];
    }

    public function cemetery(): BelongsTo
    {
        return $this->belongsTo(CemeteryMap::class, 'cemetery_id');
    }

    public function outgoingConnections(): HasMany
    {
        return $this->hasMany(PathConnection::class, 'from_node_id');
    }

    public function incomingConnections(): HasMany
    {
        return $this->hasMany(PathConnection::class, 'to_node_id');
    }
}
