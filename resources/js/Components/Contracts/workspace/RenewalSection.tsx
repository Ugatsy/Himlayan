import React from 'react';
import { RefreshCw, Calendar, ArrowRight } from 'lucide-react';
import type { Contract } from '@/types';
import type { ContractWorkspaceData, RenewalHistoryRow } from '@/types/workspace-state';
import { formatDateOnly } from '@/lib/dateFormat';
import { formatPeso } from '@/lib/money';
import WorkspaceSectionCard from './WorkspaceSectionCard';

interface RenewalSectionProps {
  contract: Contract;
  workspace: ContractWorkspaceData | null;
  canRenew: boolean;
  onRenew: () => void;
  /** Open another cycle of this chain in the workspace. */
  onOpenContract: (id: string) => void;
}

const CYCLE_LABEL: Record<RenewalHistoryRow['cycle_type'], string> = {
  original: 'Original',
  renew_only: 'Renew Only',
  renew_new_deceased: 'Renew + New Deceased',
};

const thCls = 'text-left px-3 py-2 text-[9px] uppercase tracking-wider font-bold text-muted-fg whitespace-nowrap';
const tdCls = 'px-3 py-2 text-[11px] text-foreground align-top';

/**
 * Renewal section: the Renew action (latest cycle only), a link to the
 * newer cycle when this one has been superseded, and the Contract &
 * Renewal History of the whole chain. Every value is server-computed.
 */
export default function RenewalSection({ contract, workspace, canRenew, onRenew, onOpenContract }: RenewalSectionProps) {
  const termBegin = workspace?.term_begin ?? contract.commencement_date ?? null;
  const termEnd = workspace?.term_end ?? contract.expiration_date ?? null;
  const newerCycle = workspace?.renewal.newer_cycle ?? null;
  const history = workspace?.renewal.history ?? [];

  return (
    <WorkspaceSectionCard title="Renewal" description="Contract term renewal">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-[11px] text-muted-fg min-w-0">
            <Calendar className="w-3.5 h-3.5 text-muted-fg shrink-0" />
            <span className="truncate">{formatDateOnly(termBegin)} → {formatDateOnly(termEnd)}</span>
          </div>
          {canRenew && (
            <button
              onClick={onRenew}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary hover:bg-primary-dark text-[11px] font-medium text-white cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Renew Contract
            </button>
          )}
        </div>

        {newerCycle && (
          <div className="flex items-center justify-between gap-3 bg-secondary/10 border border-secondary/40 rounded-md p-3">
            <p className="text-[11px] text-secondary-fg">
              {newerCycle.in_progress
                ? `Renewal ${newerCycle.contract_number ?? ''} is in progress for this contract.`
                : `This contract was renewed as ${newerCycle.contract_number ?? 'a newer cycle'}.`}
              {' '}Start any further renewal from that cycle.
            </p>
            <button
              onClick={() => onOpenContract(newerCycle.id)}
              className="inline-flex items-center gap-1 shrink-0 px-3 py-1.5 rounded-md bg-secondary text-secondary-fg hover:bg-secondary/85 text-[11px] font-bold cursor-pointer"
            >
              {newerCycle.in_progress ? 'Resume renewal' : 'Open latest cycle'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!canRenew && !newerCycle && (
          <p className="text-[11px] text-muted-fg">Renewal becomes available once this contract is released.</p>
        )}

        <div>
          <p className="text-[9px] uppercase tracking-wider font-bold text-muted-fg mb-2">Contract &amp; Renewal History</p>
          {history.length === 0 ? (
            <p className="text-[11px] text-muted-fg italic py-3 text-center bg-muted rounded-md border border-dashed border-border">
              History unavailable
            </p>
          ) : (
            <div className="border border-border rounded-md overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-muted border-b border-border">
                    <th className={thCls}>Contract</th>
                    <th className={thCls}>Cycle</th>
                    <th className={thCls}>Term</th>
                    <th className={thCls}>Paid</th>
                    <th className={thCls}>Status</th>
                    <th className={thCls}><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((row) => (
                    <tr key={row.id} className={`border-b border-border last:border-b-0 ${row.is_current ? 'bg-primary/5' : ''}`}>
                      <td className={`${tdCls} font-mono whitespace-nowrap`}>{row.contract_number ?? `#${row.id.slice(-8)}`}</td>
                      <td className={tdCls}>
                        {CYCLE_LABEL[row.cycle_type]}
                        {row.is_historical_import && <span className="text-muted-fg"> · Historical import</span>}
                      </td>
                      <td className={`${tdCls} whitespace-nowrap`}>{formatDateOnly(row.term_begin)} → {formatDateOnly(row.term_end)}</td>
                      <td className={tdCls}>
                        <span className="whitespace-nowrap">{formatPeso(row.amount_paid)} paid</span>
                        {row.prepaid_credit > 0 && (
                          <span className="block text-[10px] text-primary whitespace-nowrap">+ {formatPeso(row.prepaid_credit)} prepaid credit</span>
                        )}
                        {row.or_number && <span className="block text-[10px] text-muted-fg whitespace-nowrap">OR {row.or_number}</span>}
                      </td>
                      <td className={tdCls}>{row.status_label}</td>
                      <td className={`${tdCls} text-right whitespace-nowrap`}>
                        {row.is_current ? (
                          <span className="px-2 py-0.5 rounded-full bg-primary/10 border border-primary/25 text-[9px] font-extrabold uppercase tracking-wider text-primary">
                            Current view
                          </span>
                        ) : (
                          <button
                            onClick={() => onOpenContract(row.id)}
                            className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
                          >
                            View Contract
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </WorkspaceSectionCard>
  );
}
