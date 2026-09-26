<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\CemeteryMap;
use App\Models\Client;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Models\Inquiry;
use App\Models\User;
use App\Services\InquiryToContractMapper;
use App\Services\RentalComputationService;
use App\Services\UserNotifier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class InquiryController extends Controller
{
    /** Whitelist of fields the update endpoint is allowed to change. */
    private const UPDATABLE_FIELDS = [
        'plot_id',
        'cemetery_id',
        'cemetery_name',
        'certificate_of_death',
        'full_name',
        'inquirer_first_name',
        'inquirer_last_name',
        'inquirer_middle_initial',
        'inquirer_gender',
        'contact_number',
        'email',
        'informant_address_no',
        'informant_address_street',
        'informant_address_brgy',
        'informant_address_town',
        'requested_burial_date',
        'deceased_name',
        'deceased_first_name',
        'deceased_last_name',
        'deceased_middle_initial',
        'deceased_gender',
        'deceased_date_of_birth',
        'deceased_date_of_death',
        'message',
        'status',
    ];

    public function index(): JsonResponse
    {
        // Ticket semantics: an inquiry leaves the queue once it has been
        // converted into a contract — it lives under the Contracts module then.
        $inquiries = Inquiry::with(['client', 'plot', 'contract'])
            ->whereDoesntHave('contract')
            ->orderByDesc('created_at')
            ->get()
            ->map(function (Inquiry $inquiry) {
                $data = $inquiry->toArray();
                $data['full_name'] = $inquiry->inquirer_full_name ?? $inquiry->full_name ?? $inquiry->client?->full_name ?? '';
                $data['deceased_name'] = $inquiry->deceased_full_name ?? $inquiry->deceased_name ?? '';
                $data['contact_number'] = $inquiry->contact_number ?? $inquiry->client?->contact_number ?? '';
                $data['email'] = $inquiry->email ?? $inquiry->client?->email ?? '';

                return $data;
            });

        return response()->json(['success' => true, 'data' => $inquiries]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'full_name' => ['nullable', 'string'],
            'inquirer_first_name' => ['required_with:inquirer_last_name', 'nullable', 'string'],
            'inquirer_last_name' => ['required_with:inquirer_first_name', 'nullable', 'string'],
            'inquirer_middle_initial' => ['nullable', 'string', 'max:100'],
            'inquirer_gender' => ['nullable', 'string', 'in:male,female'],
            'contact_number' => ['required', 'string'],
            'email' => ['nullable', 'email'],
            'plot_id' => ['nullable', 'string'],
            'requested_burial_date' => ['nullable', 'date'],
            'deceased_name' => ['nullable', 'string'],
            'deceased_first_name' => ['required', 'string'],
            'deceased_last_name' => ['required', 'string'],
            'deceased_middle_initial' => ['nullable', 'string', 'max:100'],
            'deceased_gender' => ['required', 'string', 'in:male,female'],
            'message' => ['nullable', 'string'],
            'informant_address_no' => ['nullable', 'string'],
            'informant_address_street' => ['nullable', 'string'],
            'informant_address_brgy' => ['nullable', 'string'],
            'informant_address_town' => ['nullable', 'string'],
        ]);

        $combinedFullName = self::combineName($data) ?? $data['full_name'] ?? '';
        $combinedDeceasedName = self::combineDeceasedName($data) ?? $data['deceased_name'] ?? '';

        $inquiry = Inquiry::create([
            'id' => 'inq-'.Str::uuid(),
            'client_id' => null,
            'plot_id' => $data['plot_id'] ?? null,
            'full_name' => $combinedFullName,
            'inquirer_first_name' => $data['inquirer_first_name'] ?? null,
            'inquirer_last_name' => $data['inquirer_last_name'] ?? null,
            'inquirer_middle_initial' => $data['inquirer_middle_initial'] ?? null,
            'inquirer_gender' => $data['inquirer_gender'] ?? null,
            'contact_number' => $data['contact_number'],
            'email' => $data['email'] ?? null,
            'informant_address_no' => $data['informant_address_no'] ?? null,
            'informant_address_street' => $data['informant_address_street'] ?? null,
            'informant_address_brgy' => $data['informant_address_brgy'] ?? null,
            'informant_address_town' => $data['informant_address_town'] ?? null,
            'inquiry_date' => now()->toDateString(),
            'requested_burial_date' => $data['requested_burial_date'] ?? null,
            'deceased_name' => $combinedDeceasedName,
            'deceased_first_name' => $data['deceased_first_name'] ?? null,
            'deceased_last_name' => $data['deceased_last_name'] ?? null,
            'deceased_middle_initial' => $data['deceased_middle_initial'] ?? null,
            'deceased_gender' => $data['deceased_gender'] ?? null,
            'message' => $data['message'] ?? null,
            'status' => 'pending',
        ]);

        ActivityLog::record('SUBMIT_INQUIRY', 'Inquiries', "Public inquiry submitted by {$combinedFullName}");

        UserNotifier::notifyRole(
            User::ROLE_RCC,
            'inquiry',
            'New Memorial Lots Inquiry',
            "{$combinedFullName} submitted a Memorial Lots inquiry".($combinedDeceasedName ? " for {$combinedDeceasedName}" : '').'.',
            '/admin/inquiries'
        );

        return response()->json(['success' => true, 'data' => $inquiry]);
    }

    /**
     * Public ordinance price quote for the Inquirer Form. Individual lots
     * are the fixed new-lot fee on the standard 1 m x 2 m (2 sq m) lot;
     * family lots follow the active ordinance schedule over the default
     * 10-year term: lots x 2 sq m x years x per-sqm/yr family rate.
     *
     * @return array{lot_type: string, lot_count: int, area_sqm: float, contract_years: int|null, rate_per_sqm_year: float|null, price: float, reference: string}
     */
    private static function quoteLot(string $lotType, int $lotCount): array
    {
        $areaSqm = $lotCount * 2.0;

        if ($lotType === 'family') {
            $quote = RentalComputationService::computeLotPrice('family', 2.0, (float) $lotCount);

            return [
                'lot_type' => 'family',
                'lot_count' => $lotCount,
                'area_sqm' => $areaSqm,
                'contract_years' => RentalComputationService::DEFAULT_CONTRACT_YEARS,
                'rate_per_sqm_year' => RentalComputationService::familyLotRatePerSqm(),
                'price' => $quote['price'],
                'reference' => $quote['reference'],
            ];
        }

        $quote = RentalComputationService::computeLotPrice('individual');

        return [
            'lot_type' => 'single',
            'lot_count' => 1,
            'area_sqm' => $areaSqm,
            'contract_years' => null,
            'rate_per_sqm_year' => null,
            'price' => $quote['price'],
            'reference' => $quote['reference'],
        ];
    }

    /**
     * Ordinance price quote consumed by the public Inquirer Form so the
     * displayed price always matches the active ordinance schedule.
     */
    public function publicLotQuote(Request $request): JsonResponse
    {
        $data = $request->validate([
            'lot_type' => ['required', 'string', 'in:single,family'],
            'lot_count' => ['nullable', 'integer', 'min:1', 'max:5'],
        ]);

        return response()->json([
            'success' => true,
            'data' => self::quoteLot($data['lot_type'], max(1, (int) ($data['lot_count'] ?? 1))),
        ]);
    }

    /**
     * Public inquirer form submission. Accepts the certificate of death as a
     * multipart upload plus the engineer-created cemetery the inquirer picked.
     */
    public function storeInquirer(Request $request): JsonResponse
    {
        $data = $request->validate([
            'full_name' => ['nullable', 'string', 'max:255'],
            'inquirer_first_name' => ['required', 'string', 'max:255'],
            'inquirer_last_name' => ['required', 'string', 'max:255'],
            'inquirer_middle_initial' => ['nullable', 'string', 'max:100'],
            'inquirer_gender' => ['required', 'string', 'in:male,female'],
            'contact_number' => ['required', 'string', 'regex:/^\d{11}$/'],
            'email' => ['nullable', 'email', 'max:255'],
            'cemetery_id' => ['required', 'string', 'max:255'],
            'cemetery_name' => ['nullable', 'string', 'max:255'],
            'lot_type' => ['nullable', 'string', 'in:single,family'],
            'lot_count' => ['nullable', 'integer', 'min:1', 'max:5'],
            'deceased_first_name' => ['required', 'string', 'max:255'],
            'deceased_last_name' => ['required', 'string', 'max:255'],
            'deceased_middle_initial' => ['nullable', 'string', 'max:100'],
            'deceased_gender' => ['required', 'string', 'in:male,female'],
            'deceased_date_of_birth' => ['nullable', 'date'],
            'deceased_date_of_death' => ['nullable', 'date'],
            'additional_contact_numbers' => ['nullable', 'array', 'max:2'],
            'additional_contact_numbers.*' => ['string', 'regex:/^\d{11}$/'],
            'additional_emails' => ['nullable', 'array', 'max:2'],
            'additional_emails.*' => ['email', 'max:255'],
            'informant_address_no' => ['nullable', 'string'],
            'informant_address_street' => ['nullable', 'string'],
            'informant_address_brgy' => ['nullable', 'string'],
            'informant_address_town' => ['nullable', 'string'],
        ]);

        $combinedFullName = self::combineName($data);
        $combinedDeceasedName = self::combineDeceasedName($data);

        $lotType = $data['lot_type'] ?? 'single';
        $lotCount = max(1, (int) ($data['lot_count'] ?? 1));
        if ($lotType !== 'family') {
            $lotCount = 1;
        }
        $quote = self::quoteLot($lotType, $lotCount);

        $inquiry = Inquiry::create([
            'id' => 'inq-'.Str::uuid(),
            'client_id' => null,
            'cemetery_id' => $data['cemetery_id'],
            'cemetery_name' => $data['cemetery_name'] ?? null,
            'lot_type' => $lotType,
            'lot_count' => $lotCount,
            'quoted_price' => $quote['price'],
            'full_name' => $combinedFullName,
            'inquirer_first_name' => $data['inquirer_first_name'],
            'inquirer_last_name' => $data['inquirer_last_name'],
            'inquirer_middle_initial' => $data['inquirer_middle_initial'] ?? null,
            'inquirer_gender' => $data['inquirer_gender'],
            'contact_number' => $data['contact_number'],
            'email' => $data['email'] ?? null,
            'additional_contact_numbers' => $data['additional_contact_numbers'] ?? null,
            'additional_emails' => $data['additional_emails'] ?? null,
            'informant_address_no' => $data['informant_address_no'] ?? null,
            'informant_address_street' => $data['informant_address_street'] ?? null,
            'informant_address_brgy' => $data['informant_address_brgy'] ?? null,
            'informant_address_town' => $data['informant_address_town'] ?? null,
            'inquiry_date' => now()->toDateString(),
            'deceased_name' => $combinedDeceasedName,
            'deceased_first_name' => $data['deceased_first_name'],
            'deceased_last_name' => $data['deceased_last_name'],
            'deceased_middle_initial' => $data['deceased_middle_initial'] ?? null,
            'deceased_gender' => $data['deceased_gender'],
            'deceased_date_of_birth' => $data['deceased_date_of_birth'] ?? null,
            'deceased_date_of_death' => $data['deceased_date_of_death'] ?? null,
            'status' => 'pending',
        ]);

        $activityCemetery = $data['cemetery_name'] ?? $data['cemetery_id'];

        $lotSummary = $lotType === 'family'
            ? sprintf('Family lot × %d (%.0f sq m), quoted ₱%s', $lotCount, $quote['area_sqm'], number_format($quote['price'], 2))
            : sprintf('Individual lot (1 slot, %.0f sq m), quoted ₱%s', $quote['area_sqm'], number_format($quote['price'], 2));

        ActivityLog::record('SUBMIT_INQUIRY', 'Inquiries', "Inquirer form submission from {$combinedFullName} for cemetery {$activityCemetery} — {$lotSummary}");

        UserNotifier::notifyRole(
            User::ROLE_RCC,
            'inquiry',
            'New Inquirer Form Submission',
            "{$combinedFullName} submitted the Inquirer Form for cemetery {$activityCemetery}".($combinedDeceasedName ? " ({$combinedDeceasedName})" : '').'. '
                ."Requested lot: {$lotSummary}. Heads up: the inquirer must visit the office bringing the Certificate of Death and payment for the lot for approval. "
                .'The specific lot will be assigned by the RCC based on availability.',
            '/admin/inquiries'
        );

        return response()->json(['success' => true, 'data' => $inquiry]);
    }

    /**
     * Public list of engineer-created cemeteries for the inquirer form
     * search/dropdown filter.
     */
    public function publicCemeteries(): JsonResponse
    {
        $cemeteries = CemeteryMap::query()
            ->orderBy('name')
            ->orderByDesc('created_at')
            ->get()
            ->map(fn (CemeteryMap $map) => [
                'id' => $map->cemetery_id ?? $map->id,
                'name' => $map->name,
            ])
            ->unique('id')
            ->values();

        return response()->json(['success' => true, 'data' => $cemeteries]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $inquiry = Inquiry::find($id);

        if (! $inquiry) {
            return response()->json(['success' => false, 'error' => 'Inquiry not found'], 404);
        }

        $data = $request->validate([
            'plot_id' => ['sometimes', 'nullable', 'string'],
            'full_name' => ['sometimes', 'nullable', 'string'],
            'inquirer_first_name' => ['sometimes', 'nullable', 'string'],
            'inquirer_last_name' => ['sometimes', 'nullable', 'string'],
            'inquirer_middle_initial' => ['sometimes', 'nullable', 'string', 'max:100'],
            'inquirer_gender' => ['sometimes', 'nullable', 'string', 'in:male,female'],
            'contact_number' => ['sometimes', 'string'],
            'email' => ['sometimes', 'nullable', 'email'],
            'requested_burial_date' => ['sometimes', 'nullable', 'date'],
            'deceased_name' => ['sometimes', 'nullable', 'string'],
            'deceased_first_name' => ['sometimes', 'nullable', 'string'],
            'deceased_last_name' => ['sometimes', 'nullable', 'string'],
            'deceased_middle_initial' => ['sometimes', 'nullable', 'string', 'max:100'],
            'deceased_gender' => ['sometimes', 'nullable', 'string', 'in:male,female'],
            'deceased_date_of_birth' => ['sometimes', 'nullable', 'date'],
            'deceased_date_of_death' => ['sometimes', 'nullable', 'date'],
            'message' => ['sometimes', 'nullable', 'string'],
            'informant_address_no' => ['sometimes', 'nullable', 'string'],
            'informant_address_street' => ['sometimes', 'nullable', 'string'],
            'informant_address_brgy' => ['sometimes', 'nullable', 'string'],
            'informant_address_town' => ['sometimes', 'nullable', 'string'],
            'status' => ['sometimes', 'string', 'in:pending,contacted,approved,rejected,completed,closed'],
        ]);

        if (! empty($data['inquirer_first_name']) || ! empty($data['inquirer_last_name'])) {
            $data['full_name'] = self::combineName($data);
        }
        if (! empty($data['deceased_first_name']) || ! empty($data['deceased_last_name'])) {
            $data['deceased_name'] = self::combineDeceasedName($data);
        }

        $inquiry->fill(array_intersect_key($data, array_flip(self::UPDATABLE_FIELDS)));
        $inquiry->processed_by = $request->user()?->id ?? $inquiry->processed_by;
        $inquiry->processed_at = now();
        $inquiry->save();

        if ($inquiry->status === 'approved') {
            $this->reservePlotForInquiry($inquiry);
        }

        ActivityLog::record('UPDATE_INQUIRY', 'Inquiries', "Updated inquiry {$inquiry->id} status to {$inquiry->status}", $request);

        return response()->json(['success' => true, 'data' => $inquiry->refresh()]);
    }

    /**
     * Convert an inquiry into a draft contract (the "Deed" action in the
     * admin pipeline). Idempotent: an already-converted inquiry returns its
     * existing contract, which also removes it from the queue.
     */
    public function createContract(Request $request, string $id): JsonResponse
    {
        $inquiry = Inquiry::with('client')->find($id);

        if (! $inquiry) {
            return response()->json(['success' => false, 'error' => 'Inquiry not found'], 404);
        }

        if ($inquiry->contract()->exists()) {
            return response()->json(['success' => true, 'data' => $inquiry->contract]);
        }

        $plot = $inquiry->plot_id ? Plot::find($inquiry->plot_id) : null;

        if ($plot && $plot->free_slots <= 0) {
            return response()->json([
                'success' => false,
                'code' => 'PLOT_UNAVAILABLE',
                'error' => "Lot #{$plot->plot_number} is no longer available ({$plot->free_slots} slots remaining).",
            ], 422);
        }

        $client = $inquiry->client;
        if (! $client) {
            $address = trim(implode(', ', array_filter([
                $inquiry->informant_address_no,
                $inquiry->informant_address_street,
                $inquiry->informant_address_brgy,
                $inquiry->informant_address_town,
            ])));

            $client = Client::create([
                'id' => 'cli-'.Str::uuid(),
                'full_name' => $inquiry->inquirer_full_name ?? $inquiry->full_name ?? 'Unknown Client',
                'contact_number' => $inquiry->contact_number,
                'email' => $inquiry->email,
                'address' => $address !== '' ? $address : null,
                'id_number' => 'PENDING',
                'id_type' => 'Others',
            ]);

            $inquiry->client_id = $client->id;
            $inquiry->save();
        }

        $fields = InquiryToContractMapper::toContractFields($inquiry, $plot);
        $fields['id'] = 'ctr-'.Str::uuid();
        $fields['contract_number'] = 'HMC-2026-'.random_int(1000, 9999);
        $fields['client_id'] = $client->id;
        $fields['contract_date'] = now()->toDateString();
        $fields['amount_paid'] = 0;
        $fields['balance_remaining'] = $fields['total_amount'] ?? 0;

        $contract = Contract::create($fields);

        if ($deceasedData = InquiryToContractMapper::toDeceasedRecord($inquiry, $contract->id)) {
            DeceasedRecord::create($deceasedData);
        }

        ActivityLog::record(
            'CREATE_CONTRACT',
            'Inquiries',
            "Converted inquiry {$inquiry->id} into draft contract {$contract->contract_number}",
            $request
        );

        return response()->json(['success' => true, 'data' => $contract]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $inquiry = Inquiry::find($id);

        if (! $inquiry) {
            return response()->json(['success' => false, 'error' => 'Inquiry not found'], 404);
        }

        $inquirer = $inquiry->full_name ?? $inquiry->client?->full_name ?? 'Inquirer';

        ActivityLog::record('DELETE_INQUIRY', 'Inquiries', "Deleted inquiry from {$inquirer}", $request);

        $inquiry->delete();

        return response()->json(['success' => true]);
    }

    /**
     * Reserve the referenced plot when an inquiry is approved.
     *
     * Plot status is contract-driven — no manual status or deceased data
     * is written here. The status will update when a contract is created
     * for this plot via the ContractObserver.
     */
    private function reservePlotForInquiry(Inquiry $inquiry): void
    {
        // Plot occupancy is derived from contracts → deceased_records.
        // No direct writes to the plots table are needed here.
    }

    /**
     * Return all inquiries (including converted ones) for a given plot,
     * used to populate the old-deceased read-only table in the contract form.
     */
    public function byPlot(string $plotId): JsonResponse
    {
        $inquiries = Inquiry::where('plot_id', $plotId)
            ->orderByDesc('created_at')
            ->get()
            ->map(fn (Inquiry $inquiry) => [
                'id' => $inquiry->id,
                'deceased_name' => $inquiry->deceased_full_name ?? $inquiry->deceased_name ?? '',
                'deceased_first_name' => $inquiry->deceased_first_name,
                'deceased_last_name' => $inquiry->deceased_last_name,
                'deceased_middle_initial' => $inquiry->deceased_middle_initial,
                'deceased_date_of_birth' => $inquiry->deceased_date_of_birth?->format('Y-m-d'),
                'deceased_date_of_death' => $inquiry->deceased_date_of_death?->format('Y-m-d'),
                'requested_burial_date' => $inquiry->requested_burial_date?->format('Y-m-d'),
                'created_at' => $inquiry->created_at->toIso8601String(),
            ]);

        return response()->json(['success' => true, 'data' => $inquiries]);
    }

    private static function combineName(array $data): string
    {
        $last = $data['inquirer_last_name'] ?? '';
        $first = $data['inquirer_first_name'] ?? '';
        $mi = \App\Support\NameFormat::middle($data['inquirer_middle_initial'] ?? null);

        if ($last && $first) {
            return $mi !== '' ? "{$last}, {$first} {$mi}" : "{$last}, {$first}";
        }

        return $data['full_name'] ?? '';
    }

    private static function combineDeceasedName(array $data): string
    {
        $last = $data['deceased_last_name'] ?? '';
        $first = $data['deceased_first_name'] ?? '';
        $mi = \App\Support\NameFormat::middle($data['deceased_middle_initial'] ?? null);

        if ($last && $first) {
            return $mi !== '' ? "{$first} {$mi} {$last}" : "{$first} {$last}";
        }

        return $data['deceased_name'] ?? '';
    }

    /**
     * GET /api/inquirer/municipalities
     *
     * Returns the 15 Nueva Vizcaya municipality names. No auth or feature
     * gate — this is public reference data consumed by both the public
     * inquirer form and the admin inquiries panel.
     */
    public function municipalities(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => config('nueva-vizcaya-addresses.municipalities', []),
        ]);
    }

    /**
     * GET /api/inquirer/barangays?municipality=Bayombong
     *
     * Returns the barangay list for a given Nueva Vizcaya municipality.
     * No auth or feature gate — public reference data.
     *
     * TODO: After a data-cleanup pass on legacy free-text values, stricter
     * validation (Rule::in) can be added for informant_address_town and
     * informant_address_brgy on the store/update endpoints.
     */
    public function barangays(Request $request): JsonResponse
    {
        $municipality = $request->query('municipality', '');
        $all = config('nueva-vizcaya-addresses.barangays', []);

        if (! $municipality || ! isset($all[$municipality])) {
            return response()->json([
                'success' => true,
                'data' => [],
            ]);
        }

        return response()->json([
            'success' => true,
            'data' => $all[$municipality],
        ]);
    }
}
