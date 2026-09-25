import React, { useEffect, useMemo, useState } from 'react';
import type { Burial } from '@/types';
import ReportFrame, { type SummaryCard } from './ReportFrame';
import PaginationRow from './PaginationRow';
import { DateField, TextField } from './FilterFields';
import type { ReportFilterState } from './reportFilters';
import {
  fmtDateShort,
  inDateRange,
  matchesPlot,
  matchesSearch,
  matchesSection,
  sectionOf,
} from './reportFilters';
import { downloadCsv, downloadXlsx } from '@/lib/reportExport';

const PAGE_SIZE = 25;

const STATUS_LABELS: Record<string, string> = {
  scheduled: 'Scheduled',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

interface BurialHistoryReportProps {
  filters: ReportFilterState;
  onFiltersChange: (next: ReportFilterState) => void;
  onClearFilters: () => void;
}

export default function BurialHistoryReport({ filters, onFiltersChange, onClearFilters }: BurialHistoryReportProps) {
  const [entries, setEntries] = useState<Burial[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await window.axios.get('/api/burials');
        if (!cancelled && res.data?.success) setEntries(res.data.data as Burial[]);
      } catch (err) {
        console.error('Error loading burial history:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    return entries.filter((b) => {
      if (!inDateRange(b.burial_date, filters.dateFrom, filters.dateTo)) return false;
      if (!matchesSection(sectionOf(b), filters.section)) return false;
      if (!matchesPlot(b.tomb_lot_no || b.plot?.plot_number, filters.plot)) return false;
      if (filters.status && filters.status !== 'all' && b.burial_status !== filters.status) return false;
      if (
        !matchesSearch(
          filters.search,
          b.deceased_name,
          b.deceased_name_new,
          b.ledger_number,
          b.death_certificate_number,
          sectionOf(b),
          b.tomb_lot_no,
        )
      ) {
        return false;
      }
      return true;
    });
  }, [entries, filters]);

  useEffect(() => setPage(1), [filters]);

  const summary: SummaryCard[] = useMemo(() => {
    const completed = filtered.filter((b) => b.burial_status === 'completed').length;
    const scheduled = filtered.filter((b) => b.burial_status === 'scheduled').length;
    return [
      { label: 'Burials in range', value: filtered.length },
      { label: 'Completed', value: completed, accent: 'emerald' },
      { label: 'Scheduled', value: scheduled, accent: 'amber' },
      { label: 'Sections', value: new Set(filtered.map((b) => sectionOf(b)).filter(Boolean)).size },
    ];
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const rows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const headers = [
    'No.',
    'Burial date',
    'Status',
    'Deceased',
    'Deceased (new)',
    'Section',
    'Lot',
    'Ledger #',
    'DC #',
    'Notes',
  ];
  const exportRows = () =>
    filtered.map((b, i) => [
      i + 1,
      b.burial_date ? String(b.burial_date).slice(0, 10) : '',
      b.burial_status,
      b.deceased_name || '',
      b.deceased_name_new || '',
      sectionOf(b),
      b.tomb_lot_no || b.plot?.plot_number || '',
      b.ledger_number || '',
      b.death_certificate_number || '',
      b.notes || '',
    ]);

  return (
    <ReportFrame
      title="Burial History"
      description="Scheduled and completed burial services with filters that drive export."
      filters={filters}
      onFiltersChange={onFiltersChange}
      statusLabels={STATUS_LABELS}
      resultCount={filtered.length}
      loading={loading}
      summary={summary}
      onClearFilters={onClearFilters}
      filterControls={
        <>
          <DateField
            id="bur-from"
            label="Burial from"
            value={filters.dateFrom}
            onChange={(v) => onFiltersChange({ ...filters, dateFrom: v })}
          />
          <DateField
            id="bur-to"
            label="Burial to"
            value={filters.dateTo}
            onChange={(v) => onFiltersChange({ ...filters, dateTo: v })}
          />
          <TextField
            id="bur-section"
            label="Section"
            value={filters.section}
            onChange={(v) => onFiltersChange({ ...filters, section: v })}
            placeholder="A"
          />
          <TextField
            id="bur-plot"
            label="Plot"
            value={filters.plot}
            onChange={(v) => onFiltersChange({ ...filters, plot: v })}
          />
          <div className="min-w-[120px]">
            <label htmlFor="bur-status" className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Status
            </label>
            <select
              id="bur-status"
              value={filters.status}
              onChange={(e) => onFiltersChange({ ...filters, status: e.target.value })}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            >
              <option value="all">All</option>
              <option value="scheduled">Scheduled</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </>
      }
      onExportCsv={() => downloadCsv(`BURIAL-HISTORY-${new Date().toISOString().slice(0, 10)}.csv`, headers, exportRows())}
      onExportExcel={async () =>
        downloadXlsx(
          `BURIAL-HISTORY-${new Date().toISOString().slice(0, 10)}.xlsx`,
          'Burial History',
          [headers, ...exportRows()],
          { colWidths: headers.map(() => ({ wch: 16 })) },
        )
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-600 min-w-[900px] border-collapse">
          <thead>
            <tr className="bg-slate-900 text-white">
              <th colSpan={headers.length} className="p-3 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                Burial Services History
              </th>
            </tr>
            <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
              <th className="p-3">No.</th>
              <th className="p-3">Burial date</th>
              <th className="p-3">Status</th>
              <th className="p-3">Deceased</th>
              <th className="p-3">Deceased (new)</th>
              <th className="p-3">Section</th>
              <th className="p-3">Lot</th>
              <th className="p-3">Ledger #</th>
              <th className="p-3">DC #</th>
              <th className="p-3">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-semibold">
            {rows.map((b, idx) => (
              <tr key={b.id} className="hover:bg-slate-50/50">
                <td className="p-3 text-slate-400 font-mono">{(currentPage - 1) * PAGE_SIZE + idx + 1}</td>
                <td className="p-3">{fmtDateShort(b.burial_date)}</td>
                <td className="p-3">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                      b.burial_status === 'completed'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-100'
                        : b.burial_status === 'scheduled'
                          ? 'bg-amber-50 text-amber-800 border-amber-100'
                          : 'bg-slate-50 text-slate-600 border-slate-200'
                    }`}
                  >
                    {STATUS_LABELS[b.burial_status] ?? b.burial_status}
                  </span>
                </td>
                <td className="p-3 text-slate-800">{b.deceased_name || '—'}</td>
                <td className="p-3 text-slate-500">{b.deceased_name_new || '—'}</td>
                <td className="p-3">{sectionOf(b) || '—'}</td>
                <td className="p-3 text-emerald-700 font-bold">{b.tomb_lot_no || b.plot?.plot_number || '—'}</td>
                <td className="p-3 font-mono">{b.ledger_number || '—'}</td>
                <td className="p-3 font-mono">{b.death_certificate_number || '—'}</td>
                <td className="p-3 max-w-[180px] truncate italic" title={b.notes || ''}>
                  {b.notes || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PaginationRow page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
    </ReportFrame>
  );
}
