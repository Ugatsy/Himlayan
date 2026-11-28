import React, { useEffect, useMemo, useState, useDeferredValue } from 'react';
import ReportFrame, { type SummaryCard } from './ReportFrame';
import PaginationRow from './PaginationRow';
import { DateField, SelectField, TextField } from './FilterFields';
import type { ReportFilterState } from './reportFilters';
import { fmtDateShort } from './reportFilters';
import { useReportRows, fetchReportAll } from './useReportRows';
import { downloadCsv, downloadXlsx } from '@/lib/reportExport';

const URL = '/api/reports/occupancy';
const PAGE_SIZE = 25;
const STATUS_LABELS: Record<string, string> = {
  available: 'Available',
  occupied: 'Occupied',
  full: 'Full',
};

interface OccupancyRow {
  id: string;
  plot_number: string;
  section: string | null;
  lot_type: string | null;
  status: string;
  computed_status: string;
  capacity: number | null;
  occupant_count: number;
  remaining_capacity: number;
  created_at: string | null;
  updated_at: string | null;
}

interface OccupancySummary {
  total: number;
  available: number;
  occupied: number;
  full: number;
}

interface OccupancyReportProps {
  filters: ReportFilterState;
  onFiltersChange: (next: ReportFilterState) => void;
  onClearFilters: () => void;
}

export default function OccupancyReport({ filters, onFiltersChange, onClearFilters }: OccupancyReportProps) {
  const [page, setPage] = useState(1);
  const deferredSearch = useDeferredValue(filters.search);

  useEffect(() => setPage(1), [filters]);

  const params = useMemo(() => {
    const p: Record<string, string | number> = { page, per_page: PAGE_SIZE };
    const q = deferredSearch.trim();
    if (q) p.q = q;
    if (filters.status && filters.status !== 'all') p.status = filters.status;
    if (filters.lotType && filters.lotType !== 'all') p.lot_type = filters.lotType;
    if (filters.section.trim()) p.section = filters.section.trim();
    if (filters.plot.trim()) p.plot = filters.plot.trim();
    if (filters.dateFrom) p.date_from = filters.dateFrom;
    if (filters.dateTo) p.date_to = filters.dateTo;
    return p;
  }, [page, deferredSearch, filters.status, filters.lotType, filters.section, filters.plot, filters.dateFrom, filters.dateTo]);

  const { rows, meta, summary, loading, loadFailed, extra, printAll } = useReportRows<OccupancyRow, OccupancySummary, { sections?: string[] }>(URL, params);

  const sections: string[] = extra?.sections ?? [];

  const counts = summary ?? { total: 0, available: 0, occupied: 0, full: 0 };
  const utilization = counts.total === 0 ? 0 : Math.round(((counts.occupied + counts.full) / counts.total) * 100);

  const summaryCards: SummaryCard[] = [
    { label: 'Total plots', value: counts.total },
    { label: 'Available', value: counts.available, accent: 'emerald' },
    { label: 'Occupied', value: counts.occupied, accent: 'amber' },
    { label: 'Full', value: counts.full, accent: 'rose' },
    { label: 'Utilization', value: `${utilization}%`, accent: 'emerald' },
  ];

  const headers = ['No.', 'Plot', 'Section', 'Lot type', 'Status', 'Capacity', 'Occupants', 'Remaining', 'Updated'];
  const exportRows = (all: OccupancyRow[]) =>
    all.map((p, i) => [
      i + 1,
      p.plot_number,
      p.section,
      p.lot_type,
      p.computed_status || p.status,
      p.capacity ?? '',
      p.occupant_count ?? '',
      p.remaining_capacity ?? '',
      p.updated_at ? String(p.updated_at).slice(0, 10) : '',
    ]);

  return (
    <ReportFrame
      title="Plot & Occupancy"
      description="Inventory and occupancy for mapped lots (computed from live contracts)."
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
          <TextField
            id="occ-plot"
            label="Plot"
            value={filters.plot}
            onChange={(v) => onFiltersChange({ ...filters, plot: v })}
            placeholder="e.g. A-12"
          />
          <SelectField
            id="occ-section"
            label="Section"
            value={filters.section}
            onChange={(v) => onFiltersChange({ ...filters, section: v })}
            options={[{ value: '', label: 'All' }, ...sections.map((s) => ({ value: s, label: s }))]}
          />
          <SelectField
            id="occ-lot"
            label="Lot type"
            value={filters.lotType}
            onChange={(v) => onFiltersChange({ ...filters, lotType: v })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'individual', label: 'Individual' },
              { value: 'family', label: 'Family' },
              { value: 'apartment', label: 'Apartment' },
            ]}
          />
          <SelectField
            id="occ-status"
            label="Status"
            value={filters.status}
            onChange={(v) => onFiltersChange({ ...filters, status: v })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'available', label: 'Available' },
              { value: 'occupied', label: 'Occupied' },
              { value: 'full', label: 'Full' },
            ]}
          />
          <DateField
            id="occ-from"
            label="Updated from"
            value={filters.dateFrom}
            onChange={(v) => onFiltersChange({ ...filters, dateFrom: v })}
          />
          <DateField
            id="occ-to"
            label="Updated to"
            value={filters.dateTo}
            onChange={(v) => onFiltersChange({ ...filters, dateTo: v })}
          />
        </>
      }
      onExportCsv={async () =>
        downloadCsv(
          `PLOT-OCCUPANCY-${new Date().toISOString().slice(0, 10)}.csv`,
          headers,
          exportRows(await fetchReportAll<OccupancyRow>(URL, params)),
        )
      }
      onExportExcel={async () =>
        downloadXlsx(
          `PLOT-OCCUPANCY-${new Date().toISOString().slice(0, 10)}.xlsx`,
          'Occupancy',
          [headers, ...exportRows(await fetchReportAll<OccupancyRow>(URL, params))],
          { colWidths: headers.map(() => ({ wch: 14 })) },
        )
      }
    >
      <div className="flex-1 min-h-0 overflow-auto print:overflow-visible print:h-auto">
        <table className="w-full text-left text-xs text-muted-fg border-collapse min-w-[900px]">
          <thead>
            <tr className="bg-primary text-white">
              <th colSpan={9} className="p-3 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                Plot Occupancy & Inventory
              </th>
            </tr>
            <tr className="bg-muted text-muted-fg uppercase text-[10px] tracking-wider font-bold">
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">No.</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Plot</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Section</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Lot type</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Status</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Capacity</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Occupants</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Remaining</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Updated</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border font-semibold">
            {rows.map((p, idx) => {
              const status = p.computed_status || p.status;
              return (
                <tr key={p.id} className="hover:bg-muted/50">
                  <td className="p-3 text-muted-fg font-mono">{(meta.current_page - 1) * meta.per_page + idx + 1}</td>
                  <td className="p-3 text-primary font-bold">{p.plot_number}</td>
                  <td className="p-3">{p.section}</td>
                  <td className="p-3">{p.lot_type}</td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                        status === 'available'
                          ? 'bg-success/10 text-success border-success/25'
                          : status === 'occupied'
                            ? 'bg-secondary/10 text-secondary-fg border-secondary/30'
                            : 'bg-destructive/10 text-destructive border-destructive/25'
                      }`}
                    >
                      {STATUS_LABELS[status] ?? status}
                    </span>
                  </td>
                  <td className="p-3">{p.capacity ?? '—'}</td>
                  <td className="p-3">{p.occupant_count ?? '—'}</td>
                  <td className="p-3">{p.remaining_capacity ?? '—'}</td>
                  <td className="p-3 text-muted-fg">{fmtDateShort(p.updated_at)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <PaginationRow page={meta.current_page} pageSize={meta.per_page} total={meta.total} onPageChange={setPage} />
    </ReportFrame>
  );
}
