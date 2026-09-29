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

/** Outcome of the automatic contract-document email, returned by generate/release/finalize/renew. */
export interface DocumentEmailResult {
  status: 'sent' | 'failed' | 'no_email' | 'skipped';
  email_type: string;
}

/** Latest contract-document email state for a contract (derived from EmailLog). */
export interface DocumentEmailState {
  /** False when the client has no email address — document emails are skipped. */
  has_client_email: boolean;
  latest_type: string | null;
  latest_status: string | null;
  latest_at: string | null;
}

export interface ContractWorkspaceData {
  stages: WorkspaceStages;
  nextAction: WorkspaceNextAction | null;
  is_imported: boolean;
  /** True while still on the original imported historical cycle (not yet renewed). */
  is_historical_cycle: boolean;
  import_source: string | null;
  imported_on: string | null;
  imported_by: string | null;
  has_payments: boolean;
  has_deceased_record: boolean;
  balance: number;
  total_amount: number;
  amount_paid: number;
  /** total_amount + additional_fees_total */
  total_due: number;
  /**
   * False when total_amount is 0 but payments exist (imported row with
   * missing plot/rental price) — Total Due / Balance are unknown, not ₱0.00.
   */
  total_due_known: boolean;
  additional_fees_total: number;
  /** Current-cycle commencement (renewal payment date after renew; import term before). */
  term_begin: string | null;
  /** Current-cycle expiration (+10y from max(payment_date, prior end) after renew). */
  term_end: string | null;
  can_edit: boolean;
  can_renew: boolean;
  /** Earliest renewal date (contract_date + 10 years); null = no anchor (legacy row). */
  renewal_available_at: string | null;
  /** Automatic client document-email state (failed delivery / missing client email). */
  document_email: DocumentEmailState;
}
