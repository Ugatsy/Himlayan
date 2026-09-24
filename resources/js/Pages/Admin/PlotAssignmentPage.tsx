import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  MapPin,
  ChevronLeft,
  ChevronRight,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  History,
} from 'lucide-react';
import RccLayout from '@/Layouts/RccLayout';
import PlotPickerModal from '@/Components/Admin/PlotPickerModal';
import Modal from '@/Components/Modal';
import { formatClientName } from '@/lib/clientFormat';
import type { Plot, PlotAssignment } from '@/types';

type TabKey = 'unassigned' | 'assigned' | 'verified';

interface AssignPlotContract {
  id: string;
  contract_number: string | null;
  contract_date: string;
  status: string;
  or_number: string | null;
  date_paid: string | null;
  location: string | null;
  legacy_plot_location: string | null;
  deceased_name_new: string | null;
  assignment_status: string | null;
  assigned_at: string | null;
  verified_at: string | null;
  client?: { id: string; full_name: string } | null;
  deceasedRecord?: { id: string; full_name: string | null } | null;
  plot?: { id: string; plot_number: string; section: string; computed_status: string } | null;
  importBatch?: { id: string; source_file: string } | null;
}

interface Stats {
  total: number;
  unassigned: number;
  assigned: number;
  verified: number;
}

const formatDate = (d?: string | null) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
};

const formatDateTime = (d?: string | null) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString('en-PH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const TABS: { key: TabKey; label: string }[] = [
  { key: 'unassigned', label: 'Unassigned' },
  { key: 'assigned', label: 'Assigned' },
  { key: 'verified', label: 'Verified' },
];

export default function PlotAssignmentPage() {
  const [activeTab, setActiveTab] = useState<TabKey>('unassigned');
  const [contracts, setContracts] = useState<AssignPlotContract[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<Stats>({ total: 0, unassigned: 0, assigned: 0, verified: 0 });
  const pageSize = 25;

  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedContract, setSelectedContract] = useState<AssignPlotContract | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyContract, setHistoryContract] = useState<AssignPlotContract | null>(null);
  const [historyData, setHistoryData] = useState<PlotAssignment[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [verifyConfirm, setVerifyConfirm] = useState<AssignPlotContract | null>(null);
  const [unassignConfirm, setUnassignConfirm] = useState<AssignPlotContract | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const fetchStats = useCallback(async () => {
    try {
      const res = await window.axios.get('/api/assign-plot/stats');
      if (res.data?.success) {
        setStats(res.data.data);
      }
    } catch {
      // stats are non-critical
    }
  }, []);

  const fetchContracts = useCallback(
    async (p: number, q: string, tab: TabKey) => {
      setLoading(true);
      setError(null);
      try {
        const res = await window.axios.get('/api/assign-plot', {
          params: {
            page: p,
            per_page: pageSize,
            search: q || undefined,
            assignment_status: tab,
          },
        });
        if (res.data?.success) {
          setContracts(res.data.data);
          setTotalPages(res.data.meta?.last_page ?? 1);
          setTotal(res.data.meta?.total ?? 0);
        }
      } catch {
        setError('Failed to load contracts.');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    fetchContracts(page, search, activeTab);
    fetchStats();
  }, [page, activeTab, fetchContracts, fetchStats]);

  const handleSearch = () => {
    setPage(1);
    fetchContracts(1, search, activeTab);
  };

  const handleTabChange = (tab: TabKey) => {
    setActiveTab(tab);
    setPage(1);
    setSearch('');
  };

  const handleOpenPicker = (contract: AssignPlotContract) => {
    setSelectedContract(contract);
    setPickerOpen(true);
  };

  const handleConfirmPlot = async (plot: Plot) => {
    if (!selectedContract) return;

    setAssigning(true);
    setError(null);
    try {
      const res = await window.axios.post(`/api/assign-plot/${selectedContract.id}/assign`, {
        plot_id: plot.id,
      });
      if (res.data?.success) {
        setPickerOpen(false);
        setSelectedContract(null);
        fetchContracts(page, search, activeTab);
        fetchStats();
      } else {
        setError(res.data?.error || 'Failed to assign plot.');
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      setError(axiosErr.response?.data?.error || 'Failed to assign plot.');
    } finally {
      setAssigning(false);
    }
  };

  const handleVerify = async () => {
    if (!verifyConfirm) return;
    setActionLoading(true);
    setError(null);
    try {
      const res = await window.axios.post(`/api/assign-plot/${verifyConfirm.id}/verify`);
      if (res.data?.success) {
        setVerifyConfirm(null);
        fetchContracts(page, search, activeTab);
        fetchStats();
      } else {
        setError(res.data?.error || 'Failed to verify assignment.');
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      setError(axiosErr.response?.data?.error || 'Failed to verify assignment.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleUnassign = async () => {
    if (!unassignConfirm) return;
    setActionLoading(true);
    setError(null);
    try {
      const res = await window.axios.post(`/api/assign-plot/${unassignConfirm.id}/unassign`);
      if (res.data?.success) {
        setUnassignConfirm(null);
        fetchContracts(page, search, activeTab);
        fetchStats();
      } else {
        setError(res.data?.error || 'Failed to unassign plot.');
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      setError(axiosErr.response?.data?.error || 'Failed to unassign plot.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleOpenHistory = async (contract: AssignPlotContract) => {
    setHistoryContract(contract);
    setHistoryOpen(true);
    setHistoryLoading(true);
    try {
      const res = await window.axios.get(`/api/assign-plot/${contract.id}/history`);
      if (res.data?.success) {
        setHistoryData(res.data.data);
      }
    } catch {
      setHistoryData([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleCancelPicker = () => {
    setPickerOpen(false);
    setSelectedContract(null);
  };

  const renderStatusBadge = (c: AssignPlotContract) => {
    if (c.assignment_status === 'verified') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3" />
          Verified
        </span>
      );
    }
    if (c.assignment_status === 'assigned') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
          <MapPin className="w-3 h-3" />
          Assigned
        </span>
      );
    }
    if (c.status === 'for_plot_assignment') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
          For Plot Assignment
        </span>
      );
    }
    return <span className="text-xs text-slate-500 capitalize">{c.status}</span>;
  };

  return (
    <RccLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-heading font-bold text-slate-900 flex items-center gap-2">
              <MapPin className="w-5 h-5 text-emerald-700" />
              Plot Assignment Management
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Manage legacy imported records and assign them to current cemetery map plots.
            </p>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Total Records', value: stats.total, color: 'slate' },
            { label: 'Unassigned', value: stats.unassigned, color: 'amber' },
            { label: 'Assigned', value: stats.assigned, color: 'blue' },
            { label: 'Verified', value: stats.verified, color: 'emerald' },
          ].map((s) => (
            <div key={s.label} className="bg-white rounded-xl border border-slate-200 px-4 py-3">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">{s.label}</p>
              <p className={`text-xl font-heading font-bold text-${s.color}-700 mt-0.5`}>{s.value}</p>
            </div>
          ))}
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-1 w-fit">
          {TABS.map((tab) => {
            const count = tab.key === 'unassigned' ? stats.unassigned : tab.key === 'assigned' ? stats.assigned : stats.verified;
            return (
              <button
                key={tab.key}
                onClick={() => handleTabChange(tab.key)}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  activeTab === tab.key
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {tab.label}
                <span className={`ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full ${
                  activeTab === tab.key ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'
                }`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-4 py-3 rounded-xl flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {/* Search */}
        <div className="flex items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder="Search by contract #, deceased, client, legacy location..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-emerald-600"
            />
          </div>
          <button
            onClick={handleSearch}
            className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold px-4 py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
          >
            Search
          </button>
        </div>

        {/* Table */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-6 h-6 text-emerald-700 animate-spin" />
            </div>
          ) : contracts.length === 0 ? (
            <div className="text-center py-16">
              <MapPin className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="text-sm font-bold text-slate-700">
                No {activeTab} records
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {activeTab === 'unassigned'
                  ? 'All imported contracts have been assigned, or no legacy import has been run yet.'
                  : activeTab === 'assigned'
                    ? 'No contracts are pending verification.'
                    : 'No assignments have been verified yet.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Contract #</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Deceased</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Client</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Legacy Location</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Current Plot</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Import Batch</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Status</th>
                    <th className="text-right px-4 py-3 font-bold text-slate-600">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {contracts.map((c) => (
                    <tr key={c.id} className="border-b border-slate-100 hover:bg-slate-50/50">
                      <td className="px-4 py-3 font-semibold text-slate-800">
                        {c.contract_number || '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {c.deceasedRecord?.full_name || c.deceased_name_new || '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {formatClientName(c.client) || '—'}
                      </td>
                      <td className="px-4 py-3">
                        {c.legacy_plot_location ? (
                          <span className="font-mono text-slate-700">{c.legacy_plot_location}</span>
                        ) : (
                          <span className="text-slate-400 italic">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {c.plot ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <MapPin className="w-3 h-3" />
                            {c.plot.plot_number}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {c.importBatch?.source_file || '—'}
                      </td>
                      <td className="px-4 py-3">{renderStatusBadge(c)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {activeTab === 'unassigned' && (
                            <button
                              onClick={() => handleOpenPicker(c)}
                              disabled={assigning}
                              className="bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer disabled:cursor-not-allowed"
                            >
                              Assign Plot
                            </button>
                          )}
                          {activeTab === 'assigned' && (
                            <>
                              <button
                                onClick={() => setVerifyConfirm(c)}
                                className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer"
                              >
                                Verify
                              </button>
                              <button
                                onClick={() => setUnassignConfirm(c)}
                                className="bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold px-3 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer"
                              >
                                Unassign
                              </button>
                            </>
                          )}
                          <button
                            onClick={() => handleOpenHistory(c)}
                            className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-2.5 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer"
                            title="View assignment history"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-slate-500">
              Page {page} of {totalPages} ({total} records)
            </p>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="bg-slate-100 hover:bg-slate-200 disabled:bg-slate-50 disabled:text-slate-300 text-slate-700 font-bold px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="bg-slate-100 hover:bg-slate-200 disabled:bg-slate-50 disabled:text-slate-300 text-slate-700 font-bold px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Plot Picker Modal */}
      <PlotPickerModal
        show={pickerOpen}
        onConfirm={handleConfirmPlot}
        onCancel={handleCancelPicker}
      />

      {/* Verify Confirmation Modal */}
      <Modal show={!!verifyConfirm} onClose={() => setVerifyConfirm(null)} maxWidth="md">
        <div className="p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5 text-emerald-700" />
            </div>
            <div>
              <h3 className="text-base font-heading font-bold text-slate-900">Verify Plot Assignment</h3>
              <p className="text-xs text-slate-500">Confirm that the current plot assignment is physically correct.</p>
            </div>
          </div>

          {verifyConfirm && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Deceased</span>
                <span className="font-bold text-slate-800">
                  {verifyConfirm.deceasedRecord?.full_name || verifyConfirm.deceased_name_new || '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Contract</span>
                <span className="font-bold text-slate-800">{verifyConfirm.contract_number || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Legacy Location</span>
                <span className="font-mono text-slate-700">{verifyConfirm.legacy_plot_location || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Current Plot</span>
                <span className="font-bold text-emerald-700">{verifyConfirm.plot?.plot_number || '—'}</span>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              onClick={() => setVerifyConfirm(null)}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              onClick={handleVerify}
              disabled={actionLoading}
              className="bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold px-5 py-2.5 rounded-xl text-xs transition-colors cursor-pointer disabled:cursor-not-allowed flex items-center gap-2"
            >
              {actionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Confirm Verification
            </button>
          </div>
        </div>
      </Modal>

      {/* Unassign Confirmation Modal */}
      <Modal show={!!unassignConfirm} onClose={() => setUnassignConfirm(null)} maxWidth="md">
        <div className="p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-rose-100 flex items-center justify-center">
              <XCircle className="w-5 h-5 text-rose-700" />
            </div>
            <div>
              <h3 className="text-base font-heading font-bold text-slate-900">Unassign Plot</h3>
              <p className="text-xs text-slate-500">Remove the current plot assignment from this contract.</p>
            </div>
          </div>

          {unassignConfirm && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Deceased</span>
                <span className="font-bold text-slate-800">
                  {unassignConfirm.deceasedRecord?.full_name || unassignConfirm.deceased_name_new || '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Contract</span>
                <span className="font-bold text-slate-800">{unassignConfirm.contract_number || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Current Plot</span>
                <span className="font-bold text-rose-700">{unassignConfirm.plot?.plot_number || '—'}</span>
              </div>
            </div>
          )}

          <p className="text-[11px] text-amber-600 font-medium bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
            The assignment history will be preserved. The contract will return to an unassigned state.
          </p>

          <div className="flex items-center justify-end gap-2">
            <button
              onClick={() => setUnassignConfirm(null)}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              onClick={handleUnassign}
              disabled={actionLoading}
              className="bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold px-5 py-2.5 rounded-xl text-xs transition-colors cursor-pointer disabled:cursor-not-allowed flex items-center gap-2"
            >
              {actionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Confirm Unassign
            </button>
          </div>
        </div>
      </Modal>

      {/* Assignment History Modal */}
      <Modal show={historyOpen} onClose={() => setHistoryOpen(false)} maxWidth="lg">
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center">
                <History className="w-5 h-5 text-slate-700" />
              </div>
              <div>
                <h3 className="text-base font-heading font-bold text-slate-900">Assignment History</h3>
                {historyContract && (
                  <p className="text-xs text-slate-500">
                    {historyContract.deceasedRecord?.full_name || historyContract.deceased_name_new || historyContract.contract_number}
                  </p>
                )}
              </div>
            </div>
            <button
              onClick={() => setHistoryOpen(false)}
              className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <XCircle className="w-4 h-4 text-slate-400" />
            </button>
          </div>

          {historyLoading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="w-5 h-5 text-emerald-700 animate-spin" />
            </div>
          ) : historyData.length === 0 ? (
            <div className="text-center py-10">
              <History className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-xs text-slate-500">No assignment history found.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {historyData.map((h) => (
                <div
                  key={h.id}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        h.status === 'verified'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : h.status === 'assigned'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}>
                        {h.status === 'verified' && <CheckCircle2 className="w-3 h-3" />}
                        {h.status === 'assigned' && <MapPin className="w-3 h-3" />}
                        {h.status === 'unassigned' && <XCircle className="w-3 h-3" />}
                        {h.status}
                      </span>
                    </div>
                    <span className="text-slate-400 text-[10px]">{formatDateTime(h.created_at)}</span>
                  </div>
                  {h.plot && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Plot</span>
                      <span className="font-bold text-slate-800">{h.plot.plot_number}</span>
                    </div>
                  )}
                  {h.assignedByUser && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Assigned by</span>
                      <span className="text-slate-700">{h.assignedByUser.full_name}</span>
                    </div>
                  )}
                  {h.unassignedByUser && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Unassigned by</span>
                      <span className="text-slate-700">{h.unassignedByUser.full_name}</span>
                    </div>
                  )}
                  {h.verifiedByUser && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Verified by</span>
                      <span className="text-slate-700">{h.verifiedByUser.full_name}</span>
                    </div>
                  )}
                  {h.reason && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Reason</span>
                      <span className="text-slate-700">{h.reason}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </RccLayout>
  );
}
