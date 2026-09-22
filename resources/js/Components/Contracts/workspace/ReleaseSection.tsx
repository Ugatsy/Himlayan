import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { Contract } from '@/types';
import type { StageState } from '@/types/workspace-state';
import WorkspaceSectionCard from './WorkspaceSectionCard';

interface ReleaseSectionProps {
  contract: Contract;
  stageState: StageState;
  isImported: boolean;
  onFinalize: () => void;
}

export default function ReleaseSection({ contract, stageState, isImported, onFinalize }: ReleaseSectionProps) {
  const renderContent = () => {
    if (stageState === 'needs_action' && contract.status === 'approved') {
      return (
        <div className="space-y-3">
          <p className="text-[11px] text-slate-600">
            This contract has been fully approved. Finalize it to create a Burial record and mark it as released.
          </p>
          <button
            onClick={onFinalize}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-[11px] font-medium text-white transition-colors"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Finalize &amp; Release
          </button>
        </div>
      );
    }

    if (stageState === 'complete') {
      return (
        <div className="flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
          <div className="space-y-0.5">
            <p className="text-[11px] font-semibold text-emerald-700">Contract Released</p>
            <p className="text-[10px] text-slate-500">
              This contract has been finalized and released to the client.
            </p>
          </div>
        </div>
      );
    }

    if (stageState === 'historical') {
      return (
        <div className="space-y-1">
          <p className="text-[11px] font-semibold text-slate-800">Historical Release</p>
          <p className="text-[10px] text-slate-500">
            This contract was imported as an existing legacy record. System release metadata is unavailable.
          </p>
        </div>
      );
    }

    return (
      <p className="text-[11px] text-slate-500">Waiting for approval</p>
    );
  };

  return (
    <WorkspaceSectionCard
      title="Release"
      description="Finalize and release contract"
      stageState={stageState}
    >
      {renderContent()}
    </WorkspaceSectionCard>
  );
}
