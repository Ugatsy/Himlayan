import React, { useEffect, useMemo, useState, useDeferredValue } from 'react';
import type { Burial } from '@/types';
import ReportFrame, { type SummaryCard } from './ReportFrame';
import PaginationRow from './PaginationRow';
import { DateField, TextField } from './FilterFields';
import type { ReportFilterState } from './reportFilters';
import { fmtDateShort, lotOf, sectionOf } from './reportFilters';
import { downloadCsv, downloadXlsx } from '@/lib/reportExport';
import { useReportRows, fetchReportAll } from './useReportRows';

const PAGE_SIZE = 25;
const URL = '/api/reports/burials';

const STATUS_LABELS: Record<string, string> = {
  scheduled: 'Scheduled',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

interface HistorySummary {
  total: number;
  completed: number;
  scheduled: number;
  sections: number;
}

interface BurialHistoryReportProps {
  filters: ReportFilterState;
  onFiltersChange: (next: ReportFilterState) => void;
  onClearFilters: () => void;
}

/**
 * Burial History — server-filtered through `/api/reports/burials`
 * (`report=history`). Only the preview page is fetched; exports re-request
 * the full filtered set with `per_page=all`.
 */
export default function BurialHistoryReport({ filters, onFiltersChange, onClearFilters }: BurialHistoryReportProps) {
  const [page, setPage] = useState(1);
  const deferredSearch = useDeferredValue(filters.search);

  useEffect(() => setPage(1), [filters]);

  const params = useMemo(() => {
    const p: Record<string, string | number> = { report: 'history', page, per_page: PAGE_SIZE };
    const q = deferredSearch.trim();
    if (q) p.q = q;
    if (filters.dateFrom) p.date_from = filters.dateFrom;
    if (filters.dateTo) p.date_to = filters.dateTo;
    if (filters.section.trim()) p.section = filters.section.trim();
    if (filters.plot.trim()) p.plot = filters.plot.trim();
    if (filters.status && filters.status !== 'all') p.status = filters.status;
    return p;
  }, [page, deferredSearch, filters.dateFrom, filters.dateTo, filters.section, filters.plot, filters.status]);

  const { rows, meta, summary, loading, loadFailed, printAll } = useReportRows<Burial, HistorySummary>(URL, params);

  const summaryCards: SummaryCard[] = useMemo(() => {
    if (!summary) return [];
    return [
      { label: 'Burials in range', value: summary.total },
      { label: 'Completed', value: summary.completed, accent: 'emerald' },
      { label: 'Scheduled', value: summary.scheduled, accent: 'amber' },
      { label: 'Sections', value: summary.sections },
    ];
  }, [summary]);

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
  const exportRows = (all: Burial[]) =>
    all.map((b, i) => [
      i + 1,
      b.burial_date ? String(b.burial_date).slice(0, 10) : '',
      b.burial_status,
      b.deceased_name || '',
      b.deceased_name_new || '',
      sectionOf(b),
      lotOf(b),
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
      resultCount={meta.total}
      loading={loading || deferredSearch !== filters.search}
      loadFailed={loadFailed}
      onPrint={printAll}
      summary={summaryCards}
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
            <label htmlFor="bur-status" className="block text-[10px] font-bold uppercase text-muted-fg mb-1">
              Status
            </label>
            <select
              id="bur-status"
              value={filters.status}
              onChange={(e) => onFiltersChange({ ...filters, status: e.target.value })}
              className="w-full bg-muted border border-border rounded-md px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-2 focus:ring-ring/30"
            >
              <option value="all">All</option>
              <option value="scheduled">Scheduled</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </>
      }
      onExportCsv={async () =>
        downloadCsv(`BURIAL-HISTORY-${new Date().toISOString().slice(0, 10)}.csv`, headers, exportRows(await fetchReportAll<Burial>(URL, params)))
      }
      onExportExcel={async () =>
        downloadXlsx(
          `BURIAL-HISTORY-${new Date().toISOString().slice(0, 10)}.xlsx`,
          'Burial History',
          [headers, ...exportRows(await fetchReportAll<Burial>(URL, params))],
          { colWidths: headers.map(() => ({ wch: 16 })) },
        )
      }
    >
      <div className="flex-1 min-h-0 overflow-auto print:overflow-visible print:h-auto">
        <table className="w-full text-left text-xs text-muted-fg min-w-[900px] border-collapse">
          <thead>
            <tr className="bg-primary text-white">
              <th colSpan={headers.length} className="p-3 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                Burial Services History
              </th>
            </tr>
            <tr className="bg-muted text-muted-fg uppercase text-[10px] tracking-wider font-bold">
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">No.</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Burial date</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Status</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Deceased</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Deceased (new)</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Section</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Lot</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Ledger #</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">DC #</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border font-semibold">
            {rows.map((b, idx) => (
              <tr key={b.id} className="hover:bg-muted/50">
                <td className="p-3 text-muted-fg font-mono">{(meta.current_page - 1) * meta.per_page + idx + 1}</td>
                <td className="p-3">{fmtDateShort(b.burial_date)}</td>
                <td className="p-3">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                      b.burial_status === 'completed'
                        ? 'bg-success/10 text-success border-success/25'
                        : b.burial_status === 'scheduled'
                          ? 'bg-secondary/10 text-secondary-fg border-secondary/30'
                          : 'bg-muted text-muted-fg border-border'
                    }`}
                  >
                    {STATUS_LABELS[b.burial_status] ?? b.burial_status}
                  </span>
                </td>
                <td className="p-3 text-foreground">{b.deceased_name || '—'}</td>
                <td className="p-3 text-muted-fg">{b.deceased_name_new || '—'}</td>
                <td className="p-3">{sectionOf(b) || '—'}</td>
                <td className="p-3 text-primary font-bold">{lotOf(b) || '—'}</td>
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
      <PaginationRow page={meta.current_page} pageSize={meta.per_page} total={meta.total} onPageChange={setPage} />
    </ReportFrame>
  );
}
