<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Block;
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

            return response()->json(['success' => true, 'data' => $block]);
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

            $block->fill($data);
            $block->save();

            ActivityLog::record('UPDATE_BLOCK', 'Map', "Updated block {$block->id}".($block->label ? " ({$block->label})" : '').'.', $request);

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

        $block->delete();

        return response()->json(['success' => true, 'data' => $block]);
    }
}
