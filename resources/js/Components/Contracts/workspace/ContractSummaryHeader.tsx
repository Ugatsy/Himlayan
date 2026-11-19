import React from 'react';
import { FileText, MapPin, Calendar, Tag } from 'lucide-react';
import type { Contract } from '@/types';
import type { ContractWorkspaceData } from '@/types/workspace-state';
import { formatClientName } from '@/lib/clientFormat';
import ContractStepper from '../ContractStepper';

interface ContractSummaryHeaderProps {
  contract: Contract;
  workspace: ContractWorkspaceData | null;
}

export default function ContractSummaryHeader({
  contract,
  workspace,
}: ContractSummaryHeaderProps) {
  const stages = workspace?.stages;

  const statusColors: Record<string, string> = {
    draft: 'bg-muted text-foreground',
    for_plot_assignment: 'bg-secondary/20 text-secondary-fg',
    rental_computed: 'bg-primary/10 text-primary',
    paid: 'bg-success/10 text-success',
    pending_approval: 'bg-secondary/20 text-secondary-fg',
    approved: 'bg-primary/10 text-primary',
    released: 'bg-primary/10 text-primary',
    cancelled: 'bg-destructive/10 text-destructive',
  };

  return (
    <div className="bg-card border-b border-border px-6 py-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <FileText className="w-4 h-4 text-muted-fg" />
            <h2 className="text-base font-display font-bold text-foreground italic truncate">
              {contract.contract_number || `#${contract.id.slice(-8)}`}
            </h2>
            <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${statusColors[contract.status] || 'bg-muted text-muted-fg'}`}>
              {contract.status?.replace(/_/g, ' ')}
            </span>
            {workspace?.is_imported && (
              <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-primary/10 text-primary">
                Import
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 mt-1.5 text-[11px] text-muted-fg">
            <span className="flex items-center gap-1">
              <Tag className="w-3 h-3 text-muted-fg" />
              {formatClientName(contract.client) || 'No client'}
            </span>
            {contract.plot && (
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3 text-primary" />
                Plot {contract.plot.plot_number}
              </span>
            )}
            {contract.contract_date && (
              <span className="flex items-center gap-1">
                <Calendar className="w-3 h-3 text-muted-fg" />
                {new Date(contract.contract_date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
            )}
          </div>
        </div>
      </div>
      {stages && (
        <ContractStepper
          stages={stages}
          approvedByTreasurer={contract.approved_by_treasurer_at}
          approvedByMayor={contract.approved_by_mayor_at}
          historicalDetail={workspace?.import_source ? `imported from ${workspace.import_source}` : 'Details unavailable'}
        />
      )}
    </div>
  );
}
