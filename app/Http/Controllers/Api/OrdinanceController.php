<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Ordinance;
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
            'fees.individual_rates' => ['nullable', 'array'],
            'fees.family_rates' => ['nullable', 'array'],
        ]);

        $fees = $data['fees'];

        // Write-through to the authoritative ordinances table.
        // The open-ended (end_year = null) row is the one in force.
        foreach (['individual_rates', 'family_rates'] as $rateKey) {
            if (! isset($fees[$rateKey]) || ! is_array($fees[$rateKey])) {
                continue;
            }

            foreach ($fees[$rateKey] as $rate) {
                if (! is_array($rate)) {
                    continue;
                }

                $maxYear = isset($rate['max_year']) && $rate['max_year'] !== null && $rate['max_year'] !== ''
                    ? (int) $rate['max_year'] : null;
                $startYear = isset($rate['start_year']) && $rate['start_year'] !== null && $rate['start_year'] !== ''
                    ? (int) $rate['start_year'] : null;
                $annual = is_numeric($rate['annual'] ?? null) ? (float) $rate['annual'] : 0;
                $label = isset($rate['label']) && is_string($rate['label']) ? trim($rate['label']) : '';

                $ordinance = Ordinance::query()
                    ->when(
                        $maxYear === null,
                        fn ($q) => $q->whereNull('end_year'),
                        fn ($q) => $q->where('end_year', $maxYear),
                    )
                    ->first();

                if ($ordinance === null) {
                    $ordinance = new Ordinance();
                    $ordinance->end_year = $maxYear;
                    $ordinance->is_active = $maxYear === null;
                    $ordinance->individual_rate_per_year = 0;
                    $ordinance->family_rate_per_sqm = 0;
                }
                $ordinance->start_year = $startYear;

                if ($label !== '') {
                    $ordinance->name = $label;
                } elseif ($ordinance->name === null || $ordinance->name === '') {
                    $ordinance->name = match (true) {
                        $maxYear === null && $startYear !== null => "{$startYear} - Present",
                        $maxYear === null => 'Current',
                        default => "Before {$maxYear}",
                    };
                }

                if ($rateKey === 'individual_rates') {
                    $ordinance->individual_rate_per_year = $annual;
                    // Decade rate defaults to annual x 10 (§8.2.2 A).
                    $decade = isset($rate['decade']) && is_numeric($rate['decade'])
                        ? (float) $rate['decade']
                        : ($annual > 0 ? $annual * 10 : null);
                    if ($decade !== null) {
                        $ordinance->individual_decade_rate = $decade;
                    }
                } else {
                    $ordinance->family_rate_per_sqm = $annual;
                }

                $ordinance->save();
            }
        }

        // Invariant: exactly one ordinance is in force — the open-ended row.
        Ordinance::query()->whereNull('end_year')->update(['is_active' => true]);
        Ordinance::query()->whereNotNull('end_year')->update(['is_active' => false]);

        ActivityLog::record('UPDATE_ORDINANCE', 'Ordinance', 'Ordinance pricing schedule updated', $request);

        return response()->json([
            'success' => true,
            'message' => 'Ordinance fees updated successfully.',
            'data' => RentalComputationService::fees(),
        ]);
    }
}