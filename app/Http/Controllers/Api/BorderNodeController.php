<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\BorderNode;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class BorderNodeController extends Controller
{
    /**
     * List boundary markers, optionally scoped to a cemetery / type / section,
     * ordered so polylines can be drawn directly from the result.
     */
    public function index(Request $request): JsonResponse
    {
        $query = BorderNode::query();

        if ($cemeteryId = $request->query('cemetery_id')) {
            $query->where('cemetery_id', $cemeteryId);
        }
        if ($borderType = $request->query('border_type')) {
            $query->where('border_type', $borderType);
        }
        if ($section = $request->query('section')) {
            $query->where('section', strtoupper((string) $section));
        }

        $nodes = $query->orderBy('sequence')->orderBy('created_at')->get();

        // Grouped view for polyline rendering: one line per section+type.
        $groups = $nodes
            ->groupBy(fn (BorderNode $node) => ($node->section ?? '_').':'.$node->border_type)
            ->map(fn ($group) => [
                'key' => $group->first()->section.':'.$group->first()->border_type,
                'section' => $group->first()->section,
                'border_type' => $group->first()->border_type,
                'nodes' => $group->values(),
            ])
            ->values();

        return response()->json(['success' => true, 'data' => $nodes, 'groups' => $groups]);
    }

    public function store(Request $request): JsonResponse
    {
        try {
            $data = $request->validate([
                'cemetery_id' => ['nullable', 'string'],
                'section' => ['nullable', 'string'],
                'border_type' => ['nullable', 'string', 'in:cemetery_boundary,block_border,section_border'],
                'label' => ['nullable', 'string'],
                'sequence' => ['nullable', 'integer', 'min:0'],
                'lat' => ['required', 'numeric'],
                'lng' => ['required', 'numeric'],
                'width' => ['nullable', 'numeric'],
                'height' => ['nullable', 'numeric'],
                'rotation' => ['nullable', 'numeric'],
                'vertices' => ['nullable', 'array'],
                'vertices.*' => ['array', 'size:2'],
                'color' => ['nullable', 'string'],
            ]);

            $node = BorderNode::create([
                'id' => 'bn-'.Str::uuid(),
                'cemetery_id' => $data['cemetery_id'] ?? null,
                'section' => isset($data['section']) ? strtoupper($data['section']) : null,
                'border_type' => $data['border_type'] ?? 'section_border',
                'label' => $data['label'] ?? null,
                'sequence' => $data['sequence'] ?? $this->nextSequence($data['cemetery_id'] ?? null),
                'lat' => $data['lat'],
                'lng' => $data['lng'],
                'width' => $data['width'] ?? null,
                'height' => $data['height'] ?? null,
                'rotation' => $data['rotation'] ?? null,
                'vertices' => $data['vertices'] ?? null,
                'color' => $data['color'] ?? null,
            ]);

            ActivityLog::record('CREATE_BORDER_NODE', 'Map', "Created border node {$node->id}".($node->section ? " in section {$node->section}" : '').'.', $request);

            return response()->json(['success' => true, 'data' => $node]);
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
                'error' => 'Failed to create border node: '.$e->getMessage(),
            ], 500);
        }
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $node = BorderNode::find($id);

        if (! $node) {
            return response()->json(['success' => false, 'error' => 'Border node not found'], 404);
        }

        try {
            $data = $request->validate([
                'cemetery_id' => ['sometimes', 'nullable', 'string'],
                'section' => ['sometimes', 'nullable', 'string'],
                'border_type' => ['sometimes', 'string', 'in:cemetery_boundary,block_border,section_border'],
                'label' => ['sometimes', 'nullable', 'string'],
                'sequence' => ['sometimes', 'integer', 'min:0'],
                'lat' => ['sometimes', 'numeric'],
                'lng' => ['sometimes', 'numeric'],
                'width' => ['sometimes', 'nullable', 'numeric'],
                'height' => ['sometimes', 'nullable', 'numeric'],
                'rotation' => ['sometimes', 'nullable', 'numeric'],
                'vertices' => ['sometimes', 'nullable', 'array'],
                'vertices.*' => ['array', 'size:2'],
                'color' => ['sometimes', 'nullable', 'string'],
            ]);

            if (isset($data['section'])) {
                $data['section'] = strtoupper($data['section']);
            }

            $node->fill($data);
            $node->save();

            ActivityLog::record('UPDATE_BORDER_NODE', 'Map', "Updated border node {$node->id}.", $request);

            return response()->json(['success' => true, 'data' => $node->refresh()]);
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
                'error' => 'Failed to update border node: '.$e->getMessage(),
            ], 500);
        }
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $node = BorderNode::find($id);

        if (! $node) {
            return response()->json(['success' => false, 'error' => 'Border node not found'], 404);
        }

        ActivityLog::record('DELETE_BORDER_NODE', 'Map', "Deleted border node {$node->id}.", $request, 'high');

        $node->delete();

        return response()->json(['success' => true, 'data' => $node]);
    }

    /**
     * Next placement number for a cemetery's boundary markers.
     *
     * `sequence` is the order the boundary loop is walked in, so a marker saved
     * without one must not land on 0 — that ties it with every other unsequenced
     * marker and leaves the order up to an id sort, which can produce a
     * self-intersecting outline. Appending is the only safe default: it puts the
     * new marker on the end of the loop the existing markers already describe.
     */
    private function nextSequence(?string $cemeteryId): int
    {
        if ($cemeteryId === null || trim($cemeteryId) === '') {
            return 0;
        }

        return (int) BorderNode::query()
            ->where('cemetery_id', $cemeteryId)
            ->max('sequence') + 1;
    }
}
