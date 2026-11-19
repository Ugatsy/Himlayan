<?php

namespace App\Http\Controllers;

use App\Models\CemeteryMap;
use App\Models\DeceasedRecord;
use App\Models\Inquiry;
use App\Models\Plot;
use App\Models\User;
use App\Services\RentalComputationService;
use Illuminate\Http\Request;
use Inertia\Inertia;

class ContractCreateController extends Controller
{
    public function index(Request $request)
    {
        $inquiries = Inquiry::with(['client', 'plot', 'contract'])
            ->orderByDesc('created_at')
            ->get();

        $plots = Plot::where('status', '!=', 'full')
            ->orderBy('plot_number')
            ->get();

        $cemeteryMaps = CemeteryMap::orderBy('name')->get(['id', 'name', 'cemetery_id']);

        $cemeteryAdminStaff = User::where('role', 'cemetery_admin')->orderBy('name')->get();
        $ordinanceFees = RentalComputationService::fees();

        $deceasedRecordId = $request->query('deceased_record_id');
        $deceasedRecord = $deceasedRecordId
            ? DeceasedRecord::with('plot')->whereNull('contract_id')->find($deceasedRecordId)
            : null;

        return Inertia::render('Admin/ContractCreatePage', [
            'inquiries' => $inquiries,
            'plots' => $plots,
            'cemeteryMaps' => $cemeteryMaps,
            'cemeteryAdminStaff' => $cemeteryAdminStaff,
            'ordinanceFees' => $ordinanceFees,
            'deceasedRecord' => $deceasedRecord,
        ]);
    }
}
