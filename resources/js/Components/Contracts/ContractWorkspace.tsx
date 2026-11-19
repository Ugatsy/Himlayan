import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import {
  X,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Trash2,
} from 'lucide-react';
import type { Contract, Payment, Plot, ContractAdditionalFee } from '@/types';
import type { ContractWorkspaceData, DocumentEmailResult } from '@/types/workspace-state';
import { getApiErrorMessage } from '@/lib/apiError';
import { getArchiveRoot, saveContractPdf } from '@/lib/localContractArchive';
import RecordPaymentModal from './RecordPaymentModal';
import RenewContractModal from './RenewContractModal';
import ContractSummaryHeader from './workspace/ContractSummaryHeader';
import ContractSection from './workspace/ContractSection';
import PlotSection from './workspace/PlotSection';
import PaymentSection from './workspace/PaymentSection';
import DocumentSection from './workspace/DocumentSection';
import ApprovalSection from './workspace/ApprovalSection';
import ReleaseSection from './workspace/ReleaseSection';
import RenewalSection from './workspace/RenewalSection';

const PlotPickerModal = React.lazy(() => import('@/Components/Admin/PlotPickerModal'));

interface ContractWorkspaceProps {
  contract: Contract;
  onClose: () => void;
  onContractUpdated: (contract: Contract) => void;
  onContractDeleted: (id: string) => void;
  /** Switch the workspace to another contract (a different cycle of the same chain). */
  onOpenContract: (id: string) => void;
}

/**
 * Contract workspace panel. Server workspace state is the single source of
 * truth for stages, next action, and historical/current cycle flags.
 */
export default function ContractWorkspace({
  contract: initialContract,
  onClose,
  onContractUpdated,
  onContractDeleted,
  onOpenContract,
}: ContractWorkspaceProps) {
  const [contract, setContract] = useState<Contract>(initialContract);
  const [workspace, setWorkspace] = useState<ContractWorkspaceData | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showRenewModal, setShowRenewModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showPlotPicker, setShowPlotPicker] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'warning'; message: string } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const refreshSeq = useRef(0);

  const [payments, setPayments] = useState<Payment[]>([]);
  const [additionalFees, setAdditionalFees] = useState<ContractAdditionalFee[]>([]);

  useEffect(() => { setContract(initialContract); }, [initialContract]);

  useEffect(() => {
    return () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); };
  }, []);

  const showToast = useCallback((type: 'success' | 'error' | 'warning', message: string) => {
    setToast({ type, message });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchWorkspace = useCallback(async (options?: { silent?: boolean }): Promise<boolean> => {
    const seq = ++refreshSeq.current;
    try {
      const res = await window.axios.get(`/api/contracts/${contract.id}/workspace`);
      if (seq !== refreshSeq.current) return false;
      if (res.data?.success) {
        setWorkspace(res.data.data);
        return true;
      }
      throw new Error('Unexpected workspace response');
    } catch (err) {
      if (seq !== refreshSeq.current) return false;
      // Do not leave stale state looking authoritative after a failed refresh.
      if (!options?.silent) {
        setWorkspace(null);
        showToast('error', getApiErrorMessage(err, 'Failed to refresh workspace state.'));
      }
      return false;
    }
  }, [contract.id, showToast]);

  const fetchPayments = useCallback(async () => {
    try {
      const res = await window.axios.get('/api/payments', { params: { contract_id: contract.id } });
      if (res.data?.success && Array.isArray(res.data.data)) {
        setPayments(res.data.data);
      }
    } catch { setPayments([]); }
  }, [contract.id]);

  const fetchAdditionalFees = useCallback(async () => {
    try {
      const res = await window.axios.get(`/api/contracts/${contract.id}/fees`);
      if (res.data?.success && Array.isArray(res.data.data)) setAdditionalFees(res.data.data);
    } catch { setAdditionalFees([]); }
  }, [contract.id]);

  useEffect(() => {
    void fetchWorkspace({ silent: true });
    void fetchPayments();
    void fetchAdditionalFees();
  }, [fetchWorkspace, fetchPayments, fetchAdditionalFees]);

  const handleEditContract = useCallback(() => {
    router.get(`/cemetery-admin/contracts/${contract.id}/edit`);
  }, [contract.id]);

  const handleActionComplete = useCallback(async (successMessage?: string, documentEmail?: DocumentEmailResult) => {
    const workspaceOk = await fetchWorkspace();
    try {
      const refreshed = await window.axios.get(`/api/contracts/${contract.id}`);
      if (refreshed.data?.success) {
        const updated = refreshed.data.data as Contract;
        setContract(updated);
        onContractUpdated(updated);
      }
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Contract action saved, but the contract failed to refresh.'));
    }
    void fetchPayments();
    void fetchAdditionalFees();
    if (successMessage && workspaceOk) {
      // A failed/skipped client email never blocks the contract action — it is
      // surfaced as a non-blocking warning instead of the plain success toast.
      if (documentEmail?.status === 'failed') {
        showToast('warning', `${successMessage} The PDF copy could not be emailed to the client.`);
      } else if (documentEmail?.status === 'no_email') {
        showToast('warning', `${successMessage} No email on file for the client, so no PDF copy was sent.`);
      } else {
        showToast('success', successMessage);
      }
    }
  }, [fetchWorkspace, contract.id, onContractUpdated, fetchPayments, fetchAdditionalFees, showToast]);

  const handleDelete = async () => {
    try {
      const res = await window.axios.delete(`/api/contracts/${contract.id}`);
      if (res.data?.success) { onContractDeleted(contract.id); onClose(); }
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to delete contract.'));
    }
  };

  const handleFinalize = async () => {
    // Ask for the folder while the click's user activation is still live.
    const archiveRoot = await getArchiveRoot().catch(() => null);
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/finalize`);
      if (!res.data?.success) return;
      const saved = await saveContractPdf(archiveRoot, contract)
        .then((path) => `PDF saved: ${path}.`)
        .catch(() => 'The PDF could not be saved to this PC; use Download PDF.');
      await handleActionComplete(`${res.data.message || 'Contract finalized.'} ${saved}`, res.data.document_email);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to finalize contract.'));
    }
  };

  // A renewal is its own contract: refresh this (now superseded) cycle, then
  // open the NEW cycle so the clerk continues at its Print step.
  const handleRenewed = async (message: string, documentEmail: DocumentEmailResult | undefined, newContractId: string) => {
    setShowRenewModal(false);
    await handleActionComplete(message, documentEmail);
    onOpenContract(newContractId);
  };

  const handleDeleteFee = async (feeId: string) => {
    try {
      const res = await window.axios.delete(`/api/contracts/${contract.id}/fees/${feeId}`);
      if (res.data?.success) await handleActionComplete('Fee removed.');
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to delete fee.'));
    }
  };

  const handlePlotAssigned = async (plot: Plot) => {
    try {
      if (contract.plot_id) {
        await window.axios.post(`/api/assign-plot/${contract.id}/unassign`);
      }
      const res = await window.axios.post(`/api/assign-plot/${contract.id}/assign`, { plot_id: plot.id });
      if (res.data?.success) {
        setShowPlotPicker(false);
        await handleActionComplete(`Plot #${plot.plot_number} assigned.`);
      }
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to assign plot.'));
    }
  };

  const handleGenerateContract = async () => {
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/generate`);
      if (res.data?.success) await handleActionComplete('Contract generated and submitted for approval.', res.data.document_email);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to generate contract.'));
    }
  };

  const handleApprove = async (role: 'treasurer' | 'mayor') => {
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/approve-${role}`);
      if (res.data?.success) {
        await handleActionComplete(role === 'treasurer' ? 'Treasurer approved.' : 'Mayor approved.');
      }
    } catch (err) {
      showToast('error', getApiErrorMessage(err, `Failed to record ${role} approval.`));
    }
  };

  const handleNextAction = async (actionKey: string) => {
    switch (actionKey) {
      case 'assign_plot': setShowPlotPicker(true); break;
      case 'record_payment': setShowPaymentModal(true); break;
      case 'generate_contract': await handleGenerateContract(); break;
      case 'approve_treasurer': await handleApprove('treasurer'); break;
      case 'approve_mayor': await handleApprove('mayor'); break;
      case 'finalize_release': await handleFinalize(); break;
      case 'renew': setShowRenewModal(true); break;
      case 'open_newer_cycle': {
        const newerId = workspace?.nextAction?.contract_id ?? workspace?.renewal.newer_cycle?.id;
        if (newerId) onOpenContract(newerId);
        break;
      }
      case 'edit_contract': handleEditContract(); break;
    }
  };

  const handleContractSave = useCallback(async (data: Record<string, unknown>) => {
    try {
      const clientPayload: Record<string, unknown> = {};
      if (data.full_name !== undefined) clientPayload.full_name = data.full_name;
      if (data.contact_number !== undefined) clientPayload.contact_number = data.contact_number;
      if (data.address !== undefined) clientPayload.address = data.address;
      if (Object.keys(clientPayload).length > 0 && contract.client_id) {
        await window.axios.post('/api/clients', { ...clientPayload, id: contract.client_id });
      }
      const contractPayload: Record<string, unknown> = {};
      if (data.deceased_name_new !== undefined) contractPayload.deceased_name_new = data.deceased_name_new;
      if (data.born_on_new !== undefined) contractPayload.born_on_new = data.born_on_new;
      if (data.died_on_new !== undefined) contractPayload.died_on_new = data.died_on_new;
      if (Object.keys(contractPayload).length > 0) {
        await window.axios.put(`/api/contracts/${contract.id}`, contractPayload);
      }
      await handleActionComplete('Contract information updated.');
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to update contract.'));
    }
  }, [contract.id, contract.client_id, handleActionComplete, showToast]);

  const stages = workspace?.stages;
  const nextAction = workspace?.nextAction ?? null;
  const isImported = workspace?.is_imported ?? false;
  const isHistoricalCycle = workspace?.is_historical_cycle ?? false;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-stretch justify-end p-0">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative bg-card border border-border w-full max-w-3xl h-full overflow-y-auto rounded-lg shadow-xl">
        <div className="sticky top-0 z-10 bg-card/95 backdrop-blur border-b border-border px-6 py-3 flex items-center justify-between">
          <span className="text-xs font-bold text-muted-fg">Contract Workspace</span>
          <button onClick={onClose} className="p-2 hover:bg-muted rounded-md">
            <X className="w-5 h-5 text-muted-fg" />
          </button>
        </div>

        <ContractSummaryHeader contract={contract} workspace={workspace} />

        {isImported && (
          <div className="mx-6 mt-4 bg-primary/10 border border-primary/25 rounded-md p-3">
            <p className="text-[10px] font-bold text-primary uppercase tracking-wider">
              {isHistoricalCycle ? 'Legacy Import' : 'Legacy Import · Current Renewal Cycle'}
            </p>
            <p className="text-[11px] text-primary mt-1">Source: {workspace?.import_source || 'Details unavailable'}</p>
            {workspace?.imported_by && <p className="text-[10px] text-primary mt-0.5">Imported by: {workspace.imported_by}</p>}
          </div>
        )}

        {nextAction && (
          <div className={`mx-6 mt-4 border rounded-md p-4 ${nextAction.color === 'slate' ? 'bg-muted border-border' : 'bg-secondary/10 border-secondary/40'}`}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="text-[9px] uppercase tracking-wider font-bold text-muted-fg block">Next Action Required</span>
                <p className="text-sm font-bold text-foreground">{nextAction.label}</p>
                <p className="text-[10px] text-muted-fg mt-0.5">{nextAction.description}</p>
              </div>
              <button onClick={() => handleNextAction(nextAction.key)}
                className={`font-bold px-4 py-2 rounded-md text-xs flex items-center gap-2 cursor-pointer shrink-0 text-white ${
                  nextAction.color === 'amber' ? 'bg-secondary text-secondary-fg hover:bg-secondary/85'
                  : nextAction.color === 'sky' ? 'bg-primary hover:bg-primary-dark'
                  : nextAction.color === 'violet' ? 'bg-primary hover:bg-primary-dark'
                  : nextAction.color === 'emerald' ? 'bg-success hover:bg-success/90'
                  : 'bg-muted text-foreground hover:bg-border'
                }`}>
                {nextAction.label}
              </button>
            </div>
          </div>
        )}

        {workspace?.document_email
          && (workspace.document_email.latest_status === 'failed' || !workspace.document_email.has_client_email) && (
          <div className="mx-6 mt-4 bg-secondary/10 border border-secondary/40 rounded-md p-3 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-secondary-fg shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] font-bold text-secondary-fg uppercase tracking-wider">
                {workspace.document_email.latest_status === 'failed'
                  ? 'Client email delivery failed'
                  : 'No client email on file'}
              </p>
              <p className="text-[11px] text-secondary-fg mt-0.5">
                {workspace.document_email.latest_status === 'failed'
                  ? 'The contract is saved, but the PDF copy could not be emailed to the client. The contract itself is unaffected — verify the mail configuration before the client expects their copy.'
                  : 'The contract is saved, but no PDF copy is emailed because the client has no email address. Add one to the client record to enable automatic document emails.'}
              </p>
            </div>
          </div>
        )}

        <div className="p-6 space-y-4">
          <ContractSection contract={contract} stageState={stages?.contract ?? 'not_started'} isImported={isImported} onSave={handleContractSave} onFullEdit={handleEditContract} />
          <PlotSection contract={contract} stageState={stages?.plot ?? 'not_started'} onChangePlot={() => setShowPlotPicker(true)} onEditPlot={handleEditContract} />
          <PaymentSection contract={contract} stageState={stages?.payment ?? 'not_started'} workspace={workspace} payments={payments} additionalFees={additionalFees} onRecordPayment={() => setShowPaymentModal(true)} onDeleteFee={handleDeleteFee} />
          <DocumentSection contract={contract} stageState={stages?.print ?? 'not_started'} onGenerate={handleGenerateContract} />
          {(stages?.approval === 'needs_action' || stages?.approval === 'complete' || stages?.approval === 'historical') && (
            <ApprovalSection contract={contract} stageState={stages.approval} importSource={workspace?.import_source ?? null} onApproved={(updated) => { setContract(updated); void handleActionComplete(); }} />
          )}
          <ReleaseSection contract={contract} stageState={stages?.release ?? 'waiting'} onFinalize={handleFinalize} />
          <RenewalSection contract={contract} workspace={workspace} canRenew={workspace?.can_renew ?? false} onRenew={() => setShowRenewModal(true)} onOpenContract={onOpenContract} />
        </div>

        <div className="sticky bottom-0 bg-card border-t border-border px-6 py-3 flex items-center justify-between">
          <button onClick={() => setShowDeleteConfirm(true)} className="p-2 text-muted-fg hover:text-destructive hover:bg-destructive/10 rounded-md cursor-pointer" title="Delete contract">
            <Trash2 className="w-4 h-4" />
          </button>
          <button onClick={onClose} className="bg-muted hover:bg-border text-foreground font-bold px-4 py-2 rounded-md text-[11px] cursor-pointer">
            Close
          </button>
        </div>
      </div>

      {showPaymentModal && (
        <RecordPaymentModal contract={contract} onClose={() => setShowPaymentModal(false)}
          onRecorded={(updatedContract) => { void fetchPayments(); if (updatedContract) { setContract(updatedContract); void handleActionComplete(); } }} />
      )}
      {showPlotPicker && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-foreground/40 flex items-center justify-center"><div className="h-8 w-8 rounded-lg bg-card" /></div>}>
          <PlotPickerModal show={showPlotPicker} onConfirm={handlePlotAssigned} onCancel={() => setShowPlotPicker(false)} />
        </Suspense>
      )}
      {showRenewModal && (
        <RenewContractModal
          contract={contract}
          onClose={() => setShowRenewModal(false)}
          onRenewed={handleRenewed}
          onError={(message) => showToast('error', message)}
        />
      )}

      {showDeleteConfirm && (
        <div className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-md max-w-sm w-full p-6 space-y-4 shadow-2xl relative text-center">
            <div className="w-12 h-12 bg-destructive/10 rounded-full flex items-center justify-center mx-auto text-destructive"><AlertTriangle className="w-6 h-6" /></div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-foreground">Delete Contract?</h3>
              <p className="text-xs text-muted-fg font-medium">This will permanently remove the contract record.</p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button onClick={() => setShowDeleteConfirm(false)} className="w-1/2 bg-muted hover:bg-border text-foreground font-bold py-2 rounded-md text-xs">Cancel</button>
              <button onClick={handleDelete} className="w-1/2 bg-destructive hover:bg-destructive text-white font-bold py-2 rounded-md text-xs ">Delete</button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className={`fixed top-5 right-5 z-[70] flex items-center gap-2.5 bg-card border rounded-md px-4 py-3 shadow-2xl text-xs font-bold ${toast.type === 'warning' ? 'border-secondary/40 text-secondary-fg' : 'border-border text-foreground'}`}>
          {toast.type === 'success'
            ? <CheckCircle2 className="w-4 h-4 text-primary" />
            : <AlertTriangle className={`w-4 h-4 ${toast.type === 'warning' ? 'text-secondary-fg' : 'text-destructive'}`} />}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
