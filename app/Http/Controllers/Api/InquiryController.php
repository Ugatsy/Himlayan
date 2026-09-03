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
        Plot::syncReservedToOccupied();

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
            'inquirer_middle_initial' => ['nullable', 'string'],
            'inquirer_gender' => ['nullable', 'string', 'in:male,female'],
            'contact_number' => ['required', 'string'],
            'email' => ['nullable', 'email'],
            'plot_id' => ['nullable', 'string'],
            'requested_burial_date' => ['nullable', 'date'],
            'deceased_name' => ['nullable', 'string'],
            'deceased_first_name' => ['required', 'string'],
            'deceased_last_name' => ['required', 'string'],
            'deceased_middle_initial' => ['nullable', 'string'],
            'deceased_gender' => ['required', 'string', 'in:male,female'],
            'message' => ['nullable', 'string'],
        ]);

        $combinedFullName = self::combineName($data) ?? $data['full_name'] ?? '';
        $combinedDeceasedName = self::combineDeceasedName($data) ?? $data['deceased_name'] ?? '';

        $clientQuery = Client::where('contact_number', $data['contact_number']);

        if (! empty($data['email'])) {
            $clientQuery->orWhere('email', $data['email']);
        }

        $client = $clientQuery->first();

        if (! $client) {
            $client = Client::create([
                'id' => 'cli-'.Str::uuid(),
                'full_name' => $combinedFullName,
                'contact_number' => $data['contact_number'],
                'email' => $data['email'] ?? null,
                'address' => $data['address'] ?? null,
            ]);
        } elseif (! empty($data['address']) && empty($client->address)) {
            $client->update(['address' => $data['address']]);
        }

        $inquiry = Inquiry::create([
            'id' => 'inq-'.Str::uuid(),
            'client_id' => $client->id,
            'plot_id' => $data['plot_id'] ?? null,
            'full_name' => $combinedFullName,
            'inquirer_first_name' => $data['inquirer_first_name'] ?? null,
            'inquirer_last_name' => $data['inquirer_last_name'] ?? null,
            'inquirer_middle_initial' => $data['inquirer_middle_initial'] ?? null,
            'inquirer_gender' => $data['inquirer_gender'] ?? null,
            'contact_number' => $data['contact_number'],
            'email' => $data['email'] ?? null,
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
            'inquirer_middle_initial' => ['nullable', 'string', 'max:10'],
            'inquirer_gender' => ['required', 'string', 'in:male,female'],
            'address' => ['nullable', 'string', 'max:500'],
            'contact_number' => ['required', 'string', 'regex:/^\d{11}$/'],
            'email' => ['nullable', 'email', 'max:255'],
            'cemetery_id' => ['required', 'string', 'max:255'],
            'cemetery_name' => ['nullable', 'string', 'max:255'],
            'lot_type' => ['nullable', 'string', 'in:single,family'],
            'lot_count' => ['nullable', 'integer', 'min:1', 'max:5'],
            'deceased_first_name' => ['required', 'string', 'max:255'],
            'deceased_last_name' => ['required', 'string', 'max:255'],
            'deceased_middle_initial' => ['nullable', 'string', 'max:10'],
            'deceased_gender' => ['required', 'string', 'in:male,female'],
            'deceased_date_of_birth' => ['nullable', 'date'],
            'deceased_date_of_death' => ['nullable', 'date'],
            'additional_contact_numbers' => ['nullable', 'array', 'max:2'],
            'additional_contact_numbers.*' => ['string', 'regex:/^\d{11}$/'],
            'additional_emails' => ['nullable', 'array', 'max:2'],
            'additional_emails.*' => ['email', 'max:255'],
        ]);

        $combinedFullName = self::combineName($data);
        $combinedDeceasedName = self::combineDeceasedName($data);

        $lotType = $data['lot_type'] ?? 'single';
        $lotCount = max(1, (int) ($data['lot_count'] ?? 1));
        if ($lotType !== 'family') {
            $lotCount = 1;
        }
        $quote = self::quoteLot($lotType, $lotCount);

        $clientQuery = Client::where('contact_number', $data['contact_number']);

        if (! empty($data['email'])) {
            $clientQuery->orWhere('email', $data['email']);
        }

        $client = $clientQuery->first();

        if (! $client) {
            $client = Client::create([
                'id' => 'cli-'.Str::uuid(),
                'full_name' => $combinedFullName,
                'contact_number' => $data['contact_number'],
                'email' => $data['email'] ?? null,
                'address' => $data['address'] ?? null,
            ]);
        } elseif (! empty($data['address']) && empty($client->address)) {
            $client->update(['address' => $data['address']]);
        }

        $inquiry = Inquiry::create([
            'id' => 'inq-'.Str::uuid(),
            'client_id' => $client->id,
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
            'inquirer_middle_initial' => ['sometimes', 'nullable', 'string'],
            'inquirer_gender' => ['sometimes', 'nullable', 'string', 'in:male,female'],
            'contact_number' => ['sometimes', 'string'],
            'email' => ['sometimes', 'nullable', 'email'],
            'requested_burial_date' => ['sometimes', 'nullable', 'date'],
            'deceased_name' => ['sometimes', 'nullable', 'string'],
            'deceased_first_name' => ['sometimes', 'nullable', 'string'],
            'deceased_last_name' => ['sometimes', 'nullable', 'string'],
            'deceased_middle_initial' => ['sometimes', 'nullable', 'string'],
            'deceased_gender' => ['sometimes', 'nullable', 'string', 'in:male,female'],
            'deceased_date_of_birth' => ['sometimes', 'nullable', 'date'],
            'deceased_date_of_death' => ['sometimes', 'nullable', 'date'],
            'message' => ['sometimes', 'nullable', 'string'],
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
            $this->createContractForInquiry($inquiry, $request);
        }

        Plot::syncReservedToOccupied();

        ActivityLog::record('UPDATE_INQUIRY', 'Inquiries', "Updated inquiry {$inquiry->id} status to {$inquiry->status}", $request);

        return response()->json(['success' => true, 'data' => $inquiry->refresh()]);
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
     * Ensure a draft contract exists for the inquiry and return it so the RCC
     * can continue filling the lot rental contract form from the Deed button.
     * Idempotent: returns the existing contract when one is already linked.
     */
    public function createContract(Request $request, string $id): JsonResponse
    {
        $inquiry = Inquiry::find($id);

        if (! $inquiry) {
            return response()->json(['success' => false, 'error' => 'Inquiry not found'], 404);
        }

        $this->createContractForInquiry($inquiry, $request);

        $contract = $inquiry->contract()->with(['client', 'plot', 'preparedBy'])->first();

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Could not create a contract for this inquiry.'], 422);
        }

        return response()->json(['success' => true, 'data' => $contract]);
    }

    /**
     * Reserve the referenced plot when an inquiry is approved.
     */
    private function reservePlotForInquiry(Inquiry $inquiry): void
    {
        $plot = $inquiry->plot_id ? Plot::find($inquiry->plot_id) : null;

        if (! $plot && $inquiry->message) {
            preg_match('/Lot\s*#?([A-Z0-9-]+)/i', $inquiry->message, $matches);

            if (isset($matches[1])) {
                $plot = Plot::whereRaw('LOWER(plot_number) = ?', [strtolower($matches[1])])->first();
            }
        }

        if (! $plot) {
            return;
        }

        $plot->status = 'occupied';
        $plot->burial_date = $inquiry->requested_burial_date ?? now()->addDays(3)->setTime(10, 0);
        $plot->burial_time = '10:00 AM';
        $plot->inquirer_name = $inquiry->client?->full_name ?? $inquiry->full_name ?? 'Inquirer';
        if ($inquiry->deceased_name) {
            $plot->deceased_name = $inquiry->deceased_name;
        }
        $plot->save();
    }

    /**
     * Auto-create a draft Contract linked to the inquiry once the RCC approves it.
     * Idempotent: skips when a contract already exists for this inquiry.
     */
    private function createContractForInquiry(Inquiry $inquiry, Request $request): void
    {
        if (! $inquiry->client_id || $inquiry->contract()->exists()) {
            return;
        }

        $plot = $inquiry->plot_id ? Plot::find($inquiry->plot_id) : null;

        $contract = Contract::create([
            'id' => 'ctr-'.Str::uuid(),
            'contract_number' => 'HMC-2026-'.random_int(1000, 9999),
            'client_id' => $inquiry->client_id,
            'plot_id' => $inquiry->plot_id,
            'inquiry_id' => $inquiry->id,
            'contract_date' => now()->toDateString(),
            'contract_type' => 'new',
            'lot_count' => 1,
            'location' => $inquiry->cemetery_name ?? null,
            'deceased_name_new' => $inquiry->deceased_name ?? null,
            'born_on_new' => $inquiry->deceased_date_of_birth?->format('Y-m-d') ?? null,
            'died_on_new' => $inquiry->deceased_date_of_death?->format('Y-m-d') ?? null,
            'commencement_date' => now()->toDateString(),
            'expiration_date' => now()->addYears(10)->toDateString(),
            'total_amount' => $plot?->price ?? 0,
            'payment_type' => 'installment',
            'status' => Contract::STATUS_DRAFT,
            'prepared_by' => $request->user()?->id,
            'amount_paid' => 0,
            'balance_remaining' => $plot?->price ?? 0,
        ]);

        if ($plot) {
            $plot->status = 'occupied';
            $plot->save();
        }

        if ($inquiry->deceased_name || $inquiry->deceased_date_of_birth || $inquiry->deceased_date_of_death) {
            DeceasedRecord::create([
                'id' => 'dr-'.Str::uuid(),
                'full_name' => $inquiry->deceased_full_name,
                'first_name' => $inquiry->deceased_first_name,
                'last_name' => $inquiry->deceased_last_name,
                'middle_initial' => $inquiry->deceased_middle_initial,
                'gender' => $inquiry->deceased_gender,
                'date_of_birth' => $inquiry->deceased_date_of_birth,
                'date_of_death' => $inquiry->deceased_date_of_death,
                'contract_id' => $contract->id,
                'inquiry_id' => $inquiry->id,
            ]);
        }

        ActivityLog::record('CREATE_CONTRACT', 'Contracts', "Auto-created contract {$contract->id} from approved inquiry {$inquiry->id}", $request);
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
        $mi = $data['inquirer_middle_initial'] ?? '';

        if ($last && $first) {
            return $mi ? "{$last}, {$first} {$mi}." : "{$last}, {$first}";
        }

        return $data['full_name'] ?? '';
    }

    private static function combineDeceasedName(array $data): string
    {
        $last = $data['deceased_last_name'] ?? '';
        $first = $data['deceased_first_name'] ?? '';
        $mi = $data['deceased_middle_initial'] ?? '';

        if ($last && $first) {
            return $mi ? "{$last}, {$first} {$mi}." : "{$last}, {$first}";
        }

        return $data['deceased_name'] ?? '';
    }
}
