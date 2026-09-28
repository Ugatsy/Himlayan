<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreContractRequest;
use App\Models\ActivityLog;
use App\Models\BurialPermit;
use App\Models\Contract;
use App\Models\ContractAdditionalFee;
use App\Models\DeceasedRecord;
use App\Models\EmailLog;
use App\Models\Inquiry;
use App\Models\Payment;
use App\Models\Plot;
use App\Models\SentClientNotification;
use App\Models\User;
use App\Notifications\ContractApproved;
use App\Notifications\ContractReleased;
use App\Notifications\LeaseRenewalReminder;
use App\Services\InquiryToContractMapper;
use App\Services\ContractWorkspaceService;
use App\Services\RenewalReminderService;
use App\Services\RentalComputationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\View;
use Illuminate\Support\Str;
use Barryvdh\DomPDF\Facade\Pdf;

class ContractController extends Controller
{
    public function index(): JsonResponse
    {
        $contracts = Contract::with(['client', 'plot', 'preparedBy', 'deceasedRecord', 'inquiry'])
            ->orderByDesc('created_at')
            ->get()
            ->each(function (Contract $contract, int $idx) {
                if (! $contract->contract_number) {
                    $contract->contract_number = 'HMC-2026-'.(1000 + $idx);
        $contract->save();
        $contract->computeTermStatus();
                }
            });

        // Authoritative next action per contract for list badges —
        // same rules as the workspace, no client-side status derivation.
        $workspaceService = app(ContractWorkspaceService::class);

        // Latest renewal reminder per plot — the Renewals tab tells the RCC
        // whether a client email actually went out (mail leg first, so a
        // portal row exists only after a successful send for emailed clients).
        $renewalNotices = SentClientNotification::query()
            ->where('reference_type', 'plot')
            ->whereIn('reference_id', $contracts->pluck('plot_id')->filter()->unique())
            ->whereIn('type', ['renewal', 'renewal_expires_today', 'renewal_overdue'])
            ->orderByDesc('created_at')
            ->get()
            ->groupBy('reference_id');

        $feeCache = [];

        $contracts->each(function (Contract $contract) use ($workspaceService, $renewalNotices, &$feeCache) {
            $contract->next_action = $workspaceService->nextActionFor($contract);

            // Renewal-tab payload (server-computed — the UI never derives the
            // gate or eligibility): 10-year availability date, eligibility,
            // and the forward-renewal fee (memoized per lot-type/area combo).
            $contract->renewal_available_at = $contract->renewalAvailableAt()?->toDateString();
            $contract->can_renew = $workspaceService->canRenew($contract);
            $contract->renewal_fee = $this->renewalFeeAmount($contract, $feeCache);

            $notice = $contract->plot_id ? $renewalNotices->get($contract->plot_id)?->first() : null;
            $contract->renewal_email = $notice === null ? null : [
                'type' => $notice->type,
                'status' => $notice->status,
                'sent_at' => $notice->created_at->toIso8601String(),
                'email_on_file' => filled($contract->client?->email),
            ];
        });

        return response()->json(['success' => true, 'data' => $contracts]);
    }

    /**
     * Get the computed workspace state for a contract.
     *
     * Returns stage states, next action, and metadata for the
     * Contract Workspace UI. This is the single authoritative
     * computation — the frontend consumes this directly.
     */
    public function workspace(Contract $contract): JsonResponse
    {
        $contract->refresh();
        $contract->autoAdvanceStatus();
        $contract->refresh();

        $service = app(ContractWorkspaceService::class);
        $workspace = $service->build($contract);

        return response()->json(['success' => true, 'data' => $workspace]);
    }

    /**
     * Renewal panel payload: eligibility, 10-year gate, fee breakdown, term
     * countdown, and the full reminder history for the plot — every field the
     * RenewalPanel needs, with no client-side status derivation.
     */
    public function renewalPreview(Contract $contract): JsonResponse
    {
        $contract->loadMissing(['client', 'plot']);

        $reminders = $contract->plot_id
            ? SentClientNotification::query()
                ->with('client')
                ->where('reference_type', 'plot')
                ->where('reference_id', $contract->plot_id)
                ->whereIn('type', ['renewal', 'renewal_expires_today', 'renewal_overdue'])
                ->orderByDesc('created_at')
                ->get()
                ->map(fn (SentClientNotification $n) => [
                    'type' => $n->type,
                    'status' => $n->status,
                    'sent_at' => $n->created_at->toIso8601String(),
                    'email_on_file' => filled($n->client?->email),
                ])
                ->values()
            : collect();

        $days = $contract->expiration_date === null
            ? null
            : (int) now()->startOfDay()->diffInDays($contract->expiration_date->startOfDay(), false);

        return response()->json([
            'success' => true,
            'data' => [
                'can_renew' => app(ContractWorkspaceService::class)->canRenew($contract),
                'renewal_available_at' => $contract->renewalAvailableAt()?->toDateString(),
                'fee' => $this->renewalFeeQuote($contract),
                'term' => [
                    'begin' => $contract->commencement_date?->toDateString(),
                    'end' => $contract->expiration_date?->toDateString(),
                    'days' => $days,
                ],
                'reminders' => $reminders,
                'email_on_file' => filled($contract->client?->email),
            ],
        ]);
    }

    /**
     * Manual "Send Reminder" from the RenewalPanel — same
     * RenewalReminderService rules as the scheduled command (stage derived
     * from lease_expires_at, 14-day cooldown, real send through the
     * notification stack). Missing email / cooldown / transport failure are
     * explicit 422s whose messages the UI shows verbatim — the endpoint
     * never pretends an email went out.
     */
    public function sendRenewalReminder(Contract $contract): JsonResponse
    {
        $contract->loadMissing(['client', 'plot']);

        $plot = $contract->plot;
        if ($plot === null || $plot->lease_expires_at === null) {
            return response()->json([
                'success' => false,
                'code' => 'NO_LEASE_DATE',
                'error' => 'This plot has no lease expiration date on file, so no reminder stage can be determined.',
            ], 422);
        }

        $client = $contract->client;
        if ($client === null || ! filled($client->email)) {
            return response()->json([
                'success' => false,
                'code' => 'NO_EMAIL',
                'error' => 'No email address on file for '.($client?->full_name ?? 'this client').' — add one before sending a reminder.',
            ], 422);
        }

        $reminders = app(RenewalReminderService::class);
        $status = $reminders->statusForManualSend($plot);
        $latest = $reminders->latestRelevantReminder($plot, $status);

        if ($reminders->cooldownActive($latest)) {
            // cooldownActive() implies a latest row, so both dates are set.
            $sentAt = $latest->created_at;

            return response()->json([
                'success' => false,
                'code' => 'REMINDER_COOLDOWN',
                'last_sent_at' => $sentAt->toIso8601String(),
                'error' => 'A reminder was already sent on '.$sentAt->format('M j, Y')
                    .' — the next can be sent on '.$sentAt->copy()->addDays(RenewalReminderService::DEFAULT_COOLDOWN_DAYS)->format('M j, Y').'.',
            ], 422);
        }

        try {
            $reminders->send($plot, $status, $client);
        } catch (\Throwable $e) {
            ActivityLog::record(
                'RENEWAL_REMINDER_MAIL_FAILED',
                'Renewals',
                Str::limit(
                    'Manual renewal reminder failed for plot #'.$plot->plot_number
                        .' ['.EmailLog::classify($e).']: '.EmailLog::scrub($e->getMessage()),
                    250,
                ),
                null,
                'high',
            );
            report($e);

            return response()->json([
                'success' => false,
                'code' => 'MAIL_FAILED',
                'error' => 'The reminder email failed to send. Check the mail configuration and try again.',
            ], 422);
        }

        return response()->json([
            'success' => true,
            'message' => 'Renewal reminder sent to '.$client->email.'.',
            'data' => [
                'type' => LeaseRenewalReminder::clientTypeForStatus($status),
                'status' => 'sent',
                'sent_at' => now()->toIso8601String(),
                'email_on_file' => true,
            ],
        ]);
    }

    /**
     * Forward-renewal fee for a contract's plot (active ordinance, 10-year
     * term), memoized per lot-type/area combination — every individual lot
     * resolves to the same ordinance row. Lot rules mirror the reminder
     * command: family → capacity as the area, individual → fixed annual rate.
     *
     * @param  array<string, float>  $feeCache
     */
    private function renewalFeeAmount(Contract $contract, array &$feeCache): ?float
    {
        $plot = $contract->plot;
        if ($plot === null) {
            return null;
        }

        $lotType = $plot->lot_type === 'family' ? 'family' : 'individual';
        $area = $lotType === 'family' ? (float) $plot->capacity : null;
        $key = $lotType.'|'.($area ?? '');

        if (! array_key_exists($key, $feeCache)) {
            $feeCache[$key] = (new RentalComputationService())->computeForwardRenewal($lotType, $area)['fee'];
        }

        return $feeCache[$key];
    }

    /**
     * Full fee quote for the renewal panel: amount + breakdown + the
     * ordinance name in force (the same open-ended rate row the fee came
     * from; null when pricing off the built-in fallback constants).
     *
     * @return array{amount: float, breakdown: string, ordinance: string|null}|null
     */
    private function renewalFeeQuote(Contract $contract): ?array
    {
        $plot = $contract->plot;
        if ($plot === null) {
            return null;
        }

        $lotType = $plot->lot_type === 'family' ? 'family' : 'individual';
        $area = $lotType === 'family' ? (float) $plot->capacity : null;

        $compute = (new RentalComputationService())->computeForwardRenewal($lotType, $area);
        $rates = RentalComputationService::ratesFor($lotType);
        $currentRate = collect($rates)->firstWhere('max_year', null) ?? end($rates);

        return [
            'amount' => $compute['fee'],
            'breakdown' => $compute['breakdown'],
            'ordinance' => is_array($currentRate) ? ($currentRate['label'] ?? null) : null,
        ];
    }

    public function store(StoreContractRequest $request): JsonResponse
    {
        $data = $request->validated();

        if (! empty($data['deceased_first_name']) || ! empty($data['deceased_last_name'])) {
            $data['deceased_name_new'] = self::combineDeceasedName($data);
        }

        $commencementDate = $data['commencement_date'] ?? now()->toDateString();

        // Re-validate availability server-side: the picker staged this plot
        // client-side, so it may have been reserved by someone else in the
        // meantime. Reject with PLOT_UNAVAILABLE so the RCC can reselect —
        // the draft created below holds the slot itself once saved.
        if (! empty($data['plot_id'])) {
            $stagedPlot = Plot::find($data['plot_id']);

            if (! $stagedPlot || $stagedPlot->free_slots <= 0) {
                return response()->json([
                    'success' => false,
                    'code' => 'PLOT_UNAVAILABLE',
                    'error' => $stagedPlot
                        ? "Lot #{$stagedPlot->plot_number} is no longer available ({$stagedPlot->free_slots} slots remaining). Please select another plot."
                        : 'The selected plot no longer exists. Please select another plot.',
                ], 422);
            }
        }

        $contract = DB::transaction(function () use ($data, $commencementDate, $request) {
            $contract = Contract::create([
                'id' => 'ctr-'.Str::uuid(),
                'contract_number' => 'HMC-2026-'.random_int(1000, 9999),
                'client_id' => $data['client_id'],
                'plot_id' => $data['plot_id'] ?? null,
                'space_number' => $data['space_number'] ?? null,
                'inquiry_id' => $data['inquiry_id'] ?? null,
                'contract_date' => $data['contract_date'] ?? now()->toDateString(),
                'contract_type' => $data['contract_type'],
                'ordinance_period' => $data['ordinance_period'] ?? null,
                'lot_type' => $data['lot_type'] ?? null,
                'lot_view' => $data['lot_view'] ?? null,
                'lot_area' => $data['lot_area'] ?? null,
                'dimension' => $data['dimension'] ?? null,
                'lot_count' => $data['lot_count'] ?? 1,
                'location' => $data['location'] ?? null,
                'deceased_name_new' => $data['deceased_name_new'] ?? null,
                'deceased_name_old' => $data['deceased_name_old'] ?? null,
                'died_on_new' => $data['died_on_new'] ?? null,
                'died_on_old' => $data['died_on_old'] ?? null,
                'born_on_new' => $data['born_on_new'] ?? null,
                'commencement_date' => $commencementDate,
                'expiration_date' => $data['expiration_date'] ?? \Carbon\Carbon::parse($commencementDate)->addYears(10)->toDateString(),
                'total_amount' => $data['total_amount'] ?? 0,
                'payment_type' => $data['payment_type'] ?? 'cash',
                'status' => 'draft',
                'term_status' => null,
                'prepared_by' => $data['prepared_by'] ?? null,
                'prepared_by_name' => $data['prepared_by_name'] ?? null,
                'prepared_by_title' => $data['prepared_by_title'] ?? null,
                'death_certificate_number' => $data['death_certificate_number'] ?? null,
                'or_number' => $data['or_number'] ?? null,
                'date_paid' => $data['date_paid'] ?? null,
                'collected_by' => $data['collected_by'] ?? null,
                'amount_paid' => 0,
                'balance_remaining' => $data['total_amount'] ?? 0,
            ]);

            $contract->computeTermStatus();

            if (($data['payment_type'] ?? 'cash') === 'installment') {
                $installments = $data['installments'] ?? 12;
                $monthly = ($data['total_amount'] ?? 0) / $installments;
                for ($i = 1; $i <= $installments; $i++) {
                    $contract->installmentSchedules()->create([
                        'id' => 'sch-'.Str::uuid(),
                        'due_date' => now()->addMonths($i)->format('Y-m-d'),
                        'amount_due' => round($monthly, 2),
                'amount_paid' => $data['amount_paid'] ?? 0,
                        'status' => 'unpaid',
                    ]);
                }
            }

            // Plot status is recomputed by the ContractObserver — no manual
            // write needed here.

            // If created from an inquiry, create deceased record from inquiry data
            if (! empty($data['inquiry_id'])) {
                $inquiry = Inquiry::find($data['inquiry_id']);
                if ($inquiry) {
                    $deceasedData = InquiryToContractMapper::toDeceasedRecord($inquiry, $contract->id);
                    if ($deceasedData) {
                        DeceasedRecord::create($deceasedData);
                    }

                    // Sync updated fields back to the inquiry
                    $syncFields = collect([
                        'contact_number' => $data['contact_number'] ?? null,
                        'lot_type' => $data['lot_type'] ?? null,
                        'lot_count' => $data['lot_count'] ?? null,
                        'deceased_first_name' => $data['deceased_first_name'] ?? null,
                        'deceased_last_name' => $data['deceased_last_name'] ?? null,
                        'deceased_middle_initial' => $data['deceased_middle_initial'] ?? null,
                        'deceased_gender' => $data['deceased_gender'] ?? null,
                        'deceased_date_of_birth' => $data['born_on_new'] ?? null,
                        'deceased_date_of_death' => $data['died_on_new'] ?? null,
                    ])->filter()->toArray();

                    if ($syncFields) {
                        $inquiry->update($syncFields);
                    }
                }
            } elseif (! empty($data['deceased_name_new']) || ! empty($data['born_on_new']) || ! empty($data['died_on_new'])) {
                DeceasedRecord::create([
                    'id' => 'dr-'.Str::uuid(),
                    'full_name' => $data['deceased_name_new'] ?? null,
                    'first_name' => $data['deceased_first_name'] ?? null,
                    'last_name' => $data['deceased_last_name'] ?? null,
                    'middle_initial' => $data['deceased_middle_initial'] ?? null,
                    'gender' => $data['deceased_gender'] ?? null,
                    'date_of_birth' => $data['born_on_new'] ?? null,
                    'date_of_death' => $data['died_on_new'] ?? null,
                    'contract_id' => $contract->id,
                ]);
            }

            return $contract;
        });

        ActivityLog::record('CREATE_CONTRACT', 'Contracts', "Created contract {$contract->id} for plot {$contract->plot?->plot_number}", $request);

        return response()->json(['success' => true, 'data' => $contract->load(['client', 'plot', 'preparedBy', 'installmentSchedules', 'deceasedRecord'])]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $data = $request->validate([
            'plot_id' => ['nullable', 'string', 'exists:plots,id'],
            'space_number' => ['nullable', 'string'],
            'contract_type' => ['nullable', 'string', 'in:new,renewal'],
            'ordinance_period' => ['nullable', 'string', 'in:pre_2002,2002_2013,2013_present'],
            'lot_type' => ['nullable', 'string', 'in:individual,family'],
            'lot_view' => ['nullable', 'string', 'in:single,apartment,ground'],
            'lot_area' => ['nullable', 'numeric', 'min:0'],
            'dimension' => ['nullable', 'string'],
            'lot_count' => ['nullable', 'integer', 'min:1', 'max:5'],
            'location' => ['nullable', 'string'],
            'deceased_name_new' => ['nullable', 'string'],
            'deceased_first_name' => ['sometimes', 'nullable', 'string', 'max:255'],
            'deceased_last_name' => ['sometimes', 'nullable', 'string', 'max:255'],
            'deceased_middle_initial' => ['sometimes', 'nullable', 'string', 'max:100'],
            'deceased_gender' => ['sometimes', 'nullable', 'string', 'in:male,female'],
            'deceased_name_old' => ['nullable', 'string'],
            'died_on_new' => ['nullable', 'date'],
            'died_on_old' => ['nullable', 'date'],
            'born_on_new' => ['nullable', 'date'],
            'commencement_date' => ['nullable', 'date'],
            'expiration_date' => ['nullable', 'date'],
            'total_amount' => ['nullable', 'numeric', 'min:0'],
            'payment_type' => ['nullable', 'string', 'in:cash,installment'],
            'installments' => ['nullable', 'integer', 'min:2', 'max:60'],
            'death_certificate_number' => ['nullable', 'string'],
            'prepared_by' => ['nullable', 'string', 'exists:users,id'],
            'prepared_by_name' => ['nullable', 'string', 'max:255'],
            'prepared_by_title' => ['nullable', 'string', 'max:255'],
            'or_number' => ['nullable', 'string'],
            'date_paid' => ['nullable', 'date'],
            'amount_paid' => ['nullable', 'numeric', 'min:0'],
            'collected_by' => ['nullable', 'string'],
        ]);

        if (! empty($data['deceased_first_name']) || ! empty($data['deceased_last_name'])) {
            $data['deceased_name_new'] = self::combineDeceasedName($data);
        }

        $previousPlotId = $contract->plot_id;
        $contract->fill($data);

        // Preparer is either a linked staff account or a free-typed name —
        // never both.
        if (array_key_exists('prepared_by_name', $data) && ! empty($data['prepared_by_name'])) {
            $contract->prepared_by = null;
        }
        if (array_key_exists('prepared_by', $data) && ! empty($data['prepared_by'])) {
            $contract->prepared_by_name = null;
        }

        // Manual amount adjustments keep the derived balance consistent with
        // the total (payments recorded via the Payments module re-derive this
        // from SUM(payments.amount) on their own).
        if (array_key_exists('amount_paid', $data)) {
            $contract->amount_paid = (float) $data['amount_paid'];
            $contract->balance_remaining = max(0, (float) $contract->total_amount + (float) $contract->additional_fees_total - (float) $contract->amount_paid);
        }

        // Plot reassignment: the replacement lot must still have free
        // capacity (race-condition guard, drafts included).
        if (! empty($data['plot_id']) && $data['plot_id'] !== $previousPlotId) {
            $replacement = Plot::find($data['plot_id']);

            if (! $replacement || $replacement->free_slots <= 0) {
                return response()->json([
                    'success' => false,
                    'code' => 'PLOT_UNAVAILABLE',
                    'error' => $replacement
                        ? "Lot #{$replacement->plot_number} is no longer available ({$replacement->free_slots} slots remaining). Please select another plot."
                        : 'The selected plot no longer exists. Please select another plot.',
                ], 422);
            }
        }

        if (($data['commencement_date'] ?? null) && ! ($data['expiration_date'] ?? null)) {
            $contract->expiration_date = \Carbon\Carbon::parse($data['commencement_date'])->addYears(10)->toDateString();
        }

        $contract->save();

        $hasDeceasedData = ! empty($data['deceased_name_new']) || ! empty($data['born_on_new']) || ! empty($data['died_on_new'])
            || ! empty($data['deceased_first_name']) || ! empty($data['deceased_last_name']);
        if ($hasDeceasedData) {
            $contract->deceasedRecord()->updateOrCreate(
                ['contract_id' => $contract->id],
                [
                    'id' => $contract->deceasedRecord?->id ?? 'dr-'.Str::uuid(),
                    'full_name' => $data['deceased_name_new'] ?? null,
                    'first_name' => $data['deceased_first_name'] ?? $contract->deceasedRecord?->first_name,
                    'last_name' => $data['deceased_last_name'] ?? $contract->deceasedRecord?->last_name,
                    'middle_initial' => $data['deceased_middle_initial'] ?? $contract->deceasedRecord?->middle_initial,
                    'gender' => $data['deceased_gender'] ?? $contract->deceasedRecord?->gender,
                    'date_of_birth' => $data['born_on_new'] ?? null,
                    'date_of_death' => $data['died_on_new'] ?? null,
                ]
            );
        }

        // Plot status is recomputed by the ContractObserver — no manual
        // status writes needed here. The observer detects plot_id and
        // status changes and recomputes both old and new plot statuses.

        // For imported historical records, derive missing fields from
        // authoritative existing data before checking auto-skip.
        if ($contract->import_batch_id) {
            // Derive ordinance_period from commencement_date if not set.
            // The commencement_date is the authoritative contract term
            // start date that determines which ordinance rates apply.
            if (! $contract->ordinance_period) {
                $date = $contract->commencement_date ?? $contract->contract_date;
                if ($date) {
                    $year = \Carbon\Carbon::parse($date)->year;
                    $ordinancePeriod = match (true) {
                        $year < 2002  => 'pre_2002',
                        $year <= 2013 => '2002_2013',
                        default       => '2013_present',
                    };
                    $contract->update(['ordinance_period' => $ordinancePeriod]);
                }
            }

            // Derive lot_type from assigned plot if not set.
            // Contract lot_type uses 'individual'/'family'; Plot uses
            // 'single'/'family'/'apartment'. Map accordingly.
            if (! $contract->lot_type && $contract->plot?->lot_type) {
                $lotType = $contract->plot->lot_type === 'family' ? 'family' : 'individual';
                $contract->update(['lot_type' => $lotType]);
            }
        }

        $contract->autoAdvanceStatus();
        $contract->refresh();

        ActivityLog::record('UPDATE_CONTRACT', 'Contracts', "Updated contract {$id} status to {$contract->status}", $request);

        return response()->json(['success' => true, 'data' => $contract->load(['client', 'plot', 'preparedBy', 'deceasedRecord'])]);
    }

    /**
     * The AF 58 burial permit linked to this contract, if one has been issued.
     */
    public function burialPermit(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        return response()->json(['success' => true, 'data' => $contract->burialPermit]);
    }

    /**
     * Issue the AF 58 burial permit for this contract. One permit per
     * contract; the serial (AF58-XXXXXX) is system-assigned and the issuer is
     * the authenticated RCC user.
     */
    public function storeBurialPermit(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        if ($contract->burialPermit) {
            return response()->json([
                'success' => false,
                'error' => "A burial permit ({$contract->burialPermit->permit_number}) has already been issued for this contract.",
            ], 422);
        }

        $data = $request->validate([
            'burial_permit_fee' => ['nullable', 'numeric', 'min:0'],
            'death_certificate_number' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $permit = BurialPermit::create([
            'id' => 'bpr-'.Str::uuid(),
            'contract_id' => $contract->id,
            'permit_number' => 'AF58-'.strtoupper(Str::random(6)),
            'deceased_name' => $contract->deceasedRecord?->full_name ?? $contract->deceased_name_new ?? $contract->deceased_name_old ?? ($contract->client?->full_name ?? 'Unknown'),
            'date_of_death' => $contract->deceasedRecord?->date_of_death ?? $contract->died_on_new ?? now()->toDateString(),
            'death_certificate_number' => $data['death_certificate_number'] ?? $contract->death_certificate_number,
            'burial_permit_fee' => $data['burial_permit_fee'] ?? 0,
            'status' => 'issued',
            'issued_by' => $request->user()?->id,
            'issued_at' => now(),
            'notes' => $data['notes'] ?? null,
        ]);

        if ($contract->canTransitionTo(Contract::STATUS_PERMIT_ISSUED)) {
            $contract->markPermitIssued();
        }

        ActivityLog::record('ISSUE_BURIAL_PERMIT', 'Contracts', "Issued burial permit {$permit->permit_number} for contract {$contract->contract_number}", $request);

        return response()->json(['success' => true, 'data' => $permit], 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $reference = $contract->contract_number ?? $contract->id;

        ActivityLog::record('DELETE_CONTRACT', 'Contracts', "Deleted contract {$reference}", $request);

        $contract->delete();

        return response()->json(['success' => true]);
    }

    public function approveTreasurer(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        // For re-approval: original timestamp exists but re-approval doesn't yet.
        $isReapproval = $contract->approved_by_treasurer_at && ! $contract->reapproved_by_treasurer_at;
        $isFirstApproval = ! $contract->approved_by_treasurer_at;

        if (! $isFirstApproval && ! $isReapproval) {
            return response()->json([
                'success' => false,
                'error' => 'Treasurer signature has already been recorded for this contract.',
            ], 422);
        }

        // Treasurer approval is only valid during the approval stage.
        if ($contract->status !== Contract::STATUS_PENDING_APPROVAL) {
            return response()->json([
                'success' => false,
                'error' => 'Treasurer approval can only be recorded for contracts in pending_approval status.',
            ], 422);
        }

        if ($isReapproval) {
            $contract->update(['reapproved_by_treasurer_at' => now()]);
        } else {
            $contract->update(['approved_by_treasurer_at' => now()]);
        }

        if ($contract->client) {
            $contract->client->notify(new ContractApproved($contract, 'treasurer'));
        }

        ActivityLog::record('APPROVE_CONTRACT', 'Contracts', "Verified Treasurer signature for contract {$contract->contract_number}" . ($isReapproval ? ' (re-approval)' : ''), $request);

        return response()->json(['success' => true, 'data' => $contract->load(['client', 'plot', 'preparedBy'])]);
    }

    public function approveMayor(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        // For re-approval: original timestamp exists but re-approval doesn't yet.
        $isReapproval = $contract->approved_by_mayor_at && ! $contract->reapproved_by_mayor_at;
        $isFirstApproval = ! $contract->approved_by_mayor_at;

        if (! $isFirstApproval && ! $isReapproval) {
            return response()->json([
                'success' => false,
                'error' => 'Mayor signature has already been recorded for this contract.',
            ], 422);
        }

        // Must have treasurer approval (original or re-approval) before mayor.
        $treasurerDone = $isFirstApproval
            ? $contract->approved_by_treasurer_at
            : $contract->reapproved_by_treasurer_at;
        if (! $treasurerDone) {
            return response()->json([
                'success' => false,
                'error' => 'Treasurer must verify the contract before the Mayor.',
            ], 422);
        }

        // Mayor approval is only valid during the approval stage.
        if ($contract->status !== Contract::STATUS_PENDING_APPROVAL) {
            return response()->json([
                'success' => false,
                'error' => 'Mayor approval can only be recorded for contracts in pending_approval status.',
            ], 422);
        }

        if ($isReapproval) {
            $contract->update(['reapproved_by_mayor_at' => now()]);
        } else {
            $contract->update(['approved_by_mayor_at' => now()]);
        }

        if ($contract->canTransitionTo(Contract::STATUS_APPROVED)) {
            $contract->markApproved();
        }

        if ($contract->client) {
            $contract->client->notify(new ContractApproved($contract, 'mayor'));
        }

        ActivityLog::record('APPROVE_CONTRACT', 'Contracts', "Verified Mayor signature for contract {$contract->contract_number}" . ($isReapproval ? ' (re-approval)' : ''), $request);

        return response()->json(['success' => true, 'data' => $contract->load(['client', 'plot', 'preparedBy'])]);
    }

    /**
     * Generate the printable contract from the recorded payment
     * (OR number / OR date / amount) and submit it for approval.
     */
    public function generate(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        if ($contract->status !== Contract::STATUS_PAID) {
            return response()->json([
                'success' => false,
                'error' => 'Contract must be paid before the printable contract can be generated.',
            ], 422);
        }

        // Generate is a current-workflow action only. The original historical
        // imported cycle must never enter Generate → Approval.
        if ($contract->isHistoricalImportCycle()) {
            return response()->json([
                'success' => false,
                'error' => 'Imported historical contracts do not require system generation. Renew the contract to start a new workflow cycle.',
            ], 422);
        }

        $payment = $contract->payments()->orderByDesc('payment_date')->first();

        if (! $payment) {
            return response()->json([
                'success' => false,
                'error' => 'No payment record found to generate the contract from.',
            ], 422);
        }

        $contract->fill([
            'amount_paid' => (float) $contract->amount_paid,
            'balance_remaining' => max(0, (float) $contract->total_amount + (float) $contract->additional_fees_total - (float) $contract->amount_paid),
        ])->save();

        $contract->submitForApproval();

        ActivityLog::record('GENERATE_CONTRACT', 'Contracts', "Generated printable contract {$contract->contract_number} from OR {$payment->receipt_number}", $request);

        return response()->json(['success' => true, 'data' => $contract->load(['client', 'plot', 'preparedBy', 'payments', 'installmentSchedules'])]);
    }

    /**
     * Generate a printable PDF of the MTO.F.004 contract form.
     * Available for contracts in pending_approval status or later.
     */
    public function printContract(string $id)
    {
        $contract = Contract::with(['client', 'plot', 'preparedBy'])->find($id);

        if (! $contract) {
            abort(404, 'Contract not found');
        }

        $lotCount = min(5, max(1, (int) ($contract->lot_count ?? 1)));
        $isFamily = $contract->lot_type === 'family';

        // Prepared by: prefer the User relationship, fall back to free-text name on contract
        $preparedByName = $contract->preparedBy?->full_name
            ?? $contract->prepared_by_name
            ?? '';
        $preparedByPosition = $contract->preparedBy?->title ?? $contract->prepared_by_title ?? 'RCC';

        // Parse client address into Barangay / Municipality / Province
        $addressParts = array_map('trim', explode(',', $contract->client?->address ?? ''));
        $barangay = $addressParts[0] ?? '';
        $municipality = $addressParts[1] ?? '';
        $province = $addressParts[2] ?? '';

        // Location: prefer contract field, fall back to plot location
        $location = $contract->location ?? $contract->plot?->location ?? '';

        // Per-lot rate for family lots
        $perLotRate = '';
        if ($isFamily && $lotCount > 0 && $contract->total_amount) {
            $perLotRate = 'P ' . number_format((float) $contract->total_amount / $lotCount, 2);
        }

        // Derive old/new deceased from actual deceased_records table.
        // "New" = latest record; "Old" = second-to-latest (the one before the newest).
        $existingDeceasedNames = [];
        $latestExistingDeathDate = null;
        $deceasedNewName = null;
        $deceasedNewDod = null;
        $deceasedOldName = null;
        $deceasedOldDod = null;

        if ($contract->plot_id) {
            // Sibling contracts on the same plot (for historical deceased context)
            $siblingContracts = Contract::where('plot_id', $contract->plot_id)
                ->where('id', '!=', $contract->id)
                ->with('deceasedRecord')
                ->get();

            foreach ($siblingContracts as $sibling) {
                $name = $sibling->deceasedRecord?->full_name ?? $sibling->deceased_name_new;
                if ($name) {
                    $existingDeceasedNames[] = $name;
                }
                $dod = $sibling->deceasedRecord?->date_of_death ?? $sibling->died_on_new;
                if ($dod) {
                    $dodDate = \Carbon\Carbon::parse($dod);
                    if (! $latestExistingDeathDate || $dodDate->gt($latestExistingDeathDate)) {
                        $latestExistingDeathDate = $dodDate;
                    }
                }
            }

            // Include current contract's old deceased data from denormalized fields
            if ($contract->deceased_name_old) {
                $oldNames = array_map('trim', explode(',', $contract->deceased_name_old));
                $existingDeceasedNames = array_merge($existingDeceasedNames, $oldNames);
            }
            if ($contract->died_on_old) {
                $oldDied = \Carbon\Carbon::parse($contract->died_on_old);
                if (! $latestExistingDeathDate || $oldDied->gt($latestExistingDeathDate)) {
                    $latestExistingDeathDate = $oldDied;
                }
            }
        }

        // Derive old/new from deceased_records (chronological by sort_order)
        $records = $contract->deceasedRecords()->orderBy('sort_order')->get();
        $hasNewDeceased = $contract->contract_type === 'renewal' && $records->count() >= 2;

        if ($hasNewDeceased) {
            // Renew + New Deceased: old = second-to-last, new = last
            $deceasedOldRecord = $records->slice(-2, 1)->first();
            $deceasedNewRecord = $records->last();
            $deceasedOldName = $deceasedOldRecord?->full_name;
            $deceasedOldDod = $deceasedOldRecord?->date_of_death;
            $deceasedNewName = $deceasedNewRecord?->full_name;
            $deceasedNewDod = $deceasedNewRecord?->date_of_death;
        } elseif ($records->count() === 1) {
            // Single deceased record (renew-only or first contract)
            // For renewal-only: show as "Old" (existing), "New" blank
            if ($contract->contract_type === 'renewal') {
                $deceasedOldName = $records->first()?->full_name;
                $deceasedOldDod = $records->first()?->date_of_death;
                $deceasedNewName = null;
                $deceasedNewDod = null;
            } else {
                // New contract: show as "New", "Old" blank
                $deceasedNewName = $records->first()?->full_name;
                $deceasedNewDod = $records->first()?->date_of_death;
                $deceasedOldName = null;
                $deceasedOldDod = null;
            }
        }

        $html = View::make('contracts.print.individual', [
            'contract' => $contract,
            'lotCount' => $lotCount,
            'isFamily' => $isFamily,
            'location' => $location,
            'preparedByName' => $preparedByName,
            'preparedByPosition' => $preparedByPosition,
            'barangay' => $barangay,
            'municipality' => $municipality,
            'province' => $province,
            'perLotRate' => $perLotRate,
            'collectedByPosition' => '',
            'existingDeceasedNames' => $existingDeceasedNames,
            'latestExistingDeathDate' => $latestExistingDeathDate,
            'deceasedNewName' => $deceasedNewName,
            'deceasedNewDod' => $deceasedNewDod,
            'deceasedOldName' => $deceasedOldName,
            'deceasedOldDod' => $deceasedOldDod,
        ])->render();

        // Debug: save rendered HTML for inspection
        file_put_contents(storage_path('logs/debug_pdf.html'), $html);

        $pdf = Pdf::loadHTML($html)
            ->setPaper([0, 0, 8.5 * 72, 13 * 72], 'portrait')
            ->setOptions([
                'isRemoteEnabled' => false,
                'isHtml5ParserEnabled' => true,
                'isFontSubsettingEnabled' => true,
                'defaultFont' => 'Cambria',
                'isPhpEnabled' => false,
                'isJavascriptEnabled' => false,
            ]);

        return $pdf->download("MTO.F.004-{$contract->contract_number}.pdf");
    }

    /**
     * Show a print preview of the contract (HTML in browser).
     */
    public function previewContract(Request $request, string $id)
    {
        $contract = Contract::with(['client', 'plot', 'preparedBy'])->findOrFail($id);

        $isFamily = $contract->lot_type === 'family';
        $lotCount = $contract->lot_count ?? 1;
        $location = $contract->plot
            ? ($contract->plot->lot_number
                ? $contract->plot->section . ' ' . $contract->plot->lot_number
                : $contract->plot->section)
            : ($contract->location ?? '');

        $preparedByName = $contract->preparedBy
            ? trim(($contract->preparedBy->first_name ?? '') . ' ' . ($contract->preparedBy->last_name ?? ''))
            : $contract->prepared_by_name ?? '';

        $preparedByPosition = $contract->preparedBy->title ?? $contract->prepared_by_title ?? 'RCC';

        $barangay = '';
        $municipality = '';
        $province = '';
        if ($contract->client && $contract->client->address) {
            $parts = array_map('trim', explode(',', $contract->client->address));
            $barangay = $parts[0] ?? '';
            $municipality = $parts[1] ?? '';
            $province = $parts[2] ?? '';
        }

        $perLotRate = '';
        if ($isFamily && $lotCount > 0 && $contract->total_amount) {
            $perLotRate = 'P ' . number_format((float) $contract->total_amount / $lotCount, 2);
        }

        // Derive old/new deceased from actual deceased_records table.
        $existingDeceasedNames = [];
        $latestExistingDeathDate = null;
        $deceasedNewName = null;
        $deceasedNewDod = null;
        $deceasedOldName = null;
        $deceasedOldDod = null;

        if ($contract->plot_id) {
            $siblingContracts = Contract::where('plot_id', $contract->plot_id)
                ->where('id', '!=', $contract->id)
                ->with('deceasedRecord')
                ->get();

            foreach ($siblingContracts as $sibling) {
                $name = $sibling->deceasedRecord?->full_name ?? $sibling->deceased_name_new;
                if ($name) {
                    $existingDeceasedNames[] = $name;
                }
                $dod = $sibling->deceasedRecord?->date_of_death ?? $sibling->died_on_new;
                if ($dod) {
                    $dodDate = \Carbon\Carbon::parse($dod);
                    if (! $latestExistingDeathDate || $dodDate->gt($latestExistingDeathDate)) {
                        $latestExistingDeathDate = $dodDate;
                    }
                }
            }

            if ($contract->deceased_name_old) {
                $oldNames = array_map('trim', explode(',', $contract->deceased_name_old));
                $existingDeceasedNames = array_merge($existingDeceasedNames, $oldNames);
            }
            if ($contract->died_on_old) {
                $oldDied = \Carbon\Carbon::parse($contract->died_on_old);
                if (! $latestExistingDeathDate || $oldDied->gt($latestExistingDeathDate)) {
                    $latestExistingDeathDate = $oldDied;
                }
            }
        }

        // Derive old/new from deceased_records (chronological by sort_order)
        $records = $contract->deceasedRecords()->orderBy('sort_order')->get();
        $hasNewDeceased = $contract->contract_type === 'renewal' && $records->count() >= 2;

        if ($hasNewDeceased) {
            $deceasedOldRecord = $records->slice(-2, 1)->first();
            $deceasedNewRecord = $records->last();
            $deceasedOldName = $deceasedOldRecord?->full_name;
            $deceasedOldDod = $deceasedOldRecord?->date_of_death;
            $deceasedNewName = $deceasedNewRecord?->full_name;
            $deceasedNewDod = $deceasedNewRecord?->date_of_death;
        } elseif ($records->count() === 1) {
            if ($contract->contract_type === 'renewal') {
                $deceasedOldName = $records->first()?->full_name;
                $deceasedOldDod = $records->first()?->date_of_death;
            } else {
                $deceasedNewName = $records->first()?->full_name;
                $deceasedNewDod = $records->first()?->date_of_death;
            }
        }

        $html = View::make('contracts.print.individual', [
            'contract' => $contract,
            'lotCount' => $lotCount,
            'isFamily' => $isFamily,
            'location' => $location,
            'preparedByName' => $preparedByName,
            'preparedByPosition' => $preparedByPosition,
            'barangay' => $barangay,
            'municipality' => $municipality,
            'province' => $province,
            'perLotRate' => $perLotRate,
            'collectedByPosition' => '',
            'existingDeceasedNames' => $existingDeceasedNames,
            'latestExistingDeathDate' => $latestExistingDeathDate,
            'deceasedNewName' => $deceasedNewName,
            'deceasedNewDod' => $deceasedNewDod,
            'deceasedOldName' => $deceasedOldName,
            'deceasedOldDod' => $deceasedOldDod,
        ])->render();

        $toolbar = <<<'TOOLBAR'
<div id="print-toolbar" style="position:fixed;top:0;left:0;right:0;z-index:9999;background:#1f2d5c;color:#fff;padding:10px 24px;display:flex;align-items:center;justify-content:space-between;font-family:system-ui;font-size:14px;box-shadow:0 2px 8px rgba(0,0,0,.25);">
  <span style="font-weight:600;">Print Preview — MTO.F.004</span>
  <div style="display:flex;gap:12px;align-items:center;">
    <button id="toggle-edit-panel" style="background:#6366f1;color:#fff;border:none;padding:8px 16px;border-radius:8px;font-weight:700;cursor:pointer;font-size:13px;">Edit Names</button>
    <button onclick="window.print()" style="background:#22c55e;color:#fff;border:none;padding:8px 20px;border-radius:8px;font-weight:700;cursor:pointer;font-size:13px;">Print</button>
    <button onclick="window.close()" style="background:#ef4444;color:#fff;border:none;padding:8px 20px;border-radius:8px;font-weight:700;cursor:pointer;font-size:13px;">Close</button>
  </div>
</div>
<div id="edit-panel" style="display:none;position:fixed;top:50px;right:20px;z-index:10000;background:#fff;color:#1a1a1a;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.3);width:320px;font-family:system-ui;font-size:13px;padding:0;overflow:hidden;">
  <div style="background:#1f2d5c;color:#fff;padding:10px 16px;display:flex;justify-content:space-between;align-items:center;border-radius:12px 12px 0 0;">
    <span style="font-weight:700;font-size:14px;">Edit Names</span>
    <button id="close-edit-panel" style="background:none;border:none;color:#fff;cursor:pointer;font-size:18px;line-height:1;">&times;</button>
  </div>
  <div style="padding:16px;">
    <div style="margin-bottom:14px;">
      <label style="display:block;font-weight:600;margin-bottom:6px;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">Prepared By</label>
      <input id="edit-prepared-by-name" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;margin-bottom:6px;" placeholder="Name">
      <input id="edit-prepared-by-title" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;" placeholder="Title">
    </div>
    <div style="margin-bottom:14px;">
      <label style="display:block;font-weight:600;margin-bottom:6px;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">Collected By</label>
      <input id="edit-collected-by-name" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;" placeholder="Name">
    </div>
    <div style="margin-bottom:14px;">
      <label style="display:block;font-weight:600;margin-bottom:6px;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">Recommending Approval</label>
      <input id="edit-treasurer-name" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;margin-bottom:6px;" placeholder="Name">
      <input id="edit-treasurer-title" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;" placeholder="Title">
    </div>
    <div style="margin-bottom:14px;">
      <label style="display:block;font-weight:600;margin-bottom:6px;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">Approved By</label>
      <input id="edit-mayor-name" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;margin-bottom:6px;" placeholder="Name">
      <input id="edit-mayor-title" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;" placeholder="Title">
    </div>
    <div style="display:flex;gap:8px;margin-top:16px;">
      <button id="apply-names" style="flex:1;background:#22c55e;color:#fff;border:none;padding:8px;border-radius:6px;font-weight:700;cursor:pointer;font-size:13px;">Apply</button>
      <button id="reset-names" style="flex:1;background:#e5e7eb;color:#374151;border:none;padding:8px;border-radius:6px;font-weight:600;cursor:pointer;font-size:13px;">Reset</button>
    </div>
  </div>
</div>
<style>
  @page { size: 8.5in 13in; margin: 0; }
  @media screen {
    body { background: #e5e7eb; margin: 0; padding: 0; }
    #page-content {
      width: 8.5in; min-height: 13in; margin: 48px auto 24px; background: #fff;
      box-shadow: 0 4px 24px rgba(0,0,0,.15); overflow: hidden;
      padding: 0.5in 0.5in 1in 0.5in; box-sizing: border-box;
    }
  }
  @media print {
    #print-toolbar { display: none !important; }
    #edit-panel { display: none !important; }
    body { background: #fff; margin: 0; padding: 0; }
    #page-content { margin: 0; box-shadow: none; width: 100%; padding: 0.5in 0.5in 1in 0.5in; }
  }
  #edit-panel input:focus { outline: none; border-color: #6366f1; box-shadow: 0 0 0 2px rgba(99,102,241,.25); }
  #toggle-edit-panel:hover { background: #4f46e5; }
  #apply-names:hover { background: #16a34a; }
  #reset-names:hover { background: #d1d5db; }
</style>
<script>
document.addEventListener('DOMContentLoaded', function(){
  var panel = document.getElementById('edit-panel');
  var toggleBtn = document.getElementById('toggle-edit-panel');
  var closeBtn = document.getElementById('close-edit-panel');
  var applyBtn = document.getElementById('apply-names');
  var resetBtn = document.getElementById('reset-names');

  var defaultTreasurerName = document.getElementById('treasurer-name').textContent.trim();
  var defaultTreasurerTitle = document.getElementById('treasurer-title').textContent.trim();
  var defaultMayorName = document.getElementById('mayor-name').textContent.trim();
  var defaultMayorTitle = document.getElementById('mayor-title').textContent.trim();
  var defaultPreparedByName = document.getElementById('prepared-by-name').textContent.trim();
  var defaultPreparedByTitle = document.getElementById('prepared-by-title').textContent.trim();
  var defaultCollectedByName = document.getElementById('collected-by-name').textContent.trim();

  var editName = document.getElementById('edit-treasurer-name');
  var editTitle = document.getElementById('edit-treasurer-title');
  var editMayorName = document.getElementById('edit-mayor-name');
  var editMayorTitle = document.getElementById('edit-mayor-title');
  var editPreparedByName = document.getElementById('edit-prepared-by-name');
  var editPreparedByTitle = document.getElementById('edit-prepared-by-title');
  var editCollectedByName = document.getElementById('edit-collected-by-name');

  toggleBtn.addEventListener('click', function(){
    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
  });
  closeBtn.addEventListener('click', function(){
    panel.style.display = 'none';
  });
  applyBtn.addEventListener('click', function(){
    if(editName.value.trim()) document.getElementById('treasurer-name').textContent = editName.value.trim().toUpperCase();
    if(editTitle.value.trim()) document.getElementById('treasurer-title').textContent = editTitle.value.trim();
    if(editMayorName.value.trim()) document.getElementById('mayor-name').textContent = editMayorName.value.trim().toUpperCase();
    if(editMayorTitle.value.trim()) document.getElementById('mayor-title').textContent = editMayorTitle.value.trim();
    if(editPreparedByName.value.trim()) document.getElementById('prepared-by-name').textContent = editPreparedByName.value.trim().toUpperCase();
    if(editPreparedByTitle.value.trim()) document.getElementById('prepared-by-title').textContent = editPreparedByTitle.value.trim();
    if(editCollectedByName.value.trim()) document.getElementById('collected-by-name').textContent = editCollectedByName.value.trim().toUpperCase();
  });
  resetBtn.addEventListener('click', function(){
    document.getElementById('treasurer-name').textContent = defaultTreasurerName;
    document.getElementById('treasurer-title').textContent = defaultTreasurerTitle;
    document.getElementById('mayor-name').textContent = defaultMayorName;
    document.getElementById('mayor-title').textContent = defaultMayorTitle;
    document.getElementById('prepared-by-name').textContent = defaultPreparedByName;
    document.getElementById('prepared-by-title').textContent = defaultPreparedByTitle;
    document.getElementById('collected-by-name').textContent = defaultCollectedByName;
    editName.value = ''; editTitle.value = ''; editMayorName.value = ''; editMayorTitle.value = '';
    editPreparedByName.value = ''; editPreparedByTitle.value = ''; editCollectedByName.value = '';
  });
});
</script>
TOOLBAR;

        $html = str_replace('<body>', '<body>' . $toolbar . '<div id="page-content">', $html);
        $html = str_replace('</body>', '</div></body>', $html);

        return response($html)->header('Content-Type', 'text/html');
    }

    /**
     * Release an approved contract to the client (RCC only).
     */
    public function release(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $user = $request->user();

        if (! $user || (! $user->isRcc() && ! $user->isSuperAdmin())) {
            return response()->json([
                'success' => false,
                'error' => 'Only the Records & Cemetery Clerk (RCC) may release contracts.',
            ], 403);
        }

        if ($contract->status !== Contract::STATUS_APPROVED) {
            return response()->json([
                'success' => false,
                'error' => 'Only approved contracts can be released.',
            ], 422);
        }

        $contract->markReleased();

        if ($contract->client) {
            $contract->client->notify(new ContractReleased($contract));
        }

        ActivityLog::record('RELEASE_CONTRACT', 'Contracts', "Released contract {$contract->contract_number} to the client", $request);

        return response()->json(['success' => true, 'data' => $contract->load(['client', 'plot', 'preparedBy'])]);
    }

    /**
     * Finalize an approved contract — create Burial record in Deceased Records
     * and payment entry in Lot Ledger, then mark the contract as released.
     */
    public function finalize(Request $request, string $id): JsonResponse
    {
        $contract = Contract::with(['client', 'plot'])->find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        if ($contract->status !== Contract::STATUS_APPROVED) {
            return response()->json([
                'success' => false,
                'error' => 'Only approved contracts can be finalized.',
            ], 422);
        }

        // Original historical imported cycles skip the dual-approval requirement
        // (legacy approvals are assumed complete). Current workflow cycles —
        // including post-renewal imports — require both signatures.
        if ($contract->isHistoricalImportCycle()) {
            // historically complete — no system approval metadata required
        } else {
            if (! $contract->approved_by_treasurer_at || ! $contract->approved_by_mayor_at) {
                // Also allow finalization if re-approval timestamps exist
                if (! ($contract->reapproved_by_treasurer_at && $contract->reapproved_by_mayor_at)) {
                    return response()->json([
                        'success' => false,
                        'error' => 'Both Treasurer and Mayor must approve before finalizing.',
                    ], 422);
                }
            }
        }

        $user = $request->user();

        // Create Burial record in Deceased Records
        $dr = $contract->deceasedRecord;
        $burial = \App\Models\Burial::create([
            'id' => 'bur-'.Str::uuid(),
            'contract_id' => $contract->id,
            'plot_id' => $contract->plot_id,
            'deceased_name' => $dr?->full_name ?? $contract->deceased_name_old ?? $contract->client?->full_name ?? 'Unknown',
            'deceased_name_new' => $dr?->full_name ?? $contract->deceased_name_new,
            'date_of_death' => $contract->died_on_old,
            'date_of_death_new' => $dr?->date_of_death ?? $contract->died_on_new,
            'burial_date' => now(),
            'burial_status' => 'completed',
            'scheduled_by' => $user?->id,
            'approved_at' => now(),
            'notes' => "Finalized from contract {$contract->contract_number}",
            'tomb_lot_no' => $contract->plot?->plot_number,
            'section' => $contract->plot?->section,
            'date_paid' => $contract->date_paid,
            'receipt_number' => $contract->or_number,
            'amount_paid' => $contract->amount_paid,
            'term_begin' => $contract->commencement_date ? $contract->commencement_date->format('Y') : null,
            'term_end' => $contract->expiration_date ? $contract->expiration_date->format('Y') : null,
            'death_certificate_number' => $contract->death_certificate_number,
            'af_number' => null,
            'af_date' => null,
        ]);

        // Mark contract as released
        $contract->markReleased();

        ActivityLog::record('FINALIZE_CONTRACT', 'Contracts', "Finalized contract {$contract->contract_number} — created burial record {$burial->id}", $request);

        return response()->json([
            'success' => true,
            'message' => 'Contract finalized. Burial record and lot ledger entry created.',
            'data' => [
                'burial_id' => $burial->id,
                'contract' => $contract->load(['client', 'plot', 'preparedBy']),
            ],
        ]);
    }

    /**
     * Renew an approved/released contract.
     *
     * Records a new payment, optionally adds a new deceased record,
     * updates client info, and resets the contract into the
     * generate → approval → release workflow.
     */
    public function renew(Request $request, string $id): JsonResponse
    {
        $contract = Contract::with(['client', 'plot', 'deceasedRecord', 'deceasedRecords', 'payments'])->find($id);

        if (! $contract) {
            abort(404, 'Contract not found');
        }

        if (! in_array($contract->status, [Contract::STATUS_APPROVED, Contract::STATUS_RELEASED], true)
            && ! ($contract->isHistoricalImportCycle() && $contract->plot_id !== null)) {
            return response()->json([
                'success' => false,
                'error' => 'Only approved or released contracts can be renewed.',
            ], 422);
        }

        if (! $contract->isRenewalUnlocked()) {
            return response()->json([
                'success' => false,
                'error' => 'Renewal is only allowed after 10 years from the contract date. Available on '
                    .$contract->renewalAvailableAt()?->toDateString().'.',
            ], 422);
        }

        $validated = $request->validate([
            'add_deceased' => 'required|boolean',
            // New deceased fields (required when add_deceased = true)
            'deceased_first_name' => 'required_if:add_deceased,true|nullable|string|max:255',
            'deceased_last_name' => 'required_if:add_deceased,true|nullable|string|max:255',
            'deceased_middle_initial' => 'nullable|string|max:100',
            'deceased_gender' => 'nullable|string|max:20',
            'deceased_date_of_birth' => 'nullable|date',
            'deceased_date_of_death' => 'required_if:add_deceased,true|nullable|date',
            // Payment info (required for renewal)
            'payment_amount' => 'required|numeric|min:0.01',
            'payment_date' => 'required|date',
            'receipt_number' => 'required|string|max:100',
            'payment_method' => 'nullable|string|in:cash,check,bank_transfer,gcash,installment,other',
            'collected_by' => 'nullable|string|max:255',
            'notes' => 'nullable|string|max:500',
            // Informants (optional — structured informant info for this renewal)
            'informants' => 'nullable|array',
            'informants.*.first_name' => 'required_with:informants|string|max:255',
            'informants.*.last_name' => 'required_with:informants|string|max:255',
            'informants.*.middle_initial' => 'nullable|string|max:100',
            'informants.*.gender' => 'nullable|string|max:20',
            'informants.*.contact_number' => 'nullable|string|max:50',
            'informants.*.email' => 'nullable|email|max:255',
            'informants.*.address_no' => 'nullable|string|max:50',
            'informants.*.street' => 'nullable|string|max:255',
            'informants.*.municipality' => 'nullable|string|max:255',
            'informants.*.barangay' => 'nullable|string|max:255',
            // Extra contact/email entries per informant (Inquirer-Form pattern:
            // primary lives in contact_number/email, up to 2 extras each)
            'informants.*.additional_contact_numbers' => 'nullable|array|max:2',
            'informants.*.additional_contact_numbers.*' => 'string|max:50',
            'informants.*.additional_emails' => 'nullable|array|max:2',
            'informants.*.additional_emails.*' => 'nullable|email|max:255',
            // Existing-client contact/email edits — persisted on the renewal
            // payment JSON only; the original Client row is never overwritten.
            'client_contact_numbers' => 'nullable|array|max:3',
            'client_contact_numbers.*' => 'string|max:50',
            'client_emails' => 'nullable|array|max:3',
            'client_emails.*' => 'nullable|email|max:255',
            // Existing client edits (structured form composed to free-text Client columns)
            'full_name' => 'nullable|string|max:255',
            'address' => 'nullable|string|max:500',
            'contact_number' => 'nullable|string|max:50',
            'email' => 'nullable|email|max:255',
            // Structured client row (used to update linked inquiry when present)
            'client' => 'nullable|array',
            'client.last_name' => 'nullable|string|max:255',
            'client.first_name' => 'nullable|string|max:255',
            'client.middle_initial' => 'nullable|string|max:100',
            'client.gender' => 'nullable|string|max:20',
            'client.contact_number' => 'nullable|string|max:50',
            'client.email' => 'nullable|email|max:255',
            'client.address_no' => 'nullable|string|max:50',
            'client.street' => 'nullable|string|max:255',
            'client.municipality' => 'nullable|string|max:255',
            'client.barangay' => 'nullable|string|max:255',
        ]);

        // Server-side capacity check: if adding a new deceased, the plot must have room.
        if (! empty($validated['add_deceased']) && $contract->plot_id) {
            $plot = $contract->plot;
            if ($plot && $plot->remaining_capacity <= 0) {
                return response()->json([
                    'success' => false,
                    'error' => 'Plot has reached its maximum capacity ('.$plot->occupant_count.'/'.$plot->capacity.' occupied). Cannot add another deceased person.',
                    'code' => 'PLOT_FULL',
                ], 422);
            }
        }

        $contract = DB::transaction(function () use ($contract, $validated, $request) {
            // ── 0. Persist client edits from the renew form (composed free-text
            //    + structured row mapped onto the linked inquiry when present) ──
            $clientAttributes = array_intersect_key($validated, array_flip([
                'full_name', 'address', 'contact_number', 'email',
            ]));
            if ($contract->client && $clientAttributes !== []) {
                $contract->client->update($clientAttributes);
            }
            if ($contract->inquiry_id && ! empty($validated['client'])) {
                $c = $validated['client'];
                $inquiry = Inquiry::find($contract->inquiry_id);
                if ($inquiry) {
                    $inquiry->update(array_filter([
                        'inquirer_last_name' => $c['last_name'] ?? null,
                        'inquirer_first_name' => $c['first_name'] ?? null,
                        'inquirer_middle_initial' => $c['middle_initial'] ?? null,
                        'inquirer_gender' => $c['gender'] ?? null,
                        'contact_number' => $c['contact_number'] ?? null,
                        'email' => $c['email'] ?? null,
                        'informant_address_no' => $c['address_no'] ?? null,
                        'informant_address_street' => $c['street'] ?? null,
                        'informant_address_town' => $c['municipality'] ?? null,
                        'informant_address_brgy' => $c['barangay'] ?? null,
                    ], static fn ($v) => $v !== null));
                }
            }

            // ── 1. Handle deceased records ──
            if (! empty($validated['add_deceased']) && ! empty($validated['deceased_last_name'])) {
                $firstName = $validated['deceased_first_name'] ?? '';
                $lastName = $validated['deceased_last_name'] ?? '';
                $rawMiddle = $validated['deceased_middle_initial'] ?? '';
                $mi = \App\Support\NameFormat::middle($rawMiddle);
                $fullName = $mi !== '' ? "{$firstName} {$mi} {$lastName}" : "{$firstName} {$lastName}";

                // Compute sort_order: max existing + 1
                $maxSort = $contract->deceasedRecords()->max('sort_order') ?? -1;

                DeceasedRecord::create([
                    'id' => 'dr-'.Str::uuid(),
                    'full_name' => $fullName,
                    'first_name' => $firstName,
                    'last_name' => $lastName,
                    'middle_initial' => $rawMiddle ?: null,
                    'gender' => $validated['deceased_gender'] ?? null,
                    'date_of_birth' => $validated['deceased_date_of_birth'] ?? null,
                    'date_of_death' => $validated['deceased_date_of_death'] ?? null,
                    'contract_id' => $contract->id,
                    'sort_order' => $maxSort + 1,
                ]);

                // Refresh to pick up the new record
                $contract->load('deceasedRecords', 'deceasedRecord');
            }

            // ── 3. Record renewal payment ──
            $clientContacts = (isset($validated['client_contact_numbers']) || isset($validated['client_emails']))
                ? array_filter([
                    'contact_numbers' => $validated['client_contact_numbers'] ?? [],
                    'emails' => $validated['client_emails'] ?? [],
                ], static fn (array $v): bool => $v !== [])
                : [];

            $payment = Payment::create([
                'id' => 'pay-'.Str::uuid(),
                'contract_id' => $contract->id,
                'amount' => $validated['payment_amount'],
                'payment_date' => $validated['payment_date'],
                'payment_method' => $validated['payment_method'] ?? 'cash',
                'receipt_number' => $validated['receipt_number'],
                'collected_by' => $validated['collected_by'] ?? $request->user()?->id,
                'informants' => $validated['informants'] ?? null,
                'client_contacts' => $clientContacts !== [] ? $clientContacts : null,
                'notes' => ($validated['notes'] ?? null)
                    ? 'Renewal: '.$validated['notes']
                    : 'Renewal payment',
            ]);

            // Compute payment totals directly (skip autoAdvanceStatus —
            // we control the status transition explicitly below).
            $totalPaid = (float) $contract->payments()->sum('amount');
            $totalAmount = (float) $contract->total_amount + (float) ($contract->additional_fees_total ?? 0);

            // ── 4. Preserve original term dates on first renewal ──
            if (! $contract->original_commencement_date) {
                $contract->original_commencement_date = $contract->commencement_date;
                $contract->original_expiration_date = $contract->expiration_date;
            }

            // ── 5. New term: commence on payment_date; expire 10 years after
            //    max(payment_date, current expiration) so an early renew of
            //    2026→2036 in 2026 becomes 2026→2046 (not the same end year). ──
            $paymentDate = \Carbon\Carbon::parse($validated['payment_date']);
            $currentEnd = $contract->expiration_date
                ? \Carbon\Carbon::parse($contract->expiration_date->toDateString())
                : $paymentDate;
            $newCommencement = $paymentDate->toDateString();
            $newExpiration = $paymentDate->greaterThan($currentEnd)
                ? $paymentDate->copy()->addYears(10)->toDateString()
                : $currentEnd->copy()->addYears(10)->toDateString();

            // ── 6. Update contract for renewal cycle ──
            // workflow_reset_at marks entry into a current-system workflow
            // cycle. import_batch_id is intentionally left intact (provenance).
            $contract->update([
                'contract_type' => 'renewal',
                'commencement_date' => $newCommencement,
                'expiration_date' => $newExpiration,
                'contract_date' => $newCommencement,
                'renewal_count' => $contract->renewal_count + 1,
                'workflow_reset_at' => now(),
                'or_number' => $validated['receipt_number'],
                'date_paid' => $validated['payment_date'],
                'collected_by' => $validated['collected_by'] ?? $request->user()?->id,
                'amount_paid' => $totalPaid,
                'balance_remaining' => max(0, $totalAmount - $totalPaid),
                'status' => Contract::STATUS_PAID,
                'term_status' => 'active',
                // Clear approval/release timestamps for the new renewal cycle
                'approved_by_treasurer_at' => null,
                'approved_by_mayor_at' => null,
                'reapproved_by_treasurer_at' => null,
                'reapproved_by_mayor_at' => null,
            ]);

            $contract->refresh();

            return $contract;
        });

        ActivityLog::record('RENEW_CONTRACT', 'Contracts', "Renewed contract {$contract->contract_number} — new term {$contract->commencement_date} to {$contract->expiration_date}", $request);

        return response()->json([
            'success' => true,
            'message' => 'Contract renewed. Next: Generate Contract → Approval → Release.',
            'data' => $contract->load(['client', 'plot', 'preparedBy', 'deceasedRecord', 'deceasedRecords', 'payments']),
        ]);
    }

    /**
     * Add an additional fee (penalty, surcharge, adjustment) to a contract.
     */
    public function storeFee(Request $request, string $contractId): JsonResponse
    {
        $contract = Contract::find($contractId);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $data = $request->validate([
            'fee_type' => ['required', 'string', 'in:penalty,surcharge,adjustment,other'],
            'amount' => ['required', 'numeric', 'min:0.01'],
            'description' => ['nullable', 'string', 'max:500'],
        ]);

        $fee = $contract->addFee(
            $data['fee_type'],
            $data['amount'],
            $data['description'] ?? null,
            $request->user()?->id,
        );

        ActivityLog::record('ADD_CONTRACT_FEE', 'Contracts', "Added {$data['fee_type']} fee of ₱{$data['amount']} to contract {$contract->contract_number}", $request);

        return response()->json([
            'success' => true,
            'data' => $fee->load('addedByUser'),
            'contract' => $contract->fresh()->load(['client', 'plot', 'additionalFees']),
        ], 201);
    }

    /**
     * List additional fees for a contract.
     */
    public function indexFees(string $contractId): JsonResponse
    {
        $contract = Contract::find($contractId);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $fees = $contract->additionalFees()->with('addedByUser')->orderByDesc('created_at')->get();

        return response()->json(['success' => true, 'data' => $fees]);
    }

    /**
     * Delete an additional fee from a contract.
     */
    public function destroyFee(Request $request, string $contractId, string $feeId): JsonResponse
    {
        $contract = Contract::find($contractId);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $fee = ContractAdditionalFee::where('contract_id', $contractId)->find($feeId);

        if (! $fee) {
            return response()->json(['success' => false, 'error' => 'Fee not found'], 404);
        }

        $fee->delete();

        $contract->additional_fees_total = $contract->additionalFees()->sum('amount');
        $contract->save();
        $contract->refreshPaymentTotals();

        ActivityLog::record('DELETE_CONTRACT_FEE', 'Contracts', "Deleted fee {$feeId} (₱{$fee->amount}) from contract {$contract->contract_number}", $request);

        return response()->json(['success' => true, 'contract' => $contract->fresh()->load(['client', 'plot', 'additionalFees'])]);
    }

    private static function combineDeceasedName(array $data): string
    {
        $last = $data['deceased_last_name'] ?? '';
        $first = $data['deceased_first_name'] ?? '';
        $mi = \App\Support\NameFormat::middle($data['deceased_middle_initial'] ?? null);

        if ($last && $first) {
            return $mi !== '' ? "{$first} {$mi} {$last}" : "{$first} {$last}";
        }

        return $data['deceased_name_new'] ?? '';
    }
}
