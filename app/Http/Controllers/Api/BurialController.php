<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Burial;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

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

    /**
     * Interment records, ordered the way the map sidebar and the MTO ledger
     * read them: by section, then numerically by ledger number, then by age.
     *
     * Burial rows are written by ContractController::finalize(), not by hand —
     * the standalone scheduling screen is gone.
     */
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
}