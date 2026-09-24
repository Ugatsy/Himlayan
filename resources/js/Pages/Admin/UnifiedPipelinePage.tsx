import React, { useEffect, useMemo, useState, useRef } from 'react';
import { router } from '@inertiajs/react';
import {
  Search,
  Filter,
  FileText,
  MapPin,
  CheckCircle2,
  Printer,
  Edit,
  Trash2,
  AlertTriangle,
  X,
  MessageSquare,
  Clock,
  BadgeCheck,
  ChevronDown,
  Eye,
  Plus,
} from 'lucide-react';
import AdminLayout from '@/Layouts/AdminLayout';
import CemeteryLotRentalContract from '@/Components/Admin/CemeteryLotRentalContract';
import { formatClientName } from '@/lib/clientFormat';
import type { Contract, Inquiry, Plot, Client } from '@/types';

// ────────────────────────────────────────────────────────────────
// Unified item shape: both inquiries and contracts map to this
// ────────────────────────────────────────────────────────────────
type PipelineStatus = 'inquiry' | 'processing' | 'approved';

interface PipelineItem {
  id: string;
  source: 'inquiry' | 'contract';
  status: PipelineStatus;
  // Identity
  personName: string;
  contactNumber: string;
  // Plot
  plotNumber: string;
  section: string;
  cemeteryName: string;
  // Financial
  totalAmount: number;
  amountPaid: number;
  balance: number;
  // Dates
  createdAt: string;
  inquiryDate?: string;
  contractDate?: string;
  // Approval
  approvedByTreasurer: boolean;
  approvedByMayor: boolean;
  // Metadata
  contractNumber?: string;
  contractType?: string;
  deceasedName?: string;
  lotType?: string;
  // Raw data for actions
  raw: Inquiry | Contract;
}

const STATUS_CONFIG: Record<PipelineStatus, { label: string; color: string; bg: string; border: string }> = {
  inquiry: { label: 'Inquiry', color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200' },
  processing: { label: 'Processing', color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200' },
  approved: { label: 'Approved', color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200' },
};

// ────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────
const formatPeso = (v: number) => `₱${v.toLocaleString()}`;
const toDateInput = (d?: string | null): string => (d ? d.slice(0, 10) : '');

const resolveInquiryStatus = (inq: Inquiry): PipelineStatus => {
  if (inq.status === 'approved' || inq.status === 'completed') return 'approved';
  return 'inquiry';
};

const resolveContractStatus = (ctr: Contract): PipelineStatus => {
  if (ctr.status === 'approved' || ctr.status === 'released' || ctr.status === 'active' || ctr.status === 'completed') return 'approved';
  return 'processing';
};

const mapInquiry = (inq: Inquiry): PipelineItem => ({
  id: inq.id,
  source: 'inquiry',
  status: resolveInquiryStatus(inq),
  personName: inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ') || 'N/A',
  contactNumber: inq.contact_number || inq.client?.contact_number || '',
  plotNumber: inq.plot?.plot_number || '—',
  section: inq.plot?.section || '—',
  cemeteryName: inq.cemetery_name || '—',
  totalAmount: inq.quoted_price ?? 0,
  amountPaid: 0,
  balance: inq.quoted_price ?? 0,
  createdAt: inq.created_at || '',
  inquiryDate: inq.inquiry_date,
  approvedByTreasurer: false,
  approvedByMayor: false,
  deceasedName: inq.deceased_name || '',
  lotType: inq.lot_type || '',
  raw: inq,
});

const mapContract = (ctr: Contract): PipelineItem => ({
  id: ctr.id,
  source: 'contract',
  status: resolveContractStatus(ctr),
  personName: formatClientName(ctr.client) || 'N/A',
  contactNumber: ctr.client?.contact_number || '',
  plotNumber: ctr.plot?.plot_number || '—',
  section: ctr.plot?.section || '—',
  cemeteryName: ctr.location || '—',
  totalAmount: ctr.total_amount ?? 0,
  amountPaid: ctr.amount_paid ?? 0,
  balance: ctr.balance_remaining ?? 0,
  createdAt: ctr.created_at || '',
  contractDate: ctr.contract_date,
  approvedByTreasurer: !!ctr.approved_by_treasurer_at,
  approvedByMayor: !!ctr.approved_by_mayor_at,
  contractNumber: ctr.contract_number,
  contractType: ctr.contract_type,
  deceasedName: ctr.deceased_record?.full_name || ctr.deceased_name_new || '',
  lotType: ctr.lot_type || '',
  raw: ctr,
});

// ────────────────────────────────────────────────────────────────
// Page component
// ────────────────────────────────────────────────────────────────
export default function UnifiedPipelinePage() {
  // Data
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PipelineStatus>('all');

  // Modals
  const [selectedContract, setSelectedContract] = useState<Contract | null>(null);
  const [editingContract, setEditingContract] = useState<Contract | null>(null);
  const [deletingItem, setDeletingItem] = useState<{ id: string; source: 'inquiry' | 'contract' } | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Data fetching ──
  const fetchAll = async () => {
    setLoading(true);
    try {
      const [inqRes, ctrRes] = await Promise.all([
        window.axios.get('/api/inquiries').catch(() => ({ data: { success: false, data: [] } })),
        window.axios.get('/api/contracts').catch(() => ({ data: { success: false, data: [] } })),
      ]);
      if (inqRes.data?.success) setInquiries(inqRes.data.data || []);
      if (ctrRes.data?.success) setContracts(ctrRes.data.data || []);
    } catch {
      // partial loads are fine
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchAll(); }, []);

  // ── Map to unified items ──
  const allItems = useMemo(() => {
    const inqItems = inquiries.map(mapInquiry);
    const ctrItems = contracts.map(mapContract);
    return [...inqItems, ...ctrItems].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [inquiries, contracts]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return allItems.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (q) {
        const haystack = [item.personName, item.contactNumber, item.plotNumber, item.section, item.cemeteryName, item.contractNumber, item.deceasedName].filter(Boolean).join(' ').toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [allItems, search, statusFilter]);

  // ── Counts ──
  const counts = useMemo(() => ({
    all: allItems.length,
    inquiry: allItems.filter((i) => i.status === 'inquiry').length,
    processing: allItems.filter((i) => i.status === 'processing').length,
    approved: allItems.filter((i) => i.status === 'approved').length,
  }), [allItems]);

  // ── Actions ──
  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  };

  const handleApproveInquiry = async (item: PipelineItem) => {
    if (item.source !== 'inquiry') return;
    try {
      const res = await window.axios.post(`/api/inquiries/${item.id}/create-contract`);
      if (res.data?.success && res.data.data?.id) {
        showToast('success', 'Inquiry converted to draft contract');
        fetchAll();
      }
    } catch {
      showToast('error', 'Failed to create contract from inquiry');
    }
  };

  const handleOpenDeedPreview = (item: PipelineItem) => {
    if (item.source === 'contract') {
      setSelectedContract(item.raw as Contract);
    }
  };

  const handleEditDeed = (item: PipelineItem) => {
    if (item.source === 'contract') {
      setEditingContract(item.raw as Contract);
    }
  };

  const handleDelete = async () => {
    if (!deletingItem) return;
    try {
      if (deletingItem.source === 'inquiry') {
        await window.axios.delete(`/api/inquiries/${deletingItem.id}`);
      } else {
        await window.axios.delete(`/api/contracts/${deletingItem.id}`);
      }
      showToast('success', 'Record deleted');
      setDeletingItem(null);
      fetchAll();
    } catch {
      showToast('error', 'Failed to delete record');
    }
  };

  const handleApproveTreasurer = async (ctr: Contract) => {
    try {
      await window.axios.post(`/api/contracts/${ctr.id}/approve-treasurer`);
      showToast('success', 'Treasurer approval recorded');
      setSelectedContract(null);
      fetchAll();
    } catch {
      showToast('error', 'Failed to record approval');
    }
  };

  const handleApproveMayor = async (ctr: Contract) => {
    try {
      await window.axios.post(`/api/contracts/${ctr.id}/approve-mayor`);
      showToast('success', 'Mayor approval recorded');
      setSelectedContract(null);
      fetchAll();
    } catch {
      showToast('error', 'Failed to record approval');
    }
  };

  // ────────────────────────────────────────────────────────────────
  // Render
  // ────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 border border-slate-200/80 rounded-3xl shadow-xs">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">Pipeline</span>
          <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Unified Inquiry &amp; Contract Pipeline</h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Track reservations from initial inquiry through processing to approved contracts.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative flex-1 md:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, plot, section…"
              className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-emerald-600"
            />
          </div>
        </div>
      </div>

      {/* Status filter tabs */}
      <div className="flex gap-2 flex-wrap">
        {(['all', 'inquiry', 'processing', 'approved'] as const).map((key) => {
          const cfg = key === 'all' ? { label: 'All', color: 'text-slate-700', bg: 'bg-slate-100', border: 'border-slate-300' } : STATUS_CONFIG[key];
          const isActive = statusFilter === key;
          return (
            <button
              key={key}
              onClick={() => setStatusFilter(key)}
              className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                isActive
                  ? `${cfg.bg} ${cfg.color} ${cfg.border} shadow-sm`
                  : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
              }`}
            >
              {cfg.label}
              <span className="ml-1.5 text-[10px] opacity-70">({counts[key]})</span>
            </button>
          );
        })}
      </div>

      {/* Main table */}
      <div className="bg-white border border-slate-200/80 rounded-3xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-slate-500 text-xs">
            <div className="animate-spin w-5 h-5 border-2 border-emerald-700 border-t-transparent rounded-full mx-auto mb-3" />
            <p className="font-semibold text-slate-400">Loading pipeline…</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-16 text-center text-slate-400 text-xs space-y-2">
            <FileText className="w-10 h-10 text-slate-200 mx-auto" />
            <p className="font-bold text-slate-500">No items match the active filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-600 font-semibold">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                <tr>
                  <th className="p-4 pl-6">Status</th>
                  <th className="p-4">Person / Client</th>
                  <th className="p-4">Plot</th>
                  <th className="p-4">Cemetery</th>
                  <th className="p-4">Financial</th>
                  <th className="p-4">Date</th>
                  <th className="p-4">Approvals</th>
                  <th className="p-4 text-right pr-6">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => {
                  const st = STATUS_CONFIG[item.status];
                  return (
                    <tr key={`${item.source}-${item.id}`} className="hover:bg-slate-50/50 transition-colors">
                      {/* Status badge */}
                      <td className="p-4 pl-6">
                        <span className={`px-2.5 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${st.bg} ${st.color} ${st.border}`}>
                          {st.label}
                        </span>
                        {item.source === 'contract' && item.contractNumber && (
                          <span className="block text-[9px] font-mono text-slate-400 mt-0.5">{item.contractNumber}</span>
                        )}
                      </td>

                      {/* Person */}
                      <td className="p-4">
                        <div className="font-bold text-slate-900 text-sm">{item.personName}</div>
                        <div className="text-[10px] text-slate-400 font-medium mt-0.5">
                          {item.contactNumber && `📞 ${item.contactNumber}`}
                        </div>
                        {item.deceasedName && (
                          <div className="text-[10px] text-slate-400 font-medium mt-0.5">
                            Deceased: {item.deceasedName}
                          </div>
                        )}
                      </td>

                      {/* Plot */}
                      <td className="p-4 text-slate-800 font-bold">
                        <div className="flex items-center gap-1.5 text-emerald-800">
                          <MapPin className="w-3.5 h-3.5" />
                          <span>Lot #{item.plotNumber} (Sec {item.section})</span>
                        </div>
                        {item.lotType && (
                          <span className="text-[10px] text-slate-400 font-medium capitalize">{item.lotType}</span>
                        )}
                      </td>

                      {/* Cemetery */}
                      <td className="p-4 text-slate-600 font-bold text-[11px]">
                        {item.cemeteryName}
                      </td>

                      {/* Financial */}
                      <td className="p-4 space-y-0.5">
                        {item.totalAmount > 0 ? (
                          <>
                            <div className="text-slate-900 font-bold">Total: {formatPeso(item.totalAmount)}</div>
                            <div className="flex gap-2 text-[10px] font-medium text-slate-500">
                              <span>Paid: <span className="font-bold text-emerald-700">{formatPeso(item.amountPaid)}</span></span>
                              <span>Bal: <span className="font-bold text-amber-700">{formatPeso(item.balance)}</span></span>
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-400 italic">No quote yet</span>
                        )}
                      </td>

                      {/* Date */}
                      <td className="p-4 text-[10px] text-slate-500 font-medium">
                        {item.inquiryDate
                          ? new Date(item.inquiryDate).toLocaleDateString()
                          : item.contractDate
                            ? new Date(item.contractDate).toLocaleDateString()
                            : item.createdAt
                              ? new Date(item.createdAt).toLocaleDateString()
                              : '—'}
                      </td>

                      {/* Approvals (contracts only) */}
                      <td className="p-4">
                        {item.source === 'contract' ? (
                          <div className="flex flex-col gap-1">
                            <span className={`inline-flex items-center gap-1 pl-2 pr-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${item.approvedByTreasurer ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                              Treasurer {item.approvedByTreasurer ? '✓' : '—'}
                            </span>
                            <span className={`inline-flex items-center gap-1 pl-2 pr-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${item.approvedByMayor ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                              Mayor {item.approvedByMayor ? '✓' : '—'}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[9px] text-slate-400 italic">—</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="p-4 text-right pr-6 space-x-1.5 whitespace-nowrap">
                        {item.source === 'inquiry' && (
                          <button
                            onClick={() => handleApproveInquiry(item)}
                            title="Convert to draft contract"
                            className="p-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors cursor-pointer inline-flex shadow-sm"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {item.source === 'contract' && (
                          <>
                            <button
                              onClick={() => item.source === 'contract' && window.open(`/api/contracts/${item.id}/preview`, '_blank')}
                              title="Print Preview"
                              className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-950 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleEditDeed(item)}
                              title="Edit Deed Specifications"
                              className="p-1.5 bg-slate-50 hover:bg-amber-50 text-slate-600 hover:text-amber-800 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}

                        <button
                          onClick={() => setDeletingItem({ id: item.id, source: item.source })}
                          title="Delete Record"
                          className="p-1.5 bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ─── MODAL: Deed Preview ─── */}
      {selectedContract && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto shadow-2xl relative">
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-200 px-6 py-4 flex items-center justify-between">
              <div>
                <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">MTO.F.004</span>
                <h2 className="text-lg font-heading italic font-bold text-slate-900">Cemetery Lot Rental Contract</h2>
              </div>
              <button onClick={() => setSelectedContract(null)} className="p-1.5 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="p-6">
              <CemeteryLotRentalContract contract={selectedContract} />
              <div className="mt-6 border-t border-slate-200 pt-4 space-y-3">
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                  <span className="text-slate-500 font-bold block uppercase text-[10px]">Approvals</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
                      <div>
                        <span className="text-slate-500 block text-[10px] uppercase font-bold">Treasurer</span>
                        <span className="font-bold text-slate-900 text-xs">{selectedContract.approved_by_treasurer_at ? new Date(selectedContract.approved_by_treasurer_at).toLocaleString() : 'Not yet signed'}</span>
                      </div>
                      <button
                        onClick={() => handleApproveTreasurer(selectedContract)}
                        disabled={!!selectedContract.approved_by_treasurer_at}
                        className={`shrink-0 w-7 h-7 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer ${selectedContract.approved_by_treasurer_at ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-300 text-slate-400 hover:border-emerald-500 hover:text-emerald-600'}`}
                      >
                        {selectedContract.approved_by_treasurer_at ? <BadgeCheck className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
                      <div>
                        <span className="text-slate-500 block text-[10px] uppercase font-bold">Mayor</span>
                        <span className="font-bold text-slate-900 text-xs">{selectedContract.approved_by_mayor_at ? new Date(selectedContract.approved_by_mayor_at).toLocaleString() : 'Not yet signed'}</span>
                      </div>
                      <button
                        onClick={() => handleApproveMayor(selectedContract)}
                        disabled={!!selectedContract.approved_by_mayor_at || !selectedContract.approved_by_treasurer_at}
                        className={`shrink-0 w-7 h-7 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer disabled:cursor-default ${selectedContract.approved_by_mayor_at ? 'bg-sky-600 border-sky-600 text-white' : selectedContract.approved_by_treasurer_at ? 'bg-white border-slate-300 text-slate-400 hover:border-sky-500 hover:text-sky-600' : 'bg-white border-slate-200 text-slate-200'}`}
                      >
                        {selectedContract.approved_by_mayor_at ? <BadgeCheck className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex gap-3 mt-4">
                <button
                  onClick={() => selectedContract && window.open(`/api/contracts/${selectedContract.id}/preview`, '_blank')}
                  className="flex-1 min-w-[140px] bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Preview</span>
                </button>
                <button
                  onClick={() => setSelectedContract(null)}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold px-6 py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── MODAL: Delete Confirm ─── */}
      {deletingItem && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-sm w-full p-6 space-y-4 text-slate-900 shadow-2xl relative text-center">
            <div className="w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center mx-auto text-rose-600">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900">Delete Record?</h3>
              <p className="text-xs text-slate-500 font-medium">
                This will permanently delete this {deletingItem.source === 'inquiry' ? 'inquiry' : 'contract'} record.
              </p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button onClick={() => setDeletingItem(null)} className="w-1/2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2 rounded-xl text-xs">
                Cancel
              </button>
              <button onClick={handleDelete} className="w-1/2 bg-rose-600 hover:bg-rose-500 text-white font-bold py-2 rounded-xl text-xs transition-all active:scale-95">
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Toast ─── */}
      {toast && (
        <div className="fixed top-5 right-5 z-[60] flex items-center gap-2.5 bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-2xl text-xs font-bold text-slate-800">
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

UnifiedPipelinePage.layout = (page: React.ReactNode) => <AdminLayout>{page}</AdminLayout>;
