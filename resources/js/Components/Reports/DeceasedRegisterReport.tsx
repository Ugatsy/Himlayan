import React, { useEffect, useMemo, useState } from 'react';
import { Eye, MapPin, User, FileText, X, Users } from 'lucide-react';
import { formatClientName, formatMiddleName } from '@/lib/clientFormat';
import ReportFrame, { type SummaryCard } from './ReportFrame';
import PaginationRow from './PaginationRow';
import { DateField, SelectField, TextField } from './FilterFields';
import type { ReportFilterState } from './reportFilters';
import { fmtDateShort, inDateRange, matchesPlot, matchesSearch, matchesSection } from './reportFilters';
import { downloadCsv, downloadXlsx } from '@/lib/reportExport';

interface DeceasedRecordContract {
  id: string;
  contract_number: string | null;
  client?: { id: string; full_name: string; contact_number: string | null } | null;
  plot?: { id: string; plot_number: string; section: string; lot_type: string } | null;
}

interface DeceasedRecordInquiry {
  id: string;
  full_name: string | null;
}

export interface DeceasedRecordRow {
  id: string;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  middle_initial: string | null;
  gender: string | null;
  date_of_birth: string | null;
  date_of_death: string | null;
  contract_id: string | null;
  inquiry_id: string | null;
  created_at: string;
  updated_at: string;
  contract?: DeceasedRecordContract | null;
  inquiry?: DeceasedRecordInquiry | null;
}

const PAGE_SIZE = 25;

function composeName(r: DeceasedRecordRow): string {
  if (r.full_name) return r.full_name;
  const parts = [r.last_name, r.first_name].filter(Boolean);
  if (parts.length === 0) return '—';
  let name = parts.join(', ');
  const middle = formatMiddleName(r.middle_initial);
  if (middle) name += ` ${middle}`;
  return name;
}

function capitalizeGender(g?: string | null): string {
  if (!g) return '—';
  return g.charAt(0).toUpperCase() + g.slice(1).toLowerCase();
}

interface DeceasedRegisterReportProps {
  filters: ReportFilterState;
  onFiltersChange: (next: ReportFilterState) => void;
  onClearFilters: () => void;
}

export default function DeceasedRegisterReport({
  filters,
  onFiltersChange,
  onClearFilters,
}: DeceasedRegisterReportProps) {
  const [records, setRecords] = useState<DeceasedRecordRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<DeceasedRecordRow | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await window.axios.get('/api/deceased-records');
        if (!cancelled && res.data?.success) setRecords(res.data.data as DeceasedRecordRow[]);
      } catch (err) {
        console.error('Error loading deceased register:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    return records.filter((r) => {
      if (!inDateRange(r.date_of_death, filters.dateFrom, filters.dateTo)) return false;
      if (filters.gender && filters.gender !== 'all' && (r.gender || '').toLowerCase() !== filters.gender) return false;
      const plotSec = r.contract?.plot?.section || '';
      const plotNo = r.contract?.plot?.plot_number || '';
      if (!matchesSection(plotSec, filters.section)) return false;
      if (!matchesPlot(plotNo, filters.plot)) return false;
      if (
        !matchesSearch(
          filters.search,
          composeName(r),
          r.contract?.contract_number,
          formatClientName(r.contract?.client),
          plotNo,
          r.inquiry?.full_name,
        )
      ) {
        return false;
      }
      return true;
    });
  }, [records, filters]);

  useEffect(() => setPage(1), [filters]);

  const summary: SummaryCard[] = useMemo(() => {
    const male = filtered.filter((r) => (r.gender || '').toLowerCase() === 'male').length;
    const female = filtered.filter((r) => (r.gender || '').toLowerCase() === 'female').length;
    const withContract = filtered.filter((r) => r.contract_id).length;
    return [
      { label: 'Matching records', value: filtered.length },
      { label: 'With contracts', value: withContract, accent: 'emerald' },
      { label: 'Male', value: male },
      { label: 'Female', value: female },
    ];
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const rows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const headers = ['No.', 'Full name', 'Gender', 'Date of birth', 'Date of death', 'Contract #', 'Client', 'Section', 'Plot'];
  const exportRows = () =>
    filtered.map((r, i) => [
      i + 1,
      composeName(r),
      capitalizeGender(r.gender),
      r.date_of_birth || '',
      r.date_of_death || '',
      r.contract?.contract_number || '',
      formatClientName(r.contract?.client) || '',
      r.contract?.plot?.section || '',
      r.contract?.plot?.plot_number || '',
    ]);

  return (
    <div>
      <ReportFrame
        title="Deceased Register"
        description="Searchable deceased registry — export matches the filtered count on screen."
        filters={filters}
        onFiltersChange={onFiltersChange}
        resultCount={filtered.length}
        loading={loading}
        summary={summary}
        onClearFilters={onClearFilters}
        filterControls={
          <>
            <SelectField
              id="dec-gender"
              label="Gender"
              value={filters.gender}
              onChange={(v) => onFiltersChange({ ...filters, gender: v })}
              options={[
                { value: 'all', label: 'All' },
                { value: 'male', label: 'Male' },
                { value: 'female', label: 'Female' },
              ]}
            />
            <DateField
              id="dec-from"
              label="Died from"
              value={filters.dateFrom}
              onChange={(v) => onFiltersChange({ ...filters, dateFrom: v })}
            />
            <DateField
              id="dec-to"
              label="Died to"
              value={filters.dateTo}
              onChange={(v) => onFiltersChange({ ...filters, dateTo: v })}
            />
            <TextField
              id="dec-section"
              label="Section"
              value={filters.section}
              onChange={(v) => onFiltersChange({ ...filters, section: v })}
              placeholder="A"
            />
            <TextField
              id="dec-plot"
              label="Plot"
              value={filters.plot}
              onChange={(v) => onFiltersChange({ ...filters, plot: v })}
            />
          </>
        }
        onExportCsv={() =>
          downloadCsv(`DECEASED-REGISTER-${new Date().toISOString().slice(0, 10)}.csv`, headers, exportRows())
        }
        onExportExcel={async () =>
          downloadXlsx(
            `DECEASED-REGISTER-${new Date().toISOString().slice(0, 10)}.xlsx`,
            'Deceased Register',
            [headers, ...exportRows()],
            { colWidths: headers.map(() => ({ wch: 16 })) },
          )
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600 min-w-[900px] border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white">
                <th colSpan={10} className="p-3 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                  Municipal Cemetery — Deceased Register
                </th>
              </tr>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                <th className="p-3">No.</th>
                <th className="p-3">Full name</th>
                <th className="p-3">Gender</th>
                <th className="p-3">Born</th>
                <th className="p-3">Died</th>
                <th className="p-3">Contract #</th>
                <th className="p-3">Client</th>
                <th className="p-3">Plot</th>
                <th className="p-3" colSpan={2}>
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-semibold">
              {rows.map((r, idx) => (
                <tr key={r.id} className="hover:bg-slate-50/50">
                  <td className="p-3 text-slate-400 font-mono">{(currentPage - 1) * PAGE_SIZE + idx + 1}</td>
                  <td className="p-3 text-slate-800 whitespace-nowrap">{composeName(r)}</td>
                  <td className="p-3">{capitalizeGender(r.gender)}</td>
                  <td className="p-3">{fmtDateShort(r.date_of_birth)}</td>
                  <td className="p-3">{fmtDateShort(r.date_of_death)}</td>
                  <td className="p-3 text-emerald-700 font-bold">{r.contract?.contract_number || '—'}</td>
                  <td className="p-3">{formatClientName(r.contract?.client) || '—'}</td>
                  <td className="p-3 whitespace-nowrap">
                    {r.contract?.plot ? (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[10px] font-extrabold border border-emerald-100">
                        Lot #{r.contract.plot.plot_number} (Sec {r.contract.plot.section})
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="p-3" colSpan={2}>
                    <button
                      type="button"
                      onClick={() => setSelected(r)}
                      className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 rounded-lg border border-slate-150 cursor-pointer inline-flex"
                      title="View record details"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationRow page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
      </ReportFrame>

      {selected && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 print:hidden">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 space-y-4 text-slate-900 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-emerald-600" />
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Deceased Record Card</h3>
              <button type="button" onClick={() => setSelected(null)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="space-y-4 text-xs font-semibold">
              <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-150">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-800 font-extrabold text-sm uppercase">
                  {composeName(selected).substring(0, 2)}
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Deceased Full Name</div>
                  <div className="font-extrabold text-slate-900 text-sm mt-0.5">{composeName(selected)}</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Gender</span>
                  <span className="text-slate-800 block font-bold mt-1">{capitalizeGender(selected.gender)}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Date of Birth</span>
                  <span className="text-slate-800 block font-bold mt-1">{fmtDateShort(selected.date_of_birth)}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Date of Death</span>
                  <span className="text-slate-800 block font-bold mt-1">{fmtDateShort(selected.date_of_death)}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Record Created</span>
                  <span className="text-slate-800 block font-bold mt-1">{fmtDateShort(selected.created_at)}</span>
                </div>
              </div>
              {selected.contract && (
                <div className="bg-emerald-50/50 p-3.5 rounded-2xl border border-emerald-100 space-y-2">
                  <span className="text-emerald-700 text-[10px] uppercase tracking-wider block font-bold flex items-center gap-1">
                    <FileText className="w-3 h-3" /> Contract Information
                  </span>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Contract #</span>
                      <span className="font-bold text-slate-800 block mt-0.5">
                        {selected.contract.contract_number || 'N/A'}
                      </span>
                    </div>
                    {selected.contract.client && (
                      <div>
                        <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Client</span>
                        <span className="font-bold text-slate-800 block mt-0.5">
                          {formatClientName(selected.contract.client)}
                        </span>
                      </div>
                    )}
                  </div>
                  {selected.contract.plot && (
                    <div className="pt-2 border-t border-emerald-200">
                      <span className="text-slate-400 text-[10px] uppercase tracking-wider block flex items-center gap-1">
                        <MapPin className="w-3 h-3" /> Plot
                      </span>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                          Lot #{selected.contract.plot.plot_number}
                        </span>
                        <span className="text-slate-600 font-medium">Section {selected.contract.plot.section}</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {selected.inquiry && (
                <div className="bg-sky-50/50 p-3 rounded-2xl border border-sky-100">
                  <span className="text-sky-700 text-[10px] uppercase tracking-wider block font-bold flex items-center gap-1">
                    <User className="w-3 h-3" /> Inquiry
                  </span>
                  <span className="text-slate-800 font-bold block mt-1">{selected.inquiry.full_name || 'N/A'}</span>
                </div>
              )}
              <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
                <Users className="w-3.5 h-3.5" /> Source: deceased-records API
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="w-full bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
            >
              Close Record Detail
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
