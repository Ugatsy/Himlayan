<?php

namespace App\Http\Controllers\Api;

use App\Events\PlotWorkspaceChanged;
use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\ApartmentStack;
use App\Models\Block;
use App\Models\Burial;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Services\LegacyPlotMatcher;
use App\Services\PathfindingService;
use App\Services\RentalComputationService;
use App\Support\BlockAssignment;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class PlotController extends Controller
{
    /** Maximum number of deceased-name stacks allowed on an apartment lot. */
    private const MAX_STACKS = 8;

    /** Whitelist of fields the update endpoint is allowed to change.
     *
     * `status` is deliberately excluded: plot availability is derived from
     * contracts by the ContractObserver/PlotObserver. The map editor has
     * no business mutating it. Deceased/interment columns have been
     * removed — occupancy is contract-driven via deceased_records.
     */
    private const UPDATABLE_FIELDS = [
        'plot_number',
        'name',
        'section',
        'lat',
        'lng',
        'lot_type',
        'lot_kind',
        'lot_view',
        'actual_width_m',
        'actual_length_m',
        'actual_area_sqm',
        'ordinance_price',
        'ordinance_reference',
        'ordinance_id',
        'capacity',
        'stacks_count',
        'price',
        'nearest_path_node_id',
        'notes',
        'width',
        'height',
        'rotation',
        'color',
        'cemetery_id',
        'block_id',
        'lease_started_at',
        'lease_expires_at',
        'last_renewed_at',
    ];

    public function index(Request $request): JsonResponse
    {
        $query = Plot::query();

        if ($section = $request->query('section')) {
            $query->where('section', strtoupper((string) $section));
        }
        if ($lotType = $request->query('lot_type')) {
            $query->where('lot_type', $lotType);
        }
        if ($status = $request->query('status')) {
            // Filter by computed_status (live contract relationships), not the cached plots.status column.
            $query->wherePlotStatus($status);
        }
        if ($minPrice = $request->query('minPrice')) {
            $query->where('price', '>=', (float) $minPrice);
        }
        if ($maxPrice = $request->query('maxPrice')) {
            $query->where('price', '<=', (float) $maxPrice);
        }
        if ($search = $request->query('search')) {
            $query->where(function ($q) use ($search) {
                $q->where('plot_number', 'like', "%{$search}%")
                    ->orWhere('notes', 'like', "%{$search}%");
            });
        }

        $page = max(1, (int) $request->query('page', 1));
        $limit = min(max(1, (int) $request->query('limit', 100)), 10000);

        // A fully-occupied, large cemetery's plot payload (each plot carrying
        // its contract + deceased relations) exceeds the default 128M PHP
        // memory_limit around a few thousand plots per page — this request
        // alone gets more headroom rather than raising the ceiling globally.
        if ($limit > 2000) {
            ini_set('memory_limit', '512M');
        }

        $paginator = $query->with([
            'occupyingContractsWithDeceased',
            'nonOccupyingContractsWithDeceased',
            'directDeceasedRecordsEagerLoad',
        ])
            ->orderBy('plot_number')
            ->paginate($limit, ['*'], 'page', $page);

        $items = $paginator->items();

        if ($request->user() === null) {
            $items = array_map(fn (Plot $plot) => $this->presentPublic($plot), $items);
        }

        return response()->json([
            'success' => true,
            'data' => $items,
            'pagination' => [
                'page' => $paginator->currentPage(),
                'limit' => $paginator->perPage(),
                'total' => $paginator->total(),
                'totalPages' => $paginator->lastPage(),
            ],
        ]);
    }

    public function show(Request $request, string $idOrPlotNumber): JsonResponse
    {
        $plot = Plot::with([
            'occupyingContractsWithDeceased',
            'nonOccupyingContractsWithDeceased',
            'directDeceasedRecordsEagerLoad',
        ])
            ->where('id', $idOrPlotNumber)
            ->orWhere('plot_number', $idOrPlotNumber)
            ->first();

        if (! $plot) {
            return response()->json(['success' => false, 'error' => 'Plot not found'], 404);
        }

        $payload = $request->user() === null ? $this->presentPublic($plot) : $plot;

        return response()->json(['success' => true, 'data' => $payload]);
    }

    /**
     * Public (guest) plot payload: drops the raw contract relation — buyer
     * and contract PII — while the appended, sanitized `occupying_contracts`
     * accessor is still computed from that eager-loaded relation (so the
     * public map does not fall into per-plot N+1 queries).
     *
     * @return array<string, mixed>
     */
    private function presentPublic(Plot $plot): array
    {
        $payload = $plot->toArray();

        unset($payload['occupying_contracts_with_deceased']);

        return $payload;
    }

    /**
     * Suggest the next available lot to assign for a new deceased. Ordered by
     * section then the numeric suffix of the plot number so it walks the
     * cemetery in the same sequence the RCC ledger uses.
     */
    public function nextAvailable(Request $request): JsonResponse
    {
        $query = Plot::query()
            ->whereAvailable()
            ->whereIn('lot_type', ['single', 'family', 'apartment', 'ground']);

        if ($section = $request->query('section')) {
            $query->where('section', strtoupper((string) $section));
        }

        $plots = $query->get(['id', 'plot_number', 'section', 'lot_type', 'status']);

        $sorted = $plots->sortBy(function (Plot $plot) {
            $num = (int) Str::afterLast((string) $plot->plot_number, '-');
            return [strtoupper((string) $plot->section), $num, (string) $plot->plot_number];
        });

        $next = $sorted->first();

        return response()->json([
            'success' => true,
            'data' => $next,
            'suggestions' => $sorted->take(5)->values(),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        try {
            $data = $request->validate([
                'plot_number' => ['required', 'string'],
                'name' => ['nullable', 'string'],
                'section' => ['required', 'string'],
                'lot_type' => ['required', 'string', 'in:single,family,apartment'],
                'lot_kind' => ['nullable', 'string', 'in:individual,family'],
                'lot_view' => ['nullable', 'string', 'in:single,ground,apartment'],
                'actual_width_m' => ['nullable', 'numeric', 'min:0'],
                'actual_length_m' => ['nullable', 'numeric', 'min:0'],
                'ordinance_price' => ['nullable', 'numeric', 'min:0'],
                'ordinance_reference' => ['nullable', 'string'],
                'capacity' => ['nullable', 'integer', 'min:1'],
                'stacks_count' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:8'],
                'price' => ['nullable', 'numeric', 'min:0'],
                'lat' => ['nullable', 'numeric'],
                'lng' => ['nullable', 'numeric'],
                'notes' => ['nullable', 'string'],
                'width' => ['nullable', 'numeric'],
                'height' => ['nullable', 'numeric'],
                'rotation' => ['nullable', 'numeric'],
                'color' => ['nullable', 'string'],
                'cemetery_id' => ['nullable', 'string'],
                'block_id' => ['nullable', 'string'],
            ]);

            $lotType = $data['lot_type'];
            $view = $data['lot_view'] ?? 'single';
            $kind = $data['lot_kind'] ?? 'individual';

            // Authoritative burial dimensions default to the ordinance
            // standard (1 m x 2 m) for individual lots.
            $actualW = $data['actual_width_m'] ?? ($kind === 'individual' ? 1 : null);
            $actualL = $data['actual_length_m'] ?? ($kind === 'individual' ? 2 : null);

            // Auto-increment plot_number within the same block to avoid duplicates.
            // The frontend sends the desired number (e.g. "1"); the backend prefixes
            // it with the block's label and bumps if that exact number exists.
            $finalPlotNumber = $data['plot_number'];
            $blockId = $data['block_id'] ?? null;
            if ($blockId && $data['lot_type'] !== 'block') {
                // Blocks live in their own table, not in `plots` — looking the id
                // up on Plot always missed, which left every lot created inside a
                // block with a bare "1" instead of the "A-1" the block names it by.
                $block = Block::find($blockId);
                if ($block) {
                    $blockLabel = $block->label ?? $block->id;
                    // Strip any existing block prefix to get the bare number
                    $bareNumber = preg_replace('/^'.preg_quote($blockLabel, '/').'-/', '', $data['plot_number']);
                    if (! is_numeric($bareNumber)) {
                        $bareNumber = $data['plot_number'];
                    }
                    // Find the highest existing sequence number in this block
                    $existingNumbers = Plot::where('block_id', $blockId)
                        ->where('lot_type', '!=', 'block')
                        ->pluck('plot_number')
                        ->map(function ($num) use ($blockLabel) {
                            $stripped = preg_replace('/^'.preg_quote($blockLabel, '/').'-/', '', $num);
                            return is_numeric($stripped) ? (int) $stripped : 0;
                        })
                        ->filter()
                        ->values();
                    $maxNum = $existingNumbers->isNotEmpty() ? $existingNumbers->max() : 0;
                    $requestedNum = (int) $bareNumber;
                    // If requested number already exists, use max + 1
                    $seq = $existingNumbers->contains($requestedNum) ? $maxNum + 1 : max($requestedNum, $maxNum + 1);
                    $finalPlotNumber = $blockLabel.'-'.$seq;
                }
            }

            $plot = Plot::create([
                'id' => $request->input('id') ?? 'plot-'.Str::uuid(),
                'plot_number' => $finalPlotNumber,
                'name' => $data['name'] ?? null,
                'section' => $data['section'],
                'lot_type' => $lotType,
                'lot_kind' => $kind,
                'lot_view' => $view,
                'actual_width_m' => $actualW,
                'actual_length_m' => $actualL,
                'actual_area_sqm' => ($actualW !== null && $actualL !== null) ? round($actualW * $actualL, 2) : null,
                'ordinance_price' => $data['ordinance_price'] ?? null,
                'ordinance_reference' => $data['ordinance_reference'] ?? null,
                'capacity' => $data['capacity'] ?? ($kind === 'family' ? 8 : 5),
                'stacks_count' => $view === 'apartment' ? ($data['capacity'] ?? 8) : null,
                'status' => 'available',
                'price' => $data['price'] ?? 15000,
                'lat' => $data['lat'] ?? 16.52559,
                'lng' => $data['lng'] ?? 121.18897,
                'width' => $data['width'] ?? null,
                'height' => $data['height'] ?? null,
                'rotation' => $data['rotation'] ?? null,
                'color' => $data['color'] ?? null,
                'cemetery_id' => $data['cemetery_id'] ?? null,
                'block_id' => $blockId,
                'nearest_path_node_id' => null,
                'notes' => $data['notes'] ?? null,
            ]);

            // An apartment structure immediately gets its numbered stacks
            // (each an independently assignable individual burial space).
            if ($view === 'apartment') {
                $plot->syncStacks($data['capacity'] ?? 8);
                $plot->refresh();
            }

            // The client sends the block it detected, but the editor may still be
            // saving that block (its optimistic row has a temporary id), so the
            // stored reference is re-derived from the polygons actually on disk.
            BlockAssignment::syncPlot($plot);

            // Auto-match imported legacy contracts to this new plot
            $autoMatched = LegacyPlotMatcher::matchPendingContracts($plot);

            event(PlotWorkspaceChanged::forPlot($plot, PlotWorkspaceChanged::CREATED));

            ActivityLog::record('CREATE_PLOT', 'Map', "Created plot {$plot->plot_number} ({$plot->lot_type}) in section {$plot->section}.", $request);

            return response()->json([
                'success' => true,
                'data' => $plot,
                'auto_matched' => $autoMatched,
            ]);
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
                'error' => 'Failed to create plot: '.$e->getMessage(),
            ], 500);
        }
    }

    public function bulkStore(Request $request): JsonResponse
    {
        try {
            $data = $request->validate([
                'plots' => ['required', 'array', 'min:1'],
                'plots.*.plot_number' => ['required', 'string'],
                'plots.*.name' => ['nullable', 'string'],
                'plots.*.section' => ['required', 'string'],
                'plots.*.lot_type' => ['required', 'string', 'in:single,family,apartment'],
                'plots.*.lot_kind' => ['nullable', 'string', 'in:individual,family'],
                'plots.*.lot_view' => ['nullable', 'string', 'in:single,ground,apartment'],
                'plots.*.actual_width_m' => ['nullable', 'numeric', 'min:0'],
                'plots.*.actual_length_m' => ['nullable', 'numeric', 'min:0'],
                'plots.*.ordinance_price' => ['nullable', 'numeric', 'min:0'],
                'plots.*.ordinance_reference' => ['nullable', 'string'],
                'plots.*.capacity' => ['nullable', 'integer', 'min:1'],
                'plots.*.stacks_count' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:8'],
                'plots.*.price' => ['nullable', 'numeric', 'min:0'],
                'plots.*.lat' => ['nullable', 'numeric'],
                'plots.*.lng' => ['nullable', 'numeric'],
                'plots.*.notes' => ['nullable', 'string'],
                'plots.*.width' => ['nullable', 'numeric'],
                'plots.*.height' => ['nullable', 'numeric'],
                'plots.*.rotation' => ['nullable', 'numeric'],
                'plots.*.color' => ['nullable', 'string'],
                'plots.*.cemetery_id' => ['nullable', 'string'],
                'plots.*.block_id' => ['nullable', 'string'],
            ]);

            $created = [];

            DB::transaction(function () use ($data, &$created, $request) {
                foreach ($data['plots'] as $plotData) {
                    $lotType = $plotData['lot_type'];
                    $view = $plotData['lot_view'] ?? 'single';
                    $kind = $plotData['lot_kind'] ?? 'individual';
                    $actualW = $plotData['actual_width_m'] ?? ($kind === 'individual' ? 1 : null);
                    $actualL = $plotData['actual_length_m'] ?? ($kind === 'individual' ? 2 : null);
                    // Auto-increment plot_number within the same block to avoid duplicates.
                    $finalPlotNumber = $plotData['plot_number'];
                    $blockId = $plotData['block_id'] ?? null;
                    if ($blockId && $lotType !== 'block') {
                        $block = Block::find($blockId);
                        if ($block) {
                            $blockLabel = $block->label ?? $block->id;
                            $bareNumber = preg_replace('/^'.preg_quote($blockLabel, '/').'-/', '', $plotData['plot_number']);
                            if (! is_numeric($bareNumber)) {
                                $bareNumber = $plotData['plot_number'];
                            }
                            $existingNumbers = Plot::where('block_id', $blockId)
                                ->where('lot_type', '!=', 'block')
                                ->pluck('plot_number')
                                ->map(function ($num) use ($blockLabel) {
                                    $stripped = preg_replace('/^'.preg_quote($blockLabel, '/').'-/', '', $num);
                                    return is_numeric($stripped) ? (int) $stripped : 0;
                                })
                                ->filter()
                                ->values();
                            $maxNum = $existingNumbers->isNotEmpty() ? $existingNumbers->max() : 0;
                            $requestedNum = (int) $bareNumber;
                            $seq = $existingNumbers->contains($requestedNum) ? $maxNum + 1 : max($requestedNum, $maxNum + 1);
                            $finalPlotNumber = $blockLabel.'-'.$seq;
                        }
                    }

                    $plot = Plot::create([
                        'id' => $plotData['id'] ?? 'plot-'.Str::uuid(),
                        'plot_number' => $finalPlotNumber,
                        'name' => $plotData['name'] ?? null,
                        'section' => $plotData['section'],
                        'lot_type' => $lotType,
                        'lot_kind' => $kind,
                        'lot_view' => $view,
                        'actual_width_m' => $actualW,
                        'actual_length_m' => $actualL,
                        'actual_area_sqm' => ($actualW !== null && $actualL !== null) ? round($actualW * $actualL, 2) : null,
                        'ordinance_price' => $plotData['ordinance_price'] ?? null,
                        'ordinance_reference' => $plotData['ordinance_reference'] ?? null,
                        'capacity' => $plotData['capacity'] ?? ($kind === 'family' ? 8 : 5),
                        'stacks_count' => $view === 'apartment' ? ($plotData['capacity'] ?? 8) : null,
                        'status' => 'available',
                        'price' => $plotData['price'] ?? 15000,
                        'lat' => $plotData['lat'] ?? 16.52559,
                        'lng' => $plotData['lng'] ?? 121.18897,
                        'width' => $plotData['width'] ?? null,
                        'height' => $plotData['height'] ?? null,
                        'rotation' => $plotData['rotation'] ?? null,
                        'color' => $plotData['color'] ?? null,
                        'cemetery_id' => $plotData['cemetery_id'] ?? null,
                        'block_id' => $blockId,
                        'nearest_path_node_id' => null,
                        'notes' => $plotData['notes'] ?? null,
                    ]);

                    // An apartment structure immediately gets its numbered stacks
                    // (each an independently assignable individual burial space).
                    if ($view === 'apartment') {
                        $plot->syncStacks($plotData['capacity'] ?? 8);
                        $plot->refresh();
                    }

                    // The client sends the block it detected, but the editor may still be
                    // saving that block (its optimistic row has a temporary id), so the
                    // stored reference is re-derived from the polygons actually on disk.
                    BlockAssignment::syncPlot($plot);

                    // Auto-match imported legacy contracts to this new plot
                    $autoMatched = LegacyPlotMatcher::matchPendingContracts($plot);

                    event(PlotWorkspaceChanged::forPlot($plot, PlotWorkspaceChanged::CREATED));

                    ActivityLog::record('CREATE_PLOT', 'Map', "Created plot {$plot->plot_number} ({$plot->lot_type}) in section {$plot->section}.", $request);

                    $created[] = $plot;
                }
            });

            return response()->json([
                'success' => true,
                'data' => $created,
            ]);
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
                'error' => 'Failed to create plots: '.$e->getMessage(),
            ], 500);
        }
    }

    /**
     * Apply one validated update payload to a single plot and run the side
     * effects every plot write must carry: block re-assignment when the
     * geometry moved, legacy-contract auto-match when the number changed, the
     * workspace broadcast and the audit row.
     *
     * Shared by `update()` and `bulkUpdate()` so the batch path cannot drift
     * from the single-plot one.
     *
     * @param  array<string, mixed>  $data
     * @return array{plot: Plot, auto_matched: array<int, mixed>}
     */
    private function persistPlotUpdate(Plot $plot, array $data, Request $request): array
    {
        // lot_type and lot_view are independent — changing one must never
        // overwrite the other.  Only handle apartment stacks_count here.
        if (isset($data['lot_view'])) {
            if ($data['lot_view'] !== 'apartment') {
                $plot->stacks_count = null;
            } elseif ($plot->stacks_count === null) {
                $plot->stacks_count = (int) $plot->stacks()->count();
            }
        }

        $plot->fill(array_intersect_key($data, array_flip(self::UPDATABLE_FIELDS)));

        // Area is authoritative and always recomputed from actual
        // dimensions — never from the visual map footprint.
        if (array_key_exists('actual_width_m', $data) || array_key_exists('actual_length_m', $data)) {
            $plot->recomputeActualArea();
        }

        $plot->save();

        // Invalidate the memo before the broadcast so a reader racing the event never sees a stale graph. Scoped id only.
        // A plot's coordinates are vertices in the routing graph — edge
        // weights are haversine distances computed from lat/lng at graph()
        // build time, so a moved plot changes them. NULL-cemetery (legacy
        // default park) plots live only in the unscoped '*' graph, which
        // no guest route builds; skip those — forget(null) would clear
        // every park's memo for no benefit.
        if ($plot->wasChanged(['lat', 'lng']) && $plot->cemetery_id !== null) {
            app(PathfindingService::class)->forget($plot->cemetery_id);
        }

        // A cross-park move stales two memos: the park the plot left (its
        // vertex moved away) and the park it joined (its vertex now
        // appears there). getPrevious() — not getOriginal() — holds the
        // pre-save id: save()'s finishSave() already ran syncOriginal(),
        // so getOriginal() would return the destination here. Never
        // forget(null) for the previous id — that drops every cemetery's
        // memo (NULL cemetery_id = legacy default park).
        if ($plot->wasChanged('cemetery_id')) {
            $prev = $plot->getPrevious()['cemetery_id'] ?? null;
            if ($prev !== null && $prev !== $plot->cemetery_id) {
                app(PathfindingService::class)->forget($prev);
            }
            if ($plot->cemetery_id !== null && $plot->cemetery_id !== $prev) {
                app(PathfindingService::class)->forget($plot->cemetery_id);
            }
        }

        // Moving a lot is the other half of the block↔plot link: dropping a
        // plot into a block has to claim it, and dragging one out has to
        // release it. An explicit `block_id` in the payload is honoured
        // above, but only while the lot stays put — once it moves, the
        // geometry is the authority.
        if (array_key_exists('lat', $data) || array_key_exists('lng', $data)) {
            BlockAssignment::syncPlot($plot);
        }

        // Auto-match imported legacy contracts when plot_number changed
        $autoMatched = [];
        if ($plot->wasChanged('plot_number')) {
            $autoMatched = LegacyPlotMatcher::matchPendingContracts($plot);
        }

        event(PlotWorkspaceChanged::forPlot($plot->refresh(), PlotWorkspaceChanged::UPDATED));

        ActivityLog::record('UPDATE_PLOT', 'Map', "Updated plot {$plot->plot_number}.", $request);

        return ['plot' => $plot, 'auto_matched' => $autoMatched];
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $plot = Plot::find($id);

        if (! $plot) {
            return response()->json(['success' => false, 'error' => 'Plot not found'], 404);
        }

        try {
            $data = $request->validate([
                'plot_number' => ['sometimes', 'string'],
                'name' => ['sometimes', 'nullable', 'string'],
                'section' => ['sometimes', 'string'],
                'lat' => ['sometimes', 'numeric'],
                'lng' => ['sometimes', 'numeric'],
                'lot_type' => ['sometimes', 'string', 'in:single,family,apartment'],
                'lot_kind' => ['sometimes', 'nullable', 'string', 'in:individual,family'],
                'lot_view' => ['sometimes', 'nullable', 'string', 'in:single,ground,apartment'],
                'actual_width_m' => ['sometimes', 'nullable', 'numeric', 'min:0'],
                'actual_length_m' => ['sometimes', 'nullable', 'numeric', 'min:0'],
                'ordinance_price' => ['sometimes', 'nullable', 'numeric', 'min:0'],
                'ordinance_reference' => ['sometimes', 'nullable', 'string'],
                'ordinance_id' => ['sometimes', 'nullable', 'integer', 'exists:ordinances,id'],
                'capacity' => ['sometimes', 'integer', 'min:1'],
                'stacks_count' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:8'],
                'price' => ['sometimes', 'numeric', 'min:0'],
                'nearest_path_node_id' => ['sometimes', 'nullable', 'string'],
                'notes' => ['sometimes', 'string'],
                'width' => ['sometimes', 'numeric'],
                'height' => ['sometimes', 'numeric'],
                'rotation' => ['sometimes', 'numeric'],
                'color' => ['sometimes', 'nullable', 'string'],
                'cemetery_id' => ['sometimes', 'string'],
                'block_id' => ['sometimes', 'nullable', 'string'],
            ]);

            $result = $this->persistPlotUpdate($plot, $data, $request);

            return response()->json([
                'success' => true,
                'data' => $result['plot'],
                'auto_matched' => $result['auto_matched'],
            ]);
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
                'error' => 'Failed to update plot: '.$e->getMessage(),
            ], 500);
        }
    }

    /**
     * Update many plots in one request, mirroring `update()` field for field.
     *
     * The Engineer workspace's multi-select drag used to fire one PUT per
     * selected marker: a twenty-marker drag spent twenty writes of a
     * 240-per-minute budget, so a handful of drags could trip the API limiter
     * mid-gesture. The whole gesture now arrives as one payload and is applied
     * in a single transaction.
     */
    public function bulkUpdate(Request $request): JsonResponse
    {
        try {
            $data = $request->validate([
                'plots' => ['required', 'array', 'min:1'],
                'plots.*.id' => ['required', 'string'],
                'plots.*.plot_number' => ['sometimes', 'string'],
                'plots.*.name' => ['sometimes', 'nullable', 'string'],
                'plots.*.section' => ['sometimes', 'string'],
                'plots.*.lat' => ['sometimes', 'numeric'],
                'plots.*.lng' => ['sometimes', 'numeric'],
                'plots.*.lot_type' => ['sometimes', 'string', 'in:single,family,apartment'],
                'plots.*.lot_kind' => ['sometimes', 'nullable', 'string', 'in:individual,family'],
                'plots.*.lot_view' => ['sometimes', 'nullable', 'string', 'in:single,ground,apartment'],
                'plots.*.actual_width_m' => ['sometimes', 'nullable', 'numeric', 'min:0'],
                'plots.*.actual_length_m' => ['sometimes', 'nullable', 'numeric', 'min:0'],
                'plots.*.ordinance_price' => ['sometimes', 'nullable', 'numeric', 'min:0'],
                'plots.*.ordinance_reference' => ['sometimes', 'nullable', 'string'],
                'plots.*.ordinance_id' => ['sometimes', 'nullable', 'integer', 'exists:ordinances,id'],
                'plots.*.capacity' => ['sometimes', 'integer', 'min:1'],
                'plots.*.stacks_count' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:8'],
                'plots.*.price' => ['sometimes', 'numeric', 'min:0'],
                'plots.*.nearest_path_node_id' => ['sometimes', 'nullable', 'string'],
                'plots.*.notes' => ['sometimes', 'string'],
                'plots.*.width' => ['sometimes', 'numeric'],
                'plots.*.height' => ['sometimes', 'numeric'],
                'plots.*.rotation' => ['sometimes', 'numeric'],
                'plots.*.color' => ['sometimes', 'nullable', 'string'],
                'plots.*.cemetery_id' => ['sometimes', 'string'],
                'plots.*.block_id' => ['sometimes', 'nullable', 'string'],
            ]);

            $updated = DB::transaction(function () use ($data, $request) {
                $plots = [];

                foreach ($data['plots'] as $plotData) {
                    $plot = Plot::find($plotData['id']);
                    if (! $plot) {
                        continue;
                    }

                    $plots[] = $this->persistPlotUpdate($plot, $plotData, $request)['plot'];
                }

                return $plots;
            });

            return response()->json([
                'success' => true,
                'data' => [
                    'updated' => count($updated),
                    'plots' => $updated,
                ],
            ]);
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
                'error' => 'Failed to update plots: '.$e->getMessage(),
            ], 500);
        }
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $plot = Plot::find($id);

        if (! $plot) {
            return response()->json(['success' => false, 'error' => 'Plot not found'], 404);
        }

        // Captured before the delete: the row is gone afterwards, and the
        // broadcast still has to name the cemetery the plot belonged to.
        event(PlotWorkspaceChanged::forPlot($plot, PlotWorkspaceChanged::DELETED));

        ActivityLog::record('DELETE_PLOT', 'Map', "Deleted plot {$plot->plot_number}.", $request, 'high');

        $plot->delete();

        return response()->json(['success' => true, 'data' => $plot]);
    }

    /**
     * Delete many plots in a single transaction, mirroring the per-plot
     * `destroy()` side effects (workspace event + activity log + soft delete)
     * for every id. Accepts `plot_ids` as an array of plot ids.
     */
    public function bulkDestroy(Request $request): JsonResponse
    {
        $data = $request->validate([
            'plot_ids' => ['required', 'array', 'min:1'],
            'plot_ids.*' => ['string'],
        ]);

        $plotIds = array_values(array_unique($data['plot_ids']));

        $owned = Plot::query()
            ->whereIn('id', $plotIds)
            ->pluck('id')
            ->all();

        if ($owned === []) {
            return response()->json(['success' => true, 'data' => ['deleted' => 0]]);
        }

        $deleted = DB::transaction(function () use ($owned, $request) {
            $count = 0;
            foreach ($owned as $id) {
                $plot = Plot::find($id);
                if (! $plot) {
                    continue;
                }

                event(PlotWorkspaceChanged::forPlot($plot, PlotWorkspaceChanged::DELETED));

                ActivityLog::record('DELETE_PLOT', 'Map', "Deleted plot {$plot->plot_number}.", $request, 'high');

                $plot->delete();

                $count++;
            }

            return $count;
        });

        return response()->json(['success' => true, 'data' => ['deleted' => $deleted]]);
    }

    /**
     * Compute a burial lot's ordinance price from its business dimensions.
     * Individual -> fixed new-lot fee; family -> area x per-sqm rate.
     */
    public function ordinancePrice(Request $request): JsonResponse
    {
        $data = $request->validate([
            'lot_kind' => ['required', 'string', 'in:individual,family'],
            'actual_width_m' => ['nullable', 'numeric', 'min:0'],
            'actual_length_m' => ['nullable', 'numeric', 'min:0'],
        ]);

        return response()->json([
            'success' => true,
            'data' => RentalComputationService::computeLotPrice(
                $data['lot_kind'],
                isset($data['actual_width_m']) ? (float) $data['actual_width_m'] : null,
                isset($data['actual_length_m']) ? (float) $data['actual_length_m'] : null,
            ),
        ]);
    }

    /**
     * Known deceased names across the system (burials, contracts, existing
     * stacks and lots) for autocomplete when filling apartment stack slots.
     */
    public function deceasedRecords(Request $request): JsonResponse
    {
        $q = trim((string) $request->query('q', ''));
        $limit = max(1, min(500, (int) $request->query('limit', 20)));

        $names = collect()
            ->merge(Burial::query()->select('deceased_name')->pluck('deceased_name'))
            ->merge(Burial::query()->whereNotNull('deceased_name_new')->where('deceased_name_new', '!=', '')->pluck('deceased_name_new'))
            ->merge(DB::table('contracts')->whereNotNull('deceased_name_new')->where('deceased_name_new', '!=', '')->pluck('deceased_name_new'))
            ->merge(DB::table('contracts')->whereNotNull('deceased_name_old')->where('deceased_name_old', '!=', '')->pluck('deceased_name_old'))
            ->merge(DeceasedRecord::query()->whereNotNull('full_name')->where('full_name', '!=', '')->pluck('full_name'))
            ->merge(ApartmentStack::query()->whereNotNull('deceased_name')->pluck('deceased_name'));

        $list = $names
            ->map(fn ($n) => trim((string) $n))
            ->filter(fn ($n) => $n !== '')
            ->unique()
            ->values();

        if ($q !== '') {
            $list = $list->filter(fn ($n) => stripos($n, $q) !== false)->values();
        }

        return response()->json([
            'success' => true,
            'data' => $list->slice(0, $limit)->values(),
        ]);
    }

    /**
     * List an apartment structure's stack positions.
     */
    public function stacksIndex(string $plotId): JsonResponse
    {
        $plot = Plot::find($plotId);

        if (! $plot) {
            return response()->json(['success' => false, 'error' => 'Plot not found'], 404);
        }

        return response()->json(['success' => true, 'data' => $plot->stacks()->get()]);
    }

    /**
     * Sync an apartment structure's stack positions: regenerate 1..count
     * (preserving kept data), persist per-stack capacity and deceased lists,
     * and mirror flattened names into the parent's deceased_names JSON for
     * public pages. Shrinking past an occupied/reserved stack is refused.
     */
    public function stacksSync(Request $request, string $plotId): JsonResponse
    {
        $plot = Plot::find($plotId);

        if (! $plot) {
            return response()->json(['success' => false, 'error' => 'Plot not found'], 404);
        }

        $data = $request->validate([
            'count' => ['required', 'integer', 'min:1', 'max:'.self::MAX_STACKS],
            'stacks' => ['nullable', 'array'],
            'stacks.*.stack_number' => ['required', 'integer', 'min:1', 'max:'.self::MAX_STACKS],
            'stacks.*.capacity' => ['nullable', 'integer', 'min:1', 'max:'.self::MAX_STACKS],
            'stacks.*.deceased_name' => ['nullable', 'string'],
            'stacks.*.deceased_names' => ['nullable', 'array', 'max:'.self::MAX_STACKS],
            'stacks.*.deceased_names.*' => ['nullable'],
        ]);

        try {
            $count = (int) $data['count'];

            // Refuse shrinking below occupied/reserved positions.
            if ($plot->lot_view === 'apartment') {
                $conflicts = $plot->stacks()
                    ->where('stack_number', '>', $count)
                    ->whereIn('status', ['occupied', 'reserved'])
                    ->pluck('space_number');
                if ($conflicts->isNotEmpty()) {
                    return response()->json([
                        'success' => false,
                        'error' => 'Cannot shrink below occupied/reserved spaces: '.$conflicts->implode(', '),
                    ], 422);
                }
            }

            $plot->syncStacks($count);
            $plot->stacks_count = $count;

            // Remove positions beyond the new count (vacant only — guarded above).
            ApartmentStack::where('plot_id', $plot->id)
                ->where('stack_number', '>', $count)
                ->delete();

            // Persist per-stack capacity + deceased list.
            foreach ($data['stacks'] ?? [] as $stack) {
                $n = (int) $stack['stack_number'];
                if ($n > $count) {
                    continue;
                }
                $model = ApartmentStack::firstOrNew(['plot_id' => $plot->id, 'stack_number' => $n]);
                if (! $model->exists) {
                    $model->space_number = $plot->spaceNumberFor($n);
                }

                if (isset($stack['capacity']) && (int) $stack['capacity'] >= 1) {
                    $model->capacity = min(self::MAX_STACKS, (int) $stack['capacity']);
                }

                // Authoritative list: deceased_names wins; legacy single name
                // is treated as a one-entry list. Coerce defensively — blank
                // slots may arrive as '' or null from the editor.
                $names = $stack['deceased_names'] ?? null;
                if (! is_array($names)) {
                    $names = isset($stack['deceased_name']) ? [$stack['deceased_name']] : [];
                }
                $names = collect($names)
                    ->map(fn ($v) => is_scalar($v) ? trim((string) $v) : '')
                    ->filter(fn ($v) => $v !== '')
                    ->slice(0, self::MAX_STACKS)
                    ->values()
                    ->all();

                $model->deceased_names = $names;
                $model->deceased_name = $names[0] ?? null;
                $model->status = $names !== [] ? 'occupied' : 'available';
                $model->save();
            }

            // Mirror into the parent record for capacity tracking.
            $totalCapacity = (int) $plot->stacks()->get()->sum(fn (ApartmentStack $s) => $s->capacity ?? 8);

            $userNotes = $plot->notes ? (json_decode($plot->notes, true)['user_notes'] ?? null) : null;
            $plot->capacity = max(1, $totalCapacity);
            $plot->notes = json_encode([
                'user_notes' => $userNotes,
            ]);
            $plot->save();

            ActivityLog::record('SYNC_PLOT_STACKS', 'Map', "Synced {$count} stack position(s) for plot {$plot->plot_number}.", $request);

            return response()->json([
                'success' => true,
                'data' => [
                    'stacks' => $plot->stacks()->get(),
                    'plot' => $plot->refresh(),
                ],
            ]);
        } catch (\Throwable $e) {
            report($e);
            return response()->json([
                'success' => false,
                'error' => 'Failed to sync apartment stacks: '.$e->getMessage(),
            ], 500);
        }
    }
}
