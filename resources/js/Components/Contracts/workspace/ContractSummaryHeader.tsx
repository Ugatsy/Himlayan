import React from 'react';
import { FileText, MapPin, Calendar, Tag } from 'lucide-react';
import type { Contract } from '@/types';
import type { ContractWorkspaceData } from '@/types/workspace-state';
import ContractStepper from '../ContractStepper';
import NextActionBadge from '../NextActionBadge';

interface ContractSummaryHeaderProps {
  contract: Contract;
  workspace: ContractWorkspaceData | null;
}

export default function ContractSummaryHeader({
  contract,
  workspace,
}: ContractSummaryHeaderProps) {
  const stages = workspace?.stages;
  const nextAction = workspace?.nextAction;

  const statusColors: Record<string, string> = {
    draft: 'bg-slate-100 text-slate-700',
    for_plot_assignment: 'bg-amber-100 text-amber-700',
    rental_computed: 'bg-sky-100 text-sky-700',
    paid: 'bg-violet-100 text-violet-700',
    pending_approval: 'bg-amber-100 text-amber-700',
    approved: 'bg-emerald-100 text-emerald-700',
    released: 'bg-emerald-100 text-emerald-700',
    cancelled: 'bg-rose-100 text-rose-700',
  };

  return (
    <div className="bg-white border-b border-slate-200 px-6 py-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <FileText className="w-4 h-4 text-slate-400" />
            <h2 className="text-base font-heading font-bold text-slate-900 italic truncate">
              {contract.contract_number || `#${contract.id.slice(-8)}`}
            </h2>
            <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${statusColors[contract.status] || 'bg-slate-100 text-slate-600'}`}>
              {contract.status?.replace(/_/g, ' ')}
            </span>
            {workspace?.is_imported && (
              <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-blue-100 text-blue-700">
                Import
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 mt-1.5 text-[11px] text-slate-600">
            <span className="flex items-center gap-1">
              <Tag className="w-3 h-3 text-slate-400" />
              {contract.client?.full_name || 'No client'}
            </span>
            {contract.plot && (
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3 text-emerald-500" />
                Plot {contract.plot.plot_number}
              </span>
            )}
            {contract.contract_date && (
              <span className="flex items-center gap-1">
                <Calendar className="w-3 h-3 text-slate-400" />
                {new Date(contract.contract_date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
            )}
          </div>
        </div>
        {nextAction && (
          <NextActionBadge nextAction={nextAction} className="shrink-0" />
        )}
      </div>
      {stages && (
        <ContractStepper
          stages={stages}
          approvedByTreasurer={contract.approved_by_treasurer_at}
          approvedByMayor={contract.approved_by_mayor_at}
        />
      )}
    </div>
  );
}
