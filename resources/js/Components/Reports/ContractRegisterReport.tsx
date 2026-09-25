import React, { useEffect, useMemo, useState } from 'react';
import type { Contract } from '@/types';
import { formatClientName } from '@/lib/clientFormat';
import ReportFrame, { type SummaryCard } from './ReportFrame';
import PaginationRow from './PaginationRow';
import { DateField, SelectField, TextField } from './FilterFields';
import type { ReportFilterState } from './reportFilters';
import { fmtDateShort, fmtPhp, inDateRange, matchesPlot, matchesSearch, matchesSection } from './reportFilters';
import { downloadCsv } from '@/lib/reportExport';
import { exportMtoContractsXlsx } from './exportMtoContracts';

const PAGE_SIZE = 25;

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

interface ContractRegisterReportProps {
  filters: ReportFilterState;
  onFiltersChange: (next: ReportFilterState) => void;
  onClearFilters: () => void;
}

export default function ContractRegisterReport({ filters, onFiltersChange, onClearFilters }: ContractRegisterReportProps) {
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await window.axios.get('/api/contracts');
        if (!cancelled && res.data?.success) setContracts(res.data.data as Contract[]);
      } catch (err) {
        console.error('Error loading contract register:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    return contracts.filter((c) => {
      if (filters.status && filters.status !== 'all' && c.status !== filters.status) return false;
      if (filters.lotType && filters.lotType !== 'all' && c.contract_type !== filters.lotType) return false;
      if (!matchesSection(c.plot?.section || '', filters.section)) return false;
      if (!matchesPlot(c.plot?.plot_number, filters.plot)) return false;
      if (filters.orNumber.trim() && !(c.or_number || '').toLowerCase().includes(filters.orNumber.trim().toLowerCase())) {
        return false;
      }

      const paymentDate = c.date_paid || c.contract_date;
      if (!inDateRange(paymentDate, filters.dateFrom, filters.dateTo)) return false;

      if (
        !matchesSearch(
          filters.search,
          c.contract_number,
          c.deceased_name_new,
          c.deceased_name_old,
          formatClientName(c.client),
          c.plot?.plot_number,
          c.or_number,
          STATUS_LABELS[c.status],
        )
      ) {
        return false;
      }
      return true;
    });
  }, [contracts, filters]);

  const filteredWithPayment = useMemo(() => {
    if (filters.gender !== 'paid' && filters.gender !== 'outstanding' && filters.gender !== 'unpaid') {
      return filtered;
    }
    return filtered.filter((c) => {
      const balance = Number(c.balance_remaining) || 0;
      const amountPaid = Number(c.amount_paid) || 0;
      const paymentStatus = amountPaid > 0 && balance <= 0 ? 'paid' : amountPaid > 0 ? 'outstanding' : 'unpaid';
      return paymentStatus === filters.gender;
    });
  }, [filtered, filters.gender]);

  useEffect(() => setPage(1), [filters]);

  const summary: SummaryCard[] = useMemo(() => {
    const rows = filteredWithPayment;
    const totalDue = rows.reduce((s, c) => s + (Number(c.total_amount) || 0), 0);
    const totalPaid = rows.reduce((s, c) => s + (Number(c.amount_paid) || 0), 0);
    const balance = rows.reduce((s, c) => s + (Number(c.balance_remaining) || 0), 0);
    return [
      { label: 'Contracts', value: rows.length },
      { label: 'Total amount due', value: fmtPhp(totalDue) },
      { label: 'Total paid', value: fmtPhp(totalPaid), accent: 'emerald' },
      { label: 'Outstanding balance', value: fmtPhp(balance), accent: 'amber' },
    ];
  }, [filteredWithPayment]);

  const totalPages = Math.max(1, Math.ceil(filteredWithPayment.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filteredWithPayment.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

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
  const exportRows = () =>
    filteredWithPayment.map((c, i) => [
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
      Number(c.total_amount) || 0,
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
      resultCount={filteredWithPayment.length}
      loading={loading}
      summary={summary}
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
      onExportCsv={() =>
        downloadCsv(`CONTRACT-REGISTER-${new Date().toISOString().slice(0, 10)}.csv`, headers, exportRows())
      }
      onExportExcel={async () => exportMtoContractsXlsx(filteredWithPayment)}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-600 min-w-[1100px] border-collapse">
          <thead>
            <tr className="bg-slate-900 text-white">
              <th colSpan={TABLE_COL_COUNT} className="p-3 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                Contract Register (Deed Contracts)
              </th>
            </tr>
            <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
              <th className="p-3">No.</th>
              <th className="p-3">Contract #</th>
              <th className="p-3">Status</th>
              <th className="p-3">Type</th>
              <th className="p-3">Client</th>
              <th className="p-3">Deceased</th>
              <th className="p-3">Section</th>
              <th className="p-3">Plot</th>
              <th className="p-3">Contract date</th>
              <th className="p-3">Term</th>
              <th className="p-3">OR #</th>
              <th className="p-3 text-right">Total</th>
              <th className="p-3 text-right">Paid</th>
              <th className="p-3 text-right">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-semibold">
            {pageRows.map((c, idx) => (
              <tr key={c.id} className="hover:bg-slate-50/50">
                <td className="p-3 text-slate-400 font-mono">{(currentPage - 1) * PAGE_SIZE + idx + 1}</td>
                <td className="p-3 text-emerald-700 font-bold whitespace-nowrap">{c.contract_number || '—'}</td>
                <td className="p-3">
                  <span className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[10px] font-extrabold uppercase">
                    {STATUS_LABELS[c.status] ?? c.status}
                  </span>
                </td>
                <td className="p-3 capitalize">{c.contract_type}</td>
                <td className="p-3 whitespace-nowrap">{formatClientName(c.client) || '—'}</td>
                <td className="p-3 whitespace-nowrap">{c.deceased_name_new || c.deceased_name_old || '—'}</td>
                <td className="p-3">{c.plot?.section || '—'}</td>
                <td className="p-3">{c.plot?.plot_number || '—'}</td>
                <td className="p-3">{fmtDateShort(c.contract_date)}</td>
                <td className="p-3 whitespace-nowrap text-slate-500">
                  {fmtDateShort(c.commencement_date)} → {fmtDateShort(c.expiration_date)}
                </td>
                <td className="p-3 font-mono">{c.or_number || '—'}</td>
                <td className="p-3 text-right">{fmtPhp(c.total_amount)}</td>
                <td className="p-3 text-right font-bold text-emerald-700">{fmtPhp(c.amount_paid)}</td>
                <td className="p-3 text-right font-bold text-amber-700">{fmtPhp(c.balance_remaining)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PaginationRow
        page={currentPage}
        pageSize={PAGE_SIZE}
        total={filteredWithPayment.length}
        onPageChange={setPage}
      />
    </ReportFrame>
  );
}
