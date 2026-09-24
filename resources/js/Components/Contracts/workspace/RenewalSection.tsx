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

  return (
    <WorkspaceSectionCard
      title="Renewal"
      description="Contract term renewal"
    >
      {canRenew ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-[11px] text-slate-600">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <span>
              {formatDate(termBegin)} → {formatDate(termEnd)}
            </span>
          </div>
          <button
            onClick={onRenew}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-[11px] font-medium text-white transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Renew Contract
          </button>
        </div>
      ) : (
        <div className="space-y-1">
          <p className="text-[11px] text-slate-500">Not currently available</p>
          {contract.renewal_count != null && contract.renewal_count > 0 && (
            <p className="text-[10px] text-slate-400">
              Renewed {contract.renewal_count} time{contract.renewal_count !== 1 ? 's' : ''}
            </p>
          )}
        </div>
      )}
    </WorkspaceSectionCard>
  );
}
