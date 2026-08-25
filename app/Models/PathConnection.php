<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A routing-graph edge between two path nodes. This is unrelated to
 * plot_connections, which tracks plot-to-plot adjacency instead.
 */
class PathConnection extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $table = 'path_connections';

    protected $fillable = [
        'id',
        'from_node_id',
        'to_node_id',
        'distance_weight',
        'pathway_name',
    ];

    protected function casts(): array
    {
        return [
            'distance_weight' => 'integer',
        ];
    }

    public function fromNode(): BelongsTo
    {
        return $this->belongsTo(PathNode::class, 'from_node_id');
    }

    public function toNode(): BelongsTo
    {
        return $this->belongsTo(PathNode::class, 'to_node_id');
    }
}
