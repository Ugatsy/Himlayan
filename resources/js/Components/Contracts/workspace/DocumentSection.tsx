import React from 'react';
import { Printer, FileText } from 'lucide-react';
import type { Contract } from '@/types';
import type { StageState } from '@/types/workspace-state';
import WorkspaceSectionCard from './WorkspaceSectionCard';

interface DocumentSectionProps {
  contract: Contract;
  stageState: StageState;
  onGenerate?: () => void;
}

export default function DocumentSection({ contract, stageState, onGenerate }: DocumentSectionProps) {
  const renderContent = () => {
    if (stageState === 'complete') {
      return (
        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-semibold text-foreground">Cemetery Lot Rental Contract</p>
            <p className="text-[10px] text-muted-fg">Official MTO.F.004 form</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => window.open(`/api/contracts/${contract.id}/preview`, '_blank')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-muted hover:bg-border text-[11px] font-medium text-foreground "
            >
              <FileText className="w-3.5 h-3.5" />
              Print Preview
            </button>
            <button
              onClick={() => window.open(`/api/contracts/${contract.id}/print`, '_blank')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary hover:bg-primary text-[11px] font-medium text-white "
            >
              <Printer className="w-3.5 h-3.5" />
              Download PDF
            </button>
          </div>
        </div>
      );
    }

    if (stageState === 'historical') {
      return (
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold text-foreground">Historical Contract</p>
            <p className="text-[10px] text-muted-fg">
              Legacy contract existed before import. Current system has no print-generation metadata.
            </p>
          </div>
          {contract.plot_id && (
            <div className="flex gap-2">
              <button
                onClick={() => window.open(`/api/contracts/${contract.id}/preview`, '_blank')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-muted hover:bg-border text-[11px] font-medium text-foreground "
              >
                <FileText className="w-3.5 h-3.5" />
                Print Preview
              </button>
              <button
                onClick={() => window.open(`/api/contracts/${contract.id}/print`, '_blank')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary hover:bg-primary text-[11px] font-medium text-white "
              >
                <Printer className="w-3.5 h-3.5" />
                Download PDF
              </button>
            </div>
          )}
        </div>
      );
    }

    if (stageState === 'not_started' && contract.status === 'paid') {
      return (
        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-semibold text-foreground">Contract document not yet generated</p>
            <p className="text-[10px] text-muted-fg">
              Generate the printable contract and submit for approval.
            </p>
          </div>
          {onGenerate && (
            <button
              onClick={onGenerate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary hover:bg-primary-dark text-[11px] font-medium text-white "
            >
              <FileText className="w-3.5 h-3.5" />
              Generate Contract
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-1">
        <p className="text-[11px] font-semibold text-foreground">Contract document not yet generated</p>
        <p className="text-[10px] text-muted-fg">
          Document will be available after the contract is finalized and payment is confirmed.
        </p>
      </div>
    );
  };

  return (
    <WorkspaceSectionCard
      title="Document"
      description="Print / Document"
      stageState={stageState}
    >
      {renderContent()}
    </WorkspaceSectionCard>
  );
}
