import { CreditCard, Trash2, Calendar } from 'lucide-react';
import type { Contract, Payment, ContractAdditionalFee } from '@/types';
import type { ContractWorkspaceData, StageState } from '@/types/workspace-state';
import WorkspaceSectionCard from './WorkspaceSectionCard';

interface PaymentSectionProps {
  contract: Contract;
  stageState: StageState;
  workspace: ContractWorkspaceData | null;
  payments: Payment[];
  additionalFees: ContractAdditionalFee[];
  onRecordPayment: () => void;
  onDeleteFee: (feeId: string) => void;
}

const fmt = (n: number) => `₱${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const statusLabel: Record<StageState, string> = {
  complete: 'Paid', needs_action: 'Outstanding', not_started: 'Not Started', waiting: 'Pending', historical: 'Historical',
};

const statusColor: Record<StageState, string> = {
  complete: 'bg-emerald-50 text-emerald-700', needs_action: 'bg-amber-50 text-amber-700',
  not_started: 'bg-slate-100 text-slate-500', waiting: 'bg-sky-50 text-sky-700', historical: 'bg-blue-50 text-blue-700',
};

const dateFmt = (d?: string | null) => d ? new Date(d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

export default function PaymentSection({ contract, stageState, workspace, payments, additionalFees, onRecordPayment, onDeleteFee }: PaymentSectionProps) {
  // Prefer authoritative workspace financials; fall back to local computation.
  // When no Payment rows exist (imported/legacy), use the denormalized column.
  const feesTotal = workspace?.additional_fees_total
    ?? additionalFees.reduce((sum, f) => sum + f.amount, 0);
  const amountPaid = workspace?.amount_paid
    ?? (payments.length > 0
      ? payments.reduce((sum, p) => sum + p.amount, 0)
      : (contract.amount_paid ?? 0));
  const totalDueKnown = workspace?.total_due_known
    ?? ((contract.total_amount ?? 0) > 0 || amountPaid <= 0);
  const totalDue = workspace?.total_due ?? ((contract.total_amount ?? 0) + feesTotal);
  const balance = totalDueKnown
    ? (workspace?.balance ?? Math.max(0, totalDue - amountPaid))
    : null;

  // Current-cycle term only — never mix original_commencement with a new expiration.
  const termBegin = workspace?.term_begin ?? contract.commencement_date ?? null;
  const termEnd = workspace?.term_end ?? contract.expiration_date ?? null;

  /** Imported rows without import_batch_id payments are historical; renew() payments are current cycle. */
  const isHistoricalPayment = (p: Payment): boolean => {
    if (p.import_batch_id) return true;
    // Renewal payments (and any post-renew payments) belong to the current cycle.
    if (contract.workflow_reset_at) {
      return false;
    }
    return contract.import_batch_id != null;
  };

  return (
    <WorkspaceSectionCard
      title="Payment"
      stageState={stageState}
      action={(
        <button onClick={onRecordPayment} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 transition-colors">
          <CreditCard className="w-3.5 h-3.5" /> Record Payment
        </button>
      )}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <SummaryCard label="Total Due" value={totalDueKnown ? fmt(totalDue) : '—'} valueClass="text-slate-900">
            {!totalDueKnown && (
              <p className="text-[9px] text-amber-600 mt-0.5">Not recorded (imported amount unavailable)</p>
            )}
            {totalDueKnown && feesTotal > 0 && (
              <p className="text-[9px] text-amber-600 mt-0.5">{fmt(workspace?.total_amount ?? contract.total_amount)} base + {fmt(feesTotal)} fees</p>
            )}
          </SummaryCard>
          <SummaryCard label="Amount Paid" value={fmt(amountPaid)} valueClass="text-emerald-600" />
          <SummaryCard
            label="Balance"
            value={balance === null ? '—' : fmt(balance)}
            valueClass={balance === null ? 'text-slate-500' : balance > 0 ? 'text-amber-600' : 'text-emerald-600'}
          >
            {balance === null && (
              <p className="text-[9px] text-slate-400 mt-0.5">Cannot compute without Total Due</p>
            )}
          </SummaryCard>
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <p className="text-[9px] uppercase tracking-wider font-bold text-slate-400">Status</p>
            <span className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${statusColor[stageState]}`}>{statusLabel[stageState]}</span>
          </div>
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <p className="text-[9px] uppercase tracking-wider font-bold text-slate-400">
              {workspace?.is_historical_cycle ? 'Historical Term' : 'Current Term'}
            </p>
            <div className="flex items-center gap-1 text-[11px] text-slate-700 mt-0.5">
              <Calendar className="w-3 h-3 text-slate-400" />
              <span>{dateFmt(termBegin)} → {dateFmt(termEnd)}</span>
            </div>
          </div>
          {contract.or_number && (
            <SummaryCard label="OR Number" value={contract.or_number} />
          )}
        </div>

        <div>
          <p className="text-[9px] uppercase tracking-wider font-bold text-slate-400 mb-2">Payment History</p>
          {payments.length === 0 ? (
            <p className="text-[11px] text-slate-400 italic py-3 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">No payments recorded yet</p>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider font-bold text-slate-400">OR No.</th>
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider font-bold text-slate-400">Date</th>
                    <th className="text-right px-3 py-2 text-[9px] uppercase tracking-wider font-bold text-slate-400">Amount</th>
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider font-bold text-slate-400">Method</th>
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider font-bold text-slate-400">Cycle</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => {
                    const historical = isHistoricalPayment(p);
                    return (
                      <tr key={p.id} className="border-b border-slate-100 last:border-0">
                        <td className="px-3 py-2 text-[11px] text-slate-700">{p.receipt_number ?? '—'}</td>
                        <td className="px-3 py-2 text-[11px] text-slate-600">{dateFmt(p.payment_date)}</td>
                        <td className="px-3 py-2 text-[11px] font-bold text-emerald-600 text-right">{fmt(p.amount)}</td>
                        <td className="px-3 py-2 text-[11px] text-slate-600 capitalize">{p.payment_method}</td>
                        <td className="px-3 py-2">
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${historical ? 'bg-blue-50 text-blue-700' : 'bg-emerald-50 text-emerald-700'}`}>
                            {historical ? 'Historical' : 'Current'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-[9px] uppercase tracking-wider font-bold text-slate-400">Additional Fees</p>
          </div>
          {additionalFees.length === 0 ? (
            <p className="text-[11px] text-slate-400 italic py-3 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">No additional fees</p>
          ) : (
            <div className="space-y-2">
              {additionalFees.map((fee) => (
                <div key={fee.id} className="flex items-center justify-between bg-amber-50 p-2.5 rounded-xl border border-amber-200">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold text-amber-700 uppercase">{fee.fee_type}</span>
                      <span className="text-[11px] font-bold text-amber-900">{fmt(fee.amount)}</span>
                    </div>
                    {fee.description && <p className="text-[10px] text-amber-600 truncate mt-0.5">{fee.description}</p>}
                  </div>
                  {workspace?.can_edit && (
                    <button onClick={() => onDeleteFee(fee.id)} className="shrink-0 p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              {feesTotal > 0 && <p className="text-[11px] font-bold text-amber-700 text-right pr-1">Total Fees: {fmt(feesTotal)}</p>}
            </div>
          )}
        </div>
      </div>
    </WorkspaceSectionCard>
  );
}

function SummaryCard({ label, value, valueClass, children }: { label: string; value: string; valueClass?: string; children?: React.ReactNode }) {
  return (
    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
      <p className="text-[9px] uppercase tracking-wider font-bold text-slate-400">{label}</p>
      <p className={`text-[11px] font-bold mt-0.5 ${valueClass ?? 'text-slate-900'}`}>{value}</p>
      {children}
    </div>
  );
}
