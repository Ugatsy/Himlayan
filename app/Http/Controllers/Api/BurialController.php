<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Burial;
use App\Models\Plot;
use App\Models\User;
use App\Notifications\BurialScheduled;
use App\Services\UserNotifier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class BurialController extends Controller
{
    /**
     * Fields guests (public memorial map) may see on /api/burials. Financial
     * details, informant PII, and record identifiers stay behind `auth`.
     */
    private const GUEST_VISIBLE_FIELDS = [
        'id',
        'plot_id',
        'contract_id',
        'deceased_name',
        'deceased_name_new',
        'date_of_birth',
        'date_of_death',
        'date_of_death_new',
        'burial_date',
        'burial_status',
        'section',
        'tomb_lot_no',
        'tomb_lot_letter',
        'tomb_size',
    ];

    /** Whitelist of fields the update endpoint is allowed to change. */
    private const UPDATABLE_FIELDS = [
        'plot_id',
        'contract_id',
        'deceased_name',
        'deceased_name_new',
        'date_of_birth',
        'date_of_death',
        'date_of_death_new',
        'burial_date',
        'burial_status',
        'notes',
        'ledger_number',
        'tomb_lot_no',
        'tomb_lot_letter',
        'tomb_size',
        'date_paid',
        'receipt_number',
        'amount_paid',
        'term_begin',
        'term_end',
        'informant_name',
        'informant_address',
        'informant_address_no',
        'informant_address_street',
        'informant_address_brgy',
        'informant_address_town',
        'remarks',
        'section',
        'death_certificate_number',
        'af_number',
        'af_date',
    ];

    public function index(Request $request): JsonResponse
    {
        $burials = Burial::query()
            ->orderByRaw("coalesce(section, '') asc")
            // Numeric-ish ledger ordering is driver-aware: Postgres uses the
            // ::integer cast, MySQL/MariaDB/SQLite use CAST(... AS UNSIGNED).
            ->orderByRaw(
                DB::getDriverName() === 'pgsql'
                    ? "nullif(ledger_number, '')::integer asc"
                    : "CAST(nullif(ledger_number, '') AS UNSIGNED) asc"
            )
            ->orderBy('created_at');

        if ($request->user() !== null) {
            return response()->json([
                'success' => true,
                'data' => $burials->with(['plot', 'contract'])->get(),
            ]);
        }

        // Guests only get the display-safe fields (public map sidebar).
        return response()->json([
            'success' => true,
            'data' => $burials->get()
                ->map(fn (Burial $burial) => $burial->only(self::GUEST_VISIBLE_FIELDS))
                ->values(),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'plot_id' => ['nullable', 'string', 'exists:plots,id'],
            'contract_id' => ['nullable', 'string', 'exists:contracts,id'],
            'deceased_name' => ['required', 'string'],
            'deceased_name_new' => ['nullable', 'string'],
            'date_of_birth' => ['nullable', 'date'],
            'date_of_death' => ['nullable', 'date'],
            'date_of_death_new' => ['nullable', 'date'],
            'burial_date' => ['nullable', 'date'],
            'notes' => ['nullable', 'string'],
            'ledger_number' => ['nullable', 'string'],
            'tomb_lot_no' => ['nullable', 'string'],
            'tomb_lot_letter' => ['nullable', 'string'],
            'tomb_size' => ['nullable', 'string'],
            'date_paid' => ['nullable', 'date'],
            'receipt_number' => ['nullable', 'string'],
            'amount_paid' => ['nullable', 'numeric', 'min:0'],
            'term_begin' => ['nullable', 'string'],
            'term_end' => ['nullable', 'string'],
            'informant_name' => ['nullable', 'string'],
            'informant_address' => ['nullable', 'string'],
            'informant_address_no' => ['nullable', 'string'],
            'informant_address_street' => ['nullable', 'string'],
            'informant_address_brgy' => ['nullable', 'string'],
            'informant_address_town' => ['nullable', 'string'],
            'remarks' => ['nullable', 'string'],
            'section' => ['nullable', 'string'],
            'death_certificate_number' => ['nullable', 'string'],
            'af_number' => ['nullable', 'string'],
            'af_date' => ['nullable', 'date'],
        ]);

        $burial = Burial::create([
            'id' => 'bur-'.Str::uuid(),
            'plot_id' => $data['plot_id'] ?? null,
            'contract_id' => $data['contract_id'] ?? null,
            'deceased_name' => $data['deceased_name'],
            'deceased_name_new' => $data['deceased_name_new'] ?? null,
            'date_of_birth' => $data['date_of_birth'] ?? null,
            'date_of_death' => $data['date_of_death'] ?? null,
            'date_of_death_new' => $data['date_of_death_new'] ?? null,
            'burial_date' => $data['burial_date'] ?? now(),
            'burial_status' => 'scheduled',
            'scheduled_by' => $request->user()?->id,
            'notes' => $data['notes'] ?? null,
            'ledger_number' => $data['ledger_number'] ?? null,
            'tomb_lot_no' => $data['tomb_lot_no'] ?? null,
            'tomb_lot_letter' => $data['tomb_lot_letter'] ?? null,
            'tomb_size' => $data['tomb_size'] ?? null,
            'date_paid' => $data['date_paid'] ?? null,
            'receipt_number' => $data['receipt_number'] ?? null,
            'amount_paid' => $data['amount_paid'] ?? null,
            'term_begin' => $data['term_begin'] ?? null,
            'term_end' => $data['term_end'] ?? null,
            'informant_name' => $data['informant_name'] ?? null,
            'informant_address' => $data['informant_address'] ?? null,
            'informant_address_no' => $data['informant_address_no'] ?? null,
            'informant_address_street' => $data['informant_address_street'] ?? null,
            'informant_address_brgy' => $data['informant_address_brgy'] ?? null,
            'informant_address_town' => $data['informant_address_town'] ?? null,
            'remarks' => $data['remarks'] ?? null,
            'section' => $data['section'] ?? null,
            'death_certificate_number' => $data['death_certificate_number'] ?? null,
            'af_number' => $data['af_number'] ?? null,
            'af_date' => $data['af_date'] ?? null,
        ]);

        // Plot occupancy is contract-driven — no manual status or
        // current_occupants write needed here.

        if ($burial->contract?->client) {
            $burial->contract->client->notify(new BurialScheduled($burial));
        }

        $plotNumber = $burial->plot?->plot_number ?? ($data['plot_id'] ? Plot::find($data['plot_id'])?->plot_number : null);
        ActivityLog::record('SCHEDULE_BURIAL', 'Burials', "Scheduled burial for {$burial->deceased_name} in Plot {$plotNumber}", $request);

        return response()->json(['success' => true, 'data' => $burial->load(['plot', 'contract'])]);
    }

    public function approve(Request $request, string $id): JsonResponse
    {
        $burial = Burial::find($id);

        if (! $burial) {
            return response()->json(['success' => false, 'error' => 'Burial record not found'], 404);
        }

        $burial->update([
            'burial_status' => 'completed',
            'approved_at' => now(),
        ]);

        UserNotifier::notifyRole(
            User::ROLE_ENGINEER,
            'occupation',
            'Burial Completed',
            "Burial for {$burial->deceased_name} in Plot {$burial->plot?->plot_number} was completed and the lot is now occupied.",
            '/engineer/workspace'
        );

        ActivityLog::record('APPROVE_BURIAL', 'Burials', "Approved burial for {$burial->deceased_name}", $request);

        return response()->json(['success' => true, 'data' => $burial->load(['plot', 'contract'])]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $burial = Burial::find($id);

        if (! $burial) {
            return response()->json(['success' => false, 'error' => 'Burial record not found'], 404);
        }

        $data = $request->validate([
            'plot_id' => ['sometimes', 'nullable', 'string', 'exists:plots,id'],
            'contract_id' => ['sometimes', 'nullable', 'string', 'exists:contracts,id'],
            'deceased_name' => ['sometimes', 'string'],
            'deceased_name_new' => ['sometimes', 'nullable', 'string'],
            'date_of_birth' => ['sometimes', 'nullable', 'date'],
            'date_of_death' => ['sometimes', 'nullable', 'date'],
            'date_of_death_new' => ['sometimes', 'nullable', 'date'],
            'burial_date' => ['sometimes', 'nullable', 'date'],
            'burial_status' => ['sometimes', 'string', 'in:scheduled,completed,cancelled'],
            'notes' => ['sometimes', 'nullable', 'string'],
            'ledger_number' => ['sometimes', 'nullable', 'string'],
            'tomb_lot_no' => ['sometimes', 'nullable', 'string'],
            'tomb_lot_letter' => ['sometimes', 'nullable', 'string'],
            'tomb_size' => ['sometimes', 'nullable', 'string'],
            'date_paid' => ['sometimes', 'nullable', 'date'],
            'receipt_number' => ['sometimes', 'nullable', 'string'],
            'amount_paid' => ['sometimes', 'nullable', 'numeric', 'min:0'],
            'term_begin' => ['sometimes', 'nullable', 'string'],
            'term_end' => ['sometimes', 'nullable', 'string'],
            'informant_name' => ['sometimes', 'nullable', 'string'],
            'informant_address' => ['sometimes', 'nullable', 'string'],
            'informant_address_no' => ['sometimes', 'nullable', 'string'],
            'informant_address_street' => ['sometimes', 'nullable', 'string'],
            'informant_address_brgy' => ['sometimes', 'nullable', 'string'],
            'informant_address_town' => ['sometimes', 'nullable', 'string'],
            'remarks' => ['sometimes', 'nullable', 'string'],
            'section' => ['sometimes', 'nullable', 'string'],
            'death_certificate_number' => ['sometimes', 'nullable', 'string'],
            'af_number' => ['sometimes', 'nullable', 'string'],
            'af_date' => ['sometimes', 'nullable', 'date'],
        ]);

        $burial->fill(array_intersect_key($data, array_flip(self::UPDATABLE_FIELDS)));
        $burial->save();

        ActivityLog::record('UPDATE_BURIAL', 'Burials', "Updated burial record {$id}", $request);

        return response()->json(['success' => true, 'data' => $burial->load(['plot', 'contract'])]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $burial = Burial::find($id);

        if (! $burial) {
            return response()->json(['success' => false, 'error' => 'Burial record not found'], 404);
        }

        // Plot occupancy is contract-driven — no manual status or
        // current_occupants write needed here.

        ActivityLog::record('DELETE_BURIAL', 'Burials', "Deleted burial record for {$burial->deceased_name}", $request);

        $burial->delete();

        return response()->json(['success' => true]);
    }
}
