<?php

use App\Http\Controllers\Api\AuditController;
use App\Http\Controllers\Api\BurialController;
use App\Http\Controllers\Api\LotLedgerController;
use App\Http\Controllers\Api\CemeteryMapController;
use App\Http\Controllers\Api\CemeterySectionController;
use App\Http\Controllers\Api\ClientController;
use App\Http\Controllers\Api\ContractController;
use App\Http\Controllers\Api\DataTransferController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\FeatureController;
use App\Http\Controllers\Api\InquiryController;
use App\Http\Controllers\Api\ImportController;
use App\Http\Controllers\Api\InviteController;
use App\Http\Controllers\Api\MapUsageController;
use App\Http\Controllers\Api\OrdinanceController;
use App\Http\Controllers\Api\BlockController;
use App\Http\Controllers\Api\BorderNodeController;
use App\Http\Controllers\Api\PathNodeController;
use App\Http\Controllers\Api\PathfindingController;
use App\Http\Controllers\Api\PaymentController;
use App\Http\Controllers\Api\PlotConnectionController;
use App\Http\Controllers\Api\PlotController;
use App\Http\Controllers\Api\ProfileController as ApiProfileController;
use App\Http\Controllers\Api\ReferenceImageController;
use App\Http\Controllers\Api\ReserveController;
use App\Http\Controllers\Api\SettingsController;
use App\Http\Controllers\Api\UserController;
use App\Http\Controllers\Api\UserNotificationController;
use App\Http\Controllers\ProfileController;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

Route::get('/', function () {
    return Inertia::render('Public/LandingPage');
});

Route::get('/lots', function () {
    return Inertia::render('Public/MemorialLotsPage');
})->middleware('feature:lots')->name('lots');

Route::get('/lots/{plot}', function (string $plot) {
    return Inertia::render('Public/LotDetailPage', [
        'plotId' => $plot,
    ]);
})->middleware('feature:lots')->where('plot', '[^/]+')->name('lots.show');

Route::get('/map', function () {
    return Inertia::render('Public/MemorialMapPage');
})->middleware('feature:map')->name('map');

Route::get('/inquiry', function () {
    return Inertia::render('Public/InquiryPage');
})->middleware('feature:inquiry')->name('inquiry');

Route::get('/inquirer-form', function () {
    return Inertia::render('Public/InquirerFormPage');
})->middleware('feature:inquirer_form')->name('inquirer-form');

Route::get('/plans', function () {
    return Inertia::render('Public/PlansPage');
})->middleware('feature:plans')->name('plans');

Route::get('/plans/{slug}', function (string $slug) {
    return Inertia::render('Public/PlanDetailPage', [
        'slug' => $slug,
    ]);
})->middleware('feature:plans')->where('slug', '[^/]+')->name('plans.show');

Route::get('/columbarium', function () {
    return Inertia::render('Public/ColumbariumPage');
})->middleware('feature:columbarium')->name('columbarium');

Route::get('/reserve', function () {
    return Inertia::render('Public/ReservePage');
})->middleware('feature:reserve')->name('reserve');

Route::get('/reserve/confirmation', function () {
    return Inertia::render('Public/ReserveConfirmationPage');
})->middleware('feature:reserve')->name('reserve.confirmation');

Route::get('/dashboard', function () {
    // Engineers land in their own portal, never the admin dashboard.
    $user = auth()->user();
    if ($user && $user->role === \App\Models\User::ROLE_ENGINEER) {
        return redirect()->route('engineer.home');
    }

    return redirect()->route('admin.dashboard');
})->middleware(['auth', 'verified'])->name('dashboard');

// Legacy unprefixed admin paths (/records, /contracts, ...) — forward them
// into the guarded /admin area instead of falling through to a bare 404.
// (/dashboard is handled separately above with role-aware redirecting.)
foreach ([
    'records', 'inquiries', 'contracts', 'payments', 'burials',
    'reports', 'map-editor', 'plots', 'pathways', 'users', 'audit',
    'settings', 'ordinance', 'control-panel',
] as $adminSlug) {
    Route::get('/'.$adminSlug, fn () => redirect()->route("admin.{$adminSlug}"))
        ->middleware(['auth', 'verified']);
}

// Admin area — per-tab role whitelists mirroring the sidebar:
//   super_admin → dashboard, audit logs, user accounts, control panel, settings
//   rcc         → dashboard, inquiries, contracts, deceased records,
//                 lot ledger (payments), burial scheduling, ordinance, reports
// Engineers are hard-blocked at group level; every denial is written to the
// audit trail as a HIGH-risk event.
Route::prefix('admin')->middleware(['auth', 'verified', 'role:rcc,super_admin'])->group(function () {
    Route::get('/', fn () => redirect()->route('admin.dashboard'))->name('admin');
    Route::get('/dashboard', fn () => Inertia::render('Admin/DashboardPage'))
        ->name('admin.dashboard');

    // --- RCC tabs ---
    Route::get('/records', fn () => Inertia::render('Admin/DeceasedRecordsPage'))
        ->middleware(['role:rcc', 'feature_for_role:records'])->name('admin.records');
    Route::get('/contracts', fn () => Inertia::render('Admin/ContractsPage'))
        ->middleware(['role:rcc', 'feature_for_role:contracts'])->name('admin.contracts');
    Route::get('/contracts/create', [\App\Http\Controllers\ContractCreateController::class, 'index'])
        ->middleware(['role:rcc', 'feature_for_role:contracts'])->name('admin.contracts.create');
    Route::get('/contracts/{id}/edit', [\App\Http\Controllers\ContractEditController::class, 'index'])
        ->middleware(['role:rcc', 'feature_for_role:contracts'])->name('admin.contracts.edit');
    Route::get('/assign-plot', fn () => Inertia::render('Admin/AssignPlotPage'))
        ->middleware(['role:rcc', 'feature_for_role:contracts'])->name('admin.assign-plot');
    Route::get('/documents', fn () => Inertia::render('Admin/DocumentsPage'))
        ->middleware(['role:rcc', 'feature_for_role:contracts'])->name('admin.documents');
    Route::get('/payments', fn () => Inertia::render('Admin/PaymentsPage'))
        ->middleware(['role:rcc', 'feature_for_role:payments'])->name('admin.payments');
    Route::get('/burials', fn () => Inertia::render('Admin/BurialSchedulingPage'))
        ->middleware(['role:rcc', 'feature_for_role:burials'])->name('admin.burials');
    Route::get('/reports', fn () => Inertia::render('Admin/ReportsPage'))
        ->middleware(['role:rcc', 'feature_for_role:reports'])->name('admin.reports');
    Route::get('/ordinance', fn () => Inertia::render('Admin/OrdinancePage'))
        ->middleware(['role:rcc', 'feature_for_role:ordinance'])->name('admin.ordinance');

    // --- Super admin tabs ---
    Route::get('/audit', fn () => Inertia::render('Admin/AuditPage'))
        ->middleware('role:super_admin')->name('admin.audit');
    Route::get('/users', fn () => Inertia::render('Admin/UsersPage'))
        ->middleware('role:super_admin')->name('admin.users');
    Route::get('/control-panel', fn () => Inertia::render('Admin/ControlPanelPage'))
        ->middleware('role:super_admin')->name('admin.control-panel');
    Route::get('/settings', fn () => Inertia::render('Admin/SettingsPage'))
        ->middleware('role:super_admin')->name('admin.settings');

    // --- Map tools live in the Engineer workspace; deny everyone here. ---
    foreach (['map-editor' => 'map_editor', 'plots' => 'plots', 'pathways' => 'pathways'] as $slug => $module) {
        Route::get('/'.$slug, fn () => Inertia::render('Public/ErrorPage', ['status' => 403]))
            ->middleware(['role:_none_', "feature_for_role:{$module}"])
            ->name("admin.{$slug}");
    }
});

Route::get('/engineer', fn () => Inertia::render('Engineer/EngineerHomeScreen'))
    ->middleware(['auth', 'verified', 'role:engineer,silent'])
    ->name('engineer.home');

Route::get('/engineer/workspace', fn () => Inertia::render('Engineer/EngineerWorkspacePage'))
    ->middleware(['auth', 'verified', 'role:engineer,silent'])
    ->name('engineer.workspace');

Route::get('/invite/{token}', fn (string $token) => Inertia::render('Engineer/InviteAcceptPage', [
    'inviteToken' => $token,
]))->name('invite.accept');

/*
|--------------------------------------------------------------------------
| Himlayan JSON Web API (hybrid with Inertia)
|--------------------------------------------------------------------------
| Session-authenticated, CSRF-protected JSON endpoints used by the map
| editors, pathfinding, statistics, and the public/data pages.
*/
Route::prefix('api')->middleware('web')->group(function () {
    // Public data endpoints
    Route::get('plots', [PlotController::class, 'index']);
    Route::get('plots/next-available', [PlotController::class, 'nextAvailable']);
    Route::get('plots/deceased-records', [PlotController::class, 'deceasedRecords']);
    Route::get('plots/{plot}', [PlotController::class, 'show'])->where('plot', '[^/]+');
    Route::get('burials', [BurialController::class, 'index']);
    Route::get('deceased-records', [\App\Http\Controllers\Api\DeceasedRecordController::class, 'index']);
    Route::get('deceased-records/{record}', [\App\Http\Controllers\Api\DeceasedRecordController::class, 'show'])->where('record', '[^/]+');
    Route::get('pathfinding/nodes', [PathfindingController::class, 'nodes'])->middleware('feature:map');
    Route::get('pathfinding/edges', [PathfindingController::class, 'edges'])->middleware('feature:map');
    Route::get('pathfinding/find-path', [PathfindingController::class, 'findPath'])->middleware('feature:map');
    Route::get('plot-connections', [PlotConnectionController::class, 'index'])->middleware('feature:map');
    Route::get('blocks', [BlockController::class, 'index'])->middleware('feature:map');
    Route::get('border-nodes', [BorderNodeController::class, 'index'])->middleware('feature:map');
    Route::get('path-nodes', [PathNodeController::class, 'index'])->middleware('feature:map');
    Route::get('path-connections', [PathNodeController::class, 'connections'])->middleware('feature:map');
    Route::get('reference-images', [ReferenceImageController::class, 'index'])->middleware('feature:map');
    Route::get('cemetery-map', [CemeteryMapController::class, 'show'])->middleware('feature:map');
    Route::get('stats/map-usage', [MapUsageController::class, 'show'])->middleware('feature:map');
    Route::post('stats/map-usage/increment', [MapUsageController::class, 'increment'])->middleware('feature:map');
    Route::post('inquiries', [InquiryController::class, 'store'])->middleware('feature:inquiry');
    Route::post('inquirer-inquiries', [InquiryController::class, 'storeInquirer'])->middleware('feature:inquirer_form');
    Route::get('inquirer/lot-quote', [InquiryController::class, 'publicLotQuote'])->middleware('feature:inquirer_form');
    Route::get('inquirer/cemeteries', [InquiryController::class, 'publicCemeteries'])->middleware('feature:inquirer_form');
    Route::get('reserve/plans', [ReserveController::class, 'plans'])->middleware('feature:reserve');
    Route::get('reserve/columbarium', [ReserveController::class, 'columbarium'])->middleware('feature:reserve');
    Route::get('reserve/lots', [ReserveController::class, 'lots'])->middleware('feature:reserve');
    Route::post('reserve', [ReserveController::class, 'store'])->middleware('feature:reserve');
    Route::get('invites/{token}/preview', [InviteController::class, 'preview'])->where('token', '[^/]+');

    // Authenticated endpoints
    Route::middleware('auth')->group(function () {
        Route::get('dashboard', [DashboardController::class, 'show'])->middleware('feature_for_role:dashboard');
        Route::get('audit', [AuditController::class, 'index'])->middleware('feature_for_role:audit');
        Route::get('cemetery-sections', [CemeterySectionController::class, 'index'])->middleware('feature_for_role:records');

        Route::get('users', [UserController::class, 'index'])->middleware('role:super_admin');
        Route::get('users/rcc-staff', [UserController::class, 'rccStaff'])->middleware('role:rcc,super_admin');
        Route::post('users', [UserController::class, 'store'])->middleware('role:super_admin');
        Route::get('users/{user}', [UserController::class, 'show'])->middleware('role:super_admin');
        Route::put('users/{user}', [UserController::class, 'update'])->middleware('role:super_admin');
        Route::delete('users/{user}', [UserController::class, 'destroy'])->middleware('role:super_admin');
    Route::post('users/{user}/suspend', [UserController::class, 'suspend'])->middleware('role:super_admin')->where('user', '[^/]+');
    Route::post('users/{user}/reactivate', [UserController::class, 'reactivate'])->middleware('role:super_admin')->where('user', '[^/]+');

        Route::get('settings', [SettingsController::class, 'index'])->middleware('role:super_admin');
        Route::put('settings', [SettingsController::class, 'update'])->middleware('role:super_admin');
        Route::get('settings/geocode', [SettingsController::class, 'geocode'])->middleware('role:super_admin');

        Route::get('ordinance', [OrdinanceController::class, 'index'])->middleware('feature_for_role:ordinance');
        Route::put('ordinance', [OrdinanceController::class, 'update'])->middleware('feature_for_role:ordinance');

        Route::get('features', [FeatureController::class, 'index'])->middleware('role:super_admin');
        Route::put('features', [FeatureController::class, 'update'])->middleware('role:super_admin');

        Route::get('clients', [ClientController::class, 'index'])->middleware('feature_for_role:contracts');
        Route::post('clients', [ClientController::class, 'store'])->middleware('feature_for_role:contracts');

        Route::get('contracts', [ContractController::class, 'index'])->middleware('feature_for_role:contracts');
        Route::post('contracts', [ContractController::class, 'store'])->middleware('feature_for_role:contracts');
        Route::put('contracts/{contract}', [ContractController::class, 'update'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::delete('contracts/{contract}', [ContractController::class, 'destroy'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('contracts/{contract}/approve-treasurer', [ContractController::class, 'approveTreasurer'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('contracts/{contract}/approve-mayor', [ContractController::class, 'approveMayor'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::get('contracts/{contract}/burial-permit', [ContractController::class, 'burialPermit'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('contracts/{contract}/burial-permit', [ContractController::class, 'storeBurialPermit'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('contracts/{contract}/generate', [ContractController::class, 'generate'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::get('contracts/{contract}/print', [ContractController::class, 'printContract'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::get('contracts/{contract}/preview', [ContractController::class, 'previewContract'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('contracts/{contract}/release', [ContractController::class, 'release'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('contracts/{contract}/finalize', [ContractController::class, 'finalize'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('contracts/{contract}/renew', [ContractController::class, 'renew'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');

        Route::post('import/contracts', [ImportController::class, 'storeContracts'])->middleware('feature_for_role:contracts');
        Route::get('import-batches', [ImportController::class, 'index'])->middleware('feature_for_role:contracts');
        Route::get('import-batches/{id}', [ImportController::class, 'show'])->middleware('feature_for_role:contracts');
        Route::delete('import-batches/{id}', [ImportController::class, 'destroy'])->middleware('feature_for_role:contracts');

        Route::get('assign-plot', [\App\Http\Controllers\Api\AssignPlotController::class, 'index'])->middleware('feature_for_role:contracts');
        Route::post('assign-plot/{contract}/assign', [\App\Http\Controllers\Api\AssignPlotController::class, 'assign'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');

        // Read-only apartment stacks for contract walk-in (no map_editor gate)
        Route::get('plots/{plot}/stacks', [PlotController::class, 'stacksIndex'])->middleware('feature_for_role:contracts')->where('plot', '[^/]+');

        Route::get('payments', [PaymentController::class, 'index'])->middleware('feature_for_role:payments');
        Route::post('payments', [PaymentController::class, 'store'])->middleware('feature_for_role:payments');
        Route::put('payments/{payment}', [PaymentController::class, 'update'])->middleware('feature_for_role:payments')->where('payment', '[^/]+');
        Route::delete('payments/{payment}', [PaymentController::class, 'destroy'])->middleware('feature_for_role:payments')->where('payment', '[^/]+');

        // Lot Rental Ledger (shares the burials table; governed by the payments module)
        Route::post('lot-ledger', [LotLedgerController::class, 'store'])->middleware('feature_for_role:payments');
        Route::put('lot-ledger/{burial}', [LotLedgerController::class, 'update'])->middleware('feature_for_role:payments')->where('burial', '[^/]+');
        Route::delete('lot-ledger/{burial}', [LotLedgerController::class, 'destroy'])->middleware('feature_for_role:payments')->where('burial', '[^/]+');

        Route::post('burials', [BurialController::class, 'store'])->middleware('feature_for_role:burials');
        Route::put('burials/{burial}', [BurialController::class, 'update'])->middleware('feature_for_role:burials')->where('burial', '[^/]+');
        Route::delete('burials/{burial}', [BurialController::class, 'destroy'])->middleware('feature_for_role:burials')->where('burial', '[^/]+');
        Route::post('burials/{burial}/approve', [BurialController::class, 'approve'])->middleware('feature_for_role:burials')->where('burial', '[^/]+');

        Route::get('user-notifications', [UserNotificationController::class, 'index']);
        Route::post('user-notifications/{userNotification}/read', [UserNotificationController::class, 'markRead'])->where('userNotification', '[^/]+');
        Route::post('user-notifications/read-all', [UserNotificationController::class, 'markAllRead']);

        Route::get('profile', [ApiProfileController::class, 'show']);
        Route::put('profile', [ApiProfileController::class, 'update']);

        Route::get('inquiries', [InquiryController::class, 'index'])->middleware('feature_for_role:inquiries');
        Route::put('inquiries/{inquiry}', [InquiryController::class, 'update'])->middleware('feature_for_role:inquiries')->where('inquiry', '[^/]+');
        Route::patch('inquiries/{inquiry}', [InquiryController::class, 'update'])->middleware('feature_for_role:inquiries')->where('inquiry', '[^/]+');
        Route::delete('inquiries/{inquiry}', [InquiryController::class, 'destroy'])->middleware('feature_for_role:inquiries')->where('inquiry', '[^/]+');
        Route::get('inquiries/by-plot/{plot}', [InquiryController::class, 'byPlot'])->middleware('feature_for_role:contracts')->where('plot', '[^/]+');

        // Map editor mutations
        Route::post('plots', [PlotController::class, 'store'])->middleware('feature_for_role:map_editor');
        Route::post('plots/ordinance-price', [PlotController::class, 'ordinancePrice'])->middleware('feature_for_role:map_editor');
        Route::get('plots/{plot}/stacks', [PlotController::class, 'stacksIndex'])->middleware('feature_for_role:map_editor')->where('plot', '[^/]+');
        Route::post('plots/{plot}/stacks/sync', [PlotController::class, 'stacksSync'])->middleware('feature_for_role:map_editor')->where('plot', '[^/]+');
        Route::put('plots/{plot}', [PlotController::class, 'update'])->middleware('feature_for_role:map_editor')->where('plot', '[^/]+');
        Route::delete('plots/{plot}', [PlotController::class, 'destroy'])->middleware('feature_for_role:map_editor')->where('plot', '[^/]+');

        Route::post('plot-connections/sync', [PlotConnectionController::class, 'sync'])->middleware('feature_for_role:map_editor');

        // Block CRUD (dedicated table)
        Route::post('blocks', [BlockController::class, 'store'])->middleware('feature_for_role:map_editor');
        Route::put('blocks/{block}', [BlockController::class, 'update'])->middleware('feature_for_role:map_editor')->where('block', '[^/]+');
        Route::delete('blocks/{block}', [BlockController::class, 'destroy'])->middleware('feature_for_role:map_editor')->where('block', '[^/]+');

        // GIS marker mutations (boundary + routing graph)
        Route::post('border-nodes', [BorderNodeController::class, 'store'])->middleware('feature_for_role:map_editor');
        Route::put('border-nodes/{borderNode}', [BorderNodeController::class, 'update'])->middleware('feature_for_role:map_editor')->where('borderNode', '[^/]+');
        Route::delete('border-nodes/{borderNode}', [BorderNodeController::class, 'destroy'])->middleware('feature_for_role:map_editor')->where('borderNode', '[^/]+');

        Route::post('path-nodes', [PathNodeController::class, 'store'])->middleware('feature_for_role:map_editor');
        Route::put('path-nodes/{pathNode}', [PathNodeController::class, 'update'])->middleware('feature_for_role:map_editor')->where('pathNode', '[^/]+');
        Route::delete('path-nodes/{pathNode}', [PathNodeController::class, 'destroy'])->middleware('feature_for_role:map_editor')->where('pathNode', '[^/]+');

        Route::post('path-connections/sync', [PathNodeController::class, 'syncConnections'])->middleware('feature_for_role:map_editor');

        // Reference image CRUD
        Route::post('reference-images', [ReferenceImageController::class, 'store'])->middleware('feature_for_role:map_editor');
        Route::put('reference-images/{referenceImage}', [ReferenceImageController::class, 'update'])->middleware('feature_for_role:map_editor')->where('referenceImage', '[^/]+');
        Route::delete('reference-images/{referenceImage}', [ReferenceImageController::class, 'destroy'])->middleware('feature_for_role:map_editor')->where('referenceImage', '[^/]+');

        // Full map-data export / import (backup + restore)
        Route::get('cemetery-data/export', [DataTransferController::class, 'export'])->middleware('feature_for_role:map_editor');
        Route::post('cemetery-data/import', [DataTransferController::class, 'import'])->middleware('feature_for_role:map_editor');

        Route::post('cemetery-map', [CemeteryMapController::class, 'store'])->middleware('feature_for_role:map_editor');
        Route::delete('cemetery-map', [CemeteryMapController::class, 'destroy'])->middleware('feature_for_role:map_editor');

        // Cemetery collaboration invites
        Route::get('invites', [InviteController::class, 'index']);
        Route::post('invites', [InviteController::class, 'store']);
        Route::delete('invites/{invite}', [InviteController::class, 'destroy'])->where('invite', '[^/]+');
        Route::post('invites/{token}/accept', [InviteController::class, 'accept'])->where('token', '[^/]+');
        Route::post('invites/presence', [InviteController::class, 'heartbeat']);
    });
});

Route::middleware('auth')->group(function () {
    Route::get('/profile', [ProfileController::class, 'edit'])->name('profile.edit');
    Route::patch('/profile', [ProfileController::class, 'update'])->name('profile.update');
    Route::delete('/profile', [ProfileController::class, 'destroy'])->name('profile.destroy');
});

require __DIR__.'/auth.php';
