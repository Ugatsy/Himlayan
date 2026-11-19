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
  /** Present on `open_newer_cycle`: the cycle to open instead. */
  contract_id?: string;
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

/** One cycle in a contract's renewal chain (Contract & Renewal History). */
export interface RenewalHistoryRow {
  id: string;
  contract_number: string | null;
  cycle_type: 'original' | 'renew_only' | 'renew_new_deceased';
  is_historical_import: boolean;
  term_begin: string | null;
  term_end: string | null;
  amount_paid: number;
  prepaid_credit: number;
  or_number: string | null;
  status: string;
  /** Server-built, e.g. "Paid · Print next" or "Released · Historical". */
  status_label: string;
  is_current: boolean;
}

export interface WorkspaceRenewalState {
  kind: 'renew_only' | 'renew_new_deceased' | null;
  renewed_from_contract_id: string | null;
  gross_rental: number | null;
  prepaid_credit_years: number;
  prepaid_credit_amount: number;
  /** Set when this workspace is no longer the latest cycle of its chain. */
  newer_cycle: { id: string; contract_number: string | null; in_progress: boolean } | null;
  /** Whole chain, newest first — identical from every cycle's workspace. */
  history: RenewalHistoryRow[];
}

export type RenewalFact = 'paid_through_date' | 'last_interment_date' | 'annual_rate';

/** A fact the server needs the Cemetery Admin to verify before it will price a renewal. */
export interface RenewalVerificationNeed {
  fact: RenewalFact;
  label: string;
  contract_id: string;
  contract_number: string | null;
}

export interface RenewalFeeLine {
  fee_type: 'penalty' | 'surcharge' | 'adjustment' | 'permit_to_construct' | 'other';
  amount: number;
  description: string | null;
}

/** Server-calculated renewal preview — the modal never derives term or money itself. */
export interface RenewalQuote {
  kind: 'renew_only' | 'renew_new_deceased';
  ready: boolean;
  blockers: { code: string; message: string; contract_id?: string }[];
  needs_verification: RenewalVerificationNeed[];
  term_years: number;
  term: { begin: string | null; end: string | null };
  paid_through: string | null;
  last_interment: string | null;
  earliest_interment: string | null;
  annual_rate: number;
  gross_rental: number;
  credit_years: number;
  credit: number;
  credit_capped: boolean;
  carried_years: number;
  rental_due: number;
  fees: RenewalFeeLine[];
  fees_total: number;
  total_due: number;
  breakdown: string;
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
  /** Renewal chain: this cycle's credit, any newer cycle, and the history table. */
  renewal: WorkspaceRenewalState;
  /** Automatic client document-email state (failed delivery / missing client email). */
  document_email: DocumentEmailState;
}
