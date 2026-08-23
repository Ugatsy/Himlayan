<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Burial;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Lot Rental Ledger endpoints (Payments module).
 *
 * The ledger shares the burials table with the Deceased Records registry, but it
 * is governed by the "payments" module flag so the Records & Cemetery Clerk can
 * maintain receipts, amounts, contract terms, and informants without needing the
 * Burial Scheduling module.
 */
class LotLedgerController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'deceased_name' => ['required', 'string'],
            'section' => ['nullable', 'string'],
            'tomb_lot_no' => ['nullable', 'string'],
            'tomb_lot_letter' => ['nullable', 'string'],
            'tomb_size' => ['nullable', 'string'],
            'ledger_number' => ['nullable', 'string'],
            'receipt_number' => ['nullable', 'string'],
            'date_paid' => ['nullable', 'date'],
            'amount_paid' => ['nullable', 'numeric', 'min:0'],
            'term_begin' => ['nullable', 'string'],
            'term_end' => ['nullable', 'string'],
            'informant_name' => ['nullable', 'string'],
            'informant_address_no' => ['nullable', 'string'],
            'informant_address_street' => ['nullable', 'string'],
            'informant_address_brgy' => ['nullable', 'string'],
            'informant_address_town' => ['nullable', 'string'],
            'remarks' => ['nullable', 'string'],
        ]);

        $burial = Burial::create([
            'id' => 'bur-'.Str::uuid(),
            'deceased_name' => $data['deceased_name'],
            'section' => $data['section'] ?? null,
            'tomb_lot_no' => $data['tomb_lot_no'] ?? null,
            'tomb_lot_letter' => $data['tomb_lot_letter'] ?? null,
            'tomb_size' => $data['tomb_size'] ?? null,
            'ledger_number' => $data['ledger_number'] ?? null,
            'receipt_number' => $data['receipt_number'] ?? null,
            'date_paid' => $data['date_paid'] ?? null,
            'amount_paid' => $data['amount_paid'] ?? null,
            'term_begin' => $data['term_begin'] ?? null,
            'term_end' => $data['term_end'] ?? null,
            'informant_name' => $data['informant_name'] ?? null,
            'informant_address_no' => $data['informant_address_no'] ?? null,
            'informant_address_street' => $data['informant_address_street'] ?? null,
            'informant_address_brgy' => $data['informant_address_brgy'] ?? null,
            'informant_address_town' => $data['informant_address_town'] ?? null,
            'remarks' => $data['remarks'] ?? null,
            'burial_status' => 'scheduled',
            'scheduled_by' => $request->user()?->id,
        ]);

        ActivityLog::record(
            'CREATE_LOT_LEDGER',
            'Payments',
            "Created lot rental ledger entry {$burial->deceased_name}",
            $request
        );

        return response()->json(['success' => true, 'data' => $burial]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $burial = Burial::find($id);

        if (! $burial) {
            return response()->json(['success' => false, 'error' => 'Ledger entry not found'], 404);
        }

        $data = $request->validate([
            'receipt_number' => ['sometimes', 'nullable', 'string'],
            'date_paid' => ['sometimes', 'nullable', 'date'],
            'amount_paid' => ['sometimes', 'nullable', 'numeric', 'min:0'],
            'term_begin' => ['sometimes', 'nullable', 'string'],
            'term_end' => ['sometimes', 'nullable', 'string'],
            'informant_name' => ['sometimes', 'nullable', 'string'],
            'informant_address_no' => ['sometimes', 'nullable', 'string'],
            'informant_address_street' => ['sometimes', 'nullable', 'string'],
            'informant_address_brgy' => ['sometimes', 'nullable', 'string'],
            'informant_address_town' => ['sometimes', 'nullable', 'string'],
            'remarks' => ['sometimes', 'nullable', 'string'],
        ]);

        $burial->fill($data)->save();

        ActivityLog::record(
            'UPDATE_LOT_LEDGER',
            'Payments',
            "Updated lot rental ledger entry {$burial->ledger_number} ({$burial->deceased_name})",
            $request
        );

        return response()->json(['success' => true, 'data' => $burial]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $burial = Burial::find($id);

        if (! $burial) {
            return response()->json(['success' => false, 'error' => 'Ledger entry not found'], 404);
        }

        ActivityLog::record(
            'DELETE_LOT_LEDGER',
            'Payments',
            "Deleted lot rental ledger entry {$burial->ledger_number} ({$burial->deceased_name})",
            $request
        );

        $burial->delete();

        return response()->json(['success' => true]);
    }
}
