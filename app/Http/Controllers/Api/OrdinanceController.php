<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Setting;
use App\Services\RentalComputationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class OrdinanceController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => RentalComputationService::fees(),
        ]);
    }

    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            'fees' => ['required', 'array'],
            'fees.new_lot_fee' => ['nullable', 'numeric', 'min:0'],
            'fees.individual_rates' => ['nullable', 'array'],
            'fees.family_rates' => ['nullable', 'array'],
        ]);

        $fees = $data['fees'];

        if (array_key_exists('new_lot_fee', $fees) && $fees['new_lot_fee'] !== null && $fees['new_lot_fee'] !== '') {
            Setting::set('fees.new_lot_fee', (string) $fees['new_lot_fee']);
        }
        if (isset($fees['individual_rates'])) {
            Setting::set('fees.individual_rates', json_encode($fees['individual_rates']));
        }
        if (isset($fees['family_rates'])) {
            Setting::set('fees.family_rates', json_encode($fees['family_rates']));
        }

        ActivityLog::record('UPDATE_ORDINANCE', 'Ordinance', 'Ordinance lot rental fees updated', $request);

        return response()->json([
            'success' => true,
            'message' => 'Ordinance fees updated successfully.',
            'data' => RentalComputationService::fees(),
        ]);
    }
}