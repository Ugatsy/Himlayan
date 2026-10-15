<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Block;
use App\Support\BlockAssignment;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class BlockController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = Block::query();

        if ($cemeteryId = $request->query('cemetery_id')) {
            $query->where('cemetery_id', $cemeteryId);
        }
        if ($section = $request->query('section')) {
            $query->where('section', strtoupper((string) $section));
        }

        $blocks = $query->orderBy('created_at')->get();

        return response()->json(['success' => true, 'data' => $blocks]);
    }

    public function store(Request $request): JsonResponse
    {
        try {
            $data = $request->validate([
                'cemetery_id' => ['nullable', 'string'],
                'border_id' => ['nullable', 'string'],
                'label' => ['nullable', 'string'],
                'section' => ['nullable', 'string'],
                'lat' => ['required', 'numeric'],
                'lng' => ['required', 'numeric'],
                'polygon_vertices' => ['nullable', 'array', 'min:3'],
                'polygon_vertices.*' => ['array', 'size:2'],
                'color' => ['nullable', 'string'],
                'capacity' => ['nullable', 'integer', 'min:1'],
                'notes' => ['nullable', 'string'],
            ]);

            $block = Block::create([
                'id' => 'blk-'.Str::uuid(),
                'cemetery_id' => $data['cemetery_id'] ?? null,
                'border_id' => $data['border_id'] ?? null,
                'label' => $data['label'] ?? null,
                'section' => isset($data['section']) ? strtoupper($data['section']) : null,
                'lat' => $data['lat'],
                'lng' => $data['lng'],
                'polygon_vertices' => $data['polygon_vertices'] ?? null,
                'color' => $data['color'] ?? null,
                'capacity' => $data['capacity'] ?? 100,
                'notes' => $data['notes'] ?? null,
            ]);

            ActivityLog::record('CREATE_BLOCK', 'Map', "Created block {$block->id}".($block->label ? " ({$block->label})" : '').'.', $request);

            // A block drawn over lots that already exist is the whole point of
            // the tool, so the plots it now encloses have to learn about it.
            // Without this, `block_id` is only ever written by plot *creation*
            // and the link dies on the next reload.
            $assigned = BlockAssignment::syncForCemetery($block->cemetery_id);

            return response()->json(['success' => true, 'data' => $block, 'plots_assigned' => $assigned]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json([
                'success' => false,
                'error' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Throwable $e) {
            report($e);
            return response()->json([
                'success' => false,
                'error' => 'Failed to create block: '.$e->getMessage(),
            ], 500);
        }
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $block = Block::find($id);

        if (! $block) {
            return response()->json(['success' => false, 'error' => 'Block not found'], 404);
        }

        try {
            $data = $request->validate([
                'cemetery_id' => ['sometimes', 'nullable', 'string'],
                'border_id' => ['sometimes', 'nullable', 'string'],
                'label' => ['sometimes', 'nullable', 'string'],
                'section' => ['sometimes', 'nullable', 'string'],
                'lat' => ['sometimes', 'numeric'],
                'lng' => ['sometimes', 'numeric'],
                'polygon_vertices' => ['sometimes', 'nullable', 'array', 'min:3'],
                'polygon_vertices.*' => ['array', 'size:2'],
                'color' => ['sometimes', 'nullable', 'string'],
                'capacity' => ['sometimes', 'integer', 'min:1'],
                'notes' => ['sometimes', 'nullable', 'string'],
            ]);

            if (isset($data['section'])) {
                $data['section'] = strtoupper($data['section']);
            }

            // Captured before `fill()`: a block can be moved between cemeteries,
            // and both scopes then need their plots re-derived.
            $previousCemeteryId = $block->cemetery_id;
            $geometryChanged = array_key_exists('polygon_vertices', $data)
                && $block->polygon_vertices != ($data['polygon_vertices'] ?? null);

            $block->fill($data);
            $block->save();

            ActivityLog::record('UPDATE_BLOCK', 'Map', "Updated block {$block->id}".($block->label ? " ({$block->label})" : '').'.', $request);

            // Reshaping or moving a block changes which plots it owns, in both
            // directions: plots the new outline swallowed gain it, and plots the
            // old outline held are released if nothing else covers them.
            if ($geometryChanged || $block->cemetery_id !== $previousCemeteryId) {
                BlockAssignment::syncForCemetery($previousCemeteryId);
                if ($block->cemetery_id !== $previousCemeteryId) {
                    BlockAssignment::syncForCemetery($block->cemetery_id);
                }
            }

            return response()->json(['success' => true, 'data' => $block->refresh()]);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json([
                'success' => false,
                'error' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Throwable $e) {
            report($e);
            return response()->json([
                'success' => false,
                'error' => 'Failed to update block: '.$e->getMessage(),
            ], 500);
        }
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $block = Block::find($id);

        if (! $block) {
            return response()->json(['success' => false, 'error' => 'Block not found'], 404);
        }

        ActivityLog::record('DELETE_BLOCK', 'Map', "Deleted block {$block->id}".($block->label ? " ({$block->label})" : '').'.', $request, 'high');

        $cemeteryId = $block->cemetery_id;

        $block->delete();

        // The plots the block held are now inside nothing, so their `block_id`
        // has to go with it — otherwise every one of them keeps pointing at a
        // row that no longer exists.
        BlockAssignment::syncForCemetery($cemeteryId);

        return response()->json(['success' => true, 'data' => $block]);
    }
}
