import React, { useEffect, useMemo, useState, useDeferredValue } from 'react';
import { formatClientName } from '@/lib/clientFormat';
import ReportFrame, { type SummaryCard } from './ReportFrame';
import PaginationRow from './PaginationRow';
import { DateField, SelectField, TextField } from './FilterFields';
import type { ReportFilterState } from './reportFilters';
import { fmtDateShort, fmtPhp } from './reportFilters';
import { downloadCsv } from '@/lib/reportExport';
import { exportMtoContractsXlsx, type ReportContract } from './exportMtoContracts';
import { useReportRows, fetchReportAll } from './useReportRows';

const PAGE_SIZE = 25;
const URL = '/api/reports/contracts';

/** On-screen table column count — CSV carries extra columns not rendered in the UI. */
const TABLE_COL_COUNT = 14;

const isoDate = (v?: string | null): string => (v ? String(v).slice(0, 10) : '');

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  for_plot_assignment: 'For Plot Assignment',
  permit_issued: 'Permit Issued',
  rental_computed: 'Rental Computed',
  paid: 'Paid',
  pending_approval: 'Pending Approval',
  approved: 'Approved',
  released: 'Released',
  cancelled: 'Cancelled',
  settled: 'Settled',
};

const PAYMENT_LABELS: Record<string, string> = {
  paid: 'Fully paid',
  outstanding: 'Outstanding balance',
  unpaid: 'No payment recorded',
};

interface RegisterSummary {
  total: number;
  total_due: number;
  total_paid: number;
  balance: number;
}

interface ContractRegisterReportProps {
  filters: ReportFilterState;
  onFiltersChange: (next: ReportFilterState) => void;
  onClearFilters: () => void;
}

/**
 * Contract Register — server-filtered through `/api/reports/contracts`.
 * Only the preview page is fetched; CSV/Excel re-request the full filtered
 * set with `per_page=all` so exports stay complete without holding 1.5k+
 * contracts in memory while browsing.
 */
export default function ContractRegisterReport({ filters, onFiltersChange, onClearFilters }: ContractRegisterReportProps) {
  const [page, setPage] = useState(1);
  const deferredSearch = useDeferredValue(filters.search);

  useEffect(() => setPage(1), [filters]);

  const params = useMemo(() => {
    const p: Record<string, string | number> = { page, per_page: PAGE_SIZE };
    const q = deferredSearch.trim();
    if (q) p.q = q;
    if (filters.status && filters.status !== 'all') p.status = filters.status;
    if (filters.lotType && filters.lotType !== 'all') p.contract_type = filters.lotType;
    if (filters.gender === 'paid' || filters.gender === 'outstanding' || filters.gender === 'unpaid') {
      p.payment = filters.gender;
    }
    if (filters.dateFrom) p.date_from = filters.dateFrom;
    if (filters.dateTo) p.date_to = filters.dateTo;
    if (filters.section.trim()) p.section = filters.section.trim();
    if (filters.plot.trim()) p.plot = filters.plot.trim();
    if (filters.orNumber.trim()) p.or_number = filters.orNumber.trim();
    return p;
  }, [page, deferredSearch, filters.status, filters.lotType, filters.gender, filters.dateFrom, filters.dateTo, filters.section, filters.plot, filters.orNumber]);

  const { rows, meta, summary, loading, loadFailed, printAll } = useReportRows<ReportContract, RegisterSummary>(URL, params);

  const summaryCards: SummaryCard[] = useMemo(() => {
    if (!summary) return [];
    return [
      { label: 'Contracts', value: summary.total },
      { label: 'Total amount due', value: fmtPhp(summary.total_due) },
      { label: 'Total paid', value: fmtPhp(summary.total_paid), accent: 'emerald' },
      { label: 'Outstanding balance', value: fmtPhp(summary.balance), accent: 'amber' },
    ];
  }, [summary]);

  const headers = [
    'No.',
    'Contract #',
    'Status',
    'Type',
    'Client',
    'Deceased',
    'Date of birth',
    'Date of death',
    'Section',
    'Plot',
    'Contract date',
    'Commencement',
    'Expiration',
    'OR #',
    'Date paid',
    'Total amount',
    'Amount paid',
    'Balance',
  ];
  const exportRows = (all: ReportContract[]) =>
    all.map((c, i) => [
      i + 1,
      c.contract_number || '',
      c.status,
      c.contract_type,
      formatClientName(c.client),
      c.deceased_name_new || c.deceased_name_old || '',
      isoDate(c.deceased_record?.date_of_birth || c.born_on_new),
      isoDate(c.deceased_record?.date_of_death || c.died_on_new || c.died_on_old),
      c.plot?.section || '',
      c.plot?.plot_number || '',
      c.contract_date ? String(c.contract_date).slice(0, 10) : '',
      c.commencement_date ? String(c.commencement_date).slice(0, 10) : '',
      c.expiration_date ? String(c.expiration_date).slice(0, 10) : '',
      c.or_number || '',
      c.date_paid ? String(c.date_paid).slice(0, 10) : '',
      c.total_due,
      Number(c.amount_paid) || 0,
      Number(c.balance_remaining) || 0,
    ]);

  return (
    <ReportFrame
      title="Contract Register"
      description="Read-only contract book for reporting — editing stays in Contracts / Workspace."
      filters={filters}
      onFiltersChange={onFiltersChange}
      statusLabels={{ ...STATUS_LABELS, ...PAYMENT_LABELS }}
      resultCount={meta.total}
      loading={loading || deferredSearch !== filters.search}
      loadFailed={loadFailed}
      onPrint={printAll}
      summary={summaryCards}
      onClearFilters={onClearFilters}
      filterControls={
        <>
          <SelectField
            id="con-status"
            label="Contract status"
            value={filters.status}
            onChange={(v) => onFiltersChange({ ...filters, status: v })}
            options={[
              { value: 'all', label: 'All statuses' },
              ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
            ]}
          />
          <SelectField
            id="con-type"
            label="Contract type"
            value={filters.lotType}
            onChange={(v) => onFiltersChange({ ...filters, lotType: v })}
            options={[
              { value: 'all', label: 'All types' },
              { value: 'new', label: 'New' },
              { value: 'renewal', label: 'Renewal' },
            ]}
          />
          <SelectField
            id="con-pay"
            label="Payment"
            value={filters.gender}
            onChange={(v) => onFiltersChange({ ...filters, gender: v })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'paid', label: 'Fully paid' },
              { value: 'outstanding', label: 'Outstanding' },
              { value: 'unpaid', label: 'Unpaid' },
            ]}
          />
          <DateField
            id="con-from"
            label="Date from"
            value={filters.dateFrom}
            onChange={(v) => onFiltersChange({ ...filters, dateFrom: v })}
          />
          <DateField
            id="con-to"
            label="Date to"
            value={filters.dateTo}
            onChange={(v) => onFiltersChange({ ...filters, dateTo: v })}
          />
          <TextField
            id="con-section"
            label="Section"
            value={filters.section}
            onChange={(v) => onFiltersChange({ ...filters, section: v })}
            placeholder="A"
          />
          <TextField
            id="con-plot"
            label="Plot"
            value={filters.plot}
            onChange={(v) => onFiltersChange({ ...filters, plot: v })}
          />
          <TextField
            id="con-or"
            label="OR #"
            value={filters.orNumber}
            onChange={(v) => onFiltersChange({ ...filters, orNumber: v })}
          />
        </>
      }
      onExportCsv={async () =>
        downloadCsv(`CONTRACT-REGISTER-${new Date().toISOString().slice(0, 10)}.csv`, headers, exportRows(await fetchReportAll<ReportContract>(URL, params)))
      }
      onExportExcel={async () => exportMtoContractsXlsx(await fetchReportAll<ReportContract>(URL, params))}
    >
      <div className="flex-1 min-h-0 overflow-auto print:overflow-visible print:h-auto">
        <table className="w-full text-left text-xs text-muted-fg min-w-[1100px] border-collapse">
          <thead>
            <tr className="bg-primary text-white">
              <th colSpan={TABLE_COL_COUNT} className="p-3 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                Contract Register (Deed Contracts)
              </th>
            </tr>
            <tr className="bg-muted text-muted-fg uppercase text-[10px] tracking-wider font-bold">
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">No.</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Contract #</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Status</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Type</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Client</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Deceased</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Section</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Plot</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Contract date</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Term</th>
              <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">OR #</th>
              <th className="p-3 text-right sticky top-0 z-10 bg-muted border-b border-border">Total</th>
              <th className="p-3 text-right sticky top-0 z-10 bg-muted border-b border-border">Paid</th>
              <th className="p-3 text-right sticky top-0 z-10 bg-muted border-b border-border">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border font-semibold">
            {rows.map((c, idx) => (
              <tr key={c.id} className="hover:bg-muted/50">
                <td className="p-3 text-muted-fg font-mono">{(meta.current_page - 1) * meta.per_page + idx + 1}</td>
                <td className="p-3 text-primary font-bold whitespace-nowrap">{c.contract_number || '—'}</td>
                <td className="p-3">
                  <span className="px-2 py-0.5 rounded-md bg-muted border border-border text-[10px] font-extrabold uppercase">
                    {STATUS_LABELS[c.status] ?? c.status}
                  </span>
                </td>
                <td className="p-3 capitalize">{c.contract_type}</td>
                <td className="p-3 whitespace-nowrap">{formatClientName(c.client) || '—'}</td>
                <td className="p-3 whitespace-nowrap">{c.deceased_name_new || c.deceased_name_old || '—'}</td>
                <td className="p-3">{c.plot?.section || '—'}</td>
                <td className="p-3">{c.plot?.plot_number || '—'}</td>
                <td className="p-3">{fmtDateShort(c.contract_date)}</td>
                <td className="p-3 whitespace-nowrap text-muted-fg">
                  {fmtDateShort(c.commencement_date)} → {fmtDateShort(c.expiration_date)}
                </td>
                <td className="p-3 font-mono">{c.or_number || '—'}</td>
                <td className="p-3 text-right">{fmtPhp(c.total_due)}</td>
                <td className="p-3 text-right font-bold text-primary">{fmtPhp(c.amount_paid)}</td>
                <td className="p-3 text-right font-bold text-secondary-fg">{fmtPhp(c.balance_remaining)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PaginationRow
        page={meta.current_page}
        pageSize={meta.per_page}
        total={meta.total}
        onPageChange={setPage}
      />
    </ReportFrame>
  );
}
