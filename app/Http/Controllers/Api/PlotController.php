<?php

namespace App\Http\Controllers\Api;

use App\Events\PlotWorkspaceChanged;
use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\ApartmentStack;
use App\Models\Block;
use App\Models\Burial;
use App\Models\CemeteryMap;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Services\LegacyPlotMatcher;
use App\Services\PathfindingService;
use App\Services\PlotMatchingService;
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

    private const DEFAULT_REGULAR_CAPACITY = 10;

    private const MAX_REGULAR_CAPACITY = 20;

    private static function validateRegularCapacity(?int $capacity, string $view): void
    {
        if ($view !== 'apartment' && $capacity !== null && $capacity > self::MAX_REGULAR_CAPACITY) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'capacity' => 'Single/Ground plot capacity must be between 1 and 20.',
            ]);
        }
    }

    /**
     * Counts-only summary of an auto_matched array for the audit log — no
     * client/contract/financial details, just how many of each record type
     * were linked or flagged, so an Engineer-triggered automatic match is
     * traceable the same way IMPORT_CONTRACTS/RECONCILE_PLOT_MATCHES already
     * are (Task 9, second follow-up session). Returns null when nothing
     * happened, so callers can skip appending an empty clause.
     *
     * @param  array<int, array<string, mixed>>  $autoMatched
     */
    private static function summarizeAutoMatch(array $autoMatched): ?string
    {
        if ($autoMatched === []) {
            return null;
        }

        $linkedContracts = 0;
        $linkedDeceased = 0;
        $flagged = 0;
        $unlinked = 0;

        foreach ($autoMatched as $result) {
            if ($result['unlinked'] ?? false) {
                $unlinked++;
            }
            $isDeceasedRow = array_key_exists('deceased_record_id', $result);

            if ($result['assigned'] ?? false) {
                $isDeceasedRow ? $linkedDeceased++ : $linkedContracts++;
            } elseif (! ($result['unlinked'] ?? false)) {
                $flagged++;
            }
        }

        $parts = [];
        if ($linkedContracts > 0) {
            $parts[] = "{$linkedContracts} contract(s)";
        }
        if ($linkedDeceased > 0) {
            $parts[] = "{$linkedDeceased} deceased record(s)";
        }

        $summary = $parts !== [] ? 'auto-linked '.implode(' and ', $parts) : 'no records auto-linked';
        if ($unlinked > 0) {
            $summary .= "; {$unlinked} deceased record(s) detached after lot-reference change";
        }

        if ($flagged > 0) {
            $summary .= "; {$flagged} candidate(s) flagged for review (ambiguous or capacity-exceeded)";
        }

        return $summary;
    }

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

        // Opt-in only: an absent cemetery_id must keep returning every plot,
        // exactly as before. Admin/reporting screens, the contract form's plot
        // picker, and a workspace's own cross-cemetery export all depend on
        // that organisation-wide read (see RequiresCemeteryScope's docblock) —
        // this filter exists for a caller that explicitly names one cemetery.
        if (($cemeteryId = $request->query('cemetery_id')) !== null && trim((string) $cemeteryId) !== '') {
            $cemeteryId = trim((string) $cemeteryId);

            if ($cemeteryId === 'null') {
                // The literal string "null" is the wire form of "the default,
                // unassigned cemetery" — plots.cemetery_id IS NULL has no
                // string value of its own to match against.
                $query->whereNull('cemetery_id');
            } elseif (! CemeteryMap::where('cemetery_id', $cemeteryId)->exists()) {
                return response()->json([
                    'success' => false,
                    'error' => 'Unknown cemetery_id.',
                ], 404);
            } else {
                $query->where('cemetery_id', $cemeteryId);
            }
        }

        $page = max(1, (int) $request->query('page', 1));
        $limit = min(max(1, (int) $request->query('limit', 100)), 10000);

        $isGuest = $request->user() === null;

        if ($isGuest) {
            // Phase 10 (docs/automatic-plot-matching-implementation.md): the
            // public map's lightweight marker projection. A guest's list
            // response never eager-loads the contract/deceased relations at
            // all — it only needs enough to pick a marker icon and color,
            // not who is buried where (that is show()'s job, on demand,
            // after a search match). Occupancy is still computed correctly
            // via the same SQL aggregate ReportController::occupancy()
            // already uses, so status/color is never wrong, just computed
            // without the per-row relation cost.
            $countSql = Plot::activeContractCountSql();
            $directSql = \App\Services\PlotOccupancyService::directDeceasedCountSql();
            $query->selectRaw("plots.*, ({$countSql}) as active_contract_count, ({$directSql}) as direct_deceased_count");
        } else {
            // A fully-occupied, large cemetery's plot payload (each plot
            // carrying its contract + deceased relations) exceeds the
            // default 128M PHP memory_limit around a few thousand plots per
            // page — this request alone gets more headroom rather than
            // raising the ceiling globally. Guests never hit this path any
            // more (their response carries no relations at all), so this is
            // now exclusively the Engineer/RCC cost it was always about.
            if ($limit > 2000) {
                ini_set('memory_limit', '512M');
            }

            $query->with([
                'occupyingContractsWithDeceased',
                'nonOccupyingContractsWithDeceased',
                'directDeceasedRecordsEagerLoad',
                // Lets getOccupyingContractsAttribute()/getDirectDeceasedRecordsAttribute()
                // resolve each occupant's apartment stack section from the
                // already-loaded collection instead of lazy-loading it once
                // per apartment plot in the page.
                'stacks',
            ]);
        }

        $paginator = $query->orderBy('plot_number')->paginate($limit, ['*'], 'page', $page);

        $items = $paginator->items();

        if ($isGuest) {
            $items = array_map(fn (Plot $plot) => $this->presentPublicList($plot), $items);
        } elseif ($request->user()->role === 'engineer') {
            foreach ($items as $plot) {
                $plot->makeHidden('occupyingContractsWithDeceased');
            }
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
            'stacks',
        ])
            ->where('id', $idOrPlotNumber)
            ->orWhere('plot_number', $idOrPlotNumber)
            ->first();

        if (! $plot) {
            return response()->json(['success' => false, 'error' => 'Plot not found'], 404);
        }

        if ($request->user()?->role === 'engineer') {
            $plot->makeHidden('occupyingContractsWithDeceased');
        }

        // occupancy_summary is deliberately opt-in per instance (see
        // Plot::getOccupancySummaryAttribute()'s docblock) — show() is a
        // single-plot fetch, so appending it here costs a handful of extra
        // queries once, not once per row in a list.
        $payload = $request->user() === null
            ? $this->presentPublicDetail($plot)
            : $plot->append('occupancy_summary');

        return response()->json(['success' => true, 'data' => $payload]);
    }

    /**
     * Lightweight guest list projection (Phase 10): identity, geometry, type
     * and status only — no contract/deceased relations at all, and no
     * per-row query to get them. `computed_status` is still correct (and
     * still the only occupancy field this shape carries) but is computed
     * from the two aggregate columns `index()`'s guest branch selects via
     * `selectRaw`, never from the relation-backed accessor — which is what
     * made this safe to call across every row in the list without N+1.
     *
     * @return array<string, mixed>
     */
    private function presentPublicList(Plot $plot): array
    {
        $usedCapacity = (int) ($plot->active_contract_count ?? 0) + (int) ($plot->direct_deceased_count ?? 0);
        $capacity = (int) $plot->capacity;
        $computedStatus = match (true) {
            $usedCapacity === 0 => 'available',
            $usedCapacity >= $capacity => 'full',
            default => 'occupied',
        };

        // Every appended accessor (computed_status, occupant_count,
        // remaining_capacity, occupying_contracts, held_contracts,
        // has_direct_deceased, direct_deceased_records) falls back to its
        // own fresh query the moment its backing relation is not
        // eager-loaded — which it deliberately never is on this path. That
        // per-row fallback query is exactly the N+1 this projection exists
        // to avoid, so every appended attribute is dropped before
        // serializing, not just filtered out of the array afterward (by
        // then the damage — the query — would already be done).
        $plot->setAppends([]);
        $payload = $plot->toArray();
        unset($payload['active_contract_count'], $payload['direct_deceased_count']);
        $payload['computed_status'] = $computedStatus;

        return $payload;
    }

    /**
     * Public (guest) single-plot detail payload — the on-demand fetch after
     * a search match, where a guest *is* meant to see who is associated
     * with this specific grave. Drops the raw contract relation (buyer and
     * contract PII) while the appended, sanitized `occupying_contracts`
     * accessor is still computed from the already eager-loaded relation
     * (show() loads it regardless of auth, so this is free here — the N+1
     * concern only ever applied to the list).
     *
     * `held_contracts` is additionally stripped for guests (fixed this
     * session, not present before): it is draft/cancelled/for-plot-assignment
     * contracts — never a confirmed occupant — and its own accessor still
     * includes each one's linked deceased name. That is a legitimate
     * Engineer/RCC "does this plot have any paperwork at all" signal, but a
     * public visitor has no reason to see an unreleased, unconfirmed name,
     * and the field was never read by the public frontend in the first
     * place (confirmed by inspection — zero references in
     * MemorialMapPage.tsx) — so there is nothing public-facing that depends
     * on keeping it.
     *
     * @return array<string, mixed>
     */
    private function presentPublicDetail(Plot $plot): array
    {
        $payload = $plot->toArray();

        unset($payload['occupying_contracts_with_deceased']);
        unset($payload['held_contracts']);
        // Engineer/RCC-facing breakdown (counts only, no PII, but no reason
        // to surface internal provenance concepts like
        // historically_confirmed_draft_count on the public map either).
        unset($payload['occupancy_summary']);

        return $payload;
    }

    /**
     * Public "Find a loved one" search (Phase 10, docs/automatic-plot-matching-implementation.md):
     * server-side replacement for `MemorialMapPage.tsx`'s `findDeceasedMatches()` client-side
     * scan over the whole `plots` payload. This is the prerequisite the doc names before the
     * public map's initial marker payload can ever be trimmed — search must stop depending on
     * every plot's full relationship tree being in memory first.
     *
     * Deliberately reproduces `findDeceasedMatches()`'s exact semantics rather than a looser
     * "any deceased record" search, so adopting this endpoint cannot silently change what a
     * visitor can find:
     *  - Contract-linked matches are scoped to `PlotOccupancyService::applyOccupyingContractScope()`
     *    — the same qualifying/active subset the public `occupying_contracts` accessor exposes,
     *    never a draft/cancelled/held contract's deceased name.
     *  - Direct (contract-less) deceased matches are **not** confirmation-filtered — an
     *    unconfirmed imported standalone record is still a real, legitimately associated person
     *    even before it counts toward occupancy (see PlotOccupancyService's class docblock), and
     *    the client-side matcher never filtered on this either.
     *  - One result per plot, contract match preferred over a direct one — mirrors
     *    `findDeceasedMatches()`'s `seenPlotIds` short-circuit exactly, so a plot with several
     *    matching names does not flood the suggestion list with duplicates of itself.
     *  - A name that exists on two different plots (possibly two different cemeteries) still
     *    produces two separate, individually selectable rows — never silently collapsed to one.
     *
     * Returns only what the frontend needs to resolve a `Plot` from its own already-loaded
     * `plots` state and re-run `selectPlotInCemetery()` exactly as today — not a replacement for
     * that state, so adopting this does not require any change to how the detail sidebar, legend
     * or pathfinding read a selected plot.
     */
    public function publicDeceasedSearch(Request $request): JsonResponse
    {
        $request->validate(['q' => ['nullable', 'string', 'max:200']]);
        $query = trim((string) $request->query('q', ''));

        if (mb_strlen($query) < 2) {
            return response()->json(['success' => true, 'data' => []]);
        }

        $limit = min(max(1, (int) $request->query('limit', 8)), 20);
        $like = '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($query)).'%';

        $contractMatches = DeceasedRecord::query()
            ->whereNotNull('contract_id')
            ->whereRaw("LOWER(full_name) LIKE ? ESCAPE '!'", [$like])
            ->whereHas('contract', function ($q) {
                $q->whereNotNull('plot_id');
                \App\Services\PlotOccupancyService::applyOccupyingContractScope($q);
            })
            ->with(['contract.plot'])
            ->orderBy('full_name')
            ->limit($limit * 2)
            ->get()
            ->filter(fn (DeceasedRecord $r) => $r->contract?->plot !== null);

        $directMatches = DeceasedRecord::query()
            ->whereNull('contract_id')
            ->whereNotNull('plot_id')
            ->where(function ($q) use ($like) {
                $q->whereRaw("LOWER(full_name) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereRaw("LOWER(first_name) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereRaw("LOWER(last_name) LIKE ? ESCAPE '!'", [$like]);
            })
            ->with('plot')
            ->orderBy('full_name')
            ->limit($limit * 2)
            ->get()
            ->filter(fn (DeceasedRecord $r) => $r->plot !== null);

        $results = [];

        foreach ($contractMatches as $record) {
            $plot = $record->contract->plot;
            $results[$plot->id] ??= [
                'id' => "contract-{$record->contract_id}",
                'name' => $record->full_name,
                'plot_id' => $plot->id,
                'plot_number' => $plot->plot_number,
                'section' => $plot->section,
                'cemetery_id' => $plot->cemetery_id,
                'type' => 'deceased',
                'date_of_death' => null,
            ];
        }

        foreach ($directMatches as $record) {
            $plot = $record->plot;
            $results[$plot->id] ??= [
                'id' => "direct-{$record->id}",
                'name' => $record->full_name ?: trim(implode(', ', array_filter([$record->last_name, $record->first_name]))),
                'plot_id' => $plot->id,
                'plot_number' => $plot->plot_number,
                'section' => $plot->section,
                'cemetery_id' => $plot->cemetery_id,
                'type' => 'deceased',
                'date_of_death' => $record->date_of_death,
            ];
        }

        $matches = array_slice(array_values($results), 0, $limit);
        ActivityLog::record('PUBLIC_SEARCH', 'Map', 'Searched deceased name: "'.$query.'"; returned '.count($matches).' result(s).', $request);

        return response()->json([
            'success' => true,
            'data' => $matches,
        ]);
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
                'stacks_count' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:8'],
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
            ] + \App\Support\ApartmentLayout::rules(''));

            $lotType = $data['lot_type'];
            $view = $data['lot_view'] ?? ($lotType === 'apartment' ? 'apartment' : 'single');
            $kind = $data['lot_kind'] ?? 'individual';
            self::validateRegularCapacity($data['capacity'] ?? null, $view);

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
                        ->map(function ($num) use ($blockLabel, $view) {
                            $stripped = preg_replace('/^'.preg_quote($blockLabel, '/').'-/', '', $num);
                            if ($view === 'apartment') {
                                $stripped = preg_replace('/(?<=\d)[A-Za-z][A-Za-z0-9]*$/', '', $stripped);
                            }
                            return is_numeric($stripped) ? (int) $stripped : 0;
                        })
                        ->filter()
                        ->values();
                    $maxNum = $existingNumbers->isNotEmpty() ? $existingNumbers->max() : 0;
                    // Explicit legacy references must survive block numbering for auto-matching.
                    if ($view === 'apartment') {
                        $bareNumber = preg_replace('/'.preg_quote($data['section'], '/').'$/i', '', $bareNumber);
                    }
                    if (is_numeric($bareNumber)) {
                        $requestedNum = (int) $bareNumber;
                        $seq = $existingNumbers->contains($requestedNum) ? $maxNum + 1 : max($requestedNum, $maxNum + 1);
                        $finalPlotNumber = $blockLabel.'-'.$seq;
                    }
                }
            }

            if ($view === 'apartment') {
                $data['section'] = mb_strtoupper(trim($data['section']));
                $finalPlotNumber = \App\Support\ApartmentPlotNumber::withSection($finalPlotNumber, $data['section']);
            }

            $result = DB::transaction(function () use ($request, $data, $finalPlotNumber, $lotType, $kind, $view, $actualW, $actualL, $blockId): array {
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
                    'capacity' => $data['capacity'] ?? ($view === 'apartment' ? 8 : self::DEFAULT_REGULAR_CAPACITY),
                    'stacks_count' => $view === 'apartment' ? ($data['stacks_count'] ?? 4) : null,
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
                    \App\Support\ApartmentLayout::apply($plot, $data['stack_configuration'] ?? \App\Support\ApartmentLayout::defaults($data['stacks_count'] ?? 4));
                    $plot->save();
                    $plot->refresh();
                }

                // The client sends the block it detected, but the editor may still be
                // saving that block (its optimistic row has a temporary id), so the
                // stored reference is re-derived from the polygons actually on disk.
                BlockAssignment::syncPlot($plot);

                // Auto-match imported legacy contracts, and standalone historical
                // deceased records (Task 3), to this new plot.
                $autoMatched = LegacyPlotMatcher::matchPendingContracts($plot);
                $autoMatched = array_merge($autoMatched, PlotMatchingService::matchStandaloneDeceasedForPlot($plot));

                event(PlotWorkspaceChanged::forPlot($plot, PlotWorkspaceChanged::CREATED));

                $matchSummary = self::summarizeAutoMatch($autoMatched);
                ActivityLog::record(
                    'CREATE_PLOT',
                    'Map',
                    "Created plot {$plot->plot_number} ({$plot->lot_type}) in section {$plot->section}."
                        .($matchSummary !== null ? " {$matchSummary}." : ''),
                    $request,
                );

                return ['plot' => $plot, 'autoMatched' => $autoMatched];
            });
            $plot = $result['plot'];
            $autoMatched = $result['autoMatched'];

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
                'plots.*.stacks_count' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:8'],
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
            ] + \App\Support\ApartmentLayout::rules('plots.*.'));

            $created = [];
            $autoMatchedAll = [];

            DB::transaction(function () use ($data, &$created, &$autoMatchedAll, $request) {
                foreach ($data['plots'] as $plotData) {
                    $lotType = $plotData['lot_type'];
                    $view = $plotData['lot_view'] ?? ($lotType === 'apartment' ? 'apartment' : 'single');
                    $kind = $plotData['lot_kind'] ?? 'individual';
                    self::validateRegularCapacity($plotData['capacity'] ?? null, $view);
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
                                ->map(function ($num) use ($blockLabel, $view) {
                                    $stripped = preg_replace('/^'.preg_quote($blockLabel, '/').'-/', '', $num);
                                    if ($view === 'apartment') {
                                        $stripped = preg_replace('/(?<=\d)[A-Za-z][A-Za-z0-9]*$/', '', $stripped);
                                    }
                                    return is_numeric($stripped) ? (int) $stripped : 0;
                                })
                                ->filter()
                                ->values();
                            $maxNum = $existingNumbers->isNotEmpty() ? $existingNumbers->max() : 0;
                            if ($view === 'apartment') {
                                $bareNumber = preg_replace('/'.preg_quote($plotData['section'], '/').'$/i', '', $bareNumber);
                            }
                            if (is_numeric($bareNumber)) {
                                $requestedNum = (int) $bareNumber;
                                $seq = $existingNumbers->contains($requestedNum) ? $maxNum + 1 : max($requestedNum, $maxNum + 1);
                                $finalPlotNumber = $blockLabel.'-'.$seq;
                            }
                        }
                    }

                    if ($view === 'apartment') {
                        $plotData['section'] = mb_strtoupper(trim($plotData['section']));
                        $finalPlotNumber = \App\Support\ApartmentPlotNumber::withSection($finalPlotNumber, $plotData['section']);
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
                        'capacity' => $plotData['capacity'] ?? ($view === 'apartment' ? 8 : self::DEFAULT_REGULAR_CAPACITY),
                        'stacks_count' => $view === 'apartment' ? ($plotData['stacks_count'] ?? 4) : null,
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
                        \App\Support\ApartmentLayout::apply($plot, $plotData['stack_configuration'] ?? \App\Support\ApartmentLayout::defaults($plotData['stacks_count'] ?? 4));
                        $plot->save();
                        $plot->refresh();
                    }

                    // The client sends the block it detected, but the editor may still be
                    // saving that block (its optimistic row has a temporary id), so the
                    // stored reference is re-derived from the polygons actually on disk.
                    BlockAssignment::syncPlot($plot);

                    // Auto-match imported legacy contracts, and standalone
                    // historical deceased records (Task 3), to this new plot.
                    $autoMatched = LegacyPlotMatcher::matchPendingContracts($plot);
                    $autoMatched = array_merge($autoMatched, PlotMatchingService::matchStandaloneDeceasedForPlot($plot));

                    event(PlotWorkspaceChanged::forPlot($plot, PlotWorkspaceChanged::CREATED));

                    $matchSummary = self::summarizeAutoMatch($autoMatched);
                    ActivityLog::record(
                        'CREATE_PLOT',
                        'Map',
                        "Created plot {$plot->plot_number} ({$plot->lot_type}) in section {$plot->section}."
                            .($matchSummary !== null ? " {$matchSummary}." : ''),
                        $request,
                    );

                    $created[] = $plot;
                    $autoMatchedAll = array_merge($autoMatchedAll, $autoMatched);
                }
            });

            return response()->json([
                'success' => true,
                'data' => $created,
                'auto_matched' => $autoMatchedAll,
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
        return DB::transaction(function () use ($plot, $data, $request): array {
            $currentPlot = Plot::query()->lockForUpdate()->findOrFail($plot->id);

            return $this->persistPlotUpdateInTransaction($currentPlot, $data, $request);
        }, 3);
    }

    private function persistPlotUpdateInTransaction(Plot $plot, array $data, Request $request): array
    {
        if (($data['lot_view'] ?? $plot->lot_view ?? $plot->lot_type) === 'apartment'
            && (isset($data['section']) || isset($data['plot_number']))) {
            $data['section'] = mb_strtoupper(trim($data['section'] ?? $plot->section));
            $data['plot_number'] = \App\Support\ApartmentPlotNumber::withSection(
                $data['plot_number'] ?? $plot->plot_number, $data['section'], $plot->section,
            );
        }
        self::validateRegularCapacity($data['capacity'] ?? null, $data['lot_view'] ?? $plot->lot_view ?? $plot->lot_type);
        // lot_type and lot_view are independent — changing one must never
        // overwrite the other.  Only handle apartment stacks_count here.
        if (isset($data['lot_view'])) {
            if ($data['lot_view'] !== 'apartment') {
                $plot->stacks_count = null;
                // Otherwise these space_numbers stay reserved forever and
                // block any future apartment from reusing them.
                $plot->stacks()->delete();
            } elseif ($plot->stacks_count === null) {
                $plot->stacks_count = (int) $plot->stacks()->count();
            }
        }

        $plot->fill(array_intersect_key($data, array_flip(self::UPDATABLE_FIELDS)));
        if (isset($data['stack_configuration'])) {
            \App\Support\ApartmentLayout::apply($plot, $data['stack_configuration']);
        } elseif (($plot->lot_view ?? $plot->lot_type) === 'apartment' && $plot->isDirty(['plot_number', 'section'])) {
            $rows = $plot->stacks()->get();
            if ($rows->isNotEmpty()) {
                \App\Support\ApartmentLayout::apply($plot, ['count' => $rows->count(), 'stacks' => $rows->values()->map(fn ($stack, $index) => ['section' => $stack->section ?? chr(65 + $index), 'capacity' => $stack->capacity])->all()]);
            }
        }

        // Area is authoritative and always recomputed from actual
        // dimensions — never from the visual map footprint.
        if (array_key_exists('actual_width_m', $data) || array_key_exists('actual_length_m', $data)) {
            $plot->recomputeActualArea();
        }

        $plot->save();

        // Captured immediately after the main save, before BlockAssignment's
        // own saveQuietly() below can run a second performUpdate() and
        // overwrite wasChanged()/getPrevious() with that second save's
        // (unrelated) dirty set. Previously plot_number's flag was read after
        // that point, which was only ever correct because the common case
        // (block_id unchanged) never triggers a second save; a request that
        // renames a lot and moves it across a block boundary in the same PUT
        // would have silently skipped the auto-match.
        $plotNumberChanged = $plot->wasChanged('plot_number');
        $capacityIncreased = $plot->wasChanged('capacity') && (int) $plot->capacity > (int) ($plot->getPrevious()['capacity'] ?? 0);
        $cemeteryIdChanged = $plot->wasChanged('cemetery_id');
        // block_id can also change explicitly in the payload (not only via
        // the geometry-triggered BlockAssignment call below) — capture that
        // here, OR it in below once BlockAssignment has had its say.
        $blockIdChanged = $plot->wasChanged('block_id');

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
            $blockIdBeforeSync = $plot->block_id;
            BlockAssignment::syncPlot($plot);
            if ($plot->block_id !== $blockIdBeforeSync) {
                $blockIdChanged = true;
            }
        }

        // Auto-match imported legacy contracts: LegacyPlotMatcher (pinned by
        // 23 existing tests) still owns the plot_number trigger exactly as
        // before. block_id/cemetery_id changes previously triggered no
        // matching at all — PlotMatchingService is the new, additive entry
        // point for those (see docs/automatic-plot-matching-implementation.md
        // §0.3/§0.4): it refuses to link when the plot's number is not
        // unique system-wide instead of guessing.
        $identityChanged = $plotNumberChanged || $blockIdChanged || $cemeteryIdChanged || isset($data['stack_configuration']);

        $autoMatched = [];
        if ($plotNumberChanged) {
            $autoMatched = PlotMatchingService::syncStandaloneReferencesForPlot($plot);
        }
        if ($plotNumberChanged || $capacityIncreased || isset($data['stack_configuration'])) {
            $autoMatched = array_merge($autoMatched, LegacyPlotMatcher::matchPendingContracts($plot));
        }
        if ($blockIdChanged || $cemeteryIdChanged) {
            $autoMatched = array_merge($autoMatched, PlotMatchingService::matchContractsForPlot($plot));
        }
        // Standalone historical deceased records (Task 3) match on any lot
        // identity change, not just block/cemetery — unlike contracts, they
        // have no separate LegacyPlotMatcher already covering plot_number.
        if ($identityChanged || $capacityIncreased) {
            $autoMatched = array_merge($autoMatched, PlotMatchingService::matchStandaloneDeceasedForPlot($plot));
        }

        event(PlotWorkspaceChanged::forPlot($plot->refresh(), PlotWorkspaceChanged::UPDATED));

        $matchSummary = self::summarizeAutoMatch($autoMatched);
        ActivityLog::record(
            'UPDATE_PLOT',
            'Map',
            "Updated plot {$plot->plot_number}.".($matchSummary !== null ? " {$matchSummary}." : ''),
            $request,
        );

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
                'stacks_count' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:8'],
                'price' => ['sometimes', 'numeric', 'min:0'],
                'nearest_path_node_id' => ['sometimes', 'nullable', 'string'],
                'notes' => ['sometimes', 'string'],
                'width' => ['sometimes', 'numeric'],
                'height' => ['sometimes', 'numeric'],
                'rotation' => ['sometimes', 'numeric'],
                'color' => ['sometimes', 'nullable', 'string'],
                'cemetery_id' => ['sometimes', 'string'],
                'block_id' => ['sometimes', 'nullable', 'string'],
            ] + \App\Support\ApartmentLayout::rules(''));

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
                'plots.*.stacks_count' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:8'],
                'plots.*.price' => ['sometimes', 'numeric', 'min:0'],
                'plots.*.nearest_path_node_id' => ['sometimes', 'nullable', 'string'],
                'plots.*.notes' => ['sometimes', 'string'],
                'plots.*.width' => ['sometimes', 'numeric'],
                'plots.*.height' => ['sometimes', 'numeric'],
                'plots.*.rotation' => ['sometimes', 'numeric'],
                'plots.*.color' => ['sometimes', 'nullable', 'string'],
                'plots.*.cemetery_id' => ['sometimes', 'string'],
                'plots.*.block_id' => ['sometimes', 'nullable', 'string'],
            ] + \App\Support\ApartmentLayout::rules('plots.*.'));

            $autoMatched = [];
            $updated = DB::transaction(function () use ($data, $request, &$autoMatched) {
                $plots = [];

                foreach ($data['plots'] as $plotData) {
                    $plot = Plot::find($plotData['id']);
                    if (! $plot) {
                        continue;
                    }

                    $result = $this->persistPlotUpdate($plot, $plotData, $request);
                    $plots[] = $result['plot'];
                    $autoMatched = array_merge($autoMatched, $result['auto_matched']);
                }

                return $plots;
            });

            return response()->json([
                'success' => true,
                'data' => [
                    'updated' => count($updated),
                    'plots' => $updated,
                ],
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
                'error' => 'Failed to update plots: '.$e->getMessage(),
            ], 500);
        }
    }

    private function deletePlotPreservingRecords(Plot $plot, Request $request): void
    {
        $contracts = $plot->contracts()->lockForUpdate()->get();
        foreach ($contracts as $contract) {
            // Quiet writes prevent the contract observer from immediately relinking
            // to the plot that is still present until the end of this transaction.
            $contract->updateQuietly([
                'plot_id' => null,
                'legacy_plot_location' => trim((string) $contract->legacy_plot_location) !== ''
                    ? $contract->legacy_plot_location
                    : (PlotMatchingService::matchesReference($plot, $contract->space_number) ? $contract->space_number : $plot->plot_number),
                'assignment_status' => Contract::ASSIGNMENT_UNASSIGNED,
                'assigned_at' => null,
                'assigned_by' => null,
                'verified_at' => null,
                'verified_by' => null,
            ]);
        }

        $records = $plot->deceasedRecords()->lockForUpdate()->get();
        foreach ($records as $record) {
            $record->updateQuietly([
                'plot_id' => null,
                'legacy_plot_location' => trim((string) $record->legacy_plot_location) !== ''
                    ? $record->legacy_plot_location
                    : ($contracts->find($record->contract_id)?->legacy_plot_location ?? $plot->plot_number),
            ]);
        }

        $change = PlotWorkspaceChanged::forPlot($plot, PlotWorkspaceChanged::DELETED);
        $plot->stacks()->delete();
        $plot->forceDelete();

        ActivityLog::record('DELETE_PLOT', 'Map', "Deleted plot {$plot->plot_number}; detached {$contracts->count()} contract(s) and {$records->count()} deceased record(s), preserving their lot references.", $request, 'high');
        event($change);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        return DB::transaction(function () use ($request, $id): JsonResponse {
            $plot = Plot::query()->lockForUpdate()->find($id);
            if (! $plot) {
                return response()->json(['success' => false, 'error' => 'Plot not found'], 404);
            }

            $this->deletePlotPreservingRecords($plot, $request);

            return response()->json(['success' => true, 'data' => $plot]);
        });
    }

    /**
     * Delete many plots in a single transaction, mirroring the per-plot
     * `destroy()` side effects (workspace event + activity log + permanent delete)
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
            $plots = Plot::whereIn('id', $owned)->orderBy('id')->lockForUpdate()->get();

            foreach ($plots as $plot) {
                $this->deletePlotPreservingRecords($plot, $request);
            }

            return $plots->count();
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

        $stacks = $plot->stacks()->get();
        $records = $plot->deceasedRecords()->with('contract')->get();
        foreach ($stacks as $stack) {
            $reference = PlotMatchingService::normalizePlotNumber($stack->space_number);
            $names = $records->filter(fn ($record) => PlotMatchingService::normalizePlotNumber(
                $record->legacy_plot_location ?? $record->contract?->legacy_plot_location ?? $record->contract?->space_number
            ) === $reference)->pluck('full_name')->filter()->all();
            $stack->deceased_names = array_values(array_unique(array_merge($stack->deceased_names ?? [], $names)));
        }

        return response()->json(['success' => true, 'data' => $stacks]);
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
