<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Contract;
use App\Models\ContractVerifiedFact;
use App\Models\EmailLog;
use App\Services\ContractDocumentEmailService;
use App\Services\ContractRenewalService;
use App\Services\RenewalRejected;
use App\Support\Money;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Renewal endpoints. All rules and money live in ContractRenewalService;
 * this controller validates, audits and shapes responses.
 */
class ContractRenewalController extends Controller
{
    public function __construct(private readonly ContractRenewalService $renewals) {}

    /** Inputs that price a renewal — shared by the preview and the confirmation. */
    private const QUOTE_RULES = [
        'add_deceased' => 'required|boolean',
        // 10-year blocks only
        'term_years' => 'nullable|integer|min:10|max:100|multiple_of:10',
        'payment_date' => 'nullable|date',
        'interment_date' => 'nullable|date',
        'fees' => 'nullable|array|max:10',
        'fees.*.fee_type' => 'required|string|in:penalty,surcharge,adjustment,permit_to_construct,other',
        'fees.*.amount' => 'required|numeric|min:0.01',
        'fees.*.description' => 'nullable|string|max:500',
    ];

    /** Server-calculated preview. Read-only. */
    public function quote(Request $request, Contract $contract): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => $this->renewals->quote($contract, $request->validate(self::QUOTE_RULES)),
        ]);
    }

    /**
     * Confirm a renewal: creates the linked renewal contract, settles it
     * (payment or prepaid credit) and returns it so the UI opens the NEW
     * cycle's workspace. Safe to retry with the same idempotency_key.
     */
    public function renew(Request $request, Contract $contract): JsonResponse
    {
        $validated = $request->validate(self::QUOTE_RULES + [
            'idempotency_key' => 'required|string|min:8|max:64',
            // The Total Due the clerk saw and confirmed.
            'expected_total_due' => 'required|numeric|min:0',
            'payment_date' => 'required|date',
            'interment_date' => 'required_if:add_deceased,true|nullable|date',
            'receipt_number' => 'nullable|string|max:100',
            'payment_method' => 'nullable|string|in:cash,check,bank_transfer,gcash,installment,other',
            'collected_by' => 'nullable|string|max:255',
            'notes' => 'nullable|string|max:500',
            // New deceased (Renew + New Deceased)
            'deceased_first_name' => 'required_if:add_deceased,true|nullable|string|max:255',
            'deceased_last_name' => 'required_if:add_deceased,true|nullable|string|max:255',
            'deceased_middle_initial' => 'nullable|string|max:100',
            'deceased_gender' => 'nullable|string|max:20',
            'deceased_date_of_birth' => 'nullable|date',
            'deceased_date_of_death' => 'nullable|date|before_or_equal:interment_date',
            // Additional informants, stored with the renewal's payment entry
            'informants' => 'nullable|array',
            'informants.*.first_name' => 'required_with:informants|string|max:255',
            'informants.*.last_name' => 'required_with:informants|string|max:255',
            'informants.*.middle_initial' => 'nullable|string|max:100',
            'informants.*.gender' => 'nullable|string|max:20',
            'informants.*.contact_number' => 'nullable|string|max:50',
            'informants.*.email' => 'nullable|email|max:255',
            'informants.*.address_no' => 'nullable|string|max:50',
            'informants.*.street' => 'nullable|string|max:255',
            'informants.*.municipality' => 'nullable|string|max:255',
            'informants.*.barangay' => 'nullable|string|max:255',
            'informants.*.additional_contact_numbers' => 'nullable|array|max:2',
            'informants.*.additional_contact_numbers.*' => 'string|max:50',
            'informants.*.additional_emails' => 'nullable|array|max:2',
            'informants.*.additional_emails.*' => 'nullable|email|max:255',
            'client_contact_numbers' => 'nullable|array|max:3',
            'client_contact_numbers.*' => 'string|max:50',
            'client_emails' => 'nullable|array|max:3',
            'client_emails.*' => 'nullable|email|max:255',
            // Existing client edits
            'full_name' => 'nullable|string|max:255',
            'address' => 'nullable|string|max:500',
            'contact_number' => 'nullable|string|max:50',
            'email' => 'nullable|email|max:255',
            'client' => 'nullable|array',
            'client.last_name' => 'nullable|string|max:255',
            'client.first_name' => 'nullable|string|max:255',
            'client.middle_initial' => 'nullable|string|max:100',
            'client.gender' => 'nullable|string|max:20',
            'client.contact_number' => 'nullable|string|max:50',
            'client.email' => 'nullable|email|max:255',
            'client.address_no' => 'nullable|string|max:50',
            'client.street' => 'nullable|string|max:255',
            'client.municipality' => 'nullable|string|max:255',
            'client.barangay' => 'nullable|string|max:255',
        ]);

        try {
            $result = $this->renewals->renew($contract, $validated, $request->user());
        } catch (RenewalRejected $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
                'code' => $e->reason,
                'quote' => $e->quote,
            ], $e->status);
        }

        $renewal = $result['contract'];

        if ($result['replayed']) {
            // A retry of a confirmation that already succeeded: same cycle, nothing written.
            if ($renewal->renewed_from_contract_id !== $contract->id) {
                return response()->json(['success' => false, 'error' => 'This confirmation was already used for another contract.', 'code' => 'KEY_REUSED'], 409);
            }

            return response()->json([
                'success' => true,
                'replayed' => true,
                'message' => 'Renewal already recorded.',
                'data' => ['id' => $renewal->id, 'contract_number' => $renewal->contract_number],
            ]);
        }

        ActivityLog::record(
            'RENEW_CONTRACT',
            'Contracts',
            "Renewed contract {$contract->contract_number} as {$renewal->contract_number} ("
                .($renewal->renewal_kind === ContractRenewalService::KIND_NEW_DECEASED ? 'Renew + New Deceased' : 'Renew Only')
                .", {$renewal->term_years} yrs, {$renewal->commencement_date->toDateString()} to {$renewal->expiration_date->toDateString()}"
                .((float) $renewal->prepaid_credit_amount > 0 ? ', prepaid credit '.Money::format($renewal->prepaid_credit_amount) : '').')',
            $request,
        );

        // Runs after the renewal is committed, so an SMTP failure never reverts it.
        $documentEmail = app(ContractDocumentEmailService::class)->send(
            $renewal,
            EmailLog::TYPE_CONTRACT_DOCUMENT_RENEWED,
            $request,
        );

        return response()->json([
            'success' => true,
            'replayed' => false,
            'message' => "Renewal {$renewal->contract_number} created. Next: Generate Contract → Approval → Release.",
            'data' => ['id' => $renewal->id, 'contract_number' => $renewal->contract_number],
            'document_email' => $documentEmail,
        ]);
    }

    /**
     * Record a Cemetery Admin-verified fact about a contract with its evidence. The
     * imported values on the contract itself are never changed.
     */
    public function verifyFact(Request $request, Contract $contract): JsonResponse
    {
        $data = $request->validate([
            'fact' => ['required', Rule::in(ContractVerifiedFact::FACTS)],
            'evidence' => 'required|string|min:3|max:1000',
            'value' => 'required',
        ]);
        $data += $request->validate([
            'value' => $data['fact'] === ContractVerifiedFact::ANNUAL_RATE
                ? 'numeric|min:0.01|max:9999999'
                : 'date_format:Y-m-d',
        ]);

        $fact = $this->renewals->verifyFact($contract, $data['fact'], (string) $data['value'], $data['evidence'], $request->user());

        ActivityLog::record(
            'VERIFY_CONTRACT_FACT',
            'Contracts',
            "Verified {$data['fact']} = {$fact->value} for contract {$contract->contract_number} (evidence: {$data['evidence']})",
            $request,
        );

        return response()->json(['success' => true, 'data' => [
            'fact' => $fact->fact,
            'value' => $fact->value,
            'evidence' => $fact->evidence,
            'verified_by' => $request->user()?->name,
            'verified_at' => $fact->verified_at->toIso8601String(),
        ]]);
    }
}
