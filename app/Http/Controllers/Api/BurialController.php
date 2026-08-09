<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Burial;
use App\Models\Plot;
use App\Notifications\BurialScheduled;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class BurialController extends Controller
{
    /** Whitelist of fields the update endpoint is allowed to change. */
    private const UPDATABLE_FIELDS = [
        'plot_id',
        'contract_id',
        'deceased_name',
        'date_of_birth',
        'date_of_death',
        'burial_date',
        'burial_status',
        'notes',
        'ledger_number',
        'tomb_lot_no',
        'tomb_size',
        'date_paid',
        'receipt_number',
        'amount_paid',
        'term_begin',
        'term_end',
        'informant_name',
        'informant_address',
        'remarks',
        'section',
    ];

    public function index(): JsonResponse
    {
        $burials = Burial::with(['plot', 'contract'])
            ->orderByRaw('coalesce(section, \'\') asc')
            ->orderByRaw('cast(ledger_number as unsigned) asc')
            ->orderBy('created_at')
            ->get();

        return response()->json(['success' => true, 'data' => $burials]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'plot_id' => ['nullable', 'string', 'exists:plots,id'],
            'contract_id' => ['nullable', 'string', 'exists:contracts,id'],
            'deceased_name' => ['required', 'string'],
            'date_of_birth' => ['nullable', 'date'],
            'date_of_death' => ['nullable', 'date'],
            'burial_date' => ['nullable', 'date'],
            'notes' => ['nullable', 'string'],
            'ledger_number' => ['nullable', 'string'],
            'tomb_lot_no' => ['nullable', 'string'],
            'tomb_size' => ['nullable', 'string'],
            'date_paid' => ['nullable', 'date'],
            'receipt_number' => ['nullable', 'string'],
            'amount_paid' => ['nullable', 'numeric', 'min:0'],
            'term_begin' => ['nullable', 'string'],
            'term_end' => ['nullable', 'string'],
            'informant_name' => ['nullable', 'string'],
            'informant_address' => ['nullable', 'string'],
            'remarks' => ['nullable', 'string'],
            'section' => ['nullable', 'string'],
        ]);

        $burial = Burial::create([
            'id' => 'bur-'.Str::uuid(),
            'plot_id' => $data['plot_id'] ?? null,
            'contract_id' => $data['contract_id'] ?? null,
            'deceased_name' => $data['deceased_name'],
            'date_of_birth' => $data['date_of_birth'] ?? null,
            'date_of_death' => $data['date_of_death'] ?? null,
            'burial_date' => $data['burial_date'] ?? now(),
            'burial_status' => 'scheduled',
            'scheduled_by' => $request->user()?->id,
            'notes' => $data['notes'] ?? null,
            'ledger_number' => $data['ledger_number'] ?? null,
            'tomb_lot_no' => $data['tomb_lot_no'] ?? null,
            'tomb_size' => $data['tomb_size'] ?? null,
            'date_paid' => $data['date_paid'] ?? null,
            'receipt_number' => $data['receipt_number'] ?? null,
            'amount_paid' => $data['amount_paid'] ?? null,
            'term_begin' => $data['term_begin'] ?? null,
            'term_end' => $data['term_end'] ?? null,
            'informant_name' => $data['informant_name'] ?? null,
            'informant_address' => $data['informant_address'] ?? null,
            'remarks' => $data['remarks'] ?? null,
            'section' => $data['section'] ?? null,
        ]);

        $plot = $data['plot_id'] ? Plot::find($data['plot_id']) : null;
        if ($plot) {
            $plot->current_occupants += 1;
            $plot->status = $plot->current_occupants >= $plot->capacity ? 'full' : 'occupied';
            $plot->save();
        }

        if ($burial->contract?->client) {
            $burial->contract->client->notify(new BurialScheduled($burial));
        }

        ActivityLog::record('SCHEDULE_BURIAL', 'Burials', "Scheduled burial for {$burial->deceased_name} in Plot {$plot?->plot_number}", $request);

        return response()->json(['success' => true, 'data' => $burial->load(['plot', 'contract'])]);
    }

    public function approve(Request $request, string $id): JsonResponse
    {
        $burial = Burial::find($id);

        if (! $burial) {
            return response()->json(['success' => false, 'error' => 'Burial record not found'], 404);
        }

        $burial->update([
            'burial_status' => 'completed',
            'approved_at' => now(),
        ]);

        ActivityLog::record('APPROVE_BURIAL', 'Burials', "Approved burial for {$burial->deceased_name}", $request);

        return response()->json(['success' => true, 'data' => $burial->load(['plot', 'contract'])]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $burial = Burial::find($id);

        if (! $burial) {
            return response()->json(['success' => false, 'error' => 'Burial record not found'], 404);
        }

        $data = $request->validate([
            'plot_id' => ['sometimes', 'nullable', 'string', 'exists:plots,id'],
            'contract_id' => ['sometimes', 'nullable', 'string', 'exists:contracts,id'],
            'deceased_name' => ['sometimes', 'string'],
            'date_of_birth' => ['sometimes', 'nullable', 'date'],
            'date_of_death' => ['sometimes', 'nullable', 'date'],
            'burial_date' => ['sometimes', 'nullable', 'date'],
            'burial_status' => ['sometimes', 'string', 'in:scheduled,completed,cancelled'],
            'notes' => ['sometimes', 'nullable', 'string'],
            'ledger_number' => ['sometimes', 'nullable', 'string'],
            'tomb_lot_no' => ['sometimes', 'nullable', 'string'],
            'tomb_size' => ['sometimes', 'nullable', 'string'],
            'date_paid' => ['sometimes', 'nullable', 'date'],
            'receipt_number' => ['sometimes', 'nullable', 'string'],
            'amount_paid' => ['sometimes', 'nullable', 'numeric', 'min:0'],
            'term_begin' => ['sometimes', 'nullable', 'string'],
            'term_end' => ['sometimes', 'nullable', 'string'],
            'informant_name' => ['sometimes', 'nullable', 'string'],
            'informant_address' => ['sometimes', 'nullable', 'string'],
            'remarks' => ['sometimes', 'nullable', 'string'],
            'section' => ['sometimes', 'nullable', 'string'],
        ]);

        $burial->fill(array_intersect_key($data, array_flip(self::UPDATABLE_FIELDS)));
        $burial->save();

        ActivityLog::record('UPDATE_BURIAL', 'Burials', "Updated burial record {$id}", $request);

        return response()->json(['success' => true, 'data' => $burial->load(['plot', 'contract'])]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $burial = Burial::find($id);

        if (! $burial) {
            return response()->json(['success' => false, 'error' => 'Burial record not found'], 404);
        }

        $plot = Plot::find($burial->plot_id);
        if ($plot) {
            $plot->current_occupants = max(0, (int) $plot->current_occupants - 1);
            $plot->status = $plot->current_occupants === 0 ? 'available' : 'occupied';
            $plot->save();
        }

        ActivityLog::record('DELETE_BURIAL', 'Burials', "Deleted burial record for {$burial->deceased_name}", $request);

        $burial->delete();

        return response()->json(['success' => true]);
    }
}
