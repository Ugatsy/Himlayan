import React from 'react';
import { Download, FileText, Filter, Printer, X } from 'lucide-react';
import type { ReportFilterState } from './reportFilters';
import { activeFilterChips, hasActiveFilters } from './reportFilters';

export interface SummaryCard {
  label: string;
  value: string | number;
  accent?: 'default' | 'emerald' | 'amber' | 'rose';
}

const ACCENT: Record<NonNullable<SummaryCard['accent']>, string> = {
  default: 'text-foreground',
  emerald: 'text-primary',
  amber: 'text-secondary-fg',
  rose: 'text-destructive',
};

interface ReportFrameProps {
  title: string;
  description?: string;
  filters: ReportFilterState;
  onFiltersChange: (next: ReportFilterState) => void;
  statusLabels?: Record<string, string>;
  resultCount: number;
  loading?: boolean;
  loadFailed?: boolean;
  summary?: SummaryCard[];
  onClearFilters: () => void;
  onPrint: () => Promise<void>;
  onExportExcel?: () => void | Promise<void>;
  onExportCsv?: () => void | Promise<void>;
  filterControls?: React.ReactNode;
  children: React.ReactNode;
  empty?: boolean;
}

/**
 * Shared report chrome: title → filters → active chips → summary → table → export.
 * Export handlers must receive the same filtered rows shown in `children`.
 *
 * Layout is a flex column sized by the Reports page shell: the chrome stays
 * pinned and only the table card scrolls (print expands everything again via
 * the `print:` variants).
 */
export default function ReportFrame({
  title,
  description,
  filters,
  onFiltersChange,
  statusLabels,
  resultCount,
  loading = false,
  loadFailed = false,
  summary,
  onClearFilters,
  onPrint,
  onExportExcel,
  onExportCsv,
  filterControls,
  children,
  empty,
}: ReportFrameProps) {
  const chips = activeFilterChips(filters, statusLabels);
  const noRows = empty || resultCount === 0;
  const [exporting, setExporting] = React.useState(false);
  const [exportError, setExportError] = React.useState(false);
  const hasResult = !loading && !loadFailed;
  const exportDisabled = !hasResult || noRows || exporting;

  const handleExport = async (exportReport?: () => void | Promise<void>) => {
    setExporting(true);
    setExportError(false);
    try {
      await exportReport?.();
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div data-report-print className="flex-1 min-h-0 flex flex-col gap-4 print:flex-none print:h-auto">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 shrink-0">
        <div>
          <h2 className="text-lg font-display italic font-bold text-foreground">{title}</h2>
          {description && <p className="text-xs text-muted-fg mt-0.5">{description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
          <button
            type="button"
            onClick={() => void handleExport(onPrint)}
            disabled={exportDisabled}
            className="border border-border bg-card hover:bg-muted text-foreground font-bold px-3 py-2 rounded-md text-xs flex items-center gap-1.5 cursor-pointer"
            title="Print current filtered view"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
          <button
            type="button"
            onClick={() => void handleExport(onExportCsv)}
            disabled={exportDisabled || !onExportCsv}
            className="border border-border bg-card hover:bg-muted text-foreground font-bold px-3 py-2 rounded-md text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Download filtered rows as CSV"
          >
            <FileText className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void handleExport(onExportExcel)}
            disabled={exportDisabled || !onExportExcel}
            className="bg-primary hover:bg-primary-dark text-white font-bold px-3 py-2 rounded-md text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Download filtered rows as Excel (.xlsx)"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
        </div>
      </div>
      {exportError && <p role="alert" className="text-xs text-destructive print:hidden">Could not export the report. Please try again.</p>}

      <div className="bg-card border border-border/80 rounded-md p-4 shadow-sm space-y-3 shrink-0">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[180px]">
            <label className="block text-[10px] font-bold uppercase text-muted-fg mb-1" htmlFor="report-search">
              Search
            </label>
            <input
              id="report-search"
              type="search"
              value={filters.search}
              onChange={(e) => onFiltersChange({ ...filters, search: e.target.value })}
              placeholder="Name, number, OR…"
              className="w-full bg-muted border border-border rounded-md px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-2 focus:ring-ring/30"
            />
          </div>
          {filterControls}
          <button
            type="button"
            onClick={onClearFilters}
            disabled={!hasActiveFilters(filters)}
            className="px-3 py-2 rounded-md border border-border text-xs font-bold text-muted-fg hover:bg-muted disabled:opacity-40 cursor-pointer flex items-center gap-1"
          >
            <Filter className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>

        {chips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border">
            <span className="text-[10px] font-bold uppercase text-muted-fg">Filters:</span>
            {chips.map((chip) => (
              <span
                key={chip}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-success/10 border border-success/25 text-[10px] font-bold text-success"
              >
                {chip}
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="hover:text-primary cursor-pointer"
                  aria-label="Clear filters"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            {hasResult && <span className="ml-auto text-[11px] font-bold text-muted-fg">
              {resultCount.toLocaleString()} record{resultCount === 1 ? '' : 's'}
            </span>}
          </div>
        ) : hasResult && (
          <div className="text-[11px] text-muted-fg font-semibold">
            {resultCount.toLocaleString()} record{resultCount === 1 ? '' : 's'} (no filters)
          </div>
        )}
      </div>

      {hasResult && summary && summary.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 shrink-0">
          {summary.map((card) => (
            <div key={card.label} className="bg-card border border-border/80 rounded-md p-4 shadow-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-fg">{card.label}</div>
              <p className={`mt-1 text-xl font-display font-bold ${ACCENT[card.accent ?? 'default']}`}>
                {card.value}
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="bg-card border border-border/80 rounded-md shadow-sm overflow-hidden flex flex-col flex-1 min-h-0 print:block print:h-auto print:overflow-visible">
        {loading ? (
          <div className="p-16 text-center text-muted-fg text-xs">
            <div className="h-8 w-8 rounded-lg bg-muted mx-auto mb-3" />
            <p className="font-semibold text-muted-fg">Loading report…</p>
          </div>
        ) : loadFailed ? (
          <p role="alert" className="p-16 text-center text-destructive text-xs">Could not load the report. Please try again.</p>
        ) : noRows ? (
          <div className="p-16 text-center text-muted-fg text-xs space-y-2">
            <Filter className="w-10 h-10 text-muted-fg/40 mx-auto" />
            <p className="font-bold text-muted-fg">No records found</p>
            <p className="text-muted-fg">No records match the current filters.</p>
            <button
              type="button"
              onClick={onClearFilters}
              className="mt-2 px-4 py-2 rounded-md border border-border bg-card text-foreground font-bold text-xs cursor-pointer hover:bg-muted"
            >
              Clear Filters
            </button>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
