<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Contract;
use App\Models\Payment;
use App\Notifications\PaymentReceived;
use App\Support\Money;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class PaymentController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $payments = Payment::query()
            ->with('contract')
            ->when($request->filled('contract_id'), fn ($q) => $q->where('contract_id', (string) $request->input('contract_id')))
            ->orderByDesc('created_at')
            ->get();

        return response()->json(['success' => true, 'data' => $payments]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'contract_id' => ['required', 'string', 'exists:contracts,id'],
            'amount' => ['required', 'numeric', 'min:0'],
            'payment_date' => ['nullable', 'date'],
            'payment_method' => ['nullable', 'string', 'in:cash,check,bank_transfer,gcash,installment,other'],
            'receipt_number' => ['nullable', 'string'],
            'notes' => ['nullable', 'string'],
        ]);

        $contract = Contract::find($data['contract_id']);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        // No auto-advance here: a draft must be rejected (422 below) until
        // the workspace advances it to rental_computed.
        $payableStatuses = [
            Contract::STATUS_RENTAL_COMPUTED,
            Contract::STATUS_PAID,
            Contract::STATUS_PENDING_APPROVAL,
        ];

        if (! in_array($contract->status, $payableStatuses, true)) {
            return response()->json([
                'success' => false,
                'error' => 'Payment can only be recorded once the rental has been computed and before final approval.',
            ], 422);
        }

        $payment = Payment::create([
            'id' => 'pay-'.Str::uuid(),
            'contract_id' => $data['contract_id'],
            'amount' => $data['amount'],
            'payment_date' => $data['payment_date'] ?? now()->toDateString(),
            'payment_method' => $data['payment_method'] ?? 'cash',
            'receipt_number' => $data['receipt_number'] ?? 'OR-2026-'.random_int(10000, 99999),
            'collected_by' => $request->user()?->id,
            'notes' => $data['notes'] ?? null,
        ]);

        $contract->refreshPaymentTotals();

        // Balance-aware settlement: mark paid only once the balance is
        // fully cleared (fees included). Partial payments keep the rental
        // status.
        if (round((float) $contract->balance_remaining, 2) <= 0 && $contract->canTransitionTo(Contract::STATUS_PAID)) {
            $contract->markPaid();
        }

        $this->allocateToInstallmentSchedules($payment);

        if ($payment->contract?->client) {
            $payment->contract->client->notify(new PaymentReceived($payment));
        }

        ActivityLog::record('LOG_PAYMENT', 'Payments', 'Logged payment of '.Money::format($data['amount'])." (OR: {$payment->receipt_number})", $request);

        return response()->json(['success' => true, 'data' => $payment->fresh(['contract'])]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $payment = Payment::find($id);

        if (! $payment) {
            return response()->json(['success' => false, 'error' => 'Payment not found'], 404);
        }

        if ($this->blockedByApprovalStatus($payment)) {
            return response()->json([
                'success' => false,
                'error' => 'Cannot edit a payment once the contract has been approved or released.',
            ], 422);
        }

        $data = $request->validate([
            'amount' => ['sometimes', 'numeric', 'min:0'],
            'payment_method' => ['sometimes', 'nullable', 'string', 'in:cash,check,bank_transfer,gcash,installment,other'],
            'receipt_number' => ['sometimes', 'nullable', 'string'],
            'notes' => ['sometimes', 'nullable', 'string'],
        ]);

        $payment->fill($data);
        $payment->save();

        $payment->contract?->refreshPaymentTotals();

        ActivityLog::record('UPDATE_PAYMENT', 'Payments', "Updated payment {$id}", $request);

        return response()->json(['success' => true, 'data' => $payment->load('contract')]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $payment = Payment::find($id);

        if (! $payment) {
            return response()->json(['success' => false, 'error' => 'Payment not found'], 404);
        }

        if ($this->blockedByApprovalStatus($payment)) {
            return response()->json([
                'success' => false,
                'error' => 'Cannot delete a payment once the contract has been approved or released.',
            ], 422);
        }

        $reference = $payment->receipt_number ?? $payment->id;

        ActivityLog::record('DELETE_PAYMENT', 'Payments', "Deleted payment record {$reference}", $request);

        $payment->delete();

        $payment->contract?->refreshPaymentTotals();

        return response()->json(['success' => true]);
    }

    /** Editing/deleting a payment once the contract is approved+ would silently change a signed-off balance. */
    private function blockedByApprovalStatus(Payment $payment): bool
    {
        return in_array($payment->contract?->status, [
            Contract::STATUS_PENDING_APPROVAL,
            Contract::STATUS_APPROVED,
            Contract::STATUS_RELEASED,
        ], true);
    }

    /**
     * Apply a payment against the oldest unpaid / partial installment
     * schedules of the contract, oldest due date first.
     */
    private function allocateToInstallmentSchedules(Payment $payment): void
    {
        $contract = $payment->contract;

        if (! $contract) {
            return;
        }

        $remaining = (float) $payment->amount;

        $schedules = $contract->installmentSchedules()
            ->where('status', '!=', 'paid')
            ->orderBy('due_date')
            ->get();

        foreach ($schedules as $schedule) {
            if ($remaining <= 0) {
                break;
            }

            $outstanding = (float) $schedule->amount_due - (float) $schedule->amount_paid;

            if ($outstanding <= 0) {
                continue;
            }

            $apply = min($remaining, $outstanding);
            $schedule->amount_paid = round((float) $schedule->amount_paid + $apply, 2);
            $remaining = round($remaining - $apply, 2);

            if ($schedule->amount_paid >= (float) $schedule->amount_due) {
                $schedule->status = 'paid';
                $schedule->paid_at = now();
            } else {
                $schedule->status = 'partial';
            }

            $schedule->save();
        }
    }
}
