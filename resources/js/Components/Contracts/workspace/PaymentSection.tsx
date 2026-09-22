import { CreditCard, DollarSign, Trash2, Calendar } from 'lucide-react';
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

const dateFmt = (d?: string) => d ? new Date(d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

export default function PaymentSection({ contract, stageState, workspace, payments, additionalFees, onRecordPayment, onDeleteFee }: PaymentSectionProps) {
  const feesTotal = additionalFees.reduce((sum, f) => sum + f.amount, 0);
  const totalDue = contract.total_amount + feesTotal;
  const amountPaid = contract.amount_paid ?? 0;
  const balance = workspace?.balance ?? totalDue - amountPaid;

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
          <SummaryCard label="Total Due" value={fmt(totalDue)} valueClass="text-slate-900">
            {feesTotal > 0 && <p className="text-[9px] text-amber-600 mt-0.5">{fmt(contract.total_amount)} base + {fmt(feesTotal)} fees</p>}
          </SummaryCard>
          <SummaryCard label="Amount Paid" value={fmt(amountPaid)} valueClass="text-emerald-600" />
          <SummaryCard label="Balance" value={fmt(balance)} valueClass={balance > 0 ? 'text-amber-600' : 'text-emerald-600'} />
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <p className="text-[9px] uppercase tracking-wider font-bold text-slate-400">Status</p>
            <span className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${statusColor[stageState]}`}>{statusLabel[stageState]}</span>
          </div>
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <p className="text-[9px] uppercase tracking-wider font-bold text-slate-400">Term</p>
            <div className="flex items-center gap-1 text-[11px] text-slate-700 mt-0.5">
              <Calendar className="w-3 h-3 text-slate-400" />
              <span>{dateFmt(contract.original_commencement_date || contract.commencement_date)} → {dateFmt(contract.expiration_date)}</span>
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
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id} className="border-b border-slate-100 last:border-0">
                      <td className="px-3 py-2 text-[11px] text-slate-700">{p.receipt_number ?? '—'}</td>
                      <td className="px-3 py-2 text-[11px] text-slate-600">{dateFmt(p.payment_date)}</td>
                      <td className="px-3 py-2 text-[11px] font-bold text-emerald-600 text-right">{fmt(p.amount)}</td>
                      <td className="px-3 py-2 text-[11px] text-slate-600 capitalize">{p.payment_method}</td>
                    </tr>
                  ))}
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

        <button onClick={onRecordPayment} className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 transition-colors">
          <DollarSign className="w-4 h-4" /> Record Payment
        </button>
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
