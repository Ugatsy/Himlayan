export type StageState = 'complete' | 'needs_action' | 'not_started' | 'waiting' | 'historical';

export interface WorkspaceStages {
  contract: StageState;
  plot: StageState;
  payment: StageState;
  print: StageState;
  approval: StageState;
  release: StageState;
}

export interface WorkspaceNextAction {
  key: string;
  label: string;
  description: string;
  icon: string;
  color: string;
}

export interface ContractWorkspaceData {
  stages: WorkspaceStages;
  nextAction: WorkspaceNextAction | null;
  is_imported: boolean;
  import_source: string | null;
  imported_on: string | null;
  imported_by: string | null;
  has_payments: boolean;
  has_deceased_record: boolean;
  balance: number;
  total_amount: number;
  amount_paid: number;
  can_edit: boolean;
  can_renew: boolean;
}
