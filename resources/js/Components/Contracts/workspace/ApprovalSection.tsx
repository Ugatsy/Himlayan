import React from 'react';
import type { Contract } from '@/types';
import type { StageState } from '@/types/workspace-state';
import WorkspaceSectionCard from './WorkspaceSectionCard';
import ApprovalActions from '../ApprovalActions';

interface ApprovalSectionProps {
  contract: Contract;
  stageState: StageState;
  importSource: string | null;
  onApproved: (updated: Contract) => void;
}

export default function ApprovalSection({ contract, stageState, importSource, onApproved }: ApprovalSectionProps) {
  return (
    <WorkspaceSectionCard
      title="Approval"
      description="Treasurer and Mayor verification"
      stageState={stageState}
    >
      <ApprovalActions
        contract={contract}
        approvalState={stageState}
        importSource={importSource}
        onApproved={onApproved}
      />
    </WorkspaceSectionCard>
  );
}
