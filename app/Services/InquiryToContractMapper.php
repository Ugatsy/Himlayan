<?php

namespace App\Services;

use App\Models\Inquiry;
use App\Models\Plot;
use Illuminate\Support\Str;

class InquiryToContractMapper
{
    public static function toContractFields(Inquiry $inquiry, ?Plot $plot = null): array
    {
        return [
            'client_id' => $inquiry->client_id,
            'plot_id' => $inquiry->plot_id,
            'location' => $inquiry->cemetery_name,
            'lot_type' => $inquiry->lot_type,
            'lot_count' => $inquiry->lot_count ?? 1,
            'total_amount' => $plot?->price ?? $inquiry->quoted_price ?? 0,
            'deceased_first_name' => $inquiry->deceased_first_name,
            'deceased_last_name' => $inquiry->deceased_last_name,
            'deceased_middle_initial' => $inquiry->deceased_middle_initial,
            'deceased_gender' => $inquiry->deceased_gender,
            'deceased_name_new' => self::combineName($inquiry),
            'born_on_new' => $inquiry->deceased_date_of_birth?->format('Y-m-d'),
            'died_on_new' => $inquiry->deceased_date_of_death?->format('Y-m-d'),
            'contract_type' => 'new',
            'commencement_date' => now()->toDateString(),
            'expiration_date' => now()->addYears(10)->toDateString(),
            'payment_type' => 'installment',
            'status' => 'draft',
            'inquiry_id' => $inquiry->id,
        ];
    }

    public static function toDeceasedRecord(Inquiry $inquiry, string $contractId): ?array
    {
        if (! $inquiry->deceased_first_name && ! $inquiry->deceased_last_name) {
            return null;
        }

        return [
            'id' => 'dr-'.Str::uuid(),
            'full_name' => self::combineName($inquiry),
            'first_name' => $inquiry->deceased_first_name,
            'last_name' => $inquiry->deceased_last_name,
            'middle_initial' => $inquiry->deceased_middle_initial,
            'gender' => $inquiry->deceased_gender,
            'date_of_birth' => $inquiry->deceased_date_of_birth,
            'date_of_death' => $inquiry->deceased_date_of_death,
            'contract_id' => $contractId,
            'inquiry_id' => $inquiry->id,
        ];
    }

    private static function combineName(Inquiry $inquiry): ?string
    {
        $first = $inquiry->deceased_first_name ?? '';
        $mi = \App\Support\NameFormat::middle($inquiry->deceased_middle_initial);
        $mi = $mi !== '' ? ' '.$mi : '';
        $last = $inquiry->deceased_last_name ?? '';

        if ($first || $last) {
            return trim("{$first}{$mi} {$last}");
        }

        return null;
    }
}
