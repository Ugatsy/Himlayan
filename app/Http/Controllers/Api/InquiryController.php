<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\CemeteryMap;
use App\Models\Client;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\Inquiry;
use App\Models\User;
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
        'contact_number',
        'email',
        'requested_burial_date',
        'deceased_name',
        'message',
        'status',
    ];

    public function index(): JsonResponse
    {
        Plot::syncReservedToOccupied();

        $inquiries = Inquiry::with(['client', 'plot', 'contract'])
            ->orderByDesc('created_at')
            ->get()
            ->map(function (Inquiry $inquiry) {
                $data = $inquiry->toArray();
                $data['full_name'] = $inquiry->full_name ?? $inquiry->client?->full_name ?? '';
                $data['contact_number'] = $inquiry->contact_number ?? $inquiry->client?->contact_number ?? '';
                $data['email'] = $inquiry->email ?? $inquiry->client?->email ?? '';

                return $data;
            });

        return response()->json(['success' => true, 'data' => $inquiries]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'full_name' => ['required', 'string'],
            'contact_number' => ['required', 'string'],
            'email' => ['nullable', 'email'],
            'plot_id' => ['nullable', 'string'],
            'requested_burial_date' => ['nullable', 'date'],
            'deceased_name' => ['nullable', 'string'],
            'message' => ['nullable', 'string'],
        ]);

        $clientQuery = Client::where('contact_number', $data['contact_number']);

        if (! empty($data['email'])) {
            $clientQuery->orWhere('email', $data['email']);
        }

        $client = $clientQuery->first();

        if (! $client) {
            $client = Client::create([
                'id' => 'cli-'.Str::uuid(),
                'full_name' => $data['full_name'],
                'contact_number' => $data['contact_number'],
                'email' => $data['email'] ?? null,
            ]);
        }

        $inquiry = Inquiry::create([
            'id' => 'inq-'.Str::uuid(),
            'client_id' => $client->id,
            'plot_id' => $data['plot_id'] ?? null,
            'full_name' => $data['full_name'],
            'contact_number' => $data['contact_number'],
            'email' => $data['email'] ?? null,
            'inquiry_date' => now()->toDateString(),
            'requested_burial_date' => $data['requested_burial_date'] ?? null,
            'deceased_name' => $data['deceased_name'] ?? null,
            'message' => $data['message'] ?? null,
            'status' => 'pending',
        ]);

        ActivityLog::record('SUBMIT_INQUIRY', 'Inquiries', "Public inquiry submitted by {$client->full_name}");

        UserNotifier::notifyRole(
            User::ROLE_RCC,
            'inquiry',
            'New Memorial Lots Inquiry',
            "{$client->full_name} submitted a Memorial Lots inquiry".($data['deceased_name'] ?? null ? " for {$data['deceased_name']}" : '').'.',
            '/admin/inquiries'
        );

        return response()->json(['success' => true, 'data' => $inquiry]);
    }

    /**
     * Public inquirer form submission. Accepts the certificate of death as a
     * multipart upload plus the engineer-created cemetery the inquirer picked.
     */
    public function storeInquirer(Request $request): JsonResponse
    {
        $data = $request->validate([
            'full_name' => ['required', 'string', 'max:255'],
            'contact_number' => ['required', 'string', 'regex:/^\d{11}$/'],
            'email' => ['nullable', 'email', 'max:255'],
            'cemetery_id' => ['required', 'string', 'max:255'],
            'cemetery_name' => ['nullable', 'string', 'max:255'],
            'deceased_name' => ['required', 'string', 'max:255'],
            'additional_contact_numbers' => ['nullable', 'array', 'max:2'],
            'additional_contact_numbers.*' => ['string', 'regex:/^\d{11}$/'],
            'additional_emails' => ['nullable', 'array', 'max:2'],
            'additional_emails.*' => ['email', 'max:255'],
            'message' => ['nullable', 'string', 'max:2000'],
            'certificate_of_death' => ['required', 'file', 'mimes:pdf,jpg,jpeg,png,webp', 'max:10240'],
        ]);

        $certificatePath = null;
        if ($request->hasFile('certificate_of_death')) {
            $certificatePath = $request
                ->file('certificate_of_death')
                ->store('inquiries/certificates', 'public');
        }

        $clientQuery = Client::where('contact_number', $data['contact_number']);

        if (! empty($data['email'])) {
            $clientQuery->orWhere('email', $data['email']);
        }

        $client = $clientQuery->first();

        if (! $client) {
            $client = Client::create([
                'id' => 'cli-'.Str::uuid(),
                'full_name' => $data['full_name'],
                'contact_number' => $data['contact_number'],
                'email' => $data['email'] ?? null,
            ]);
        }

        $inquiry = Inquiry::create([
            'id' => 'inq-'.Str::uuid(),
            'client_id' => $client->id,
            'cemetery_id' => $data['cemetery_id'],
            'cemetery_name' => $data['cemetery_name'] ?? null,
            'certificate_of_death' => $certificatePath,
            'full_name' => $data['full_name'],
            'contact_number' => $data['contact_number'],
            'email' => $data['email'] ?? null,
            'additional_contact_numbers' => $data['additional_contact_numbers'] ?? null,
            'additional_emails' => $data['additional_emails'] ?? null,
            'inquiry_date' => now()->toDateString(),
            'deceased_name' => $data['deceased_name'],
            'message' => $data['message'] ?? null,
            'status' => 'pending',
        ]);

        $activityCemetery = $data['cemetery_name'] ?? $data['cemetery_id'];

        ActivityLog::record('SUBMIT_INQUIRY', 'Inquiries', "Inquirer form submission from {$client->full_name} for cemetery {$activityCemetery}");

        UserNotifier::notifyRole(
            User::ROLE_RCC,
            'inquiry',
            'New Inquirer Form Submission',
            "{$client->full_name} submitted the Inquirer Form for cemetery {$activityCemetery}".($data['deceased_name'] ? " ({$data['deceased_name']})" : '').'.',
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
            'full_name' => ['sometimes', 'string'],
            'contact_number' => ['sometimes', 'string'],
            'email' => ['sometimes', 'nullable', 'email'],
            'requested_burial_date' => ['sometimes', 'nullable', 'date'],
            'deceased_name' => ['sometimes', 'nullable', 'string'],
            'message' => ['sometimes', 'nullable', 'string'],
            'status' => ['sometimes', 'string', 'in:pending,contacted,approved,rejected,completed,closed'],
        ]);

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

        $plot->status = 'reserved';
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
            'died_on_new' => $inquiry->requested_burial_date?->format('Y-m-d') ?? null,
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
            $plot->status = 'reserved';
            $plot->save();
        }

        ActivityLog::record('CREATE_CONTRACT', 'Contracts', "Auto-created contract {$contract->id} from approved inquiry {$inquiry->id}", $request);
    }
}
