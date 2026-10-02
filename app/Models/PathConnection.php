<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A routing-graph edge between two path nodes. This is unrelated to
 * plot_connections, which tracks plot-to-plot adjacency instead.
 *
 * `cemetery_id` denormalizes the owner so a cemetery's edge set can be
 * listed and replaced without joining through path_nodes. It is kept honest
 * by PathfindingService, which re-derives membership from both endpoints
 * before a node ever enters the graph.
 */
class PathConnection extends Model
{
    use HasFactory;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $table = 'path_connections';

    protected $fillable = [
        'id',
        'cemetery_id',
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

    public function cemetery(): BelongsTo
    {
        return $this->belongsTo(CemeteryMap::class, 'cemetery_id', 'cemetery_id');
    }

    /** True when both endpoints belong to the given cemetery. */
    public function isScopedTo(?string $cemeteryId): bool
    {
        if ($cemeteryId === null) {
            return true;
        }

        return $this->cemetery_id === $cemeteryId
            && $this->fromNode?->cemetery_id === $cemeteryId
            && $this->toNode?->cemetery_id === $cemeteryId;
    }
}
