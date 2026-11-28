/** Shared report filter model — one state drives preview, cards, Excel, CSV, print. */
import { formatPesoOrDash } from '@/lib/money';

export type ReportId = 'occupancy' | 'ledger' | 'burials' | 'deceased' | 'contracts';
export type CenterTab = 'reports' | 'import' | 'history' | 'reconciliation';

export interface ReportFilterState {
  search: string;
  dateFrom: string;
  dateTo: string;
  section: string;
  status: string;
  gender: string;
  lotType: string;
  plot: string;
  orNumber: string;
}

export const emptyFilters = (): ReportFilterState => ({
  search: '',
  dateFrom: '',
  dateTo: '',
  section: '',
  status: '',
  gender: '',
  lotType: '',
  plot: '',
  orNumber: '',
});

export const REPORT_TABS: Array<{ id: ReportId; label: string }> = [
  { id: 'occupancy', label: 'Occupancy' },
  { id: 'ledger', label: 'Financial' },
  { id: 'burials', label: 'Burials' },
  { id: 'deceased', label: 'Deceased' },
  { id: 'contracts', label: 'Contracts' },
];

export const CENTER_TABS: Array<{ id: CenterTab; label: string }> = [
  { id: 'reports', label: 'Reports' },
  { id: 'import', label: 'Import Contracts' },
  { id: 'history', label: 'Import History' },
  { id: 'reconciliation', label: 'Reconciliation' },
];

export function isReportId(v: string | null): v is ReportId {
  return v === 'occupancy' || v === 'ledger' || v === 'burials' || v === 'deceased' || v === 'contracts';
}

export function isCenterTab(v: string | null): v is CenterTab {
  return v === 'reports' || v === 'import' || v === 'history' || v === 'reconciliation';
}

export function hasActiveFilters(f: ReportFilterState): boolean {
  return Object.values(f).some((v) => v !== '' && v !== 'all');
}

export function activeFilterChips(f: ReportFilterState, statusLabels?: Record<string, string>): string[] {
  const chips: string[] = [];
  if (f.search.trim()) chips.push(`Search: ${f.search.trim()}`);
  if (f.dateFrom || f.dateTo) chips.push(`Dates: ${f.dateFrom || '…'} – ${f.dateTo || '…'}`);
  if (f.section) chips.push(`Section ${f.section.toUpperCase()}`);
  if (f.plot.trim()) chips.push(`Plot: ${f.plot.trim()}`);
  if (f.lotType && f.lotType !== 'all') chips.push(`Lot: ${f.lotType}`);
  if (f.gender && f.gender !== 'all') chips.push(`Gender: ${f.gender}`);
  if (f.orNumber.trim()) chips.push(`OR: ${f.orNumber.trim()}`);
  if (f.status && f.status !== 'all') {
    chips.push(statusLabels?.[f.status] ?? f.status);
  }
  return chips;
}

export function inDateRange(value: string | null | undefined, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!value) return false;
  const d = String(value).slice(0, 10);
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
}

export function matchesSearch(query: string, ...fields: Array<string | null | undefined>): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => (f ?? '').toLowerCase().includes(q));
}

export function sectionOf(row: { section?: string | null; plot?: { section?: string | null } | null }): string {
  return row.section || row.plot?.section || '';
}

export function lotOf(row: { tomb_lot_no?: string | null; plot?: { plot_number?: string | null } | null }): string {
  return row.tomb_lot_no || row.plot?.plot_number || '';
}

export function matchesSection(rowSection: string, filterSection: string): boolean {
  if (!filterSection) return true;
  return rowSection.toUpperCase() === filterSection.toUpperCase();
}

export function matchesPlot(rowPlot: string | null | undefined, filterPlot: string): boolean {
  if (!filterPlot.trim()) return true;
  return (rowPlot ?? '').toLowerCase().includes(filterPlot.trim().toLowerCase());
}

export function fmtDateShort(d?: string | null): string {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  return dt.toLocaleDateString('en-PH', {
    year: 'numeric', month: 'short', day: 'numeric',
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(d) ? 'UTC' : undefined,
  });
}

/** Report money cells. Delegates so reports can't drift from the rest of the UI. */
export function fmtPhp(v?: number | string | null): string {
  return formatPesoOrDash(v);
}
