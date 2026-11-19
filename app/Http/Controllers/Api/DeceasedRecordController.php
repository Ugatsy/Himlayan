<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\DeceasedRecord;
use App\Models\Contract;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use App\Models\Plot;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use App\Services\PlotMatchingService;

class DeceasedRecordController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $records = DeceasedRecord::with([
            'contract' => function ($q) {
                $q->with(['client', 'plot']);
            },
            'inquiry',
            'plot',
        ])
            ->orderByDesc('date_of_death')
            ->orderByDesc('created_at')
            ->get();

        return response()->json([
            'success' => true,
            'data' => $records,
        ]);
    }

    public function show(string $id): JsonResponse
    {
        $record = DeceasedRecord::with([
            'contract' => function ($q) {
                $q->with(['client', 'plot']);
            },
            'inquiry',
            'plot',
        ])->findOrFail($id);

        return response()->json([
            'success' => true,
            'data' => $record,
        ]);
    }

    public function search(Request $request): JsonResponse
    {
        $q = trim((string) $request->query('q', $request->query('search', $request->query('query', ''))));
        if ($q === '') {
            return response()->json(['success' => true, 'data' => []]);
        }

        $like = '%' . mb_strtolower($q) . '%';

        $records = DeceasedRecord::with([
            'contract' => function ($q2) {
                $q2->with(['client', 'plot']);
            },
            'inquiry',
            'plot',
        ])
            ->where(function ($query) use ($like) {
                $query->whereRaw('LOWER(COALESCE(full_name, \'\')) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(first_name, \'\')) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(last_name, \'\')) LIKE ?', [$like])
                    ->orWhereHas('contract', function ($c) use ($like) {
                        $c->whereRaw('LOWER(COALESCE(contract_number, \'\')) LIKE ?', [$like])
                            ->orWhereHas('client', function ($cl) use ($like) {
                                $cl->whereRaw('LOWER(COALESCE(full_name, \'\')) LIKE ?', [$like]);
                            })
                            ->orWhereHas('plot', function ($p) use ($like) {
                                $p->whereRaw('LOWER(COALESCE(plot_number, \'\')) LIKE ?', [$like]);
                            });
                    })
                    ->orWhereHas('inquiry', function ($i) use ($like) {
                                $i->whereRaw('LOWER(COALESCE(full_name, \'\')) LIKE ?', [$like]);
                    })
                    ->orWhereHas('plot', function ($p) use ($like) {
                        $p->whereRaw('LOWER(COALESCE(plot_number, \'\')) LIKE ?', [$like]);
                    });
            })
            ->limit(20)
            ->get();

        return response()->json([
            'success' => true,
            'data' => $records,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        if (! filled($request->input('full_name'))
            && ! filled($request->input('first_name'))
            && ! filled($request->input('last_name'))) {
            return response()->json([
                'success' => false,
                'message' => 'A deceased name is required.',
                'errors'  => ['full_name' => ['A deceased name is required.']],
            ], 422);
        }

        $data = $request->validate([
            'id' => ['nullable', 'string', 'max:255'],
            'full_name' => ['nullable', 'string', 'max:255'],
            'first_name' => ['nullable', 'string', 'max:255'],
            'last_name' => ['nullable', 'string', 'max:255'],
            'middle_initial' => ['nullable', 'string', 'max:100'],
            'gender' => ['nullable', 'string', 'max:20'],
            'date_of_birth' => ['nullable', 'date'],
            'date_of_death' => ['nullable', 'date'],
            'contract_id' => ['nullable', 'string', 'exists:contracts,id'],
            'plot_id' => ['nullable', 'string', 'exists:plots,id'],
            'inquiry_id' => ['nullable', 'string'],
            'sort_order' => ['nullable', 'integer'],
            'import_batch_id' => ['nullable', 'string'],
            'notes' => ['nullable', 'string'],
        ]);

        // A contract-linked record keeps plot_id in sync with its contract.
        // When there is no contract, plot_id is the direct plot attachment.
        if (! empty($data['contract_id']) && empty($data['plot_id'])) {
            $contract = Contract::find($data['contract_id']);
            $data['plot_id'] = $contract?->plot_id;
        }

        // Reject creating a deceased record linked to a plot that is already full.
        // Direct plot linkage deliberately bypasses this guard: recording a
        // burial that predates its contract must never be blocked by capacity.
        if (! empty($data['contract_id'])) {
            $contract = Contract::with('plot')->find($data['contract_id']);
            if ($contract && $contract->plot) {
                $plot = $contract->plot;
                if ($plot->remaining_capacity <= 0) {
                    return response()->json([
                        'success' => false,
                        'message' => 'This plot is already full; cannot attach a deceased record.',
                        'error' => 'This plot is already full; cannot attach a deceased record.',
                        'code' => 'PLOT_FULL',
                    ], 422);
                }
            }
        }

        $record = DeceasedRecord::create([
            'id' => $data['id'] ?? 'dr-'.Str::uuid(),
            'full_name' => $data['full_name'] ?? null,
            'first_name' => $data['first_name'] ?? null,
            'last_name' => $data['last_name'] ?? null,
            'middle_initial' => $data['middle_initial'] ?? null,
            'gender' => $data['gender'] ?? null,
            'date_of_birth' => $data['date_of_birth'] ?? null,
            'date_of_death' => $data['date_of_death'] ?? null,
            'contract_id' => $data['contract_id'] ?? null,
            'plot_id' => $data['plot_id'] ?? null,
            'inquiry_id' => $data['inquiry_id'] ?? null,
            'sort_order' => $data['sort_order'] ?? 0,
            'import_batch_id' => $data['import_batch_id'] ?? null,
            'notes' => $data['notes'] ?? null,
        ]);

        ActivityLog::record('CREATE_DECEASED_RECORD', 'Records', "Created deceased record {$record->id}.", $request);

        return response()->json([
            'success' => true,
            'data' => $record->fresh()->load(['contract.client', 'contract.plot', 'inquiry', 'plot']),
        ]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        return DB::transaction(fn (): JsonResponse => $this->updateInTransaction($request, $id), 3);
    }

    private function updateInTransaction(Request $request, string $id): JsonResponse
    {
        $record = DeceasedRecord::findOrFail($id);

        $data = $request->validate([
            'full_name' => ['nullable', 'string', 'max:255'],
            'first_name' => ['nullable', 'string', 'max:255'],
            'last_name' => ['nullable', 'string', 'max:255'],
            'middle_initial' => ['nullable', 'string', 'max:100'],
            'gender' => ['nullable', 'string', 'max:20'],
            'date_of_birth' => ['nullable', 'date'],
            'date_of_death' => ['nullable', 'date'],
            'contract_id' => ['nullable', 'string', 'exists:contracts,id'],
            'plot_id' => ['nullable', 'string', 'exists:plots,id'],
            'inquiry_id' => ['nullable', 'string'],
            'sort_order' => ['nullable', 'integer'],
            'import_batch_id' => ['nullable', 'string'],
            'notes' => ['nullable', 'string'],
        ]);

        $referenceRequested = $request->exists('legacy_plot_location');
        $effectiveContractId = array_key_exists('contract_id', $data) ? $data['contract_id'] : $record->contract_id;
        if ($referenceRequested) {
            abort_unless(in_array($request->user()?->role, ['cemetery_admin', 'super_admin'], true), 403);
            $referenceData = $request->validate(['legacy_plot_location' => ['nullable', 'string', 'max:255']]);
            if ($effectiveContractId !== null) {
                throw \Illuminate\Validation\ValidationException::withMessages([
                    'legacy_plot_location' => 'This record follows its contract. Change the plot assignment on the contract instead.',
                ]);
            }
            $data['legacy_plot_location'] = filled($referenceData['legacy_plot_location'] ?? null)
                ? trim($referenceData['legacy_plot_location']) : null;
            // Reference matching owns the link when a Cemetery Admin edits Tomb/Lot No.
            unset($data['plot_id']);
        }

        // Consistency rule: a non-null contract_id is authoritative, so the
        // record's plot_id is derived from that contract. Sending plot_id on
        // its own reassigns a direct record; omitting both leaves the stored
        // links untouched (the UI's normal update path).
        if ($effectiveContractId !== null) {
            $contract = Contract::find($effectiveContractId);
            $data['plot_id'] = $contract?->plot_id;
        }

        // Capacity guard when (re)linking to a different contract.
        if (array_key_exists('contract_id', $data) && $data['contract_id'] !== $record->contract_id) {
            if (! empty($data['contract_id'])) {
                $contract = Contract::with('plot')->find($data['contract_id']);
                if ($contract && $contract->plot) {
                    $plot = $contract->plot;
                    if ($plot->remaining_capacity <= 0) {
                        return response()->json([
                            'success' => false,
                            'message' => 'This plot is already full; cannot attach a deceased record.',
                            'error' => 'This plot is already full; cannot attach a deceased record.',
                            'code' => 'PLOT_FULL',
                        ], 422);
                    }
                }
            }
        }
            foreach (['full_name', 'first_name', 'last_name', 'middle_initial', 'gender', 'date_of_birth', 'date_of_death', 'contract_id', 'plot_id', 'legacy_plot_location', 'inquiry_id', 'import_batch_id', 'notes'] as $field) {
            if (array_key_exists($field, $data)) {
                $record->{$field} = $data[$field];
            }
        }
        if (array_key_exists('sort_order', $data)) {
            $record->sort_order = $data['sort_order'];
        }
        $record->save();

        $autoMatched = $referenceRequested ? PlotMatchingService::syncStandaloneReference($record) : [];

        ActivityLog::record('UPDATE_DECEASED_RECORD', 'Records', "Updated deceased record {$record->id}.", $request);

        return response()->json([
            'success' => true,
            'data' => $record->fresh()->load(['contract.client', 'contract.plot', 'inquiry', 'plot']),
            'auto_matched' => $autoMatched,
        ]);
    }

    public function linkToContract(Request $request, string $id): JsonResponse
    {
        $record = DeceasedRecord::findOrFail($id);

        $data = $request->validate([
            'contract_id' => ['required', 'string', 'exists:contracts,id'],
        ]);

        $contract = Contract::with('plot')->findOrFail($data['contract_id']);

        // Idempotent: already linked to this contract.
        if ($record->contract_id !== $contract->id && $contract->plot) {
            $plot = $contract->plot;
            if ($plot->remaining_capacity <= 0) {
                return response()->json([
                    'success' => false,
                    'message' => 'This plot is already full; cannot link a deceased record.',
                    'error' => 'This plot is already full; cannot link a deceased record.',
                    'code' => 'PLOT_FULL',
                ], 422);
            }
        }

        $record->contract_id = $contract->id;
        $record->plot_id = $contract->plot_id;
        $record->save();

        ActivityLog::record('LINK_DECEASED_RECORD', 'Records', "Linked deceased record {$record->id} to contract {$contract->id}.", $request);

        return response()->json([
            'success' => true,
            'data' => $record->fresh()->load(['contract.client', 'contract.plot', 'inquiry', 'plot']),
        ]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $record = DeceasedRecord::findOrFail($id);
        $recordId = $record->id;
        $record->delete();

        ActivityLog::record('DELETE_DECEASED_RECORD', 'Records', "Deleted deceased record {$recordId}.", $request, 'high');

        return response()->json([
            'success' => true,
        ]);
    }
}
