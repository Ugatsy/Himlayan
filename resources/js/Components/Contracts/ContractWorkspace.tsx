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
      const res = await window.axios.get('/api/payments');
      if (res.data?.success && Array.isArray(res.data.data)) {
        setPayments(res.data.data.filter((p: Payment) => p.contract_id === contract.id));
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
    router.get(`/rcc/contracts/${contract.id}/edit`);
  }, [contract.id]);

  const handleActionComplete = useCallback(async (successMessage?: string, documentEmail?: DocumentEmailResult) => {
    const workspaceOk = await fetchWorkspace();
    try {
      const refreshed = await window.axios.get('/api/contracts');
      if (refreshed.data?.success) {
        const updated = refreshed.data.data.find((c: Contract) => c.id === contract.id);
        if (updated) {
          setContract(updated);
          onContractUpdated(updated);
        }
      }
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Contract action saved, but the contracts list failed to refresh.'));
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
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/finalize`);
      if (res.data?.success) await handleActionComplete(res.data.message || 'Contract finalized.', res.data.document_email);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to finalize contract.'));
    }
  };

  const handleRenewed = async (message: string, documentEmail?: DocumentEmailResult) => {
    setShowRenewModal(false);
    await handleActionComplete(message, documentEmail);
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
      <div className="relative bg-white w-full max-w-3xl h-full overflow-y-auto shadow-2xl animate-in slide-in-from-right">
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-200 px-6 py-3 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-500">Contract Workspace</span>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-xl">
            <X className="w-5 h-5 text-slate-400" />
          </button>
        </div>

        <ContractSummaryHeader contract={contract} workspace={workspace} />

        {isImported && (
          <div className="mx-6 mt-4 bg-blue-50 border border-blue-200 rounded-xl p-3">
            <p className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">
              {isHistoricalCycle ? 'Legacy Import' : 'Legacy Import · Current Renewal Cycle'}
            </p>
            {workspace?.import_source && <p className="text-[11px] text-blue-600 mt-1">Source: {workspace.import_source}</p>}
            {workspace?.imported_by && <p className="text-[10px] text-blue-500 mt-0.5">Imported by: {workspace.imported_by}</p>}
          </div>
        )}

        {nextAction && (
          <div className={`mx-6 mt-4 border rounded-2xl p-4 ${nextAction.color === 'slate' ? 'bg-slate-50 border-slate-200' : 'bg-amber-50 border-amber-200'}`}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="text-[9px] uppercase tracking-wider font-bold text-slate-500 block">Next Action Required</span>
                <p className="text-sm font-bold text-slate-900">{nextAction.label}</p>
                <p className="text-[10px] text-slate-500 mt-0.5">{nextAction.description}</p>
              </div>
              <button onClick={() => handleNextAction(nextAction.key)}
                className={`font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer shrink-0 text-white ${
                  nextAction.color === 'amber' ? 'bg-amber-600 hover:bg-amber-500'
                  : nextAction.color === 'sky' ? 'bg-sky-600 hover:bg-sky-500'
                  : nextAction.color === 'violet' ? 'bg-violet-600 hover:bg-violet-500'
                  : nextAction.color === 'emerald' ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-slate-600 hover:bg-slate-500'
                }`}>
                {nextAction.label}
              </button>
            </div>
          </div>
        )}

        {workspace?.document_email
          && (workspace.document_email.latest_status === 'failed' || !workspace.document_email.has_client_email) && (
          <div className="mx-6 mt-4 bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">
                {workspace.document_email.latest_status === 'failed'
                  ? 'Client email delivery failed'
                  : 'No client email on file'}
              </p>
              <p className="text-[11px] text-amber-600 mt-0.5">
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
          <RenewalSection contract={contract} workspace={workspace} canRenew={workspace?.can_renew ?? false} onRenew={() => setShowRenewModal(true)} />
        </div>

        <div className="sticky bottom-0 bg-white border-t border-slate-200 px-6 py-3 flex items-center justify-between">
          <button onClick={() => setShowDeleteConfirm(true)} className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer" title="Delete contract">
            <Trash2 className="w-4 h-4" />
          </button>
          <button onClick={onClose} className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold px-4 py-2 rounded-lg text-[11px] transition-colors cursor-pointer">
            Close
          </button>
        </div>
      </div>

      {showPaymentModal && (
        <RecordPaymentModal contract={contract} onClose={() => setShowPaymentModal(false)}
          onRecorded={(updatedContract) => { void fetchPayments(); if (updatedContract) { setContract(updatedContract); void handleActionComplete(); } }} />
      )}
      {showPlotPicker && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center"><div className="animate-spin w-6 h-6 border-2 border-emerald-700 border-t-transparent rounded-full" /></div>}>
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
          <div className="bg-white border border-slate-200 rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl relative text-center">
            <div className="w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center mx-auto text-rose-600"><AlertTriangle className="w-6 h-6" /></div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900">Delete Contract?</h3>
              <p className="text-xs text-slate-500 font-medium">This will permanently remove the contract record.</p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button onClick={() => setShowDeleteConfirm(false)} className="w-1/2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2 rounded-xl text-xs">Cancel</button>
              <button onClick={handleDelete} className="w-1/2 bg-rose-600 hover:bg-rose-500 text-white font-bold py-2 rounded-xl text-xs transition-all active:scale-95">Delete</button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className={`fixed top-5 right-5 z-[70] flex items-center gap-2.5 bg-white border rounded-xl px-4 py-3 shadow-2xl text-xs font-bold ${toast.type === 'warning' ? 'border-amber-200 text-amber-800' : 'border-slate-200 text-slate-800'}`}>
          {toast.type === 'success'
            ? <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            : <AlertTriangle className={`w-4 h-4 ${toast.type === 'warning' ? 'text-amber-600' : 'text-rose-600'}`} />}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
