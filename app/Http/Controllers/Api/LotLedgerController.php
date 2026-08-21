<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Burial;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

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
