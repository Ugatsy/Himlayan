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
  default: 'text-slate-900',
  emerald: 'text-emerald-700',
  amber: 'text-amber-700',
  rose: 'text-rose-700',
};

interface ReportFrameProps {
  title: string;
  description?: string;
  filters: ReportFilterState;
  onFiltersChange: (next: ReportFilterState) => void;
  statusLabels?: Record<string, string>;
  resultCount: number;
  loading?: boolean;
  summary?: SummaryCard[];
  onClearFilters: () => void;
  onExportExcel?: () => void | Promise<void>;
  onExportCsv?: () => void;
  filterControls?: React.ReactNode;
  children: React.ReactNode;
  empty?: boolean;
}

/**
 * Shared report chrome: title → filters → active chips → summary → table → export.
 * Export handlers must receive the same filtered rows shown in `children`.
 */
export default function ReportFrame({
  title,
  description,
  filters,
  onFiltersChange,
  statusLabels,
  resultCount,
  loading = false,
  summary,
  onClearFilters,
  onExportExcel,
  onExportCsv,
  filterControls,
  children,
  empty,
}: ReportFrameProps) {
  const chips = activeFilterChips(filters, statusLabels);
  const noRows = empty || resultCount === 0;
  const exportDisabled = loading || noRows;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-heading italic font-bold text-slate-900">{title}</h2>
          {description && <p className="text-xs text-slate-500 mt-0.5">{description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-3 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
            title="Print current filtered view"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
          <button
            type="button"
            onClick={() => onExportCsv?.()}
            disabled={exportDisabled || !onExportCsv}
            className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-3 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Download filtered rows as CSV"
          >
            <FileText className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              void onExportExcel?.();
            }}
            disabled={exportDisabled || !onExportExcel}
            className="bg-slate-900 hover:bg-slate-800 text-white font-bold px-3 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Download filtered rows as Excel (.xlsx)"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[180px]">
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1" htmlFor="report-search">
              Search
            </label>
            <input
              id="report-search"
              type="search"
              value={filters.search}
              onChange={(e) => onFiltersChange({ ...filters, search: e.target.value })}
              placeholder="Name, number, OR…"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>
          {filterControls}
          <button
            type="button"
            onClick={onClearFilters}
            disabled={!hasActiveFilters(filters)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer flex items-center gap-1"
          >
            <Filter className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>

        {chips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
            <span className="text-[10px] font-bold uppercase text-slate-400">Filters:</span>
            {chips.map((chip) => (
              <span
                key={chip}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-100 text-[10px] font-bold text-emerald-800"
              >
                {chip}
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="hover:text-emerald-900 cursor-pointer"
                  aria-label="Clear filters"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            <span className="ml-auto text-[11px] font-bold text-slate-600">
              {resultCount.toLocaleString()} record{resultCount === 1 ? '' : 's'}
            </span>
          </div>
        ) : (
          <div className="text-[11px] text-slate-400 font-semibold">
            {resultCount.toLocaleString()} record{resultCount === 1 ? '' : 's'} (no filters)
          </div>
        )}
      </div>

      {summary && summary.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {summary.map((card) => (
            <div key={card.label} className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{card.label}</div>
              <p className={`mt-1 text-xl font-heading font-bold ${ACCENT[card.accent ?? 'default']}`}>
                {card.value}
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="bg-white border border-slate-200/80 rounded-3xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-slate-500 text-xs">
            <div className="animate-spin w-5 h-5 border-2 border-emerald-700 border-t-transparent rounded-full mx-auto mb-3" />
            <p className="font-semibold text-slate-400">Loading report…</p>
          </div>
        ) : noRows ? (
          <div className="p-16 text-center text-slate-400 text-xs space-y-2">
            <Filter className="w-10 h-10 text-slate-200 mx-auto" />
            <p className="font-bold text-slate-500">No records found</p>
            <p className="text-slate-400">No records match the current filters.</p>
            <button
              type="button"
              onClick={onClearFilters}
              className="mt-2 px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold text-xs cursor-pointer hover:bg-slate-50"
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
