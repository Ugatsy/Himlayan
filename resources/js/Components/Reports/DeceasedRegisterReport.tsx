import React, { useEffect, useMemo, useState, useDeferredValue } from 'react';
import { Eye, MapPin, User, FileText, X, Users } from 'lucide-react';
import { formatClientName, formatMiddleName } from '@/lib/clientFormat';
import ReportFrame, { type SummaryCard } from './ReportFrame';
import PaginationRow from './PaginationRow';
import { DateField, SelectField, TextField } from './FilterFields';
import type { ReportFilterState } from './reportFilters';
import { fmtDateShort } from './reportFilters';
import { downloadCsv, downloadXlsx } from '@/lib/reportExport';
import { useReportRows, fetchReportAll } from './useReportRows';

interface DeceasedPlot {
  id: string;
  plot_number: string;
  section: string;
  lot_type: string;
}

interface DeceasedRecordContract {
  id: string;
  contract_number: string | null;
  client?: { id: string; full_name: string | null; contact_number: string | null } | null;
  plot?: DeceasedPlot | null;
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
  contract?: DeceasedRecordContract | null;
  plot?: DeceasedPlot | null;
  inquiry?: DeceasedRecordInquiry | null;
}

interface DeceasedSummary {
  total: number;
  with_contract: number;
  male: number;
  female: number;
}

const PAGE_SIZE = 25;
const URL = '/api/reports/deceased';
const plotOf = (r: DeceasedRecordRow) => r.contract?.plot ?? r.plot;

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

/**
 * Deceased Register — server-filtered through `/api/reports/deceased`
 * (the Contracts "Deceased" tab, DeceasedRecordsContent, feeds from the
 * same endpoint). Only the preview page is fetched; exports re-request the
 * full filtered set.
 */
export default function DeceasedRegisterReport({
  filters,
  onFiltersChange,
  onClearFilters,
}: DeceasedRegisterReportProps) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<DeceasedRecordRow | null>(null);
  const deferredSearch = useDeferredValue(filters.search);

  useEffect(() => setPage(1), [filters]);

  const params = useMemo(() => {
    const p: Record<string, string | number> = { page, per_page: PAGE_SIZE };
    const q = deferredSearch.trim();
    if (q) p.q = q;
    if (filters.gender && filters.gender !== 'all') p.gender = filters.gender;
    if (filters.dateFrom) p.date_from = filters.dateFrom;
    if (filters.dateTo) p.date_to = filters.dateTo;
    if (filters.section.trim()) p.section = filters.section.trim();
    if (filters.plot.trim()) p.plot = filters.plot.trim();
    return p;
  }, [page, deferredSearch, filters.gender, filters.dateFrom, filters.dateTo, filters.section, filters.plot]);

  const { rows, meta, summary, loading, loadFailed, printAll } = useReportRows<DeceasedRecordRow, DeceasedSummary>(URL, params);

  const summaryCards: SummaryCard[] = useMemo(() => {
    if (!summary) return [];
    return [
      { label: 'Matching records', value: summary.total },
      { label: 'With contracts', value: summary.with_contract, accent: 'emerald' },
      { label: 'Male', value: summary.male },
      { label: 'Female', value: summary.female },
    ];
  }, [summary]);

  const headers = ['No.', 'Full name', 'Gender', 'Date of birth', 'Date of death', 'Contract #', 'Client', 'Section', 'Plot'];
  const selectedPlot = selected ? plotOf(selected) : null;
  const exportRows = (all: DeceasedRecordRow[]) =>
    all.map((r, i) => [
      i + 1,
      composeName(r),
      capitalizeGender(r.gender),
      r.date_of_birth || '',
      r.date_of_death || '',
      r.contract?.contract_number || '',
      formatClientName(r.contract?.client) || '',
      plotOf(r)?.section || '',
      plotOf(r)?.plot_number || '',
    ]);

  return (
    <div className="flex-1 min-h-0 flex flex-col print:flex-none">
      <ReportFrame
        title="Deceased Register"
        description="Searchable deceased registry — export matches the filtered count on screen."
        filters={filters}
        onFiltersChange={onFiltersChange}
        resultCount={meta.total}
        loading={loading || deferredSearch !== filters.search}
        loadFailed={loadFailed}
        onPrint={printAll}
        summary={summaryCards}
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
        onExportCsv={async () =>
          downloadCsv(
            `DECEASED-REGISTER-${new Date().toISOString().slice(0, 10)}.csv`,
            headers,
            exportRows(await fetchReportAll<DeceasedRecordRow>(URL, params)),
          )
        }
        onExportExcel={async () =>
          downloadXlsx(
            `DECEASED-REGISTER-${new Date().toISOString().slice(0, 10)}.xlsx`,
            'Deceased Register',
            [headers, ...exportRows(await fetchReportAll<DeceasedRecordRow>(URL, params))],
            { colWidths: headers.map(() => ({ wch: 16 })) },
          )
        }
      >
        <div className="flex-1 min-h-0 overflow-auto print:overflow-visible print:h-auto">
          <table className="w-full text-left text-xs text-muted-fg min-w-[900px] border-collapse">
            <thead>
              <tr className="bg-primary text-white">
                <th colSpan={10} className="p-3 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                  Municipal Cemetery — Deceased Register
                </th>
              </tr>
              <tr className="bg-muted text-muted-fg uppercase text-[10px] tracking-wider font-bold">
                <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">No.</th>
                <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Full name</th>
                <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Gender</th>
                <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Born</th>
                <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Died</th>
                <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Contract #</th>
                <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Client</th>
                <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border">Plot</th>
                <th className="p-3 sticky top-0 z-10 bg-muted border-b border-border" colSpan={2}>
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-semibold">
              {rows.map((r, idx) => (
                <tr key={r.id} className="hover:bg-muted/50">
                  <td className="p-3 text-muted-fg font-mono">{(meta.current_page - 1) * meta.per_page + idx + 1}</td>
                  <td className="p-3 text-foreground whitespace-nowrap">{composeName(r)}</td>
                  <td className="p-3">{capitalizeGender(r.gender)}</td>
                  <td className="p-3">{fmtDateShort(r.date_of_birth)}</td>
                  <td className="p-3">{fmtDateShort(r.date_of_death)}</td>
                  <td className="p-3 text-primary font-bold">{r.contract?.contract_number || '—'}</td>
                  <td className="p-3">{formatClientName(r.contract?.client) || '—'}</td>
                  <td className="p-3 whitespace-nowrap">
                    {plotOf(r) ? (
                      <span className="px-2 py-0.5 rounded-md bg-success/10 text-success text-[10px] font-extrabold border border-success/25">
                        Lot #{plotOf(r)?.plot_number} (Sec {plotOf(r)?.section})
                      </span>
                    ) : (
                      <span className="text-muted-fg">—</span>
                    )}
                  </td>
                  <td className="p-3" colSpan={2}>
                    <button
                      type="button"
                      onClick={() => setSelected(r)}
                      className="p-1.5 bg-muted hover:bg-border text-muted-fg rounded-md border border-border cursor-pointer inline-flex"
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
        <PaginationRow page={meta.current_page} pageSize={meta.per_page} total={meta.total} onPageChange={setPage} />
      </ReportFrame>

      {selected && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 print:hidden">
          <div className="bg-card border border-border rounded-md max-w-lg w-full p-6 space-y-4 text-foreground shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-primary" />
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-lg font-display italic font-bold text-foreground">Deceased Record Card</h3>
              <button type="button" onClick={() => setSelected(null)} className="p-1 hover:bg-muted rounded-md">
                <X className="w-4 h-4 text-muted-fg" />
              </button>
            </div>
            <div className="space-y-4 text-xs font-semibold">
              <div className="flex items-center gap-3 bg-muted p-3 rounded-md border border-border">
                <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center text-primary font-extrabold text-sm uppercase">
                  {composeName(selected).substring(0, 2)}
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-muted-fg">Deceased Full Name</div>
                  <div className="font-extrabold text-foreground text-sm mt-0.5">{composeName(selected)}</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-muted p-3 rounded-md border border-border">
                  <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Gender</span>
                  <span className="text-foreground block font-bold mt-1">{capitalizeGender(selected.gender)}</span>
                </div>
                <div className="bg-muted p-3 rounded-md border border-border">
                  <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Date of Birth</span>
                  <span className="text-foreground block font-bold mt-1">{fmtDateShort(selected.date_of_birth)}</span>
                </div>
                <div className="bg-muted p-3 rounded-md border border-border">
                  <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Date of Death</span>
                  <span className="text-foreground block font-bold mt-1">{fmtDateShort(selected.date_of_death)}</span>
                </div>
                <div className="bg-muted p-3 rounded-md border border-border">
                  <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Record Created</span>
                  <span className="text-foreground block font-bold mt-1">{fmtDateShort(selected.created_at)}</span>
                </div>
              </div>
              {selected.contract && (
                <div className="bg-success/5 p-3.5 rounded-md border border-success/25 space-y-2">
                  <span className="text-primary text-[10px] uppercase tracking-wider block font-bold flex items-center gap-1">
                    <FileText className="w-3 h-3" /> Contract Information
                  </span>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Contract #</span>
                      <span className="font-bold text-foreground block mt-0.5">
                        {selected.contract.contract_number || 'N/A'}
                      </span>
                    </div>
                    {selected.contract.client && (
                      <div>
                        <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Client</span>
                        <span className="font-bold text-foreground block mt-0.5">
                          {formatClientName(selected.contract.client)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {selectedPlot && (
                    <div className="pt-2 border-t border-primary/25">
                      <span className="text-muted-fg text-[10px] uppercase tracking-wider block flex items-center gap-1">
                        <MapPin className="w-3 h-3" /> Plot
                      </span>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary text-[10px] font-extrabold">
                          Lot #{selectedPlot.plot_number}
                        </span>
                        <span className="text-muted-fg font-medium">Section {selectedPlot.section}</span>
                      </div>
                    </div>
              )}
              {selected.inquiry && (
                <div className="bg-muted/50 p-3 rounded-md border border-border">
                  <span className="text-muted-fg text-[10px] uppercase tracking-wider block font-bold flex items-center gap-1">
                    <User className="w-3 h-3" /> Inquiry
                  </span>
                  <span className="text-foreground font-bold block mt-1">{selected.inquiry.full_name || 'N/A'}</span>
                </div>
              )}
              <div className="flex items-center gap-2 text-[11px] text-muted-fg pt-1">
                <Users className="w-3.5 h-3.5" /> Source: deceased-records API
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="w-full bg-muted hover:bg-border text-foreground font-bold py-2.5 rounded-md text-xs cursor-pointer"
            >
              Close Record Detail
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
