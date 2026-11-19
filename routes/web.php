<?php

use App\Http\Controllers\Api\AuditController;
use App\Http\Controllers\Api\BalanceController;
use App\Http\Controllers\Api\AdminDashboardController;
use App\Http\Controllers\Api\BurialController;
use App\Http\Controllers\Api\CemeteryMapController;
use App\Http\Controllers\Api\CemeterySectionController;
use App\Http\Controllers\Api\ClientController;
use App\Http\Controllers\Api\ContractController;
use App\Http\Controllers\Api\DataTransferController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\FeatureController;
use App\Http\Controllers\Api\InquiryController;
use App\Http\Controllers\Api\ImportController;
use App\Http\Controllers\Api\ReconciliationController;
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
use App\Http\Controllers\Api\CemeteryAdminDashboardController;
use App\Http\Controllers\Api\SecureAccountController;
use App\Http\Controllers\Api\SettingsController;
use App\Http\Controllers\Api\UserController;
use App\Http\Controllers\Api\UserNotificationController;
use App\Http\Controllers\Api\UserPasswordController;
use App\Http\Controllers\Auth\GoogleAuthController;
use App\Http\Controllers\ProfileController;
use App\Http\Controllers\SeoController;
use App\Http\Controllers\StorageFileController;
use App\Models\User;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

Route::get('/', function () {
    $devTeamAvatars = User::query()
        ->whereIn('email', [
            'jamesongaluteravalera@gmail.com',
            'uyjosevictor13@gmail.com',
            'marcelinocarlo21@gmail.com',
        ])
        ->select(['id', 'email'])
        ->with('socialAccounts')
        ->get()
        ->mapWithKeys(fn (User $user): array => [$user->email => $user->google_avatar_url]);

    return Inertia::render('Public/LandingPage', [
        'devTeamAvatars' => (object) $devTeamAvatars->all(),
    ]);
})->name('home');

Route::get('/map', function () {
    return Inertia::render('Public/MemorialMapPage');
})->middleware('feature:map')->name('map');


Route::get('/inquirer-form', function () {
    return Inertia::render('Public/InquirerFormPage', [
        'institutionName' => trim((string) \App\Models\Setting::get('default_department', '')),
    ]);
})->middleware('feature:inquirer_form')->name('inquirer-form');

/*
|--------------------------------------------------------------------------
| Crawler endpoints
|--------------------------------------------------------------------------
| Generated, not static: the sitemap protocol requires absolute URLs, and this
| app serves more than one host, so the URLs have to come from APP_URL at
| request time. There must be no public/robots.txt — a docroot file is served
| before the front controller and would shadow the route below.
*/
Route::get('/robots.txt', [SeoController::class, 'robots'])->name('robots');
Route::get('/sitemap.xml', [SeoController::class, 'sitemap'])->name('sitemap');

Route::get('/dashboard', function () {
    $user = auth()->user();
    if ($user && $user->role === \App\Models\User::ROLE_ENGINEER) {
        return redirect()->route('engineer.home');
    }
    if ($user && $user->role === \App\Models\User::ROLE_CEMETERY_ADMIN) {
        return redirect()->route('cemetery-admin.dashboard');
    }

    return redirect()->route('admin.dashboard');
})->middleware(['auth', 'verified'])->name('dashboard');

// Legacy unprefixed admin paths (/records, /contracts, ...) — forward them
// into the guarded /cemetery-admin area instead of falling through to a bare 404.
// (/dashboard is handled separately above with role-aware redirecting.)
foreach ([
    'records', 'contracts', 'documents', 'reports', 'ordinance',
] as $cemeteryAdminSlug) {
    Route::get('/'.$cemeteryAdminSlug, fn () => redirect()->route("cemetery-admin.{$cemeteryAdminSlug}"))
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

// Cemetery Admin area — cemetery_admin role only (cemetery operations)
Route::prefix('cemetery-admin')->middleware(['auth', 'verified', 'role:cemetery_admin'])->group(function () {
    Route::get('/', fn () => redirect()->route('cemetery-admin.dashboard'))->name('cemetery-admin');
    Route::get('/dashboard', fn () => Inertia::render('CemeteryAdmin/CemeteryAdminDashboardPage'))
        ->name('cemetery-admin.dashboard');

    // --- Cemetery Admin operational tabs ---
    // Legacy Records/Documents destinations → single Reports Center.
    Route::get('/records', fn () => redirect()->route('cemetery-admin.reports', ['tab' => 'reports', 'report' => 'deceased']))
        ->middleware('feature_for_role:reports')->name('cemetery-admin.records');
    Route::get('/contracts', fn () => Inertia::render('Admin/ContractsPage'))
        ->middleware('feature_for_role:contracts')->name('cemetery-admin.contracts');
    Route::get('/contracts/create', [\App\Http\Controllers\ContractCreateController::class, 'index'])
        ->middleware('feature_for_role:contracts')->name('cemetery-admin.contracts.create');
    Route::get('/contracts/{id}/edit', [\App\Http\Controllers\ContractEditController::class, 'index'])
        ->middleware('feature_for_role:contracts')->name('cemetery-admin.contracts.edit');
    Route::get('/documents', fn () => redirect()->route('cemetery-admin.reports', ['tab' => 'reports', 'report' => 'contracts']))
        ->middleware('feature_for_role:reports')->name('cemetery-admin.documents');
    Route::get('/reports', fn () => Inertia::render('Admin/ReportsPage'))
        ->middleware('feature_for_role:reports')->name('cemetery-admin.reports');
    // View-only memorial map for Cemetery Admin (no map editor mutations).
    Route::get('/map', fn () => Inertia::render('Admin/CemeteryAdminMapPage'))
        ->middleware(['feature:map', 'feature_for_role:map'])->name('cemetery-admin.map');
    Route::get('/ordinance', fn () => Inertia::render('Admin/OrdinancePage'))
        ->middleware('feature_for_role:ordinance')->name('cemetery-admin.ordinance');
});

Route::get('/engineer', fn () => Inertia::render('Engineer/EngineerHomeScreen'))
    ->middleware(['auth', 'verified', 'role:engineer,silent'])
    ->name('engineer.home');

Route::get('/engineer/workspace', fn () => Inertia::render('Engineer/EngineerWorkspacePage'))
    ->middleware(['auth', 'verified', 'role:engineer,silent'])
    ->name('engineer.workspace');

// End-user guide (docs/user-guide/USER_GUIDE.md) — staff only. It embeds the
// /images/guide/*.png screenshots, which show real client and deceased
// records, so it must never be reachable by guests.
Route::get('/guide', [\App\Http\Controllers\GuideController::class, 'show'])
    ->middleware(['auth', 'verified', 'role:cemetery_admin,engineer,super_admin'])
    ->name('guide');

// Fallback for `/storage/{path}` on hosts where `public/storage` is not a
// symlink into `storage/app/public` — notably the Hostinger layout, where the
// document root is `public_html` but the app is a sibling `laravel-app`
// directory, so every `/storage/*` request otherwise reaches the front
// controller and 404s (broken reference images and avatars). Registered before
// the catch-all route below, and only reachable when no static file served it
// first, so Docker/Render keep serving straight off disk.
Route::get('/storage/{path}', StorageFileController::class)
    ->where('path', '.*')
    ->name('storage.file');

// GET /invite/{token} belongs to the password-invite flow alone — it is the
// only route registered on that URI (a second GET registration would silently
// replace it).
Route::get('/invite/{token}', function (string $token) {
    return app(\App\Http\Controllers\Auth\UserInviteController::class)
        ->show(request(), $token);
})->where('token', '[^/]+')->name('invite.show');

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
|
| `throttle:api` covers the WHOLE group, public reads included. The limiter
| tiers internally — GET/HEAD/OPTIONS draw the read budget, everything else the
| write budget — and keys on the account, falling back to the IP for guests, so
| a single string here cannot drift out of sync with the numbers in
| config/rate-limiting.php the way two per-route strings would.
|
| Order matters: `web` must precede `throttle:api`, because the limiter reads
| `$request->user()`, which needs the session StartSession has already begun.
| Reversing the two would silently collapse every per-account budget into the
| guest one.
|
| A 429 here renders as JSON (see shouldRenderJsonWhen in bootstrap/app.php),
| so API clients can surface Retry-After rather than parse an HTML page.
| Clients do not auto-retry 429s — retrying re-spends an exhausted budget.
*/
Route::prefix('api')->middleware(['web', 'throttle:api'])->group(function () {
    // Public data endpoints (PII-bearing deceased-record lookups require
    // auth — see the explicit `auth` middleware below and the group further
    // down for /deceased-records).
    Route::get('plots', [PlotController::class, 'index']);
    Route::get('plots/next-available', [PlotController::class, 'nextAvailable']);
    // Registered before plots/{plot} so the literal segment wins; auth-checked
    // inline because route matching is first-match-wins.
    Route::get('plots/deceased-records', [PlotController::class, 'deceasedRecords'])->middleware('auth');
    // Phase 10 (docs/automatic-plot-matching-implementation.md): server-side
    // "Find a loved one" search — same feature gate as the other Memorial
    // Map endpoints below, since it only exists to serve that page.
    Route::get('plots/search-deceased', [PlotController::class, 'publicDeceasedSearch'])->middleware('feature:map');
    Route::get('plots/{plot}', [PlotController::class, 'show'])->where('plot', '[^/]+');
    Route::get('burials', [BurialController::class, 'index']);
    Route::get('pathfinding/nodes', [PathfindingController::class, 'nodes'])->middleware('feature:map');
    Route::get('pathfinding/edges', [PathfindingController::class, 'edges'])->middleware('feature:map');
    Route::get('pathfinding/find-path', [PathfindingController::class, 'findPath'])->middleware('feature:map');
    Route::get('pathfinding/boundary', [PathfindingController::class, 'boundary'])->middleware('feature:map');
    Route::get('plot-connections', [PlotConnectionController::class, 'index'])->middleware('feature:map');
    Route::get('blocks', [BlockController::class, 'index'])->middleware('feature:map');
    Route::get('border-nodes', [BorderNodeController::class, 'index'])->middleware('feature:map');
    Route::get('path-nodes', [PathNodeController::class, 'index'])->middleware('feature:map');
    Route::get('path-connections', [PathNodeController::class, 'connections'])->middleware('feature:map');
    Route::get('reference-images', [ReferenceImageController::class, 'index'])->middleware('feature:map');
    Route::get('cemetery-map', [CemeteryMapController::class, 'show'])->middleware('feature:map');
    // Public System Configuration block for the public pages (cemetery name,
    // address, office contact, visiting hours). Ungated by design — it is a
    // strict subset of the admin settings and never exposes
    // `default_department`. The admin reader stays role:super_admin below.
    Route::get('settings/public', [SettingsController::class, 'publicInfo']);
    Route::get('stats/map-usage', [MapUsageController::class, 'show']);
    Route::post('stats/map-usage/increment', [MapUsageController::class, 'increment'])->middleware('feature:map');
    Route::post('inquirer-inquiries', [InquiryController::class, 'storeInquirer'])->middleware('feature:inquirer_form');
    Route::get('inquirer/lot-quote', [InquiryController::class, 'publicLotQuote'])->middleware('feature:inquirer_form');
    Route::get('inquirer/municipalities', [InquiryController::class, 'municipalities']);
    Route::get('inquirer/barangays', [InquiryController::class, 'barangays']);

    // AI Help Bot — staff only (cemetery_admin, engineer, super_admin). Disabled for
    // public visitors to avoid overwhelming the (billable) provider. Public
    // pages no longer mount the widget.
    Route::post('help-bot', [\App\Http\Controllers\HelpBotController::class, 'chat'])
        ->middleware(['auth', 'role:cemetery_admin,engineer,super_admin', 'throttle:help-bot', 'throttle:5,1']);

    // Authenticated endpoints
    Route::middleware('auth')->group(function () {
        // Role-separated dashboard payloads. Authorization is enforced here,
        // server-side: Admin figures (revenue, accounts, audit, config) are
        // unreachable from a Cemetery Admin session and vice versa.
        //
        // The Cemetery Admin endpoint keeps feature_for_role:dashboard on top of the role
        // gate so the Control Panel's "Dashboard" module toggle still switches
        // it off — but the hard role check is what actually stops cross-role
        // access. feature_for_role alone was never sufficient: it resolves to
        // Setting::get('role.{role}.dashboard', '1'), which defaults to enabled
        // and is unseeded/unwritable for the engineer role.
        Route::get('admin/dashboard', [AdminDashboardController::class, 'show'])->middleware('role:super_admin');
        Route::get('cemetery-admin/dashboard', [CemeteryAdminDashboardController::class, 'show'])
            ->middleware(['role:cemetery_admin', 'feature_for_role:dashboard']);

        // Legacy combined payload — kept only so existing consumers do not
        // 404 mid-deploy. Explicitly gated to the two dashboard roles; it
        // previously relied on a fail-open feature flag that let engineer
        // sessions read organisation-wide revenue and audit rows.
        Route::get('dashboard', [DashboardController::class, 'show'])->middleware('role:super_admin,cemetery_admin');

        Route::get('audit', [AuditController::class, 'index'])->middleware('feature_for_role:audit');
        Route::get('cemetery-sections', [CemeterySectionController::class, 'index'])->middleware('feature_for_role:records');

        // PII-bearing deceased records — authenticated only.
        Route::get('deceased-records', [\App\Http\Controllers\Api\DeceasedRecordController::class, 'index']);
        Route::get('deceased-records/search', [\App\Http\Controllers\Api\DeceasedRecordController::class, 'search']);
        Route::post('deceased-records/{record}/link-to-contract', [\App\Http\Controllers\Api\DeceasedRecordController::class, 'linkToContract'])->where('record', '[^/]+');
        Route::get('deceased-records/{record}', [\App\Http\Controllers\Api\DeceasedRecordController::class, 'show'])->where('record', '[^/]+');
        Route::post('deceased-records', [\App\Http\Controllers\Api\DeceasedRecordController::class, 'store']);
        Route::put('deceased-records/{record}', [\App\Http\Controllers\Api\DeceasedRecordController::class, 'update'])->where('record', '[^/]+');
        Route::delete('deceased-records/{record}', [\App\Http\Controllers\Api\DeceasedRecordController::class, 'destroy'])->where('record', '[^/]+');

        // Reports Center registers — server-filtered pagination; the client
        // re-fetches with per_page=all for CSV/Excel export of the same set.
        Route::get('reports/contracts', [\App\Http\Controllers\Api\ReportController::class, 'contracts'])->middleware('feature_for_role:reports');
        Route::get('reports/burials', [\App\Http\Controllers\Api\ReportController::class, 'burials'])->middleware('feature_for_role:reports');
        Route::get('reports/deceased', [\App\Http\Controllers\Api\ReportController::class, 'deceased'])->middleware('feature_for_role:reports');
        Route::get('reports/occupancy', [\App\Http\Controllers\Api\ReportController::class, 'occupancy'])->middleware('feature_for_role:reports');

        Route::get('users', [UserController::class, 'index'])->middleware('role:super_admin');
        Route::get('users/cemetery-admin-staff', [UserController::class, 'cemeteryAdminStaff'])->middleware('role:cemetery_admin,super_admin');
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
        Route::get('contracts/{contract}', [ContractController::class, 'show'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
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
        Route::post('contracts/{contract}/renew', [\App\Http\Controllers\Api\ContractRenewalController::class, 'renew'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('contracts/{contract}/renewal-quote', [\App\Http\Controllers\Api\ContractRenewalController::class, 'quote'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::put('contracts/{contract}/verified-facts', [\App\Http\Controllers\Api\ContractRenewalController::class, 'verifyFact'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
Route::get('contracts/{contract}/renewal-preview', [ContractController::class, 'renewalPreview'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
Route::post('contracts/{contract}/renewal-reminder', [ContractController::class, 'sendRenewalReminder'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('contracts/{contract}/fees', [ContractController::class, 'storeFee'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::get('contracts/{contract}/fees', [ContractController::class, 'indexFees'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::delete('contracts/{contract}/fees/{fee}', [ContractController::class, 'destroyFee'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+')->where('fee', '[^/]+');

        // Contracts → Balances tab (amounts owed per informant + reminder email).
        Route::get('balances', [BalanceController::class, 'index'])->middleware(['role:cemetery_admin,super_admin', 'feature_for_role:contracts']);
        Route::post('balances/remind', [BalanceController::class, 'remind'])->middleware(['role:cemetery_admin,super_admin', 'feature_for_role:contracts']);

        Route::middleware('role:cemetery_admin,super_admin')->group(function () {
            Route::post('import/contracts/preview', [ImportController::class, 'previewContracts'])->middleware('feature_for_role:contracts');
            Route::post('import/contracts', [ImportController::class, 'storeContracts'])->middleware('feature_for_role:contracts');
            Route::get('import-batches', [ImportController::class, 'index'])->middleware('feature_for_role:contracts');
            Route::get('import-batches/{id}', [ImportController::class, 'show'])->middleware('feature_for_role:contracts');
            Route::delete('import-batches/{id}', [ImportController::class, 'destroy'])->middleware('feature_for_role:contracts');

            // Bulk reconciliation of records imported before their plots existed.
            Route::post('reconciliation/preview', [ReconciliationController::class, 'preview'])->middleware('feature_for_role:contracts');
            Route::post('reconciliation/confirm', [ReconciliationController::class, 'confirm'])->middleware('feature_for_role:contracts');
        });

        // Plot assignment from inside the Contract workspace. The standalone
        // Plot Assignment page (and its list/stats/history endpoints) is gone;
        // these two mutations are what the contract workspace still calls.
        Route::post('assign-plot/{contract}/assign', [\App\Http\Controllers\Api\AssignPlotController::class, 'assign'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');
        Route::post('assign-plot/{contract}/unassign', [\App\Http\Controllers\Api\AssignPlotController::class, 'unassign'])->middleware('feature_for_role:contracts')->where('contract', '[^/]+');

        // Read-only apartment stacks for contract walk-in (no map_editor gate)
        Route::get('plots/{plot}/stacks', [PlotController::class, 'stacksIndex'])->middleware('feature_for_role:contracts')->where('plot', '[^/]+');

        // Contract payments (renewals, additional fees, instalments). Owned by
        // the Contracts module now that the standalone Payments page is gone.
        Route::get('payments', [PaymentController::class, 'index'])->middleware('feature_for_role:contracts');
        Route::post('payments', [PaymentController::class, 'store'])->middleware('feature_for_role:contracts');
        Route::put('payments/{payment}', [PaymentController::class, 'update'])->middleware('feature_for_role:contracts')->where('payment', '[^/]+');
        Route::delete('payments/{payment}', [PaymentController::class, 'destroy'])->middleware('feature_for_role:contracts')->where('payment', '[^/]+');

        Route::get('user-notifications', [UserNotificationController::class, 'index']);
        Route::post('user-notifications/{userNotification}/read', [UserNotificationController::class, 'markRead'])->where('userNotification', '[^/]+');
        Route::post('user-notifications/read-all', [UserNotificationController::class, 'markAllRead']);

        Route::get('profile', [ApiProfileController::class, 'show']);
        Route::put('profile', [ApiProfileController::class, 'update']);

        // Inquiry reads/writes the Contract workspace needs (create a contract from
        // an inquiry, drop a stale one, look one up by plot). The public
        // inquiry + inquirer-form submissions live in the public group above.
        Route::get('inquiries', [InquiryController::class, 'index'])->middleware('feature_for_role:contracts');
        Route::delete('inquiries/{inquiry}', [InquiryController::class, 'destroy'])->middleware('feature_for_role:contracts')->where('inquiry', '[^/]+');
        Route::get('inquiries/by-plot/{plot}', [InquiryController::class, 'byPlot'])->middleware('feature_for_role:contracts')->where('plot', '[^/]+');

        // Map editor mutations
        Route::get('plots/{plot}/stack-layout', [PlotController::class, 'stacksIndex'])->middleware('feature_for_role:map_editor')->where('plot', '[^/]+');
        Route::post('plots', [PlotController::class, 'store'])->middleware('feature_for_role:map_editor');
        Route::post('plots/bulk', [PlotController::class, 'bulkStore'])->middleware('feature_for_role:map_editor');
        Route::put('plots/bulk', [PlotController::class, 'bulkUpdate'])->middleware('feature_for_role:map_editor');
        Route::delete('plots/bulk', [PlotController::class, 'bulkDestroy'])->middleware('feature_for_role:map_editor');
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

        // Engineer Workspace realtime presence has no HTTP surface at all:
        // the roster is the Pusher presence channel, authorized by
        // POST /broadcasting/auth via routes/channels.php, and cursors are
        // client whispers. There is no session row, no join/keepalive/leave
        // endpoint and nothing for the scheduler to clean up.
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
