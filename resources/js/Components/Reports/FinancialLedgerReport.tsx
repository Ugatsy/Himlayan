import React, { useEffect, useMemo, useState, useDeferredValue } from 'react';
import type { Burial } from '@/types';
import ReportFrame, { type SummaryCard } from './ReportFrame';
import PaginationRow from './PaginationRow';
import { DateField, SelectField, TextField } from './FilterFields';
import type { ReportFilterState } from './reportFilters';
import { fmtDateShort, fmtPhp, lotOf, sectionOf } from './reportFilters';
import { downloadCsv } from '@/lib/reportExport';
import { exportMtoLedgerXlsx } from './exportMtoLedger';
import { useReportRows, fetchReportAll } from './useReportRows';

const PAGE_SIZE = 25;
const URL = '/api/reports/burials';

const STATUS_LABELS: Record<string, string> = {
  paid: 'Paid',
  outstanding: 'Outstanding',
};

interface LedgerSummary {
  total: number;
  with_payment: number;
  total_paid: number;
  without_payment: number;
}

interface FinancialLedgerReportProps {
  filters: ReportFilterState;
  onFiltersChange: (next: ReportFilterState) => void;
  onClearFilters: () => void;
}

/**
 * Financial / Rental Ledger — server-filtered through `/api/reports/burials`
 * (`report=ledger`). Only the preview page is fetched; exports re-request the
 * full filtered set with `per_page=all`.
 */
export default function FinancialLedgerReport({ filters, onFiltersChange, onClearFilters }: FinancialLedgerReportProps) {
  const [page, setPage] = useState(1);
  const deferredSearch = useDeferredValue(filters.search);

  useEffect(() => setPage(1), [filters]);

  const params = useMemo(() => {
    const p: Record<string, string | number> = { report: 'ledger', page, per_page: PAGE_SIZE };
    const q = deferredSearch.trim();
    if (q) p.q = q;
    if (filters.dateFrom) p.date_from = filters.dateFrom;
    if (filters.dateTo) p.date_to = filters.dateTo;
    if (filters.section.trim()) p.section = filters.section.trim();
    if (filters.plot.trim()) p.plot = filters.plot.trim();
    if (filters.orNumber.trim()) p.or_number = filters.orNumber.trim();
    if (filters.status && filters.status !== 'all') p.status = filters.status;
    return p;
  }, [page, deferredSearch, filters.dateFrom, filters.dateTo, filters.section, filters.plot, filters.orNumber, filters.status]);

  const { rows, meta, summary, loading, loadFailed, printAll } = useReportRows<Burial, LedgerSummary>(URL, params);

  const summaryCards: SummaryCard[] = useMemo(() => {
    if (!summary) return [];
    return [
      { label: 'Transactions', value: summary.total },
      { label: 'With payment', value: summary.with_payment, accent: 'emerald' },
      { label: 'Total paid', value: fmtPhp(summary.total_paid), accent: 'emerald' },
      { label: 'No payment yet', value: summary.without_payment, accent: 'amber' },
    ];
  }, [summary]);

  const headers = [
    'No.',
    'Ledger #',
    'Deceased (old)',
    'Deceased (new)',
    'Section',
    'Lot',
    'Date paid',
    'OR #',
    'Amount paid',
    'Term begin',
    'Term end',
    'Informant',
    'Remarks',
  ];

  const exportRows = (all: Burial[]) =>
    all.map((b, i) => [
      i + 1,
      b.ledger_number || '',
      b.deceased_name || '',
      b.deceased_name_new || '',
      sectionOf(b),
      lotOf(b),
      b.date_paid ? String(b.date_paid).slice(0, 10) : '',
      b.receipt_number || '',
      b.amount_paid ?? '',
      b.term_begin || '',
      b.term_end || '',
      b.informant_name || '',
      b.remarks || '',
    ]);

  return (
    <ReportFrame
      title="Financial / Rental Ledger"
      description="Lot rental collections and official MTO combined ledger (filtered rows drive export)."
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
            id="fin-from"
            label="Date from"
            value={filters.dateFrom}
            onChange={(v) => onFiltersChange({ ...filters, dateFrom: v })}
          />
          <DateField
            id="fin-to"
            label="Date to"
            value={filters.dateTo}
            onChange={(v) => onFiltersChange({ ...filters, dateTo: v })}
          />
          <TextField
            id="fin-section"
            label="Section"
            value={filters.section}
            onChange={(v) => onFiltersChange({ ...filters, section: v })}
            placeholder="A"
          />
          <TextField
            id="fin-plot"
            label="Plot"
            value={filters.plot}
            onChange={(v) => onFiltersChange({ ...filters, plot: v })}
          />
          <TextField
            id="fin-or"
            label="OR #"
            value={filters.orNumber}
            onChange={(v) => onFiltersChange({ ...filters, orNumber: v })}
          />
          <SelectField
            id="fin-status"
            label="Payment"
            value={filters.status}
            onChange={(v) => onFiltersChange({ ...filters, status: v })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'paid', label: 'Paid' },
              { value: 'outstanding', label: 'No payment' },
            ]}
          />
        </>
      }
      onExportCsv={async () =>
        downloadCsv(`LOT-RENTAL-LEDGER-${new Date().toISOString().slice(0, 10)}.csv`, headers, exportRows(await fetchReportAll<Burial>(URL, params)))
      }
      onExportExcel={async () => exportMtoLedgerXlsx(await fetchReportAll<Burial>(URL, params), filters.section)}
    >
      <div className="flex-1 min-h-0 overflow-auto print:overflow-visible print:h-auto">
        <table className="w-full text-left text-xs text-muted-fg min-w-[1200px] border-collapse">
          <thead>
            <tr className="bg-primary text-white">
              <th colSpan={headers.length} className="p-3 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                Municipal Cemetery — Lot Rental Ledger
                <span className="ml-4 font-semibold tracking-normal normal-case opacity-80">
                  As of {new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })}
                </span>
              </th>
            </tr>
            <tr className="bg-muted text-muted-fg uppercase text-[10px] tracking-wider font-bold">
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">No.</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Ledger #</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Deceased (old)</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Deceased (new)</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Section</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Lot</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Date paid</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">OR #</th>
              <th className="p-3 text-right sticky top-0 z-10 bg-muted border-b border-border">Amount paid</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Term begin</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Term end</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Informant</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border font-semibold">
            {rows.map((b, idx) => (
              <tr key={b.id} className="hover:bg-muted/50">
                <td className="p-3 text-muted-fg font-mono">{(meta.current_page - 1) * meta.per_page + idx + 1}</td>
                <td className="p-3 font-mono">{b.ledger_number || '—'}</td>
                <td className="p-3 text-foreground">{b.deceased_name || '—'}</td>
                <td className="p-3 text-muted-fg">{b.deceased_name_new || '—'}</td>
                <td className="p-3">{sectionOf(b) || '—'}</td>
                <td className="p-3 text-primary font-bold">{lotOf(b) || '—'}</td>
                <td className="p-3">{fmtDateShort(b.date_paid)}</td>
                <td className="p-3 font-mono">{b.receipt_number || '—'}</td>
                <td className="p-3 text-right font-bold text-foreground">{fmtPhp(b.amount_paid)}</td>
                <td className="p-3">{b.term_begin || '—'}</td>
                <td className="p-3">{b.term_end || '—'}</td>
                <td className="p-3">{b.informant_name || '—'}</td>
                <td className="p-3 max-w-[160px] truncate italic" title={b.remarks || ''}>
                  {b.remarks || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PaginationRow page={meta.current_page} pageSize={meta.per_page} total={meta.total} unit="entries" onPageChange={setPage} />
    </ReportFrame>
  );
}
