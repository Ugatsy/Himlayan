<?php

namespace App\Http\Controllers;

use App\Models\CemeteryMap;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\User;
use App\Services\RentalComputationService;
use Illuminate\Http\Request;
use Inertia\Inertia;

class ContractEditController extends Controller
{
    public function index(Request $request, string $id)
    {
        $contract = Contract::with(['client', 'plot', 'preparedBy', 'inquiry', 'deceasedRecord'])
            ->findOrFail($id);

        $contract->autoAdvanceStatus();
        $contract->refresh();

        $plots = Plot::where('status', '!=', 'full')
            ->orWhere('id', $contract->plot_id)
            ->orderBy('plot_number')
            ->get();

        $cemeteryMaps = CemeteryMap::orderBy('name')->get(['id', 'name', 'cemetery_id']);

        $rccStaff = User::where('role', 'rcc')->orderBy('name')->get();
        $ordinanceFees = RentalComputationService::fees();

        return Inertia::render('Admin/ContractEditPage', [
            'contract' => $contract,
            'plots' => $plots,
            'cemeteryMaps' => $cemeteryMaps,
            'rccStaff' => $rccStaff,
            'ordinanceFees' => $ordinanceFees,
        ]);
    }
}
