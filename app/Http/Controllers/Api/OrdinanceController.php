<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\ApartmentStack;
use App\Models\Ordinance;
use App\Models\Plot;
use App\Services\RentalComputationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class OrdinanceController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => RentalComputationService::fees(),
        ]);
    }

    /**
     * Replace the ordinance schedule with the submitted periods.
     *
     * Rows are matched by `id`, never by year: plots and apartment stacks keep
     * `ordinance_id` as the trace of the schedule that priced them, so closing
     * "2013 - Present" at 2025 must update THAT row's end_year — not copy its
     * rates into a new row and overwrite the original with the new ordinance
     * (the old year-matched upsert did exactly that). Rows missing from the
     * payload are deleted unless something was priced under them.
     */
    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            'periods' => ['required', 'array', 'min:1', 'max:50'],
            'periods.*.id' => ['nullable', 'integer', 'distinct', 'exists:ordinances,id'],
            'periods.*.name' => ['nullable', 'string', 'max:100'],
            'periods.*.start_year' => ['nullable', 'integer', 'between:1800,2200'],
            'periods.*.end_year' => ['nullable', 'integer', 'between:1800,2200', 'distinct'],
            'periods.*.individual_rate_per_year' => ['required', 'numeric', 'min:0', 'max:9999999'],
            'periods.*.individual_decade_rate' => ['nullable', 'numeric', 'min:0', 'max:99999999'],
            'periods.*.family_rate_per_sqm' => ['required', 'numeric', 'min:0', 'max:9999999'],
        ]);

        $periods = collect($data['periods'])
            ->sortBy(fn (array $p): int => $p['end_year'] ?? PHP_INT_MAX)
            ->values();

        $this->assertValidSchedule($periods->all());

        $keptIds = $periods->pluck('id')->filter()->all();
        $removed = Ordinance::query()->whereNotIn('id', $keptIds)->get();
        $inUse = $removed->first(fn (Ordinance $o): bool => Plot::where('ordinance_id', $o->id)->exists()
            || ApartmentStack::where('ordinance_id', $o->id)->exists());
        if ($inUse !== null) {
            throw ValidationException::withMessages([
                'periods' => "\"{$inUse->name}\" cannot be deleted: lots were priced under it. Close it with a Year To instead.",
            ]);
        }

        $changes = DB::transaction(function () use ($periods, $removed): array {
            $created = 0;
            foreach ($periods as $p) {
                $ordinance = isset($p['id']) ? Ordinance::findOrFail($p['id']) : new Ordinance();
                $created += $ordinance->exists ? 0 : 1;
                $individual = (float) $p['individual_rate_per_year'];

                $ordinance->fill([
                    'start_year' => $p['start_year'] ?? null,
                    'end_year' => $p['end_year'] ?? null,
                    'individual_rate_per_year' => $individual,
                    // §8.2.2 A: the 10-year rate defaults to annual x 10.
                    'individual_decade_rate' => isset($p['individual_decade_rate']) && (float) $p['individual_decade_rate'] > 0
                        ? (float) $p['individual_decade_rate']
                        : $individual * 10,
                    'family_rate_per_sqm' => (float) $p['family_rate_per_sqm'],
                    'is_active' => ($p['end_year'] ?? null) === null,
                ]);
                $name = trim((string) ($p['name'] ?? ''));
                $ordinance->name = $name !== '' ? $name : $ordinance->periodLabel();
                $ordinance->save();
            }

            $removed->each->delete();

            return ['created' => $created, 'deleted' => $removed->count()];
        });

        $active = Ordinance::active();
        ActivityLog::record(
            'UPDATE_ORDINANCE',
            'Ordinance',
            sprintf(
                'Ordinance schedule saved: %d period(s), %d added, %d removed; in force: %s',
                $periods->count(),
                $changes['created'],
                $changes['deleted'],
                $active?->name ?? 'none',
            ),
            $request,
        );

        return response()->json([
            'success' => true,
            'message' => 'Ordinance schedule saved.',
            'data' => RentalComputationService::fees(),
        ]);
    }

    /**
     * Exactly one period is in force (no Year To), it is the newest, and the
     * periods never overlap: sorted by Year To, each one starts no earlier
     * than the year the previous one ends.
     *
     * @param  array<int, array<string, mixed>>  $periods  sorted by end_year, open period last
     */
    private function assertValidSchedule(array $periods): void
    {
        $fail = fn (string $message) => throw ValidationException::withMessages(['periods' => $message]);
        $label = fn (array $p): string => trim((string) ($p['name'] ?? '')) ?: (new Ordinance([
            'start_year' => $p['start_year'] ?? null,
            'end_year' => $p['end_year'] ?? null,
        ]))->periodLabel();

        $open = array_filter($periods, fn (array $p): bool => ($p['end_year'] ?? null) === null);
        if (count($open) !== 1) {
            $fail('Exactly one ordinance must be in force (Year To = Present).');
        }

        $previousEnd = null;
        foreach ($periods as $p) {
            $start = $p['start_year'] ?? null;
            $end = $p['end_year'] ?? null;

            if ($start !== null && $end !== null && $start > $end) {
                $fail("\"{$label($p)}\": Year From ({$start}) is after Year To ({$end}).");
            }
            // Sharing the boundary year is allowed — the municipal schedule
            // itself reads "2002 - 2013" then "2013 - Present" (enacted mid-year).
            if ($start !== null && $previousEnd !== null && $start < $previousEnd) {
                $fail("\"{$label($p)}\" starts in {$start}, but the previous ordinance runs until {$previousEnd}.");
            }
            if ($end === null && $start === null && count($periods) > 1) {
                $fail('The ordinance in force needs a Year From.');
            }
            $previousEnd = $end;
        }
    }
}
