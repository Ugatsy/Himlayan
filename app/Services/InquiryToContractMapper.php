<?php

namespace App\Services;

use App\Models\Inquiry;
use Illuminate\Support\Str;

/**
 * Builds the deceased_records row for a contract created from an inquiry.
 *
 * Owned by ContractController::store() — the "create contract from inquiry"
 * action in the Contracts workspace.
 */
class InquiryToContractMapper
{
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