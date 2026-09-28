import React from 'react';
import { RefreshCw, Calendar } from 'lucide-react';
import type { Contract } from '@/types';
import type { ContractWorkspaceData } from '@/types/workspace-state';
import WorkspaceSectionCard from './WorkspaceSectionCard';

interface RenewalSectionProps {
  contract: Contract;
  workspace: ContractWorkspaceData | null;
  canRenew: boolean;
  onRenew: () => void;
}

export default function RenewalSection({ contract, workspace, canRenew, onRenew }: RenewalSectionProps) {
  const formatDate = (date?: string | null) => {
    if (!date) return '—';
    return new Date(date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  // Current-cycle term only — commencement/expiration, never original_* mixed with new end.
  const termBegin = workspace?.term_begin ?? contract.commencement_date ?? null;
  const termEnd = workspace?.term_end ?? contract.expiration_date ?? null;
  const renewalCount = contract.renewal_count ?? 0;

  // 10-year gate: renewal locked until contract_date + 10 years.
  const availableAt = workspace?.renewal_available_at ?? null;
  const lockedByDate = !canRenew
    && availableAt !== null
    && new Date(`${availableAt}T00:00:00`).getTime() > Date.now();

  return (
    <WorkspaceSectionCard
      title="Renewal"
      description="Contract term renewal"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px] text-slate-600 min-w-0">
            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate">
              {formatDate(termBegin)} → {formatDate(termEnd)}
            </span>
          </div>
          {renewalCount > 0 && (
            <span className="shrink-0 px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[9px] font-extrabold uppercase tracking-wider text-blue-700">
              {renewalCount}× renewed
            </span>
          )}
        </div>
        {canRenew && (
          <button
            onClick={onRenew}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-[11px] font-medium text-white transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Renew Contract
          </button>
        )}
        {!canRenew && (
          <p className="text-[11px] text-slate-500">
            {lockedByDate ? `Renewal available on ${formatDate(availableAt)}` : 'Not currently available'}
          </p>
        )}
      </div>
    </WorkspaceSectionCard>
  );
}
