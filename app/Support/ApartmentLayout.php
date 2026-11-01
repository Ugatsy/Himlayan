<?php

namespace App\Support;

use App\Models\Plot;
use App\Services\PlotMatchingService;
use Illuminate\Validation\ValidationException;

class ApartmentLayout
{
    public const RULES = [
        'stack_configuration' => ['sometimes', 'array'],
        'stack_configuration.count' => ['required_with:stack_configuration', 'integer', 'min:1', 'max:8'],
        'stack_configuration.stacks' => ['required_with:stack_configuration', 'array', 'min:1', 'max:8'],
        'stack_configuration.stacks.*.section' => ['required', 'string', 'regex:/^[A-Za-z][A-Za-z0-9]{0,15}$/'],
        'stack_configuration.stacks.*.capacity' => ['required', 'integer', 'min:1', 'max:8'],
    ];

    public static function rules(string $prefix = ''): array
    {
        $rules = [];
        foreach (self::RULES as $field => $validation) {
            $rules[$prefix.$field] = array_map(fn (string $rule): string => str_replace('required_with:stack_configuration', 'required_with:'.$prefix.'stack_configuration', $rule), $validation);
        }

        return $rules;
    }

    public static function defaults(int $count = 4): array
    {
        return ['count' => $count, 'stacks' => array_map(
            fn (int $number): array => ['section' => chr(64 + $number), 'capacity' => 8], range(1, $count),
        )];
    }

    /** Called inside the plot write transaction; never edits deceased names. */
    public static function apply(Plot $plot, array $configuration): void
    {
        if (($plot->lot_view ?? $plot->lot_type) !== 'apartment') {
            throw ValidationException::withMessages(['stack_configuration' => 'Only apartment lots have stacks.']);
        }
        $count = (int) $configuration['count'];
        $rows = $configuration['stacks'];
        $sections = array_map(fn (array $row): string => strtoupper(trim($row['section'])), $rows);
        if (count($rows) !== $count || count(array_unique($sections)) !== $count) {
            throw ValidationException::withMessages(['stack_configuration' => 'Provide one unique section per stack.']);
        }

        $existing = $plot->stacks()->get()->keyBy('stack_number');
        $previousNumbers = $existing->pluck('space_number', 'stack_number');
        foreach ($existing as $number => $stack) {
            $used = PlotMatchingService::stackUsedCapacity($plot, $stack);
            if (($number > $count && ($used > 0 || in_array($stack->status, ['occupied', 'reserved'], true)))
                || ($number <= $count && $rows[$number - 1]['capacity'] < $used)) {
                throw ValidationException::withMessages(['stack_configuration' => 'Occupied or reserved stacks cannot be removed, or reduced below their occupancy.']);
            }
        }
        $total = array_sum(array_column($rows, 'capacity'));
        if ($total < (PlotMatchingService::seedOccupyingCounts([$plot->id])[$plot->id] ?? 0)) {
            throw ValidationException::withMessages(['stack_configuration' => 'Total capacity cannot be less than existing occupancy.']);
        }

        $base = $plot->apartmentBaseNumber();
        $numbers = array_map(fn (string $section): string => $base.$section, $sections);
        if (\App\Models\ApartmentStack::where('plot_id', '!=', $plot->id)->whereIn('space_number', $numbers)->exists()) {
            throw ValidationException::withMessages(['stack_configuration' => 'An apartment already uses one of these stack numbers. Choose another apartment number.']);
        }

        // Temporary names allow swapping two section labels under the unique index.
        foreach ($existing as $stack) {
            $stack->update(['space_number' => '__stack_'.\Illuminate\Support\Str::uuid()]);
        }
        $plot->stacks()->where('stack_number', '>', $count)->delete();
        $plot->section = $sections[0];
        $plot->plot_number = $base.$sections[0];
        foreach ($rows as $index => $row) {
            $plot->stacks()->updateOrCreate(['stack_number' => $index + 1], [
                'section' => $sections[$index],
                'space_number' => $base.$sections[$index],
                'capacity' => $row['capacity'],
            ]);
        }
        $renamed = [];
        foreach ($previousNumbers as $number => $previous) {
            if ($number <= $count) {
                $renamed[PlotMatchingService::normalizePlotNumber($previous)] = $base.$sections[$number - 1];
            }
        }
        // Keep records already attached to a renamed stack in that same stack.
        foreach ($plot->contracts()->get() as $contract) {
            foreach (['legacy_plot_location', 'space_number'] as $field) {
                $reference = PlotMatchingService::normalizePlotNumber($contract->$field);
                if (isset($renamed[$reference])) {
                    $contract->$field = $renamed[$reference];
                }
            }
            if ($contract->isDirty()) $contract->saveQuietly();
        }
        foreach ($plot->deceasedRecords()->get() as $record) {
            $reference = PlotMatchingService::normalizePlotNumber($record->legacy_plot_location);
            if (isset($renamed[$reference])) {
                $record->updateQuietly(['legacy_plot_location' => $renamed[$reference]]);
            }
        }
        $plot->stacks_count = $count;
        $plot->capacity = $total;
        $plot->unsetRelation('stacks');
    }
}
