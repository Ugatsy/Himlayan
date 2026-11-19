import React, { useCallback, useDeferredValue, useEffect, useRef, useState } from 'react';
import { FileText, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { usePage } from '@inertiajs/react';
import { Contract, Inquiry } from '@/types';
import CemeteryAdminLayout from '@/Layouts/CemeteryAdminLayout';
import DeceasedRecordsContent from '@/Components/Admin/DeceasedRecordsContent';
import ContractWorkspace from '@/Components/Contracts/ContractWorkspace';
import CreateContractModal from '@/Components/Contracts/CreateContractModal';
import RenewalsTable from '@/Components/Contracts/RenewalsTable';
import RenewalPanel from '@/Components/Contracts/RenewalPanel';
import BalancesContent from '@/Components/Contracts/BalancesContent';
import ContractsPageHeader, {
  type ContractsTab,
  type ContractStatusCounts,
  type RenewalFilterKey,
} from '@/Components/Contracts/ContractsPageHeader';
import {
  ContractsDesktopRows,
  ContractsMobileCards,
  type UnifiedRow,
} from '@/Components/Contracts/ContractsListRows';
import PaginationRow from '@/Components/Reports/PaginationRow';

interface ContractListMeta {
  current_page: number;
  per_page: number;
  total: number;
  last_page: number;
}

interface ContractListStats extends ContractStatusCounts {
  renewals: Record<RenewalFilterKey, number>;
}

const EMPTY_STATS: ContractListStats = {
  all: 0,
  inquiry: 0,
  contract: 0,
  plot: 0,
  payment: 0,
  print: 0,
  approval: 0,
  release: 0,
  cancelled: 0,
  renewals: { all: 0, expiring: 0, expired: 0, ready: 0, locked: 0, unreminded: 0, noemail: 0 },
};

const EMPTY_META: ContractListMeta = { current_page: 1, per_page: 25, total: 0, last_page: 1 };

const PAGE_SIZE = 25;

export default function ContractsPage() {
  // Server-driven list: one paginated window at a time, stats from the
  // response. `requestSeq` drops out-of-order responses when the user
  // pages/filters faster than the API answers.
  const [rows, setRows] = useState<UnifiedRow[]>([]);
  const [meta, setMeta] = useState<ContractListMeta>(EMPTY_META);
  const [stats, setStats] = useState<ContractListStats>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const requestSeq = useRef(0);

  const [activeTab, setActiveTab] = useState<ContractsTab>('contracts');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [renewalFilter, setRenewalFilter] = useState<RenewalFilterKey>('all');
  const [page, setPage] = useState(1);

  // The opened panels hold their own copies — the row behind them may page away.
  const [openContract, setOpenContract] = useState<Contract | null>(null);
  const [openRenewal, setOpenRenewal] = useState<Contract | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchList = useCallback(async (silent = false) => {
    const seq = ++requestSeq.current;
    const params = new URLSearchParams({ page: String(page), per_page: String(PAGE_SIZE) });
    if (activeTab === 'renewal') {
      params.set('tab', 'renewal');
      if (renewalFilter !== 'all') params.set('renewal', renewalFilter);
    } else {
      params.set('tab', 'contracts');
      if (statusFilter !== 'all') params.set('status', statusFilter);
    }
    const q = deferredSearch.trim();
    if (q) params.set('q', q);
    if (!silent) setLoading(true);
    try {
      const res = await window.axios.get(`/api/contracts?${params.toString()}`);
      if (seq !== requestSeq.current) return;
      if (res.data?.success) {
        setRows(res.data.data);
        setMeta(res.data.meta ?? EMPTY_META);
        if (res.data.stats) setStats(res.data.stats);
      }
    } catch (err) {
      if (seq !== requestSeq.current) return;
      console.error('Error fetching contracts:', err);
    } finally {
      if (seq === requestSeq.current && !silent) setLoading(false);
    }
  }, [page, activeTab, renewalFilter, statusFilter, deferredSearch]);

  useEffect(() => {
    if (activeTab === 'deceased' || activeTab === 'balances') return; // both fetch their own data
    void fetchList();
  }, [fetchList, activeTab]);

  const fetchInquiries = useCallback(async () => {
    try {
      const res = await window.axios.get('/api/inquiries');
      if (res.data?.success) setInquiries(res.data.data);
    } catch (err) {
      console.error('Error fetching inquiries:', err);
    }
  }, []);

  useEffect(() => {
    void fetchInquiries();
    return () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); };
  }, [fetchInquiries]);

  // Deep-link support (?contract= or ?workspace=) via the show endpoint —
  // the target rarely sits on the current page.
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
    let cancelled = false;
    window.axios.get(`/api/contracts/${encodeURIComponent(targetId)}`)
      .then((res) => {
        if (!cancelled && res.data?.success) setOpenContract(res.data.data);
      })
      .catch(() => { /* stale link: stay on the list */ });
    return () => { cancelled = true; };
  }, [url]);

  // Filter/tab/search changes jump back to page 1 in the same batch, so the
  // fetch that follows already carries the new page.
  const handleTabChange = (tab: ContractsTab) => { setActiveTab(tab); setPage(1); };
  const handleSearchChange = (value: string) => { setSearch(value); setPage(1); };
  const handleStatusFilterChange = (status: string) => { setStatusFilter(status); setPage(1); };
  const handleRenewalFilterChange = (filter: RenewalFilterKey) => { setRenewalFilter(filter); setPage(1); };

  const handleDeleteInquiry = useCallback(async (id: string) => {
    if (!confirm('Delete this inquiry?')) return;
    try {
      await window.axios.delete(`/api/inquiries/${id}`);
      void fetchInquiries();
      void fetchList(true);
    } catch { /* ignore */ }
  }, [fetchInquiries, fetchList]);

  const handleContractUpdated = (updated: Contract) => {
    setOpenContract(updated);
    setRows((prev) => prev.map((r) => (r.source === 'contract' && r.data.id === updated.id ? { source: 'contract', data: updated } : r)));
    void fetchList(true); // stats/window positions may have moved
  };

  const handleOpenContractById = useCallback((id: string) => {
    window.axios.get(`/api/contracts/${encodeURIComponent(id)}`)
      .then((res) => { if (res.data?.success) setOpenContract(res.data.data); })
      .catch(() => showToast('error', 'Failed to open the contract.'));
  }, [showToast]);

  const handleContractDeleted = (id: string) => {
    setRows((prev) => prev.filter((r) => !(r.source === 'contract' && r.data.id === id)));
    void fetchList(true);
  };

  const renewalContracts = activeTab === 'renewal'
    ? rows.flatMap((r) => (r.source === 'contract' ? [r.data] : []))
    : [];
  const { renewals: renewalCounts, ...statusCounts } = stats;
  const busy = loading && rows.length === 0;

  return (
    <div className="h-full flex flex-col gap-4 lg:gap-6 min-h-0">
      {/* Pinned header: tabs + search + chips stay put, the list scrolls below */}
      <div className="shrink-0">
        <ContractsPageHeader
          activeTab={activeTab}
          onTabChange={handleTabChange}
          search={search}
          onSearchChange={handleSearchChange}
          statusFilter={statusFilter}
          onStatusFilterChange={handleStatusFilterChange}
          renewalFilter={renewalFilter}
          onRenewalFilterChange={handleRenewalFilterChange}
          statusCounts={statusCounts}
          renewalCounts={renewalCounts}
          onCreateClick={() => setShowCreateModal(true)}
        />
      </div>

      {/* Main Table — Contracts module tab */}
      {activeTab === 'contracts' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className={`bg-card border border-border/80 rounded-md shadow-sm overflow-hidden flex flex-col flex-1 min-h-0 ${loading && rows.length > 0 ? 'opacity-60 pointer-events-none' : ''}`}>
            {busy ? (
              <div className="p-16 text-center text-muted-fg text-xs">
                <div className="h-8 w-8 rounded-lg bg-muted mx-auto mb-3" />
                <p className="font-semibold text-muted-fg">Loading contracts...</p>
              </div>
            ) : rows.length === 0 ? (
              <div className="p-16 text-center text-muted-fg text-xs space-y-2">
                <FileText className="w-10 h-10 text-muted-fg/40 mx-auto" />
                <p className="font-bold text-muted-fg">No contracts match the active criteria.</p>
              </div>
            ) : (
              <>
                <div className="flex-1 min-h-0 overflow-auto">
                  <table className="hidden md:table w-full text-left text-xs text-muted-fg font-semibold">
                    <thead className="bg-muted text-muted-fg uppercase text-[10px] tracking-wider font-bold">
                      <tr>
                        <th className="p-4 pl-6 sticky top-0 z-10 bg-muted border-b border-border">Status</th>
                        <th className="p-4 sticky top-0 z-10 bg-muted border-b border-border">Deceased</th>
                        <th className="p-4 sticky top-0 z-10 bg-muted border-b border-border">Person / Client</th>
                        <th className="p-4 sticky top-0 z-10 bg-muted border-b border-border">Plot</th>
                        <th className="p-4 sticky top-0 z-10 bg-muted border-b border-border">Financial</th>
                        <th className="p-4 sticky top-0 z-10 bg-muted border-b border-border">Term</th>
                        <th className="p-4 sticky top-0 z-10 bg-muted border-b border-border">Next Action</th>
                        <th className="p-4 text-right pr-6 sticky top-0 z-10 bg-muted border-b border-border">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      <ContractsDesktopRows rows={rows} onOpenContract={setOpenContract} onDeleteInquiry={handleDeleteInquiry} />
                    </tbody>
                  </table>
                  <ContractsMobileCards rows={rows} onOpenContract={setOpenContract} />
                </div>
                <PaginationRow
                  page={meta.current_page}
                  pageSize={meta.per_page}
                  total={meta.total}
                  onPageChange={setPage}
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* Renewals module tab — renewal-specific table + panel */}
      {activeTab === 'renewal' && (
        <RenewalsTable
          contracts={renewalContracts}
          loading={loading}
          meta={meta}
          onPageChange={setPage}
          emptyMessage={
            renewalFilter !== 'all' || search.trim() !== ''
              ? 'No renewals match the active filter or search.'
              : undefined
          }
          onOpen={(c) => setOpenRenewal(c)}
          onOpenContract={(c) => setOpenContract(c)}
        />
      )}

      {activeTab === 'balances' && (
        <BalancesContent onOpenContract={handleOpenContractById} onToast={showToast} />
      )}

      {activeTab === 'deceased' && (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <DeceasedRecordsContent />
        </div>
      )}

      {/* Contract Workspace (slide-in panel) */}
      {openContract && (
        <ContractWorkspace
          contract={openContract}
          onClose={() => setOpenContract(null)}
          onContractUpdated={handleContractUpdated}
          onContractDeleted={handleContractDeleted}
          onOpenContract={handleOpenContractById}
        />
      )}

      {/* Renewal panel (slide-in drawer for the Renewals tab) */}
      {openRenewal && (
        <RenewalPanel
          contract={openRenewal}
          onClose={() => setOpenRenewal(null)}
          onOpenFullContract={(c) => {
            setOpenRenewal(null);
            setOpenContract(c);
          }}
          onOpenContractById={handleOpenContractById}
          onListRefresh={() => { void fetchList(true); }}
          onToast={showToast}
        />
      )}

      {/* Create Contract Modal */}
      {showCreateModal && (
        <CreateContractModal
          inquiries={inquiries}
          onClose={() => setShowCreateModal(false)}
          onCreated={() => { void fetchInquiries(); void fetchList(); setShowCreateModal(false); }}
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

ContractsPage.layout = (page: ReactNode) => <CemeteryAdminLayout>{page}</CemeteryAdminLayout>;
