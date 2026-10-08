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
import { formatPeso } from '@/lib/money';
import RccLayout from '@/Layouts/RccLayout';
import DeceasedRecordsContent from '@/Components/Admin/DeceasedRecordsContent';
import ContractWorkspace from '@/Components/Contracts/ContractWorkspace';
import CreateContractModal from '@/Components/Contracts/CreateContractModal';
import RenewalsTable from '@/Components/Contracts/RenewalsTable';
import RenewalPanel from '@/Components/Contracts/RenewalPanel';
import NextActionBadge from '@/Components/Contracts/NextActionBadge';

const CONTRACT_STATUS_BADGE: Record<string, { label: string; className: string }> = {
  draft: { label: 'Draft', className: 'bg-muted text-muted-fg border border-border' },
  permit_issued: { label: 'Permit Issued', className: 'bg-primary/10 text-primary border border-primary/25' },
  rental_computed: { label: 'Rental Computed', className: 'bg-primary/10 text-primary-dark border border-primary/25' },
  paid: { label: 'Paid', className: 'bg-success/10 text-success border-success/25' },
  pending_approval: { label: 'Pending Approval', className: 'bg-secondary/10 text-secondary-fg border border-secondary/40' },
  approved: { label: 'Approved', className: 'bg-primary/10 text-primary border border-primary/25' },
  released: { label: 'Released', className: 'bg-success/10 text-success border-success/25' },
  cancelled: { label: 'Cancelled', className: 'bg-destructive/10 text-destructive border border-destructive/25' },
  for_plot_assignment: { label: 'For Plot Assignment', className: 'bg-secondary/10 text-secondary-fg border border-secondary/40' },
};

const TERM_STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  active: { label: 'Active', className: 'bg-success/10 text-success border-success/25' },
  expiring_soon: { label: 'Expiring Soon', className: 'bg-secondary/10 text-secondary-fg border border-secondary/40' },
  expired: { label: 'Expired', className: 'bg-destructive/10 text-destructive border border-destructive/25' },
  renewed: { label: 'Renewed', className: 'bg-primary/10 text-primary border border-primary/25' },
};

type RenewalFilterKey = 'all' | 'expiring' | 'expired' | 'ready' | 'locked' | 'unreminded' | 'noemail';

const RENEWAL_FILTER_CONFIG: { key: RenewalFilterKey; label: string; color: string; bg: string; border: string }[] = [
  { key: 'all', label: 'All', color: 'text-foreground', bg: 'bg-muted', border: 'border-border' },
  { key: 'expiring', label: 'Expiring Soon', color: 'text-secondary-fg', bg: 'bg-secondary/10', border: 'border-secondary/40' },
  { key: 'expired', label: 'Expired', color: 'text-destructive', bg: 'bg-destructive/10', border: 'border-destructive/25' },
  { key: 'ready', label: 'Ready to Renew', color: 'text-success', bg: 'bg-success/10', border: 'border-success/25' },
  { key: 'locked', label: 'Locked', color: 'text-primary', bg: 'bg-primary/10', border: 'border-primary/25' },
  { key: 'unreminded', label: 'Not Yet Reminded', color: 'text-primary-dark', bg: 'bg-primary/10', border: 'border-primary/25' },
  { key: 'noemail', label: 'No Email on File', color: 'text-secondary-fg', bg: 'bg-secondary/20', border: 'border-secondary/50' },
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
          (inq.plot?.plot_number || '').toLowerCase().includes(search.toLowerCase()) ||
          (inq.deceased_name || '').toLowerCase().includes(search.toLowerCase());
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
        (c.plot?.plot_number || '').toLowerCase().includes(search.toLowerCase()) ||
        (c.deceased_name_new || '').toLowerCase().includes(search.toLowerCase()) ||
        (c.deceased_name_old || '').toLowerCase().includes(search.toLowerCase()) ||
        (c.deceased_record?.full_name || '').toLowerCase().includes(search.toLowerCase()) ||
        (c.burials || []).some((b) => (b.deceased_name || '').toLowerCase().includes(search.toLowerCase()));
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
    all: { label: 'All', color: 'text-foreground', bg: 'bg-muted', border: 'border-border' },
    inquiry: { label: 'Inquiry', color: 'text-primary', bg: 'bg-primary/10', border: 'border-primary/25' },
    contract: { label: 'Contract', color: 'text-foreground', bg: 'bg-muted', border: 'border-border' },
    plot: { label: 'Plot', color: 'text-primary-dark', bg: 'bg-primary/10', border: 'border-primary/25' },
    payment: { label: 'Payment', color: 'text-secondary-fg', bg: 'bg-secondary/10', border: 'border-secondary/40' },
    print: { label: 'Print', color: 'text-secondary-fg', bg: 'bg-secondary/20', border: 'border-secondary/50' },
    approval: { label: 'Approval', color: 'text-success', bg: 'bg-success/10', border: 'border-success/25' },
    release: { label: 'Release', color: 'text-primary', bg: 'bg-primary/10', border: 'border-primary/30' },
    cancelled: { label: 'Cancelled', color: 'text-destructive', bg: 'bg-destructive/10', border: 'border-destructive/25' },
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
                className={`px-4 py-2.5 rounded-md text-xs font-bold border cursor-pointer flex items-center gap-2 ${
                  isActive
                    ? 'bg-primary text-white border-primary shadow-sm'
                    : 'bg-card border-border text-muted-fg hover:border-border'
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
          className="bg-primary hover:bg-primary text-white font-bold px-4 py-2 rounded-md text-xs flex items-center gap-2 cursor-pointer shadow-sm shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Create Contract</span>
        </button>
      </div>

      {(activeTab === 'contracts' || activeTab === 'renewal') && (
      <>
      {/* Search */}
      <div className="bg-card border border-border/80 rounded-md p-5 shadow-sm flex flex-col lg:flex-row items-center justify-between gap-4">
        <div className="relative flex-1 md:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-fg" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search contract #, owner, deceased, phone, or plot..."
            className="w-full pl-9 pr-4 py-2 bg-muted border border-border rounded-md text-xs focus:outline-none focus:border-primary"
          />
        </div>
        {activeTab === 'renewal' && (
          <p className="text-xs text-muted-fg font-semibold">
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
              className={`px-4 py-2 rounded-md text-xs font-bold border cursor-pointer ${
                isActive
                  ? `${bg} ${color} ${border} shadow-sm`
                  : 'bg-card border-border text-muted-fg hover:border-border'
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
              className={`px-4 py-2 rounded-md text-xs font-bold border cursor-pointer ${
                isActive
                  ? `${cfg.bg} ${cfg.color} ${cfg.border} shadow-sm`
                  : 'bg-card border-border text-muted-fg hover:border-border'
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
      <div className="bg-card border border-border/80 rounded-md shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-muted-fg text-xs">
            <div className="h-8 w-8 rounded-lg bg-muted mx-auto mb-3" />
            <p className="font-semibold text-muted-fg">Loading contracts...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-16 text-center text-muted-fg text-xs space-y-2">
            <FileText className="w-10 h-10 text-muted-fg/40 mx-auto" />
            <p className="font-bold text-muted-fg">No contracts match the active criteria.</p>
          </div>
        ) : (
          <>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs text-muted-fg font-semibold">
              <thead className="bg-muted text-muted-fg uppercase text-[10px] tracking-wider border-b border-border font-bold">
                <tr>
                  <th className="p-4 pl-6">Status</th>
                  <th className="p-4">Deceased</th>
                  <th className="p-4">Person / Client</th>
                  <th className="p-4">Plot</th>
                  <th className="p-4">Financial</th>
                  <th className="p-4">Term</th>
                  <th className="p-4">Next Action</th>
                  <th className="p-4 text-right pr-6">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((row) => {
                  if (row.source === 'inquiry') {
                    const inq = row.data;
                    const personName = inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ') || 'N/A';
                    const deceasedName = [inq.deceased_last_name, inq.deceased_first_name].filter(Boolean).join(', ') || '—';
                    return (
                      <tr key={`inq-${inq.id}`} className="hover:bg-muted/50 ">
                        <td className="p-4 pl-6">
                          <span className="px-2.5 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-primary/10 text-primary border-primary/25">
                            Inquiry
                          </span>
                        </td>
                        <td className="p-4">
                          <div className="font-bold text-foreground text-sm">{deceasedName === '—' ? '—' : deceasedName}</div>
                        </td>
                        <td className="p-4">
                          <div className="font-bold text-foreground text-sm">{personName}</div>
                          <span className="text-[10px] text-muted-fg font-medium">{inq.contact_number}</span>
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-1.5 text-primary">
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span className="font-bold">Lot #{inq.plot?.plot_number || '—'} (Sec {inq.plot?.section || '—'})</span>
                          </div>
                        </td>
                        <td className="p-4">
                          <div className="text-foreground font-bold">{formatPeso(inq.quoted_price ?? 0)}</div>
                          <div className="text-[10px] font-medium text-muted-fg">{inq.lot_type || '—'} · {inq.lot_count || 1} lot(s)</div>
                        </td>
                        <td className="p-4 text-foreground text-xs">
                          {inq.inquiry_date ? new Date(inq.inquiry_date).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
                        </td>
                        <td className="p-4">
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-primary/10 text-primary border-primary/25">
                            Convert to Contract
                          </span>
                        </td>
                        <td className="p-4 text-right pr-6 space-x-1.5 whitespace-nowrap">
                          <button
                            onClick={() => router.get('/rcc/contracts/create', { inquiry_id: inq.id })}
                            className="p-1.5 bg-primary hover:bg-primary text-white rounded-md cursor-pointer inline-flex shadow-sm"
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
                            className="p-1.5 bg-muted hover:bg-destructive/10 text-muted-fg hover:text-destructive rounded-md cursor-pointer inline-flex border border-border"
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
                      className="hover:bg-muted/50 cursor-pointer"
                      onClick={() => setOpenContractId(c.id)}
                    >
                      <td className="p-4 pl-6">
                        <span className={`px-2.5 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${CONTRACT_STATUS_BADGE[c.status]?.className ?? 'bg-muted text-muted-fg border-border'}`}>
                          {CONTRACT_STATUS_BADGE[c.status]?.label ?? c.status}
                        </span>
                        <span className="block text-[9px] font-mono text-muted-fg mt-0.5">{c.contract_number}</span>
                      </td>
                      <td className="p-4">
                        <div className="font-bold text-foreground text-sm">
                          {c.deceased_record?.full_name || c.deceased_name_new || c.deceased_name_old || c.burials?.[0]?.deceased_name || '—'}
                        </div>
                      </td>
                      <td className="p-4">
                        <div className="font-bold text-foreground text-sm">{formatClientName(c.client) || 'N/A'}</div>
                        <span className="text-[10px] text-muted-fg font-medium">{c.client?.contact_number}</span>
                      </td>
                      <td className="p-4">
                        <div className="flex items-center gap-1.5 text-primary">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          {plotAssigned ? (
                            <span className="font-bold">Lot #{c.plot?.plot_number} (Sec {c.plot?.section})</span>
                          ) : (
                            <span className="italic text-secondary-fg font-medium">Not Assigned</span>
                          )}
                        </div>
                      </td>
                      <td className="p-4 space-y-0.5">
                        <div className="text-foreground font-bold">{formatPeso(c.total_amount || 0)}</div>
                        <div className="flex gap-2 text-[10px] font-medium text-muted-fg">
                          <span>Paid: <span className="font-bold text-primary">{formatPeso(c.amount_paid ?? 0)}</span></span>
                          <span>Bal: <span className="font-bold text-secondary-fg">{formatPeso(c.balance_remaining ?? Math.max(0, (c.total_amount || 0) - (c.amount_paid ?? 0)))}</span></span>
                        </div>
                      </td>
                      <td className="p-4 space-y-0.5">
                        {c.term_status && (
                          <span className={`px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider border ${TERM_STATUS_CONFIG[c.term_status]?.className || 'bg-muted text-muted-fg border-border'}`}>
                            {TERM_STATUS_CONFIG[c.term_status]?.label ?? c.term_status}
                          </span>
                        )}
                        <div className="text-[10px] text-muted-fg font-medium">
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
                          className="bg-primary hover:bg-primary text-white font-bold px-3 py-1.5 rounded-md text-[11px] cursor-pointer shadow-sm"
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
          <div className="md:hidden divide-y divide-border">
            {filtered.map((row) => {
              if (row.source === 'inquiry') {
                const inq = row.data;
                const personName = inq.full_name || [inq.inquirer_last_name, inq.inquirer_first_name].filter(Boolean).join(', ') || 'N/A';
                return (
                  <div key={`inq-m-${inq.id}`} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-primary/10 text-primary border-primary/25 inline-block mb-1">Inquiry</span>
                        <div className="font-bold text-foreground text-sm">{personName}</div>
                        <div className="text-[10px] text-muted-fg font-medium mt-0.5">Deceased: {[inq.deceased_last_name, inq.deceased_first_name].filter(Boolean).join(', ') || inq.deceased_name || '—'}</div>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => router.get('/rcc/contracts/create', { inquiry_id: inq.id })} className="bg-primary hover:bg-primary text-white font-bold px-3 py-1.5 rounded-md text-[11px]">Create Contract</button>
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
                      <span className="block text-[9px] font-mono text-muted-fg mt-0.5">{c.contract_number}</span>
                        <div className="font-bold text-foreground text-sm mt-1">{formatClientName(c.client) || 'N/A'}</div>
                        <div className="text-[10px] text-muted-fg font-medium mt-0.5">Deceased: {c.deceased_record?.full_name || c.deceased_name_new || c.deceased_name_old || c.burials?.[0]?.deceased_name || '—'}</div>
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
        <div className="fixed top-5 right-5 z-[60] flex items-center gap-2.5 bg-card border border-border rounded-md px-4 py-3 shadow-2xl text-xs font-bold text-foreground">
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-primary" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-destructive" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

ContractsPage.layout = (page: ReactNode) => <RccLayout>{page}</RccLayout>;
