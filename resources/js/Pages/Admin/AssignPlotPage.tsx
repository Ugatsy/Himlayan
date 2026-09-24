import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  MapPin,
  ChevronLeft,
  ChevronRight,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import RccLayout from '@/Layouts/RccLayout';
import PlotPickerModal from '@/Components/Admin/PlotPickerModal';
import { formatClientName } from '@/lib/clientFormat';
import type { Contract, Plot } from '@/types';

interface AssignPlotContract {
  id: string;
  contract_number: string | null;
  contract_date: string;
  status: string;
  or_number: string | null;
  date_paid: string | null;
  location: string | null;
  deceased_name_new: string | null;
  client?: { id: string; full_name: string } | null;
  deceasedRecord?: { id: string; full_name: string | null } | null;
}

const formatDate = (d?: string | null) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
};

export default function AssignPlotPage() {
  const [contracts, setContracts] = useState<AssignPlotContract[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 25;

  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedContract, setSelectedContract] = useState<AssignPlotContract | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchContracts = async (p: number, q: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await window.axios.get('/api/assign-plot', {
        params: { page: p, per_page: pageSize, search: q || undefined },
      });
      if (res.data?.success) {
        setContracts(res.data.data);
        setTotalPages(res.data.meta?.last_page ?? 1);
        setTotal(res.data.meta?.total ?? 0);
      }
    } catch (err) {
      console.error('Error fetching unassigned contracts:', err);
      setError('Failed to load contracts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchContracts(page, search);
  }, [page]);

  const handleSearch = () => {
    setPage(1);
    fetchContracts(1, search);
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
        fetchContracts(page, search);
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

  const handleCancelPicker = () => {
    setPickerOpen(false);
    setSelectedContract(null);
  };

  return (
    <RccLayout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-heading font-bold text-slate-900 flex items-center gap-2">
              <MapPin className="w-5 h-5 text-emerald-700" />
              Assign Plot
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Assign cemetery plots to imported legacy contracts.
            </p>
          </div>
          <div className="text-xs text-slate-500 font-medium">
            {total} unassigned contract{total !== 1 ? 's' : ''}
          </div>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-4 py-3 rounded-xl flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="flex items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder="Search by contract #, OR #, deceased name, client..."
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

        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-6 h-6 text-emerald-700 animate-spin" />
            </div>
          ) : contracts.length === 0 ? (
            <div className="text-center py-16">
              <MapPin className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="text-sm font-bold text-slate-700">No unassigned contracts</p>
              <p className="text-xs text-slate-500 mt-1">
                All imported contracts have plots assigned, or no legacy import has been run yet.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Contract #</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Client</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Deceased</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Date Paid</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">OR #</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Location</th>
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
                        {formatClientName(c.client) || '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {c.deceasedRecord?.full_name || c.deceased_name_new || '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {formatDate(c.date_paid)}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {c.or_number || '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {c.location || '—'}
                      </td>
                      <td className="px-4 py-3">
                        {c.status === 'for_plot_assignment' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            For Plot Assignment
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500 capitalize">{c.status}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => handleOpenPicker(c)}
                          disabled={assigning}
                          className="bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer disabled:cursor-not-allowed"
                        >
                          Assign Plot
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-slate-500">
              Page {page} of {totalPages}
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

      <PlotPickerModal
        show={pickerOpen}
        onConfirm={handleConfirmPlot}
        onCancel={handleCancelPicker}
      />
    </RccLayout>
  );
}
