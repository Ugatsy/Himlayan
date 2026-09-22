import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import {
  X,
  User,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  CreditCard,
} from 'lucide-react';
import type { Contract, Payment, Plot, ContractAdditionalFee } from '@/types';
import type { ContractWorkspaceData } from '@/types/workspace-state';
import RecordPaymentModal from './RecordPaymentModal';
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
  contracts: Contract[];
  plots: Plot[];
  cemeteryMaps: { id: string; name: string; cemetery_id: string | null }[];
  rccStaff: { id: string; name: string; title: string | null }[];
  individualRates: Array<{ max_year: number | null; annual: number; decade?: number | null }>;
  familyRates: Array<{ max_year: number | null; annual: number; decade?: number | null }>;
  familyLotRate: number;
  newLotFee: number;
  onClose: () => void;
  onContractUpdated: (contract: Contract) => void;
  onContractDeleted: (id: string) => void;
}

export default function ContractWorkspace({
  contract: initialContract,
  contracts,
  plots,
  cemeteryMaps,
  rccStaff,
  individualRates,
  familyRates,
  familyLotRate,
  newLotFee,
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
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const [renewAddDeceased, setRenewAddDeceased] = useState(false);
  const [renewDeceasedFirstName, setRenewDeceasedFirstName] = useState('');
  const [renewDeceasedLastName, setRenewDeceasedLastName] = useState('');
  const [renewDeceasedMI, setRenewDeceasedMI] = useState('');
  const [renewDeceasedGender, setRenewDeceasedGender] = useState('');
  const [renewDeceasedDOB, setRenewDeceasedDOB] = useState('');
  const [renewDeceasedDOD, setRenewDeceasedDOD] = useState('');
  const [renewClientName, setRenewClientName] = useState('');
  const [renewClientAddress, setRenewClientAddress] = useState('');
  const [renewClientContact, setRenewClientContact] = useState('');
  const [renewClientEmail, setRenewClientEmail] = useState('');
  const [renewPaymentAmount, setRenewPaymentAmount] = useState('');
  const [renewPaymentDate, setRenewPaymentDate] = useState('');
  const [renewReceiptNumber, setRenewReceiptNumber] = useState('');
  const [renewPaymentMethod, setRenewPaymentMethod] = useState('cash');
  const [renewLoading, setRenewLoading] = useState(false);

  const [payments, setPayments] = useState<Payment[]>([]);
  const [additionalFees, setAdditionalFees] = useState<ContractAdditionalFee[]>([]);

  useEffect(() => { setContract(initialContract); }, [initialContract]);

  useEffect(() => {
    return () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); };
  }, []);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchWorkspace = useCallback(async () => {
    try {
      const res = await window.axios.get(`/api/contracts/${contract.id}/workspace`);
      if (res.data?.success) setWorkspace(res.data.data);
    } catch { /* workspace unavailable, fallback to status-based */ }
  }, [contract.id]);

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
    fetchWorkspace();
    fetchPayments();
    fetchAdditionalFees();
  }, [fetchWorkspace, fetchPayments, fetchAdditionalFees]);

  const handleEditContract = useCallback(() => {
    router.get(`/rcc/contracts/${contract.id}/edit`);
  }, [contract.id]);

  const handleActionComplete = useCallback(async (successMessage?: string) => {
    await fetchWorkspace();
    const refreshed = await window.axios.get('/api/contracts');
    if (refreshed.data?.success) {
      const updated = refreshed.data.data.find((c: Contract) => c.id === contract.id);
      if (updated) {
        setContract(updated);
        onContractUpdated(updated);
      }
    }
    fetchPayments();
    fetchAdditionalFees();
    if (successMessage) showToast('success', successMessage);
  }, [fetchWorkspace, contract.id, onContractUpdated, fetchPayments, fetchAdditionalFees, showToast]);

  const handleDelete = async () => {
    try {
      const res = await window.axios.delete(`/api/contracts/${contract.id}`);
      if (res.data?.success) { onContractDeleted(contract.id); onClose(); }
    } catch { showToast('error', 'Failed to delete contract.'); }
  };

  const handleFinalize = async () => {
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/finalize`);
      if (res.data?.success) handleActionComplete(res.data.message || 'Contract finalized.');
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      showToast('error', axiosErr.response?.data?.error || 'Failed to finalize contract.');
    }
  };

  const handleRenew = async () => {
    setRenewLoading(true);
    try {
      const payload: Record<string, unknown> = {
        add_deceased: renewAddDeceased,
        full_name: renewClientName || null,
        address: renewClientAddress || null,
        contact_number: renewClientContact || null,
        email: renewClientEmail || null,
        payment_amount: parseFloat(renewPaymentAmount) || 0,
        payment_date: renewPaymentDate || new Date().toISOString().slice(0, 10),
        receipt_number: renewReceiptNumber || null,
        payment_method: renewPaymentMethod || 'cash',
      };
      if (renewAddDeceased) {
        payload.deceased_first_name = renewDeceasedFirstName;
        payload.deceased_last_name = renewDeceasedLastName;
        payload.deceased_middle_initial = renewDeceasedMI || null;
        payload.deceased_gender = renewDeceasedGender || null;
        payload.deceased_date_of_birth = renewDeceasedDOB || null;
        payload.deceased_date_of_death = renewDeceasedDOD || null;
      }
      const res = await window.axios.post(`/api/contracts/${contract.id}/renew`, payload);
      if (res.data?.success) {
        setShowRenewModal(false);
        resetRenewState();
        await handleActionComplete(res.data.message || 'Contract renewed. Next: Generate Contract.');
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      showToast('error', axiosErr.response?.data?.error || 'Failed to renew contract.');
    } finally { setRenewLoading(false); }
  };

  const resetRenewState = () => {
    setRenewAddDeceased(false);
    setRenewDeceasedFirstName('');
    setRenewDeceasedLastName('');
    setRenewDeceasedMI('');
    setRenewDeceasedGender('');
    setRenewDeceasedDOB('');
    setRenewDeceasedDOD('');
    setRenewClientName('');
    setRenewClientAddress('');
    setRenewClientContact('');
    setRenewClientEmail('');
    setRenewPaymentAmount('');
    setRenewPaymentDate('');
    setRenewReceiptNumber('');
    setRenewPaymentMethod('cash');
  };

  const handleDeleteFee = async (feeId: string) => {
    try {
      const res = await window.axios.delete(`/api/contracts/${contract.id}/fees/${feeId}`);
      if (res.data?.success) await handleActionComplete('Fee removed.');
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      showToast('error', axiosErr.response?.data?.error || 'Failed to delete fee.');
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
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      showToast('error', axiosErr.response?.data?.error || 'Failed to assign plot.');
    }
  };

  const handleGenerateContract = async () => {
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/generate`);
      if (res.data?.success) await handleActionComplete('Contract generated and submitted for approval.');
    } catch { showToast('error', 'Failed to generate contract.'); }
  };

  const handleNextAction = async (actionKey: string) => {
    switch (actionKey) {
      case 'assign_plot': setShowPlotPicker(true); break;
      case 'record_payment': setShowPaymentModal(true); break;
      case 'generate_contract': await handleGenerateContract(); break;
      case 'approve_treasurer':
        try {
          const res = await window.axios.post(`/api/contracts/${contract.id}/approve-treasurer`);
          if (res.data?.success) await handleActionComplete('Treasurer approved.');
        } catch { showToast('error', 'Failed to record treasurer approval.'); }
        break;
      case 'approve_mayor':
        try {
          const res = await window.axios.post(`/api/contracts/${contract.id}/approve-mayor`);
          if (res.data?.success) await handleActionComplete('Mayor approved.');
        } catch { showToast('error', 'Failed to record mayor approval.'); }
        break;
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
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      showToast('error', axiosErr.response?.data?.error || 'Failed to update contract.');
    }
  }, [contract.id, contract.client_id, handleActionComplete, showToast]);

  const stages = workspace?.stages;
  const nextAction = workspace?.nextAction ?? null;
  const isImported = workspace?.is_imported ?? false;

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
            <p className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">Legacy Import</p>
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

        <div className="p-6 space-y-4">
          <ContractSection contract={contract} stageState={stages?.contract ?? 'not_started'} isImported={isImported} onSave={handleContractSave} onFullEdit={handleEditContract} />
          <PlotSection contract={contract} stageState={stages?.plot ?? 'not_started'} isImported={isImported} onChangePlot={() => setShowPlotPicker(true)} onEditPlot={handleEditContract} />
          <PaymentSection contract={contract} stageState={stages?.payment ?? 'not_started'} workspace={workspace} payments={payments} additionalFees={additionalFees} onRecordPayment={() => setShowPaymentModal(true)} onDeleteFee={handleDeleteFee} />
          <DocumentSection contract={contract} stageState={stages?.print ?? 'not_started'} isImported={isImported} onGenerate={handleGenerateContract} />
          {(stages?.approval === 'needs_action' || stages?.approval === 'complete' || stages?.approval === 'historical') && (
            <ApprovalSection contract={contract} stageState={stages.approval} importSource={workspace?.import_source ?? null} onApproved={(updated) => { setContract(updated); handleActionComplete(undefined); }} />
          )}
          <ReleaseSection contract={contract} stageState={stages?.release ?? 'waiting'} isImported={isImported} onFinalize={handleFinalize} />
          <RenewalSection contract={contract} canRenew={workspace?.can_renew ?? false} onRenew={() => setShowRenewModal(true)} />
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

      {/* Modals */}
      {showPaymentModal && (
        <RecordPaymentModal contract={contract} onClose={() => setShowPaymentModal(false)}
          onRecorded={(updatedContract) => { fetchPayments(); if (updatedContract) { setContract(updatedContract); handleActionComplete(undefined); } }} />
      )}
      {showPlotPicker && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center"><div className="animate-spin w-6 h-6 border-2 border-emerald-700 border-t-transparent rounded-full" /></div>}>
          <PlotPickerModal show={showPlotPicker} onConfirm={handlePlotAssigned} onCancel={() => setShowPlotPicker(false)} />
        </Suspense>
      )}

      {/* Renew Modal */}
      {showRenewModal && (
        <div className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-2xl w-full p-6 space-y-4 text-slate-900 shadow-2xl relative overflow-hidden max-h-[90vh] overflow-y-auto">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-blue-600" />
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div>
                <h3 className="text-lg font-heading italic font-bold text-slate-900">Renew Contract</h3>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5">Contract #{contract.contract_number || contract.id.slice(-8)}</p>
              </div>
              <button onClick={() => { setShowRenewModal(false); resetRenewState(); }} className="p-1 hover:bg-slate-100 rounded-lg"><X className="w-4 h-4 text-slate-400" /></button>
            </div>

            {/* Term Preview */}
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-800">
              <p className="font-bold">This starts a new renewal cycle (generate → approve → release).</p>
              <p className="mt-1 text-blue-600">
                Current term: {(contract.original_commencement_date || contract.commencement_date)
                  ? new Date((contract.original_commencement_date || contract.commencement_date) as string).toLocaleDateString('en-PH', { year: 'numeric' })
                  : '—'}
                {' → '}
                {contract.expiration_date ? new Date(contract.expiration_date).toLocaleDateString('en-PH', { year: 'numeric' }) : '—'}
              </p>
              <p className="mt-1 font-bold">
                New term: {renewPaymentDate
                  ? new Date(renewPaymentDate).toLocaleDateString('en-PH', { year: 'numeric' })
                  : new Date().toLocaleDateString('en-PH', { year: 'numeric' })}
                {' → '}
                {renewPaymentDate
                  ? new Date(new Date(renewPaymentDate).setFullYear(new Date(renewPaymentDate).getFullYear() + 10)).toLocaleDateString('en-PH', { year: 'numeric' })
                  : new Date().getFullYear() + 10}
              </p>
            </div>

            {/* Renewal Type */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700">Renewal Type</label>
              <div className="flex gap-3">
                <label className={`flex-1 p-3 rounded-xl border-2 cursor-pointer transition-all ${!renewAddDeceased ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                  <input type="radio" name="renewalType" checked={!renewAddDeceased} onChange={() => setRenewAddDeceased(false)} className="sr-only" />
                  <div className="text-xs font-bold text-slate-900">Renew Only</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">Extend term, keep existing deceased</div>
                </label>
                <label className={`flex-1 p-3 rounded-xl border-2 cursor-pointer transition-all ${renewAddDeceased ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                  <input type="radio" name="renewalType" checked={renewAddDeceased} onChange={() => setRenewAddDeceased(true)} className="sr-only" />
                  <div className="text-xs font-bold text-slate-900">Renew + New Deceased</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">Extend term and add a person</div>
                </label>
              </div>
            </div>

            {/* Client Information */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5"><User className="w-3.5 h-3.5" /> Client / Informant Information</label>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Full Name</label>
                  <input type="text" value={renewClientName} onChange={(e) => setRenewClientName(e.target.value)}
                    placeholder={contract.client?.full_name || 'Client name'}
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Address</label>
                  <input type="text" value={renewClientAddress} onChange={(e) => setRenewClientAddress(e.target.value)}
                    placeholder={contract.client?.address || 'Barangay, Municipality, Province'}
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Contact / Phone</label>
                  <input type="text" value={renewClientContact} onChange={(e) => setRenewClientContact(e.target.value)}
                    placeholder={contract.client?.contact_number || '09XX-XXX-XXXX'}
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" />
                </div>
                <div className="col-span-2">
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Email</label>
                  <input type="email" value={renewClientEmail} onChange={(e) => setRenewClientEmail(e.target.value)}
                    placeholder={contract.client?.email || 'email@example.com'}
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" />
                </div>
              </div>
            </div>

            {/* Payment Information */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5"><CreditCard className="w-3.5 h-3.5" /> Renewal Payment</label>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Amount (₱) *</label>
                  <input type="number" min="0.01" step="0.01" value={renewPaymentAmount} onChange={(e) => setRenewPaymentAmount(e.target.value)}
                    placeholder={contract.total_amount ? String(contract.total_amount) : '0.00'}
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Payment Date *</label>
                  <input type="date" value={renewPaymentDate} onChange={(e) => setRenewPaymentDate(e.target.value)}
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">OR Number *</label>
                  <input type="text" value={renewReceiptNumber} onChange={(e) => setRenewReceiptNumber(e.target.value)}
                    placeholder="e.g. OR-2026-00001"
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono text-xs focus:outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Payment Method</label>
                  <select value={renewPaymentMethod} onChange={(e) => setRenewPaymentMethod(e.target.value)}
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500">
                    <option value="cash">Cash</option>
                    <option value="check">Check</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="gcash">GCash</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
            </div>

            {/* New Deceased Section */}
            {renewAddDeceased && (
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5"><User className="w-3.5 h-3.5" /> New Deceased Person</label>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 grid grid-cols-2 gap-3">
                  <div><label className="text-[10px] font-bold text-slate-500 uppercase">First Name *</label><input type="text" value={renewDeceasedFirstName} onChange={(e) => setRenewDeceasedFirstName(e.target.value)} className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" /></div>
                  <div><label className="text-[10px] font-bold text-slate-500 uppercase">Last Name *</label><input type="text" value={renewDeceasedLastName} onChange={(e) => setRenewDeceasedLastName(e.target.value)} className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" /></div>
                  <div><label className="text-[10px] font-bold text-slate-500 uppercase">Middle Initial</label><input type="text" value={renewDeceasedMI} onChange={(e) => setRenewDeceasedMI(e.target.value)} className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" maxLength={5} /></div>
                  <div><label className="text-[10px] font-bold text-slate-500 uppercase">Gender</label><select value={renewDeceasedGender} onChange={(e) => setRenewDeceasedGender(e.target.value)} className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500"><option value="">—</option><option value="male">Male</option><option value="female">Female</option></select></div>
                  <div><label className="text-[10px] font-bold text-slate-500 uppercase">Date of Birth</label><input type="date" value={renewDeceasedDOB} onChange={(e) => setRenewDeceasedDOB(e.target.value)} className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" /></div>
                  <div><label className="text-[10px] font-bold text-slate-500 uppercase">Date of Death *</label><input type="date" value={renewDeceasedDOD} onChange={(e) => setRenewDeceasedDOD(e.target.value)} className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" /></div>
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-3 pt-2 border-t border-slate-100">
              <button onClick={() => { setShowRenewModal(false); resetRenewState(); }} className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer">Cancel</button>
              <button onClick={handleRenew}
                disabled={renewLoading || !renewPaymentAmount || !renewPaymentDate || !renewReceiptNumber || (renewAddDeceased && (!renewDeceasedFirstName || !renewDeceasedLastName || !renewDeceasedDOD))}
                className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                {renewLoading ? <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" /> : <RefreshCw className="w-4 h-4" />}
                {renewLoading ? 'Renewing...' : 'Confirm Renewal'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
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

      {/* Toast */}
      {toast && (
        <div className="fixed top-5 right-5 z-[70] flex items-center gap-2.5 bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-2xl text-xs font-bold text-slate-800">
          {toast.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 text-rose-600" />}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
