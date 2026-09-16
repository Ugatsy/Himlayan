import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import {
  X,
  User,
  MapPin,
  FileText,
  CreditCard,
  Printer,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Plus,
  DollarSign,
} from 'lucide-react';
import type { Contract, Payment, Plot, ContractAdditionalFee } from '@/types';
import ContractStepper from './ContractStepper';
import NextActionBadge, { getNextAction } from './NextActionBadge';
import ApprovalActions from './ApprovalActions';
import RecordPaymentModal from './RecordPaymentModal';
import { ContractFormSection } from '@/Components/Admin/ContractFormSection';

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
  const [renewLoading, setRenewLoading] = useState(false);

  const [payments, setPayments] = useState<Payment[]>([]);
  const [additionalFees, setAdditionalFees] = useState<ContractAdditionalFee[]>([]);
  const [showAddFeeModal, setShowAddFeeModal] = useState(false);
  const [feeType, setFeeType] = useState<string>('penalty');
  const [feeAmount, setFeeAmount] = useState('');
  const [feeDescription, setFeeDescription] = useState('');
  const [feeSubmitting, setFeeSubmitting] = useState(false);

  useEffect(() => {
    setContract(initialContract);
  }, [initialContract]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchPayments = useCallback(async () => {
    try {
      const res = await window.axios.get('/api/payments');
      if (res.data?.success && Array.isArray(res.data.data)) {
        setPayments(res.data.data.filter((p: Payment) => p.contract_id === contract.id));
      }
    } catch {
      setPayments([]);
    }
  }, [contract.id]);

  const fetchAdditionalFees = useCallback(async () => {
    try {
      const res = await window.axios.get(`/api/contracts/${contract.id}/fees`);
      if (res.data?.success && Array.isArray(res.data.data)) {
        setAdditionalFees(res.data.data);
      }
    } catch {
      setAdditionalFees([]);
    }
  }, [contract.id]);

  useEffect(() => {
    fetchPayments();
    fetchAdditionalFees();
  }, [fetchPayments, fetchAdditionalFees]);

  const balance = Math.max(0, (contract.total_amount || 0) + (contract.additional_fees_total || 0) - (contract.amount_paid || 0));
  const plotAssigned = Boolean(contract.plot_id || contract.plot);
  const hasContractDetails = Boolean(contract.lot_type && contract.ordinance_period && contract.total_amount);

  const nextAction = getNextAction(
    contract.status,
    plotAssigned,
    contract.approved_by_treasurer_at,
    contract.approved_by_mayor_at,
  );

  const handleEditContract = useCallback(() => {
    router.get(`/rcc/contracts/${contract.id}/edit`);
  }, [contract.id]);

  const handleContractUpdate = useCallback((updated: Contract) => {
    setContract(updated);
    onContractUpdated(updated);
    fetchPayments();
    fetchAdditionalFees();
  }, [onContractUpdated, fetchPayments, fetchAdditionalFees]);

  const handleDelete = async () => {
    try {
      const res = await window.axios.delete(`/api/contracts/${contract.id}`);
      if (res.data?.success) {
        onContractDeleted(contract.id);
        onClose();
      }
    } catch {
      showToast('error', 'Failed to delete contract.');
    }
  };

  const handleFinalize = async () => {
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/finalize`);
      if (res.data?.success) {
        const updated = res.data.data?.contract ?? res.data.data;
        handleContractUpdate(updated);
        showToast('success', res.data.message || 'Contract finalized. Burial record created.');
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      showToast('error', axiosErr.response?.data?.error || 'Failed to finalize contract.');
    }
  };

  const handleRenew = async () => {
    setRenewLoading(true);
    try {
      const payload: Record<string, unknown> = { add_deceased: renewAddDeceased };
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
        showToast('success', 'Contract renewed successfully. New term: 10 years.');
        const refreshed = await window.axios.get('/api/contracts');
        if (refreshed.data?.success) {
          const updated = refreshed.data.data.find((c: Contract) => c.id === contract.id);
          if (updated) handleContractUpdate(updated);
        }
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      showToast('error', axiosErr.response?.data?.error || 'Failed to renew contract.');
    } finally {
      setRenewLoading(false);
    }
  };

  const handleAddFee = async () => {
    if (!feeAmount || parseFloat(feeAmount) <= 0) return;
    setFeeSubmitting(true);
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/fees`, {
        fee_type: feeType,
        amount: parseFloat(feeAmount),
        description: feeDescription || null,
      });
      if (res.data?.success) {
        const updated = res.data.contract ?? { ...contract, ...res.data.data };
        handleContractUpdate(updated);
        setShowAddFeeModal(false);
        setFeeAmount('');
        setFeeDescription('');
        showToast('success', 'Fee added successfully.');
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      showToast('error', axiosErr.response?.data?.error || 'Failed to add fee.');
    } finally {
      setFeeSubmitting(false);
    }
  };

  const handleDeleteFee = async (feeId: string) => {
    try {
      const res = await window.axios.delete(`/api/contracts/${contract.id}/fees/${feeId}`);
      if (res.data?.success) {
        handleContractUpdate(res.data.contract);
        showToast('success', 'Fee removed.');
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      showToast('error', axiosErr.response?.data?.error || 'Failed to delete fee.');
    }
  };

  const handlePlotAssigned = async (plot: Plot) => {
    try {
      const res = await window.axios.post(`/api/assign-plot/${contract.id}/assign`, { plot_id: plot.id });
      if (res.data?.success) {
        setShowPlotPicker(false);
        const refreshed = await window.axios.get('/api/contracts');
        if (refreshed.data?.success) {
          const updated = refreshed.data.data.find((c: Contract) => c.id === contract.id);
          if (updated) handleContractUpdate(updated);
        }
        showToast('success', `Plot #${plot.plot_number} assigned successfully.`);
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      showToast('error', axiosErr.response?.data?.error || 'Failed to assign plot.');
    }
  };

  const needsPlotAssignment = contract.status === 'for_plot_assignment' || (contract.status === 'draft' && !plotAssigned);
  const needsContractCompletion = contract.status === 'draft' && plotAssigned && !hasContractDetails;
  const canRecordPayment = contract.status === 'rental_computed' || contract.status === 'permit_issued' || contract.status === 'paid' || contract.status === 'pending_approval' || contract.status === 'approved' || contract.status === 'released';
  const canGenerate = contract.status === 'paid' && !contract.approved_by_treasurer_at;
  const canPrint = contract.status === 'paid' || contract.status === 'pending_approval' || contract.status === 'approved' || contract.status === 'released';
  const isApproved = contract.status === 'approved';
  const isReleased = contract.status === 'released';
  const canApprove = contract.status === 'pending_approval';
  const canFinalize = contract.status === 'pending_approval' && contract.approved_by_treasurer_at && contract.approved_by_mayor_at;
  const canRenew = isApproved || isReleased;
  const canEditContract = contract.import_batch_id
    && ['rental_computed', 'paid', 'pending_approval', 'approved', 'released'].includes(contract.status);

  const plotCapacity = contract.plot
    ? { total: contract.plot.capacity, occupied: contract.plot.occupant_count ?? 0, available: contract.plot.remaining_capacity ?? contract.plot.capacity }
    : null;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-stretch justify-end p-0">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative bg-white w-full max-w-3xl h-full overflow-y-auto shadow-2xl animate-in slide-in-from-right">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-200 px-6 py-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-3 mb-1">
                <span className="font-mono text-xs font-bold text-emerald-700">
                  {contract.contract_number || contract.id.slice(-8)}
                </span>
                <NextActionBadge
                  status={contract.status}
                  plotAssigned={plotAssigned}
                  approvedByTreasurer={contract.approved_by_treasurer_at}
                  approvedByMayor={contract.approved_by_mayor_at}
                />
              </div>
              <h2 className="text-lg font-heading font-bold text-slate-900 truncate">
                {contract.client?.full_name || 'No Client'}
              </h2>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                {contract.plot
                  ? `Lot #${contract.plot.plot_number}, Section ${contract.plot.section}`
                  : 'No plot assigned'}
              </p>
            </div>
            <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-xl shrink-0">
              <X className="w-5 h-5 text-slate-400" />
            </button>
          </div>

          <ContractStepper
            currentStatus={contract.status}
            approvedByTreasurer={contract.approved_by_treasurer_at}
            approvedByMayor={contract.approved_by_mayor_at}
            plotAssigned={plotAssigned}
            hasContractDetails={hasContractDetails}
            className="mt-3"
          />
        </div>

        {/* Single workflow view — no tabs */}
        <div className="p-6 space-y-5">
          {/* ── NEXT ACTION CARD (always first) ── */}
          {nextAction && (
            <div className={`border rounded-2xl p-4 ${
              nextAction.urgent
                ? 'bg-amber-50 border-amber-200'
                : 'bg-slate-50 border-slate-200'
            }`}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                    nextAction.urgent ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600'
                  }`}>
                    <nextAction.icon className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[9px] uppercase tracking-wider font-bold text-slate-500 block">Next Action Required</span>
                    <p className="text-sm font-bold text-slate-900">{nextAction.label}</p>
                    {needsPlotAssignment && (
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {contract.legacy_plot_location
                          ? `Legacy location: ${contract.legacy_plot_location} — assign the correct cemetery plot.`
                          : 'Assign a cemetery plot to this contract before proceeding.'}
                      </p>
                    )}
                    {needsContractCompletion && (
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Plot assigned. Complete the remaining contract details (lot type, ordinance period, amount) before payment.
                      </p>
                    )}
                    {canRecordPayment && !canGenerate && !canApprove && !canFinalize && (
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Contract details are set. Record the payment to proceed to print and approval.
                      </p>
                    )}
                    {canGenerate && (
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Payment recorded. Generate the printable contract and submit for approval.
                      </p>
                    )}
                    {canPrint && canApprove && !canFinalize && (
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Print the contract for wet signatures. Treasurer and Mayor must sign before release.
                      </p>
                    )}
                    {canFinalize && (
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Both signatures recorded. Finalize to create the burial record and release.
                      </p>
                    )}
                    {isApproved && !isReleased && (
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Fully approved. Finalize to create the burial record and mark as released.
                      </p>
                    )}
                    {isReleased && (
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        All steps complete. You can renew this contract to extend the term.
                      </p>
                    )}
                  </div>
                </div>
                {/* CTA buttons */}
                {needsPlotAssignment && (
                  <button
                    onClick={() => setShowPlotPicker(true)}
                    className="bg-amber-600 hover:bg-amber-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer shrink-0"
                  >
                    <MapPin className="w-4 h-4" /> Assign Plot
                  </button>
                )}
                {needsContractCompletion && (
                  <button
                    onClick={handleEditContract}
                    className="bg-amber-600 hover:bg-amber-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer shrink-0"
                  >
                    <FileText className="w-4 h-4" /> Complete Contract
                  </button>
                )}
                {canRecordPayment && !canGenerate && !canApprove && !canFinalize && (
                  <button
                    onClick={() => setShowPaymentModal(true)}
                    className="bg-sky-600 hover:bg-sky-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer shrink-0"
                  >
                    <CreditCard className="w-4 h-4" /> Record Payment
                  </button>
                )}
                {canGenerate && (
                  <div className="flex gap-2 shrink-0">
                    <button
                      onClick={async () => {
                        try {
                          const res = await window.axios.post(`/api/contracts/${contract.id}/generate`);
                          if (res.data?.success) {
                            handleContractUpdate({ ...contract, ...res.data.data });
                            showToast('success', 'Contract generated and submitted for approval.');
                          }
                        } catch {
                          showToast('error', 'Failed to generate contract.');
                        }
                      }}
                      className="bg-violet-600 hover:bg-violet-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <FileText className="w-4 h-4" /> Generate Contract
                    </button>
                  </div>
                )}
                {canPrint && canApprove && !canFinalize && (
                  <button
                    onClick={() => window.open(`/api/contracts/${contract.id}/preview`, '_blank')}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer shrink-0"
                  >
                    <Printer className="w-4 h-4" /> Print Contract
                  </button>
                )}
                {canFinalize && (
                  <button
                    onClick={handleFinalize}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer shrink-0"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Finalize & Release
                  </button>
                )}
                {isApproved && !isReleased && (
                  <button
                    onClick={handleFinalize}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer shrink-0"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Finalize & Release
                  </button>
                )}
                {canRenew && (
                  <button
                    onClick={() => setShowRenewModal(true)}
                    className="bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 border border-blue-200 transition-colors cursor-pointer shrink-0"
                  >
                    <RefreshCw className="w-4 h-4" /> Renew
                  </button>
                )}
                {canEditContract && (
                  <button
                    onClick={handleEditContract}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 border border-slate-200 transition-colors cursor-pointer shrink-0"
                  >
                    <FileText className="w-4 h-4" /> Complete Contract
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ── APPROVAL WORKFLOW (when pending) ── */}
          {canApprove && (
            <ContractFormSection title="Approval Workflow" description="Treasurer and Mayor verification">
              <ApprovalActions contract={contract} onApproved={handleContractUpdate} />
            </ContractFormSection>
          )}

          {/* ── FINALIZE (when approved) ── */}
          {isApproved && (
            <ContractFormSection title="Finalization" description="Complete the contract and create burial record">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-3">
                <p className="text-xs text-emerald-800 font-medium">
                  This contract has been fully approved. Finalize it to create a Burial record and mark it as released.
                </p>
                <button
                  onClick={handleFinalize}
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" /> Finalize & Release
                </button>
              </div>
            </ContractFormSection>
          )}

          {/* ── RELEASED CONFIRMATION ── */}
          {isReleased && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
              <p className="text-sm font-bold text-emerald-800">Contract Released</p>
              <p className="text-xs text-emerald-600 mt-1">This contract has been finalized and released to the client.</p>
            </div>
          )}

          {/* ── CLIENT INFO ── */}
          <ContractFormSection title="Client Information" description="Lessee and contact details">
            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-150 space-y-1.5 text-[11px]">
              <div className="flex items-center gap-2">
                <User className="w-3.5 h-3.5 text-slate-400" />
                <span className="font-bold text-slate-900">{contract.client?.full_name || 'N/A'}</span>
              </div>
              {contract.client?.contact_number && (
                <div className="text-slate-600 ml-5.5">Contact: {contract.client.contact_number}</div>
              )}
              {contract.client?.address && (
                <div className="text-slate-600 ml-5.5">Address: {contract.client.address}</div>
              )}
            </div>
          </ContractFormSection>

          {/* ── PLOT INFO ── */}
          <ContractFormSection title="Plot Assignment" description="Cemetery plot details">
            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-150 space-y-1.5 text-[11px]">
              {contract.plot ? (
                <>
                  <div className="flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="font-bold text-emerald-800">
                      Lot #{contract.plot.plot_number}, Section {contract.plot.section}
                    </span>
                  </div>
                  {plotCapacity && (
                    <div className="text-slate-600 ml-5.5">
                      Capacity: {plotCapacity.total} · Occupied: {plotCapacity.occupied} · Available: {plotCapacity.available}
                    </div>
                  )}
                  <div className="text-slate-600 ml-5.5">
                    Type: {contract.plot.lot_type || '—'} · View: {contract.plot.lot_view || '—'}
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-amber-700">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span className="font-bold">No plot assigned</span>
                  </div>
                  <button
                    onClick={() => setShowPlotPicker(true)}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <MapPin className="w-3 h-3" /> Assign Plot
                  </button>
                </div>
              )}
            </div>
          </ContractFormSection>

          {/* ── DECEASED RECORD ── */}
          <ContractFormSection title="Deceased Record" description="Interment details">
            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-150 text-[11px] space-y-1">
              <div>
                <span className="text-slate-500">Name: </span>
                <span className="font-bold text-slate-900">
                  {contract.deceased_record?.full_name || contract.deceased_name_new || '—'}
                </span>
              </div>
              {contract.deceased_record?.date_of_death && (
                <div>
                  <span className="text-slate-500">Date of Death: </span>
                  <span className="font-bold text-slate-900">
                    {new Date(contract.deceased_record.date_of_death).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })}
                  </span>
                </div>
              )}
              {contract.deceased_name_old && (
                <div className="border-t border-slate-200 pt-1.5 mt-1.5">
                  <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold">Previously Interred</span>
                  <p className="text-slate-700 mt-0.5">{contract.deceased_name_old}</p>
                </div>
              )}
            </div>
          </ContractFormSection>

          {/* ── CONTRACT DETAILS ── */}
          <ContractFormSection title="Contract Details" description="Term and financial summary">
            <div className="grid grid-cols-2 gap-3 text-[11px]">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-slate-400 text-[9px] uppercase tracking-wider font-bold block">Type</span>
                <span className="font-bold text-slate-900 capitalize">{contract.contract_type || '—'}</span>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-slate-400 text-[9px] uppercase tracking-wider font-bold block">Lot Type</span>
                <span className="font-bold text-slate-900 capitalize">{contract.lot_type || '—'}</span>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-slate-400 text-[9px] uppercase tracking-wider font-bold block">Total Amount</span>
                <span className="font-bold text-slate-900">₱{(contract.total_amount || 0).toLocaleString()}</span>
                {(contract.additional_fees_total ?? 0) > 0 && (
                  <span className="text-[9px] text-amber-600 font-bold block mt-0.5">
                    + ₱{(contract.additional_fees_total ?? 0).toLocaleString()} fees = ₱{((contract.total_amount || 0) + (contract.additional_fees_total || 0)).toLocaleString()}
                  </span>
                )}
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-slate-400 text-[9px] uppercase tracking-wider font-bold block">Amount Paid</span>
                <span className="font-bold text-emerald-700">₱{(contract.amount_paid ?? 0).toLocaleString()}</span>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-slate-400 text-[9px] uppercase tracking-wider font-bold block">Balance</span>
                <span className="font-bold text-amber-700">₱{balance.toLocaleString()}</span>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-slate-400 text-[9px] uppercase tracking-wider font-bold block">Term</span>
                <span className="font-bold text-slate-900 text-[10px]">
                  {contract.original_commencement_date
                    ? new Date(contract.original_commencement_date).toLocaleDateString('en-PH', { month: 'short', year: 'numeric' })
                    : contract.commencement_date
                      ? new Date(contract.commencement_date).toLocaleDateString('en-PH', { month: 'short', year: 'numeric' })
                      : '—'}
                  {' → '}
                  {contract.expiration_date
                    ? new Date(contract.expiration_date).toLocaleDateString('en-PH', { month: 'short', year: 'numeric' })
                    : '—'}
                </span>
                {(contract.renewal_count ?? 0) > 0 && (
                  <span className="text-[9px] text-slate-500 font-medium block mt-0.5">
                    {contract.renewal_count} {contract.renewal_count === 1 ? 'renewal' : 'renewals'}
                  </span>
                )}
              </div>
            </div>
          </ContractFormSection>

          {/* ── PAYMENT HISTORY ── */}
          <ContractFormSection title="Payment History" description="Recorded payments for this contract">
            {(contract.status === 'rental_computed' || contract.status === 'permit_issued' || contract.status === 'paid' || contract.status === 'approved' || contract.status === 'released') && (
              <button
                onClick={() => setShowPaymentModal(true)}
                className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer mb-3"
              >
                <CreditCard className="w-4 h-4" /> Record Payment
              </button>
            )}
            {payments.length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-400">
                <CreditCard className="w-8 h-8 text-slate-200 mx-auto mb-2" />
                <p>No payments recorded yet.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-500 uppercase text-[9px] tracking-wider">
                      <th className="px-3 py-2 text-left font-bold">OR No.</th>
                      <th className="px-3 py-2 text-left font-bold">Date</th>
                      <th className="px-3 py-2 text-right font-bold">Amount</th>
                      <th className="px-3 py-2 text-left font-bold">Method</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono font-bold text-slate-800">{p.receipt_number || '—'}</td>
                        <td className="px-3 py-2 text-slate-600">
                          {p.payment_date
                            ? new Date(p.payment_date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-emerald-700">₱{Number(p.amount).toLocaleString()}</td>
                        <td className="px-3 py-2 text-slate-600 capitalize">{p.payment_method || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </ContractFormSection>

          {/* ── ADDITIONAL FEES ── */}
          <ContractFormSection title="Additional Fees" description="Penalties, surcharges, and adjustments">
            <button
              onClick={() => setShowAddFeeModal(true)}
              className="w-full bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer mb-3 border border-amber-200"
            >
              <Plus className="w-4 h-4" /> Add Fee
            </button>
            {additionalFees.length === 0 ? (
              <div className="text-center py-4 text-xs text-slate-400">
                <DollarSign className="w-6 h-6 text-slate-200 mx-auto mb-1" />
                <p>No additional fees.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {additionalFees.map((fee) => (
                  <div key={fee.id} className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-center justify-between">
                    <div>
                      <span className="text-[9px] uppercase tracking-wider font-bold text-amber-600 block">{fee.fee_type}</span>
                      <span className="text-sm font-bold text-amber-900">₱{fee.amount.toLocaleString()}</span>
                      {fee.description && (
                        <p className="text-[10px] text-amber-700 mt-0.5">{fee.description}</p>
                      )}
                    </div>
                    <button
                      onClick={() => handleDeleteFee(fee.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                      title="Remove fee"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {(contract.additional_fees_total ?? 0) > 0 && (
                  <div className="bg-amber-100 border border-amber-300 rounded-xl p-3 text-center">
                    <span className="text-[9px] uppercase tracking-wider font-bold text-amber-700 block">Total Additional Fees</span>
                    <span className="text-base font-heading font-bold text-amber-900">₱{(contract.additional_fees_total ?? 0).toLocaleString()}</span>
                  </div>
                )}
              </div>
            )}
          </ContractFormSection>

          {/* ── RCC DETAILS ── */}
          <ContractFormSection title="RCC Details" description="Preparer information">
            <div className="grid grid-cols-2 gap-3 text-[11px]">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-slate-400 text-[9px] uppercase tracking-wider font-bold block">Prepared By</span>
                <span className="font-bold text-slate-900">{contract.preparedBy?.full_name || contract.prepared_by_name || '—'}</span>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-slate-400 text-[9px] uppercase tracking-wider font-bold block">Title</span>
                <span className="font-bold text-slate-900">{contract.prepared_by_title || contract.preparedBy?.title || '—'}</span>
              </div>
            </div>
          </ContractFormSection>

          {/* ── PRINT & DOCUMENTS ── */}
          {canPrint && (
            <ContractFormSection title="Print & Documents" description="Preview and print official forms">
              <div className="space-y-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-700">Cemetery Lot Rental Contract</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">Official MTO.F.004 form</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => window.open(`/api/contracts/${contract.id}/preview`, '_blank')}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Printer className="w-3 h-3" /> Print Preview
                    </button>
                    <button
                      onClick={() => window.open(`/api/contracts/${contract.id}/print`, '_blank')}
                      className="bg-white hover:bg-slate-50 text-slate-700 font-bold px-3 py-1.5 rounded-lg text-[11px] border border-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <FileText className="w-3 h-3" /> Download PDF
                    </button>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-700">AF-58 Burial Permit</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      {contract.burial_permit ? 'Permit has been issued' : 'Not yet issued'}
                    </p>
                  </div>
                  {contract.burial_permit ? (
                    <button
                      onClick={() => window.open(`/api/contracts/${contract.id}/burial-permit`, '_blank')}
                      className="bg-white hover:bg-slate-50 text-slate-700 font-bold px-3 py-1.5 rounded-lg text-[11px] border border-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Printer className="w-3 h-3" /> View Permit
                    </button>
                  ) : (
                    <button
                      onClick={async () => {
                        try {
                          const res = await window.axios.post(`/api/contracts/${contract.id}/burial-permit`);
                          if (res.data?.success) {
                            handleContractUpdate({ ...contract, burial_permit: res.data.data });
                            showToast('success', 'Burial permit generated.');
                          }
                        } catch {
                          showToast('error', 'Failed to generate burial permit.');
                        }
                      }}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <FileText className="w-3 h-3" /> Generate Permit
                    </button>
                  )}
                </div>
              </div>
            </ContractFormSection>
          )}
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 bg-white border-t border-slate-200 px-6 py-3 flex items-center justify-between">
          <button
            onClick={() => setShowDeleteConfirm(true)}
            className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
            title="Delete contract"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            onClick={onClose}
            className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold px-4 py-2 rounded-lg text-[11px] transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      {/* Payment Modal */}
      {showPaymentModal && (
        <RecordPaymentModal
          contract={contract}
          onClose={() => setShowPaymentModal(false)}
          onRecorded={() => {
            fetchPayments();
            window.axios.get('/api/contracts').then((res) => {
              if (res.data?.success) {
                const updated = res.data.data.find((c: Contract) => c.id === contract.id);
                if (updated) handleContractUpdate(updated);
              }
            });
          }}
        />
      )}

      {/* Plot Picker Modal */}
      {showPlotPicker && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center"><div className="animate-spin w-6 h-6 border-2 border-emerald-700 border-t-transparent rounded-full" /></div>}>
          <PlotPickerModal
            show={showPlotPicker}
            onConfirm={handlePlotAssigned}
            onCancel={() => setShowPlotPicker(false)}
          />
        </Suspense>
      )}

      {/* Renew Modal */}
      {showRenewModal && (
        <div className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 space-y-5 text-slate-900 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-blue-600" />
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div>
                <h3 className="text-lg font-heading italic font-bold text-slate-900">Renew Contract</h3>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                  Contract #{contract.contract_number || contract.id.slice(-8)}
                </p>
              </div>
              <button onClick={() => setShowRenewModal(false)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-800">
              <p className="font-bold">This will extend the contract for 10 years from today.</p>
              <p className="mt-1 text-blue-600">
                Current term: {contract.commencement_date ? new Date(contract.commencement_date).toLocaleDateString('en-PH', { year: 'numeric' }) : '—'}
                {' → '}
                {contract.expiration_date ? new Date(contract.expiration_date).toLocaleDateString('en-PH', { year: 'numeric' }) : '—'}
              </p>
              <p className="mt-1 font-bold">
                New term: {contract.expiration_date ? new Date(contract.expiration_date).getFullYear() : new Date().getFullYear()}
                {' → '}
                {contract.expiration_date ? new Date(contract.expiration_date).getFullYear() + 10 : new Date().getFullYear() + 10}
              </p>
            </div>

            {/* Plot capacity warning for renewal with new deceased */}
            {renewAddDeceased && plotCapacity && plotCapacity.available <= 0 && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="font-bold">Plot is at full capacity. Cannot add a new deceased person.</span>
              </div>
            )}
            {renewAddDeceased && plotCapacity && plotCapacity.available > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800">
                <span className="font-bold">Plot capacity: </span>
                {plotCapacity.occupied} of {plotCapacity.total} slots used · {plotCapacity.available} available
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700">Renewal Type</label>
              <div className="flex gap-3">
                <label className={`flex-1 p-3 rounded-xl border-2 cursor-pointer transition-all ${!renewAddDeceased ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                  <input type="radio" name="renewalType" checked={!renewAddDeceased} onChange={() => setRenewAddDeceased(false)} className="sr-only" />
                  <div className="text-xs font-bold text-slate-900">Renew Only</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">Extend term, no new deceased</div>
                </label>
                <label className={`flex-1 p-3 rounded-xl border-2 cursor-pointer transition-all ${renewAddDeceased ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                  <input type="radio" name="renewalType" checked={renewAddDeceased} onChange={() => setRenewAddDeceased(true)} className="sr-only" />
                  <div className="text-xs font-bold text-slate-900">Renew + New Deceased</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">Extend term and add a person</div>
                </label>
              </div>
            </div>

            {renewAddDeceased && (
              <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
                <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5" /> New Deceased Person
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase">First Name *</label>
                    <input type="text" value={renewDeceasedFirstName} onChange={(e) => setRenewDeceasedFirstName(e.target.value)} className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Last Name *</label>
                    <input type="text" value={renewDeceasedLastName} onChange={(e) => setRenewDeceasedLastName(e.target.value)} className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Middle Initial</label>
                    <input type="text" value={renewDeceasedMI} onChange={(e) => setRenewDeceasedMI(e.target.value)} className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" maxLength={5} />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Gender</label>
                    <select value={renewDeceasedGender} onChange={(e) => setRenewDeceasedGender(e.target.value)} className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500">
                      <option value="">—</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Date of Birth</label>
                    <input type="date" value={renewDeceasedDOB} onChange={(e) => setRenewDeceasedDOB(e.target.value)} className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Date of Death *</label>
                    <input type="date" value={renewDeceasedDOD} onChange={(e) => setRenewDeceasedDOD(e.target.value)} className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500" />
                  </div>
                </div>
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <button onClick={() => setShowRenewModal(false)} className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer">Cancel</button>
              <button
                onClick={handleRenew}
                disabled={renewLoading || (renewAddDeceased && (!renewDeceasedFirstName || !renewDeceasedLastName || !renewDeceasedDOD)) || (renewAddDeceased && plotCapacity !== null && plotCapacity.available <= 0)}
                className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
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
            <div className="w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center mx-auto text-rose-600">
              <AlertTriangle className="w-6 h-6" />
            </div>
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

      {/* Add Fee Modal */}
      {showAddFeeModal && (
        <div className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl relative">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-amber-500 rounded-t-3xl" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-heading italic font-bold text-slate-900">Add Fee</h3>
              <button onClick={() => setShowAddFeeModal(false)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase">Fee Type</label>
                <select
                  value={feeType}
                  onChange={(e) => setFeeType(e.target.value)}
                  className="w-full mt-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-amber-500"
                >
                  <option value="penalty">Penalty</option>
                  <option value="surcharge">Surcharge</option>
                  <option value="adjustment">Adjustment</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase">Amount (₱) *</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={feeAmount}
                  onChange={(e) => setFeeAmount(e.target.value)}
                  placeholder="0.00"
                  required
                  className="w-full mt-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase">Description</label>
                <input
                  type="text"
                  value={feeDescription}
                  onChange={(e) => setFeeDescription(e.target.value)}
                  placeholder="Optional reason for this fee"
                  className="w-full mt-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setShowAddFeeModal(false)} className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer">Cancel</button>
              <button
                onClick={handleAddFee}
                disabled={feeSubmitting || !feeAmount || parseFloat(feeAmount) <= 0}
                className="flex-1 bg-amber-600 hover:bg-amber-500 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {feeSubmitting ? <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" /> : <DollarSign className="w-4 h-4" />}
                {feeSubmitting ? 'Adding...' : 'Add Fee'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed top-5 right-5 z-[70] flex items-center gap-2.5 bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-2xl text-xs font-bold text-slate-800">
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
