<?php

use App\Http\Controllers\Api\AuditController;
use App\Http\Controllers\Api\AdminDashboardController;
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
use App\Http\Controllers\Api\RccDashboardController;
use App\Http\Controllers\Api\SecureAccountController;
use App\Http\Controllers\Api\SettingsController;
use App\Http\Controllers\Api\UserController;
use App\Http\Controllers\Api\UserNotificationController;
use App\Http\Controllers\Api\UserPasswordController;
use App\Http\Controllers\Auth\GoogleAuthController;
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
    $user = auth()->user();
    if ($user && $user->role === \App\Models\User::ROLE_ENGINEER) {
        return redirect()->route('engineer.home');
    }
    if ($user && $user->role === \App\Models\User::ROLE_RCC) {
        return redirect()->route('rcc.dashboard');
    }

    return redirect()->route('admin.dashboard');
})->middleware(['auth', 'verified'])->name('dashboard');

// Legacy unprefixed admin paths (/records, /contracts, ...) — forward them
// into the guarded /rcc area instead of falling through to a bare 404.
// (/dashboard is handled separately above with role-aware redirecting.)
foreach ([
    'records', 'contracts', 'assign-plot', 'documents', 'payments',
    'burials', 'reports', 'ordinance', 'inquiries',
] as $rccSlug) {
    Route::get('/'.$rccSlug, fn () => redirect()->route("rcc.{$rccSlug}"))
        ->middleware(['auth', 'verified']);
}
foreach ([
    'audit', 'users', 'settings', 'control-panel',
] as $adminSlug) {
    Route::get('/'.$adminSlug, fn () => redirect()->route("admin.{$adminSlug}"))
        ->middleware(['auth', 'verified']);
}

// Admin area — super_admin only (system management)
Route::prefix('admin')->middleware(['auth', 'verified', 'role:super_admin'])->group(function () {
    Route::get('/', fn () => redirect()->route('admin.dashboard'))->name('admin');
    Route::get('/dashboard', fn () => Inertia::render('Admin/DashboardPage'))
        ->name('admin.dashboard');

    Route::get('/audit', fn () => Inertia::render('Admin/AuditPage'))
        ->name('admin.audit');
    Route::get('/users', fn () => Inertia::render('Admin/UsersPage'))
        ->name('admin.users');
    Route::get('/control-panel', fn () => Inertia::render('Admin/ControlPanelPage'))
        ->name('admin.control-panel');
    Route::get('/settings', fn () => Inertia::render('Admin/SettingsPage'))
        ->name('admin.settings');
});

// RCC area — rcc role only (cemetery operations)
Route::prefix('rcc')->middleware(['auth', 'verified', 'role:rcc'])->group(function () {
    Route::get('/', fn () => redirect()->route('rcc.dashboard'))->name('rcc');
    Route::get('/dashboard', fn () => Inertia::render('RCC/RccDashboardPage'))
        ->name('rcc.dashboard');

    // --- RCC operational tabs ---
    // Legacy Records/Documents destinations → single Reports Center.
    Route::get('/records', fn () => redirect()->route('rcc.reports', ['tab' => 'reports', 'report' => 'deceased']))
        ->middleware('feature_for_role:reports')->name('rcc.records');
    Route::get('/contracts', fn () => Inertia::render('Admin/ContractsPage'))
        ->middleware('feature_for_role:contracts')->name('rcc.contracts');
    Route::get('/contracts/create', [\App\Http\Controllers\ContractCreateController::class, 'index'])
        ->middleware('feature_for_role:contracts')->name('rcc.contracts.create');
    Route::get('/contracts/{id}/edit', [\App\Http\Controllers\ContractEditController::class, 'index'])
        ->middleware('feature_for_role:contracts')->name('rcc.contracts.edit');
    Route::get('/assign-plot', fn () => Inertia::render('Admin/PlotAssignmentPage'))
        ->middleware('feature_for_role:contracts')->name('rcc.assign-plot');
    Route::get('/documents', fn () => redirect()->route('rcc.reports', ['tab' => 'reports', 'report' => 'contracts']))
        ->middleware('feature_for_role:reports')->name('rcc.documents');
    Route::get('/payments', fn () => Inertia::render('Admin/PaymentsPage'))
        ->middleware('feature_for_role:payments')->name('rcc.payments');
    Route::get('/burials', fn () => Inertia::render('Admin/BurialSchedulingPage'))
        ->middleware('feature_for_role:burials')->name('rcc.burials');
    Route::get('/reports', fn () => Inertia::render('Admin/ReportsPage'))
        ->middleware('feature_for_role:reports')->name('rcc.reports');
    // View-only memorial map for RCC (no map editor mutations).
    Route::get('/map', fn () => Inertia::render('Admin/RccMapPage'))
        ->middleware(['feature:map', 'feature_for_role:map'])->name('rcc.map');
    Route::get('/ordinance', fn () => Inertia::render('Admin/OrdinancePage'))
        ->middleware('feature_for_role:ordinance')->name('rcc.ordinance');
    Route::get('/inquiries', fn () => Inertia::render('Admin/InquiriesPage'))
        ->middleware('feature_for_role:inquiries')->name('rcc.inquiries');
});

Route::get('/engineer', fn () => Inertia::render('Engineer/EngineerHomeScreen'))
    ->middleware(['auth', 'verified', 'role:engineer,silent'])
    ->name('engineer.home');

Route::get('/engineer/workspace', fn () => Inertia::render('Engineer/EngineerWorkspacePage'))
    ->middleware(['auth', 'verified', 'role:engineer,silent'])
    ->name('engineer.workspace');

// GET /invite/{token} is owned by a single route here: a collab token
// redirects to the new /engineer prefix, anything else falls through to
// the password-invite flow. (Two GET routes cannot share one URI — the
// later registration silently replaces the earlier one.)
Route::get('/invite/{token}', function (string $token) {
    if (\App\Models\CemeteryCollaborator::where('token', $token)->exists()) {
        return redirect("/engineer/invite/{$token}", 301);
    }

    return app(\App\Http\Controllers\Auth\UserInviteController::class)
        ->show(request(), $token);
})->where('token', '[^/]+')->name('invite.show');

// Collaboration invite acceptance lives under /engineer so the account
// invite flow can own /invite/{token} (see routes/auth.php).
Route::get('/engineer/invite/{token}', fn (string $token) => Inertia::render('Engineer/InviteAcceptPage', [
    'inviteToken' => $token,
]))->name('invite.accept');

// Signed link from the password-changed notification — must work for
// guests (no auth middleware); the signature is the authorization.
Route::get('/secure-account/{user}', [SecureAccountController::class, 'secure'])
    ->middleware('signed')
    ->name('secure-account');

/*
|--------------------------------------------------------------------------
| Himlayan JSON Web API (hybrid with Inertia)
|--------------------------------------------------------------------------
| Session-authenticated, CSRF-protected JSON endpoints used by the map
| editors, pathfinding, statistics, and the public/data pages.
*/
Route::prefix('api')->middleware('web')->group(function () {
    // Public data endpoints (PII-bearing deceased-record lookups require
    // auth — see the explicit `auth` middleware below and the group further
    // down for /deceased-records).
    Route::get('plots', [PlotController::class, 'index']);
    Route::get('plots/next-available', [PlotController::class, 'nextAvailable']);
    // Registered before plots/{plot} so the literal segment wins; auth-checked
    // inline because route matching is first-match-wins.
    Route::get('plots/deceased-records', [PlotController::class, 'deceasedRecords'])->middleware('auth');
    Route::get('plots/{plot}', [PlotController::class, 'show'])->where('plot', '[^/]+');
    Route::get('burials', [BurialController::class, 'index']);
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
    Route::get('inquirer/municipalities', [InquiryController::class, 'municipalities']);
    Route::get('inquirer/barangays', [InquiryController::class, 'barangays']);
    Route::get('reserve/plans', [ReserveController::class, 'plans'])->middleware('feature:reserve');
    Route::get('reserve/columbarium', [ReserveController::class, 'columbarium'])->middleware('feature:reserve');
    Route::get('reserve/lots', [ReserveController::class, 'lots'])->middleware('feature:reserve');
    Route::post('reserve', [ReserveController::class, 'store'])->middleware('feature:reserve');
    Route::get('invites/{token}/preview', [InviteController::class, 'preview'])->where('token', '[^/]+');

    // Authenticated endpoints
    Route::middleware('auth')->group(function () {
        // Role-separated dashboard payloads. Authorization is enforced here,
        // server-side: Admin figures (revenue, accounts, audit, config) are
        // unreachable from an RCC session and vice versa.
        //
        // The RCC endpoint keeps feature_for_role:dashboard on top of the role
        // gate so the Control Panel's "Dashboard" module toggle still switches
        // it off — but the hard role check is what actually stops cross-role
        // access. feature_for_role alone was never sufficient: it resolves to
        // Setting::get('role.{role}.dashboard', '1'), which defaults to enabled
        // and is unseeded/unwritable for the engineer role.
        Route::get('admin/dashboard', [AdminDashboardController::class, 'show'])->middleware('role:super_admin');
        Route::get('rcc/dashboard', [RccDashboardController::class, 'show'])
            ->middleware(['role:rcc', 'feature_for_role:dashboard']);

        // Legacy combined payload — kept only so existing consumers do not
        // 404 mid-deploy. Explicitly gated to the two dashboard roles; it
        // previously relied on a fail-open feature flag that let engineer
        // sessions read organisation-wide revenue and audit rows.
        Route::get('dashboard', [DashboardController::class, 'show'])->middleware('role:super_admin,rcc');

        Route::get('audit', [AuditController::class, 'index'])->middleware('feature_for_role:audit');
        Route::get('cemetery-sections', [CemeterySectionController::class, 'index'])->middleware('feature_for_role:records');

        // PII-bearing deceased records — authenticated only.
        Route::get('deceased-records', [\App\Http\Controllers\Api\DeceasedRecordController::class, 'index']);
        Route::get('deceased-records/{record}', [\App\Http\Controllers\Api\DeceasedRecordController::class, 'show'])->where('record', '[^/]+');

        Route::get('users', [UserController::class, 'index'])->middleware('role:super_admin');
        Route::get('users/rcc-staff', [UserController::class, 'rccStaff'])->middleware('role:rcc,super_admin');
        Route::post('users', [UserController::class, 'store'])->middleware('role:super_admin');
        Route::get('users/{user}', [UserController::class, 'show'])->middleware('role:super_admin');
        Route::put('users/{user}', [UserController::class, 'update'])->middleware('role:super_admin');
        Route::delete('users/{user}', [UserController::class, 'destroy'])->middleware('role:super_admin');
    Route::post('users/{user}/suspend', [UserController::class, 'suspend'])->middleware('role:super_admin')->where('user', '[^/]+');
    Route::post('users/{user}/reactivate', [UserController::class, 'reactivate'])->middleware('role:super_admin')->where('user', '[^/]+');
    Route::post('users/{user}/send-invite', [UserController::class, 'sendInvite'])->middleware('role:super_admin')->where('user', '[^/]+');
    Route::get('users/{user}/invite-url', [UserController::class, 'inviteUrl'])->middleware('role:super_admin')->where('user', '[^/]+');
    Route::delete('users/{user}/invites', [UserController::class, 'revokeInvites'])->middleware('role:super_admin')->where('user', '[^/]+');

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
        Route::get('contracts/{contract}/workspace', [ContractController::class, 'workspace'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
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
Route::get('contracts/{contract}/renewal-preview', [ContractController::class, 'renewalPreview'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
Route::post('contracts/{contract}/renewal-reminder', [ContractController::class, 'sendRenewalReminder'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('contracts/{contract}/fees', [ContractController::class, 'storeFee'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::get('contracts/{contract}/fees', [ContractController::class, 'indexFees'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::delete('contracts/{contract}/fees/{fee}', [ContractController::class, 'destroyFee'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+')->where('fee', '[^/]+');

        Route::post('import/contracts', [ImportController::class, 'storeContracts'])->middleware('feature_for_role:contracts');
        Route::get('import-batches', [ImportController::class, 'index'])->middleware('feature_for_role:contracts');
        Route::get('import-batches/{id}', [ImportController::class, 'show'])->middleware('feature_for_role:contracts');
        Route::delete('import-batches/{id}', [ImportController::class, 'destroy'])->middleware('feature_for_role:contracts');

        Route::get('assign-plot', [\App\Http\Controllers\Api\AssignPlotController::class, 'index'])->middleware('feature_for_role:contracts');
        Route::get('assign-plot/stats', [\App\Http\Controllers\Api\AssignPlotController::class, 'stats'])->middleware('feature_for_role:contracts');
        Route::post('assign-plot/{contract}/assign', [\App\Http\Controllers\Api\AssignPlotController::class, 'assign'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('assign-plot/{contract}/verify', [\App\Http\Controllers\Api\AssignPlotController::class, 'verify'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('assign-plot/{contract}/unassign', [\App\Http\Controllers\Api\AssignPlotController::class, 'unassign'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::get('assign-plot/{contract}/history', [\App\Http\Controllers\Api\AssignPlotController::class, 'history'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');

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
        Route::post('inquiries/{inquiry}/create-contract', [InquiryController::class, 'createContract'])->middleware('feature_for_role:inquiries')->where('inquiry', '[^/]+');
        Route::get('inquiries/by-plot/{plot}', [InquiryController::class, 'byPlot'])->middleware('feature_for_role:contracts')->where('plot', '[^/]+');

        // Map editor mutations
        Route::post('plots', [PlotController::class, 'store'])->middleware('feature_for_role:map_editor');
        Route::post('plots/ordinance-price', [PlotController::class, 'ordinancePrice'])->middleware('feature_for_role:map_editor');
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
        // Bulk chain endpoints are declared before the {pathNode} wildcard so
        // the literal segment always wins (route matching is first-match-wins).
        Route::post('path-nodes/bulk', [PathNodeController::class, 'bulkStore'])->middleware('feature_for_role:map_editor');
        Route::put('path-nodes/bulk', [PathNodeController::class, 'bulkUpdate'])->middleware('feature_for_role:map_editor');
        Route::delete('path-nodes/bulk', [PathNodeController::class, 'bulkDestroy'])->middleware('feature_for_role:map_editor');
        Route::put('path-nodes/{pathNode}', [PathNodeController::class, 'update'])->middleware('feature_for_role:map_editor')->where('pathNode', '[^/]+');
        Route::delete('path-nodes/{pathNode}', [PathNodeController::class, 'destroy'])->middleware('feature_for_role:map_editor')->where('pathNode', '[^/]+');

        // Replace-all sync (the editor's reconciliation write) plus the
        // single-edge graph operations the path editor performs. `split` is
        // declared before it can ever be shadowed, and both are plain node-pair
        // edges, so A* traverses them with no special casing.
        Route::post('path-connections', [PathNodeController::class, 'connect'])->middleware('feature_for_role:map_editor');
        Route::delete('path-connections', [PathNodeController::class, 'disconnect'])->middleware('feature_for_role:map_editor');
        Route::post('path-connections/split', [PathNodeController::class, 'split'])->middleware('feature_for_role:map_editor');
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

    // Google account linking (profile settings) — auth, NOT guest.
    Route::get('/auth/google/link', [GoogleAuthController::class, 'redirectToGoogleForLink'])
        ->middleware('throttle:google-auth')->name('google.link');
    Route::get('/auth/google/link/callback', [GoogleAuthController::class, 'handleGoogleLinkCallback'])
        ->middleware('throttle:google-auth')->name('google.link.callback');
    Route::delete('/auth/google/unlink', [GoogleAuthController::class, 'unlinkGoogle'])
        ->middleware('throttle:google-auth')->name('google.unlink');

    // Authenticated password change — all users confirm via an emailed 6-digit PIN.
    // Named user-password.* because the Breeze-scaffolded routes (routes/auth.php)
    // already own password.update and password.confirm.
    Route::patch('/profile/password', [UserPasswordController::class, 'update'])
        ->middleware('throttle:password-change')
        ->name('user-password.update');
    Route::post('/profile/password/confirm', [UserPasswordController::class, 'confirm'])
        ->middleware('throttle:password-change-confirm')
        ->name('user-password.confirm');

    // Manual "Secure my account" action (signed-in variant of the emailed link).
    Route::post('/profile/secure', [SecureAccountController::class, 'secure'])
        ->middleware('auth')
        ->name('profile.secure');
});

require __DIR__.'/auth.php';
