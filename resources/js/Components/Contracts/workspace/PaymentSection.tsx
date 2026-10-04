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
  complete: 'bg-success/10 text-success', needs_action: 'bg-secondary/10 text-secondary-fg',
  not_started: 'bg-muted text-muted-fg', waiting: 'bg-primary/10 text-primary', historical: 'bg-primary/10 text-primary',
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
        <button onClick={onRecordPayment} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary text-white text-[11px] font-bold hover:bg-primary ">
          <CreditCard className="w-3.5 h-3.5" /> Record Payment
        </button>
      )}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <SummaryCard label="Total Due" value={totalDueKnown ? fmt(totalDue) : '—'} valueClass="text-foreground">
            {!totalDueKnown && (
              <p className="text-[9px] text-secondary-fg mt-0.5">Not recorded (imported amount unavailable)</p>
            )}
            {totalDueKnown && feesTotal > 0 && (
              <p className="text-[9px] text-secondary-fg mt-0.5">{fmt(workspace?.total_amount ?? contract.total_amount)} base + {fmt(feesTotal)} fees</p>
            )}
          </SummaryCard>
          <SummaryCard label="Amount Paid" value={fmt(amountPaid)} valueClass="text-primary" />
          <SummaryCard
            label="Balance"
            value={balance === null ? '—' : fmt(balance)}
            valueClass={balance === null ? 'text-muted-fg' : balance > 0 ? 'text-secondary-fg' : 'text-primary'}
          >
            {balance === null && (
              <p className="text-[9px] text-muted-fg mt-0.5">Cannot compute without Total Due</p>
            )}
          </SummaryCard>
          <div className="bg-muted p-3 rounded-md border border-border">
            <p className="text-[9px] uppercase tracking-wider font-bold text-muted-fg">Status</p>
            <span className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${statusColor[stageState]}`}>{statusLabel[stageState]}</span>
          </div>
          <div className="bg-muted p-3 rounded-md border border-border">
            <p className="text-[9px] uppercase tracking-wider font-bold text-muted-fg">
              {workspace?.is_historical_cycle ? 'Historical Term' : 'Current Term'}
            </p>
            <div className="flex items-center gap-1 text-[11px] text-foreground mt-0.5">
              <Calendar className="w-3 h-3 text-muted-fg" />
              <span>{dateFmt(termBegin)} → {dateFmt(termEnd)}</span>
            </div>
          </div>
          {contract.or_number && (
            <SummaryCard label="OR Number" value={contract.or_number} />
          )}
        </div>

        <div>
          <p className="text-[9px] uppercase tracking-wider font-bold text-muted-fg mb-2">Payment History</p>
          {payments.length === 0 ? (
            <p className="text-[11px] text-muted-fg italic py-3 text-center bg-muted rounded-md border border-dashed border-border">No payments recorded yet</p>
          ) : (
            <div className="border border-border rounded-md overflow-hidden">
              <table className="w-full">
                <thead>
                  <tr className="bg-muted border-b border-border">
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider font-bold text-muted-fg">OR No.</th>
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider font-bold text-muted-fg">Date</th>
                    <th className="text-right px-3 py-2 text-[9px] uppercase tracking-wider font-bold text-muted-fg">Amount</th>
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider font-bold text-muted-fg">Method</th>
                    <th className="text-left px-3 py-2 text-[9px] uppercase tracking-wider font-bold text-muted-fg">Cycle</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => {
                    const historical = isHistoricalPayment(p);
                    return (
                      <tr key={p.id} className="border-b border-border last:border-0">
                        <td className="px-3 py-2 text-[11px] text-foreground">{p.receipt_number ?? '—'}</td>
                        <td className="px-3 py-2 text-[11px] text-muted-fg">{dateFmt(p.payment_date)}</td>
                        <td className="px-3 py-2 text-[11px] font-bold text-primary text-right">{fmt(p.amount)}</td>
                        <td className="px-3 py-2 text-[11px] text-muted-fg capitalize">{p.payment_method}</td>
                        <td className="px-3 py-2">
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${historical ? 'bg-primary/10 text-primary' : 'bg-success/10 text-success'}`}>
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
            <p className="text-[9px] uppercase tracking-wider font-bold text-muted-fg">Additional Fees</p>
          </div>
          {additionalFees.length === 0 ? (
            <p className="text-[11px] text-muted-fg italic py-3 text-center bg-muted rounded-md border border-dashed border-border">No additional fees</p>
          ) : (
            <div className="space-y-2">
              {additionalFees.map((fee) => (
                <div key={fee.id} className="flex items-center justify-between bg-secondary/10 p-2.5 rounded-md border border-secondary/40">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold text-secondary-fg uppercase">{fee.fee_type}</span>
                      <span className="text-[11px] font-bold text-secondary-fg">{fmt(fee.amount)}</span>
                    </div>
                    {fee.description && <p className="text-[10px] text-secondary-fg truncate mt-0.5">{fee.description}</p>}
                  </div>
                  {workspace?.can_edit && (
                    <button onClick={() => onDeleteFee(fee.id)} className="shrink-0 p-1 rounded-md text-muted-fg hover:text-destructive hover:bg-destructive/10 ">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              {feesTotal > 0 && <p className="text-[11px] font-bold text-secondary-fg text-right pr-1">Total Fees: {fmt(feesTotal)}</p>}
            </div>
          )}
        </div>
      </div>
    </WorkspaceSectionCard>
  );
}

function SummaryCard({ label, value, valueClass, children }: { label: string; value: string; valueClass?: string; children?: React.ReactNode }) {
  return (
    <div className="bg-muted p-3 rounded-md border border-border">
      <p className="text-[9px] uppercase tracking-wider font-bold text-muted-fg">{label}</p>
      <p className={`text-[11px] font-bold mt-0.5 ${valueClass ?? 'text-foreground'}`}>{value}</p>
      {children}
    </div>
  );
}
