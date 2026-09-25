import React, { useEffect, useMemo, useState } from 'react';
import type { Burial } from '@/types';
import ReportFrame, { type SummaryCard } from './ReportFrame';
import PaginationRow from './PaginationRow';
import { DateField, SelectField, TextField } from './FilterFields';
import type { ReportFilterState } from './reportFilters';
import {
  fmtDateShort,
  fmtPhp,
  inDateRange,
  matchesPlot,
  matchesSearch,
  matchesSection,
  sectionOf,
} from './reportFilters';
import { downloadCsv } from '@/lib/reportExport';
import { exportMtoLedgerXlsx } from './exportMtoLedger';

const PAGE_SIZE = 25;

const STATUS_LABELS: Record<string, string> = {
  paid: 'Paid',
  outstanding: 'Outstanding',
};

interface FinancialLedgerReportProps {
  filters: ReportFilterState;
  onFiltersChange: (next: ReportFilterState) => void;
  onClearFilters: () => void;
}

export default function FinancialLedgerReport({ filters, onFiltersChange, onClearFilters }: FinancialLedgerReportProps) {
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
        console.error('Error loading financial ledger:', err);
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
      if (!inDateRange(b.date_paid || b.burial_date, filters.dateFrom, filters.dateTo)) return false;
      if (!matchesSection(sectionOf(b), filters.section)) return false;
      if (!matchesPlot(b.tomb_lot_no || b.plot?.plot_number, filters.plot)) return false;
      if (filters.orNumber.trim() && !(b.receipt_number || '').toLowerCase().includes(filters.orNumber.trim().toLowerCase())) {
        return false;
      }
      const amount = Number(b.amount_paid) || 0;
      if (filters.status === 'paid' && amount <= 0) return false;
      if (filters.status === 'outstanding' && amount > 0) return false;
      if (
        !matchesSearch(
          filters.search,
          b.deceased_name,
          b.deceased_name_new,
          b.ledger_number,
          b.receipt_number,
          b.informant_name,
          b.tomb_lot_no,
          sectionOf(b),
        )
      ) {
        return false;
      }
      return true;
    });
  }, [entries, filters]);

  useEffect(() => setPage(1), [filters]);

  const summary: SummaryCard[] = useMemo(() => {
    const totalPaid = filtered.reduce((sum, b) => sum + (Number(b.amount_paid) || 0), 0);
    const withPayment = filtered.filter((b) => (Number(b.amount_paid) || 0) > 0).length;
    return [
      { label: 'Transactions', value: filtered.length },
      { label: 'With payment', value: withPayment, accent: 'emerald' },
      { label: 'Total paid', value: fmtPhp(totalPaid), accent: 'emerald' },
      { label: 'No payment yet', value: filtered.length - withPayment, accent: 'amber' },
    ];
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const rows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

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

  const exportRows = () =>
    filtered.map((b, i) => [
      i + 1,
      b.ledger_number || '',
      b.deceased_name || '',
      b.deceased_name_new || '',
      sectionOf(b),
      b.tomb_lot_no || '',
      b.date_paid ? String(b.date_paid).slice(0, 10) : '',
      b.receipt_number || '',
      Number(b.amount_paid) || 0,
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
      resultCount={filtered.length}
      loading={loading}
      summary={summary}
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
      onExportCsv={() =>
        downloadCsv(`LOT-RENTAL-LEDGER-${new Date().toISOString().slice(0, 10)}.csv`, headers, exportRows())
      }
      onExportExcel={async () => exportMtoLedgerXlsx(filtered)}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-600 min-w-[1200px] border-collapse">
          <thead>
            <tr className="bg-slate-900 text-white">
              <th colSpan={headers.length} className="p-3 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                Municipal Cemetery — Lot Rental Ledger
                <span className="ml-4 font-semibold tracking-normal normal-case opacity-80">
                  As of {new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })}
                </span>
              </th>
            </tr>
            <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
              <th className="p-3">No.</th>
              <th className="p-3">Ledger #</th>
              <th className="p-3">Deceased (old)</th>
              <th className="p-3">Deceased (new)</th>
              <th className="p-3">Section</th>
              <th className="p-3">Lot</th>
              <th className="p-3">Date paid</th>
              <th className="p-3">OR #</th>
              <th className="p-3 text-right">Amount paid</th>
              <th className="p-3">Term begin</th>
              <th className="p-3">Term end</th>
              <th className="p-3">Informant</th>
              <th className="p-3">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-semibold">
            {rows.map((b, idx) => (
              <tr key={b.id} className="hover:bg-slate-50/50">
                <td className="p-3 text-slate-400 font-mono">{(currentPage - 1) * PAGE_SIZE + idx + 1}</td>
                <td className="p-3 font-mono">{b.ledger_number || '—'}</td>
                <td className="p-3 text-slate-800">{b.deceased_name || '—'}</td>
                <td className="p-3 text-slate-500">{b.deceased_name_new || '—'}</td>
                <td className="p-3">{sectionOf(b) || '—'}</td>
                <td className="p-3 text-emerald-700 font-bold">{b.tomb_lot_no || '—'}</td>
                <td className="p-3">{fmtDateShort(b.date_paid)}</td>
                <td className="p-3 font-mono">{b.receipt_number || '—'}</td>
                <td className="p-3 text-right font-bold text-slate-800">{fmtPhp(b.amount_paid)}</td>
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
      <PaginationRow page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} unit="entries" onPageChange={setPage} />
    </ReportFrame>
  );
}
