import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  AlertTriangle,
  MapPin,
  CheckCircle2,
  ScrollText,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { usePage, router } from '@inertiajs/react';
import { Contract, Inquiry } from '@/types';
import { formatClientName } from '@/lib/clientFormat';
import RccLayout from '@/Layouts/RccLayout';
import DeceasedRecordsContent from '@/Components/Admin/DeceasedRecordsContent';
import ContractWorkspace from '@/Components/Contracts/ContractWorkspace';
import CreateContractModal from '@/Components/Contracts/CreateContractModal';
import RenewalsTable from '@/Components/Contracts/RenewalsTable';
import RenewalPanel from '@/Components/Contracts/RenewalPanel';
import NextActionBadge from '@/Components/Contracts/NextActionBadge';

const CONTRACT_STATUS_BADGE: Record<string, { label: string; className: string }> = {
  draft: { label: 'Draft', className: 'bg-slate-100 text-slate-600 border border-slate-300' },
  permit_issued: { label: 'Permit Issued', className: 'bg-violet-50 text-violet-700 border border-violet-200' },
  rental_computed: { label: 'Rental Computed', className: 'bg-sky-50 text-sky-700 border border-sky-200' },
  paid: { label: 'Paid', className: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  pending_approval: { label: 'Pending Approval', className: 'bg-amber-50 text-amber-700 border border-amber-200' },
  approved: { label: 'Approved', className: 'bg-blue-50 text-blue-700 border border-blue-200' },
  released: { label: 'Released', className: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  cancelled: { label: 'Cancelled', className: 'bg-rose-50 text-rose-700 border border-rose-200' },
  for_plot_assignment: { label: 'For Plot Assignment', className: 'bg-amber-50 text-amber-700 border border-amber-200' },
};

const TERM_STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  active: { label: 'Active', className: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  expiring_soon: { label: 'Expiring Soon', className: 'bg-amber-50 text-amber-700 border border-amber-200' },
  expired: { label: 'Expired', className: 'bg-rose-50 text-rose-700 border border-rose-200' },
  renewed: { label: 'Renewed', className: 'bg-blue-50 text-blue-700 border border-blue-200' },
};

type RenewalFilterKey = 'all' | 'expiring' | 'expired' | 'ready' | 'locked' | 'unreminded' | 'noemail';

const RENEWAL_FILTER_CONFIG: { key: RenewalFilterKey; label: string; color: string; bg: string; border: string }[] = [
  { key: 'all', label: 'All', color: 'text-slate-700', bg: 'bg-slate-100', border: 'border-slate-300' },
  { key: 'expiring', label: 'Expiring Soon', color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200' },
  { key: 'expired', label: 'Expired', color: 'text-rose-700', bg: 'bg-rose-50', border: 'border-rose-200' },
  { key: 'ready', label: 'Ready to Renew', color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200' },
  { key: 'locked', label: 'Locked', color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200' },
  { key: 'unreminded', label: 'Not Yet Reminded', color: 'text-sky-700', bg: 'bg-sky-50', border: 'border-sky-200' },
  { key: 'noemail', label: 'No Email on File', color: 'text-violet-700', bg: 'bg-violet-50', border: 'border-violet-200' },
];

/** Renewals module membership: non-cancelled, term expiring soon or already expired. */
const needsRenewal = (c: Contract): boolean =>
  c.status !== 'cancelled' && (c.term_status === 'expiring_soon' || c.term_status === 'expired');

/** Chip filter — reads server-computed fields only (can_renew, gate date, reminder, client email). */
const matchesRenewalFilter = (c: Contract, key: RenewalFilterKey): boolean => {
  switch (key) {
    case 'expiring': return c.term_status === 'expiring_soon';
    case 'expired': return c.term_status === 'expired';
    case 'ready': return Boolean(c.can_renew);
    case 'locked': {
      const gate = c.renewal_available_at;
      return gate !== null && gate !== undefined && gate > new Date().toISOString().slice(0, 10);
    }
    case 'unreminded': return !c.renewal_email;
    case 'noemail': return !c.client?.email;
    default: return true;
  }
};

export default function ContractsPage() {
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<'contracts' | 'deceased' | 'renewal'>('contracts');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [renewalFilter, setRenewalFilter] = useState<RenewalFilterKey>('all');

  // Workspace state
  const [openContractId, setOpenContractId] = useState<string | null>(null);
  const [openRenewalId, setOpenRenewalId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const openContract = openContractId ? contracts.find((c) => c.id === openContractId) ?? null : null;
  const openRenewal = openRenewalId ? contracts.find((c) => c.id === openRenewalId) ?? null : null;

  const fetchContracts = async () => {
    setLoading(true);
    try {
      const res = await window.axios.get('/api/contracts');
      if (res.data?.success) setContracts(res.data.data);
    } catch (err) {
      console.error('Error fetching contracts:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchInquiries = async () => {
    try {
      const res = await window.axios.get('/api/inquiries');
      if (res.data?.success) setInquiries(res.data.data);
    } catch (err) {
      console.error('Error fetching inquiries:', err);
    }
  };

  useEffect(() => {
    fetchContracts();
    fetchInquiries();
    return () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); };
  }, []);

  // Deep-link support (?contract= or ?workspace=)
  const { url } = usePage();
  useEffect(() => {
    const params = new URL(url, window.location.origin).searchParams;
    const targetId = params.get('contract') ?? params.get('workspace');
    if (!targetId) return;
    const search = new URLSearchParams(window.location.search);
    search.delete('contract');
    search.delete('workspace');
    search.delete('open');
    const qs = search.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    const target = contracts.find((c) => c.id === targetId);
    if (target) setOpenContractId(target.id);
  }, [url, contracts]);

  // Filter logic
  type UnifiedRow =
    | { source: 'contract'; data: Contract }
    | { source: 'inquiry'; data: Inquiry };

  const filtered = useMemo<UnifiedRow[]>(() => {
    const rows: UnifiedRow[] = [];
    const wantsInquiries = activeTab === 'contracts' && (statusFilter === 'all' || statusFilter === 'inquiry');
    if (wantsInquiries) {
      inquiries.forEach((inq) => {
        const personName = inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ') || 'N/A';
        const matchesSearch =
          personName.toLowerCase().includes(search.toLowerCase()) ||
          (inq.contact_number || '').includes(search) ||
          (inq.plot?.plot_number || '').toLowerCase().includes(search.toLowerCase());
        if (matchesSearch) rows.push({ source: 'inquiry', data: inq });
      });
    }
    contracts.forEach((c) => {
      if (activeTab === 'renewal') {
        // Renewals module tab: term expiring soon or already expired,
        // narrowed further by the renewal chip filter.
        if (!needsRenewal(c)) return;
        if (!matchesRenewalFilter(c, renewalFilter)) return;
      } else {
        if (statusFilter === 'inquiry') return;
        const groupedStatus =
          c.status === 'cancelled' ? 'cancelled'
          : c.status === 'for_plot_assignment' ? 'plot'
          : c.status === 'draft' && !c.plot_id ? 'plot'
          : c.status === 'draft' ? 'contract'
          : c.status === 'permit_issued' || c.status === 'rental_computed' ? 'payment'
          : c.status === 'paid' ? 'print'
          : c.status === 'pending_approval' ? 'approval'
          : c.status === 'approved' || c.status === 'released' ? 'release'
          : 'contract';
        if (statusFilter !== 'all' && groupedStatus !== statusFilter) return;
      }
      const matchesSearch =
        (c.contract_number || '').toLowerCase().includes(search.toLowerCase()) ||
        (formatClientName(c.client) || '').toLowerCase().includes(search.toLowerCase()) ||
        (c.client?.contact_number || '').includes(search) ||
        (c.plot?.plot_number || '').toLowerCase().includes(search.toLowerCase());
      if (matchesSearch) rows.push({ source: 'contract', data: c });
    });
    return rows;
  }, [contracts, inquiries, search, statusFilter, renewalFilter, activeTab]);

  // Renewals table rows: renewal tab is contract-only (inquiries never renew).
  const renewalContracts = useMemo<Contract[]>(() => {
    if (activeTab !== 'renewal') return [];
    const rows: Contract[] = [];
    filtered.forEach((r) => {
      if (r.source === 'contract') rows.push(r.data);
    });
    return rows;
  }, [filtered, activeTab]);

  const statusCounts = useMemo(() => {
    const c = { all: contracts.length + inquiries.length, inquiry: 0, contract: 0, plot: 0, payment: 0, print: 0, approval: 0, release: 0, cancelled: 0 };
    inquiries.forEach(() => { c.inquiry++; });
    contracts.forEach((row) => {
      if (row.status === 'cancelled') c.cancelled++;
      else if (row.status === 'for_plot_assignment') c.plot++;
      else if (row.status === 'draft' && !row.plot_id) c.plot++;
      else if (row.status === 'draft') c.contract++;
      else if (row.status === 'permit_issued' || row.status === 'rental_computed') c.payment++;
      else if (row.status === 'paid') c.print++;
      else if (row.status === 'pending_approval') c.approval++;
      else if (row.status === 'approved' || row.status === 'released') c.release++;
      else c.contract++;
    });
    return c;
  }, [contracts, inquiries]);

  // Renewal chip counts over the full renewals set (search-independent,
  // matching how the contracts status tabs count).
  const renewalCounts = useMemo(() => {
    const counts: Record<RenewalFilterKey, number> = {
      all: 0, expiring: 0, expired: 0, ready: 0, locked: 0, unreminded: 0, noemail: 0,
    };
    contracts.forEach((c) => {
      if (!needsRenewal(c)) return;
      counts.all++;
      RENEWAL_FILTER_CONFIG.forEach(({ key }) => {
        if (key !== 'all' && matchesRenewalFilter(c, key)) counts[key]++;
      });
    });
    return counts;
  }, [contracts]);

  const STATUS_TAB_CONFIG: Record<string, { label: string; color: string; bg: string; border: string }> = {
    all: { label: 'All', color: 'text-slate-700', bg: 'bg-slate-100', border: 'border-slate-300' },
    inquiry: { label: 'Inquiry', color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200' },
    contract: { label: 'Contract', color: 'text-slate-700', bg: 'bg-slate-100', border: 'border-slate-300' },
    plot: { label: 'Plot', color: 'text-violet-700', bg: 'bg-violet-50', border: 'border-violet-200' },
    payment: { label: 'Payment', color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200' },
    print: { label: 'Print', color: 'text-sky-700', bg: 'bg-sky-50', border: 'border-sky-200' },
    approval: { label: 'Approval', color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200' },
    release: { label: 'Release', color: 'text-emerald-800', bg: 'bg-emerald-100', border: 'border-emerald-300' },
    cancelled: { label: 'Cancelled', color: 'text-rose-700', bg: 'bg-rose-50', border: 'border-rose-200' },
  };

  const handleContractUpdated = (updated: Contract) => {
    setContracts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleContractDeleted = (id: string) => {
    setContracts((prev) => prev.filter((c) => c.id !== id));
  };

  return (
    <div className="space-y-6">
      {/* Module Tabs + Create Button */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex gap-2">
          {([
            { key: 'contracts' as const, label: 'Contracts', icon: FileText },
            { key: 'renewal' as const, label: 'Renewals', icon: RefreshCw },
            { key: 'deceased' as const, label: 'Deceased Records', icon: ScrollText },
          ]).map(({ key, label, icon: Icon }) => {
            const isActive = activeTab === key;
            return (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-2 ${
                  isActive
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                    : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <button
          onClick={() => setShowCreateModal(true)}
          className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95 shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Create Contract</span>
        </button>
      </div>

      {(activeTab === 'contracts' || activeTab === 'renewal') && (
      <>
      {/* Search */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs flex flex-col lg:flex-row items-center justify-between gap-4">
        <div className="relative flex-1 md:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search contract #, owner, phone, or plot..."
            className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-emerald-600"
          />
        </div>
        {activeTab === 'renewal' && (
          <p className="text-xs text-slate-500 font-semibold">
            Contracts whose term expires soon or has already expired.
          </p>
        )}
      </div>

      {/* Renewals chip filters */}
      {activeTab === 'renewal' && (
      <div className="flex gap-2 flex-wrap">
        {RENEWAL_FILTER_CONFIG.map(({ key, label, color, bg, border }) => {
          const isActive = renewalFilter === key;
          return (
            <button
              key={key}
              onClick={() => setRenewalFilter(key)}
              className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                isActive
                  ? `${bg} ${color} ${border} shadow-sm`
                  : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
              }`}
            >
              {label}
              <span className="ml-1.5 text-[10px] opacity-70">({renewalCounts[key]})</span>
            </button>
          );
        })}
      </div>
      )}

      {activeTab === 'contracts' && (
      <div className="flex gap-2 flex-wrap">
        {(['all', 'inquiry', 'contract', 'plot', 'payment', 'print', 'approval', 'release', 'cancelled'] as const).map((key) => {
          const cfg = STATUS_TAB_CONFIG[key];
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
              <span className="ml-1.5 text-[10px] opacity-70">({statusCounts[key]})</span>
            </button>
          );
        })}
      </div>
      )}

      {/* Main Table — Contracts module tab */}
      {activeTab === 'contracts' && (
      <div className="bg-white border border-slate-200/80 rounded-3xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-slate-500 text-xs">
            <div className="animate-spin w-5 h-5 border-2 border-emerald-700 border-t-transparent rounded-full mx-auto mb-3" />
            <p className="font-semibold text-slate-400">Loading contracts...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-16 text-center text-slate-400 text-xs space-y-2">
            <FileText className="w-10 h-10 text-slate-200 mx-auto" />
            <p className="font-bold text-slate-500">No contracts match the active criteria.</p>
          </div>
        ) : (
          <>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-600 font-semibold">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                <tr>
                  <th className="p-4 pl-6">Status</th>
                  <th className="p-4">Person / Client</th>
                  <th className="p-4">Plot</th>
                  <th className="p-4">Financial</th>
                  <th className="p-4">Term</th>
                  <th className="p-4">Next Action</th>
                  <th className="p-4 text-right pr-6">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((row) => {
                  if (row.source === 'inquiry') {
                    const inq = row.data;
                    const personName = inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ') || 'N/A';
                    const deceasedName = [inq.deceased_last_name, inq.deceased_first_name].filter(Boolean).join(', ') || '—';
                    return (
                      <tr key={`inq-${inq.id}`} className="hover:bg-slate-50/50 transition-colors">
                        <td className="p-4 pl-6">
                          <span className="px-2.5 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-blue-50 text-blue-700 border-blue-200">
                            Inquiry
                          </span>
                        </td>
                        <td className="p-4">
                          <div className="font-bold text-slate-900 text-sm">{personName}</div>
                          <span className="text-[10px] text-slate-400 font-medium">{inq.contact_number}</span>
                          {deceasedName !== '—' && (
                            <span className="block text-[10px] text-slate-500 font-medium mt-0.5">Deceased: {deceasedName}</span>
                          )}
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-1.5 text-emerald-800">
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span className="font-bold">Lot #{inq.plot?.plot_number || '—'} (Sec {inq.plot?.section || '—'})</span>
                          </div>
                        </td>
                        <td className="p-4">
                          <div className="text-slate-900 font-bold">₱{(inq.quoted_price ?? 0).toLocaleString()}</div>
                          <div className="text-[10px] font-medium text-slate-500">{inq.lot_type || '—'} · {inq.lot_count || 1} lot(s)</div>
                        </td>
                        <td className="p-4 text-slate-800 text-xs">
                          {inq.inquiry_date ? new Date(inq.inquiry_date).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
                        </td>
                        <td className="p-4">
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-blue-50 text-blue-700 border-blue-200">
                            Convert to Contract
                          </span>
                        </td>
                        <td className="p-4 text-right pr-6 space-x-1.5 whitespace-nowrap">
                          <button
                            onClick={() => router.get('/rcc/contracts/create', { inquiry_id: inq.id })}
                            className="p-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors cursor-pointer inline-flex shadow-sm"
                            title="Create Contract from Inquiry"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={async () => {
                              if (!confirm('Delete this inquiry?')) return;
                              try {
                                await window.axios.delete(`/api/inquiries/${inq.id}`);
                                fetchInquiries();
                              } catch { /* ignore */ }
                            }}
                            className="p-1.5 bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                            title="Delete Inquiry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  }

                  const c = row.data;
                  const plotAssigned = Boolean(c.plot_id || c.plot);
                  return (
                    <tr
                      key={c.id}
                      className="hover:bg-slate-50/50 transition-colors cursor-pointer"
                      onClick={() => setOpenContractId(c.id)}
                    >
                      <td className="p-4 pl-6">
                        <span className={`px-2.5 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${CONTRACT_STATUS_BADGE[c.status]?.className ?? 'bg-slate-100 text-slate-600 border-slate-300'}`}>
                          {CONTRACT_STATUS_BADGE[c.status]?.label ?? c.status}
                        </span>
                        <span className="block text-[9px] font-mono text-slate-400 mt-0.5">{c.contract_number}</span>
                      </td>
                      <td className="p-4">
                        <div className="font-bold text-slate-900 text-sm">{formatClientName(c.client) || 'N/A'}</div>
                        <span className="text-[10px] text-slate-400 font-medium">{c.client?.contact_number}</span>
                      </td>
                      <td className="p-4">
                        <div className="flex items-center gap-1.5 text-emerald-800">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          {plotAssigned ? (
                            <span className="font-bold">Lot #{c.plot?.plot_number} (Sec {c.plot?.section})</span>
                          ) : (
                            <span className="italic text-amber-600 font-medium">Not Assigned</span>
                          )}
                        </div>
                      </td>
                      <td className="p-4 space-y-0.5">
                        <div className="text-slate-900 font-bold">₱{(c.total_amount || 0).toLocaleString()}</div>
                        <div className="flex gap-2 text-[10px] font-medium text-slate-500">
                          <span>Paid: <span className="font-bold text-emerald-700">₱{(c.amount_paid ?? 0).toLocaleString()}</span></span>
                          <span>Bal: <span className="font-bold text-amber-700">₱{(c.balance_remaining ?? Math.max(0, (c.total_amount || 0) - (c.amount_paid ?? 0))).toLocaleString()}</span></span>
                        </div>
                      </td>
                      <td className="p-4 space-y-0.5">
                        {c.term_status && (
                          <span className={`px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider border ${TERM_STATUS_CONFIG[c.term_status]?.className || 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                            {TERM_STATUS_CONFIG[c.term_status]?.label ?? c.term_status}
                          </span>
                        )}
                        <div className="text-[10px] text-slate-500 font-medium">
                          {c.commencement_date ? new Date(c.commencement_date as string).toLocaleDateString('en-PH', { month: 'short', year: 'numeric' }) : '—'}
                          {' → '}
                          {c.expiration_date ? new Date(c.expiration_date).toLocaleDateString('en-PH', { month: 'short', year: 'numeric' }) : '—'}
                        </div>
                      </td>
                      <td className="p-4">
                        <NextActionBadge nextAction={c.next_action ?? null} />
                      </td>
                      <td className="p-4 text-right pr-6 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => setOpenContractId(c.id)}
                          className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer shadow-sm"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {filtered.map((row) => {
              if (row.source === 'inquiry') {
                const inq = row.data;
                const personName = inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ') || 'N/A';
                return (
                  <div key={`inq-m-${inq.id}`} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-blue-50 text-blue-700 border-blue-200 inline-block mb-1">Inquiry</span>
                        <div className="font-bold text-slate-900 text-sm">{personName}</div>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => router.get('/rcc/contracts/create', { inquiry_id: inq.id })} className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1.5 rounded-lg text-[11px]">Create Contract</button>
                    </div>
                  </div>
                );
              }
              const c = row.data;
              return (
                <div key={`c-m-${c.id}`} className="p-4 space-y-2 cursor-pointer" onClick={() => setOpenContractId(c.id)}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${CONTRACT_STATUS_BADGE[c.status]?.className ?? ''}`}>
                        {CONTRACT_STATUS_BADGE[c.status]?.label ?? c.status}
                      </span>
                      <span className="block text-[9px] font-mono text-slate-400 mt-0.5">{c.contract_number}</span>
                      <div className="font-bold text-slate-900 text-sm mt-1">{formatClientName(c.client) || 'N/A'}</div>
                    </div>
                    <NextActionBadge nextAction={c.next_action ?? null} />
                  </div>
                </div>
              );
            })}
          </div>
          </>
        )}
      </div>
      )}

      {/* Renewals module tab — renewal-specific table + panel */}
      {activeTab === 'renewal' && (
        <RenewalsTable
          contracts={renewalContracts}
          loading={loading}
          emptyMessage={
            renewalFilter !== 'all' || search.trim() !== ''
              ? 'No renewals match the active filter or search.'
              : undefined
          }
          onOpen={(c) => setOpenRenewalId(c.id)}
          onOpenContract={(c) => setOpenContractId(c.id)}
        />
      )}
      </>
      )}

      {activeTab === 'deceased' && (
        <DeceasedRecordsContent />
      )}

      {/* Contract Workspace (slide-in panel) */}
      {openContract && (
        <ContractWorkspace
          contract={openContract}
          onClose={() => setOpenContractId(null)}
          onContractUpdated={handleContractUpdated}
          onContractDeleted={handleContractDeleted}
        />
      )}

      {/* Renewal panel (slide-in drawer for the Renewals tab) */}
      {openRenewal && (
        <RenewalPanel
          contract={openRenewal}
          onClose={() => setOpenRenewalId(null)}
          onOpenFullContract={(c) => {
            setOpenRenewalId(null);
            setOpenContractId(c.id);
          }}
          onListRefresh={() => { void fetchContracts(); }}
          onToast={showToast}
        />
      )}

      {/* Create Contract Modal */}
      {showCreateModal && (
        <CreateContractModal
          inquiries={inquiries}
          onClose={() => setShowCreateModal(false)}
          onCreated={() => { fetchContracts(); fetchInquiries(); setShowCreateModal(false); }}
        />
      )}

      {/* Toast */}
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

ContractsPage.layout = (page: ReactNode) => <RccLayout>{page}</RccLayout>;
