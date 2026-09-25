import React, { useEffect, useMemo, useState } from 'react';
import type { Plot } from '@/types';
import ReportFrame, { type SummaryCard } from './ReportFrame';
import PaginationRow from './PaginationRow';
import { DateField, SelectField, TextField } from './FilterFields';
import type { ReportFilterState } from './reportFilters';
import { fmtDateShort, inDateRange, matchesPlot, matchesSearch, matchesSection } from './reportFilters';
import { downloadCsv, downloadXlsx } from '@/lib/reportExport';

const PAGE_SIZE = 25;
const STATUS_LABELS: Record<string, string> = {
  available: 'Available',
  occupied: 'Occupied',
  full: 'Full',
};

interface OccupancyReportProps {
  filters: ReportFilterState;
  onFiltersChange: (next: ReportFilterState) => void;
  onClearFilters: () => void;
}

export default function OccupancyReport({ filters, onFiltersChange, onClearFilters }: OccupancyReportProps) {
  const [plots, setPlots] = useState<Plot[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await window.axios.get('/api/plots', { params: { limit: 10000, page: 1 } });
        if (!cancelled && res.data?.success) setPlots(res.data.data as Plot[]);
      } catch (err) {
        console.error('Error loading plots for occupancy report:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    return plots.filter((p) => {
      const status = p.computed_status || p.status;
      if (filters.status && filters.status !== 'all' && status !== filters.status) return false;
      if (filters.lotType && filters.lotType !== 'all' && p.lot_type !== filters.lotType) return false;
      if (!matchesSection(p.section || '', filters.section)) return false;
      if (!matchesPlot(p.plot_number, filters.plot)) return false;
      if (!matchesSearch(filters.search, p.plot_number, p.section, p.notes, p.name)) return false;
      // Occupancy has no inherent transaction date — date range ignored when empty.
      if ((filters.dateFrom || filters.dateTo) && !inDateRange(p.created_at, filters.dateFrom, filters.dateTo)) {
        return false;
      }
      return true;
    });
  }, [plots, filters]);

  useEffect(() => setPage(1), [filters]);

  const counts = useMemo(() => {
    let available = 0;
    let occupied = 0;
    let full = 0;
    for (const p of filtered) {
      const s = p.computed_status || p.status;
      if (s === 'available') available += 1;
      else if (s === 'occupied') occupied += 1;
      else if (s === 'full') full += 1;
    }
    const total = filtered.length;
    const utilization = total === 0 ? 0 : Math.round(((occupied + full) / total) * 100);
    return { total, available, occupied, full, utilization };
  }, [filtered]);

  const summary: SummaryCard[] = [
    { label: 'Total plots', value: counts.total },
    { label: 'Available', value: counts.available, accent: 'emerald' },
    { label: 'Occupied', value: counts.occupied, accent: 'amber' },
    { label: 'Full', value: counts.full, accent: 'rose' },
    { label: 'Utilization', value: `${counts.utilization}%`, accent: 'emerald' },
  ];

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const rows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const headers = ['No.', 'Plot', 'Section', 'Lot type', 'Status', 'Capacity', 'Occupants', 'Remaining', 'Updated'];
  const exportRows = () =>
    filtered.map((p, i) => [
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
      resultCount={filtered.length}
      loading={loading}
      summary={summary}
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
            options={[{ value: '', label: 'All' }, ...uniqueSections(plots).map((s) => ({ value: s, label: s }))]}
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
              { value: 'columbarium', label: 'Columbarium' },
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
      onExportCsv={() =>
        downloadCsv(
          `PLOT-OCCUPANCY-${new Date().toISOString().slice(0, 10)}.csv`,
          headers,
          exportRows(),
        )
      }
      onExportExcel={async () =>
        downloadXlsx(
          `PLOT-OCCUPANCY-${new Date().toISOString().slice(0, 10)}.xlsx`,
          'Occupancy',
          [headers, ...exportRows()],
          { colWidths: headers.map(() => ({ wch: 14 })) },
        )
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-600 border-collapse min-w-[900px]">
          <thead>
            <tr className="bg-slate-900 text-white">
              <th colSpan={9} className="p-3 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                Plot Occupancy & Inventory
              </th>
            </tr>
            <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
              <th className="p-3">No.</th>
              <th className="p-3">Plot</th>
              <th className="p-3">Section</th>
              <th className="p-3">Lot type</th>
              <th className="p-3">Status</th>
              <th className="p-3">Capacity</th>
              <th className="p-3">Occupants</th>
              <th className="p-3">Remaining</th>
              <th className="p-3">Updated</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-semibold">
            {rows.map((p, idx) => {
              const status = p.computed_status || p.status;
              return (
                <tr key={p.id} className="hover:bg-slate-50/50">
                  <td className="p-3 text-slate-400 font-mono">{(currentPage - 1) * PAGE_SIZE + idx + 1}</td>
                  <td className="p-3 text-emerald-700 font-bold">{p.plot_number}</td>
                  <td className="p-3">{p.section}</td>
                  <td className="p-3">{p.lot_type}</td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                        status === 'available'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-100'
                          : status === 'occupied'
                            ? 'bg-amber-50 text-amber-800 border-amber-100'
                            : 'bg-rose-50 text-rose-800 border-rose-100'
                      }`}
                    >
                      {STATUS_LABELS[status] ?? status}
                    </span>
                  </td>
                  <td className="p-3">{p.capacity ?? '—'}</td>
                  <td className="p-3">{p.occupant_count ?? '—'}</td>
                  <td className="p-3">{p.remaining_capacity ?? '—'}</td>
                  <td className="p-3 text-slate-500">{fmtDateShort(p.updated_at)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <PaginationRow page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
    </ReportFrame>
  );
}

function uniqueSections(plots: Plot[]): string[] {
  return [...new Set(plots.map((p) => p.section).filter(Boolean))].sort();
}
