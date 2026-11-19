import React, { useEffect, useMemo, useState, useDeferredValue } from 'react';
import { router } from '@inertiajs/react';
import {
  Search,
  Eye,
  Pencil,
  Download,
  Filter,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  Users,
  FileText,
  FilePlus,
  User,
} from 'lucide-react';
import { formatClientName } from '@/lib/clientFormat';
import { downloadCsv, downloadXlsx } from '@/lib/reportExport';
import { useReportRows, fetchReportAll } from '@/Components/Reports/useReportRows';
import DeceasedRecordModal, {
  composeDeceasedName as composeName,
  formatDeceasedDate as formatDate,
  capDeceasedGender as capitalizeGender,
  type DeceasedRecord,
} from './DeceasedRecordModal';

const URL = '/api/reports/deceased';
const PAGE_SIZE = 25;

interface DeceasedSummary {
  total: number;
  with_contract: number;
  male: number;
  female: number;
}

export default function DeceasedRecordsContent() {
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [selectedRecord, setSelectedRecord] = useState<DeceasedRecord | null>(null);
  const [editingRecord, setEditingRecord] = useState<DeceasedRecord | null>(null);
  const deferredSearch = useDeferredValue(search);

  useEffect(() => setPage(1), [search, genderFilter]);

  const params = useMemo(() => {
    const p: Record<string, string | number> = { page, per_page: PAGE_SIZE };
    const q = deferredSearch.trim();
    if (q) p.q = q;
    if (genderFilter !== 'all') p.gender = genderFilter;
    return p;
  }, [page, deferredSearch, genderFilter]);

  const { rows, meta, loading, summary, reload } = useReportRows<DeceasedRecord, DeceasedSummary>(URL, params);

  const handleCreateContract = (recordId: string) => {
    router.visit(`/cemetery-admin/contracts/create?deceased_record_id=${recordId}`);
  };

  const stats = summary ?? { total: 0, with_contract: 0, male: 0, female: 0 };

  const exportHeaders = ['No.', 'Full Name', 'Gender', 'Date of Birth', 'Date of Death', 'Contract #', 'Client', 'Plot'];
  const exportRows = (all: DeceasedRecord[]) =>
    all.map((r, i) => [
      i + 1,
      composeName(r),
      capitalizeGender(r.gender),
      r.date_of_birth || '',
      r.date_of_death || '',
      r.contract?.contract_number || '',
      formatClientName(r.contract?.client) || '',
      r.contract?.plot ? `Lot #${r.contract.plot.plot_number} (${r.contract.plot.section})` : r.plot?.plot_number ?? r.legacy_plot_location ?? '',
    ]);

  const handleExportCsv = async () => {
    downloadCsv('Deceased_Records_Export.csv', exportHeaders, exportRows(await fetchReportAll<DeceasedRecord>(URL, params)));
  };

  const handleExportXlsx = async () => {
    await downloadXlsx('Deceased_Records_Export.xlsx', 'Deceased Records', [exportHeaders, ...exportRows(await fetchReportAll<DeceasedRecord>(URL, params))], {
      colWidths: exportHeaders.map(() => ({ wch: 16 })),
    });
  };

  const totalPages = Math.max(1, meta.last_page);
  const currentPage = Math.min(page, meta.last_page);
  const total = meta.total;

  return (
    <div className="space-y-6">
      {/* Stats Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-card border border-border/80 rounded-md p-5 shadow-sm">
          <div className="flex items-center gap-2 text-muted-fg mb-1">
            <Users className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Total Deceased</span>
          </div>
          <p className="text-2xl font-display font-bold text-foreground">{stats.total.toLocaleString()}</p>
        </div>
        <div className="bg-card border border-border/80 rounded-md p-5 shadow-sm">
          <div className="flex items-center gap-2 text-muted-fg mb-1">
            <FileText className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">With Contracts</span>
          </div>
          <p className="text-2xl font-display font-bold text-foreground">{stats.with_contract.toLocaleString()}</p>
        </div>
        <div className="bg-card border border-border/80 rounded-md p-5 shadow-sm">
          <div className="flex items-center gap-2 text-muted-fg mb-1">
            <User className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Male</span>
          </div>
          <p className="text-2xl font-display font-bold text-foreground">{stats.male.toLocaleString()}</p>
        </div>
        <div className="bg-card border border-border/80 rounded-md p-5 shadow-sm">
          <div className="flex items-center gap-2 text-muted-fg mb-1">
            <User className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Female</span>
          </div>
          <p className="text-2xl font-display font-bold text-foreground">{stats.female.toLocaleString()}</p>
        </div>
      </div>

      {/* Filter / Search Toolbar */}
      <div className="bg-card border border-border/80 rounded-md p-5 shadow-sm flex flex-col lg:flex-row items-center justify-between gap-4">
        <div className="flex flex-col md:flex-row md:items-center gap-3 w-full">
          <div className="relative w-full md:max-w-md">
            <Search className="w-4 h-4 text-muted-fg absolute left-3.5 top-3.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, contract no., plot..."
              className="w-full bg-muted border border-border rounded-md pl-10 pr-4 py-2.5 text-xs text-foreground placeholder-muted-fg focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 font-medium"
            />
          </div>

          <div className="flex items-center gap-2 bg-muted px-3 py-1.5 rounded-md border border-border shrink-0">
            <Filter className="w-3.5 h-3.5 text-muted-fg" />
            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value)}
              className="bg-transparent border-none text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All Genders</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0 justify-end">
          <button
            onClick={() => void handleExportCsv()}
            className="border border-border bg-card hover:bg-muted text-foreground font-bold px-3.5 py-2 rounded-md text-xs flex items-center gap-2 cursor-pointer shadow-sm "
            title="Export filtered rows as CSV (.csv)"
          >
            <Download className="w-3.5 h-3.5 text-primary" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={() => {
              void handleExportXlsx();
            }}
            className="bg-primary hover:bg-primary-dark text-white font-bold px-3.5 py-2 rounded-md text-xs flex items-center gap-2 cursor-pointer shadow-sm "
            title="Export filtered rows as Excel (.xlsx)"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Excel (.xlsx)</span>
          </button>
        </div>
      </div>

      {/* Table Records Card */}
      <div className="bg-card border border-border/80 rounded-md shadow-sm overflow-hidden">
        {loading && rows.length === 0 ? (
          <div className="p-16 text-center text-muted-fg text-xs">
            <div className="h-8 w-8 rounded-lg bg-muted mx-auto mb-3" />
            <p className="font-semibold text-muted-fg">Syncing deceased records...</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="p-16 text-center text-muted-fg text-xs space-y-2">
            <FileSpreadsheet className="w-10 h-10 text-muted-fg/40 mx-auto" />
            <p className="font-bold text-muted-fg">No records match the active criteria.</p>
            <p className="text-muted-fg text-[11px]">Refine your search or filter options.</p>
          </div>
        ) : (
          <>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs text-muted-fg min-w-[900px] border-collapse">
              <thead>
                <tr className="bg-primary text-white">
                  <th colSpan={9} className="p-3 pl-6 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                    Municipal Cemetery — Deceased Registry
                  </th>
                </tr>
                <tr className="bg-muted text-muted-fg uppercase text-[10px] tracking-wider border-b border-border font-bold">
                  <th className="p-3 pl-6">No.</th>
                  <th className="p-3">Full Name</th>
                  <th className="p-3">Gender</th>
                  <th className="p-3">Date of Birth</th>
                  <th className="p-3">Date of Death</th>
                  <th className="p-3">Contract #</th>
                  <th className="p-3">Client</th>
                  <th className="p-3">Plot</th>
                  <th className="p-3 text-right pr-6">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-semibold">
                {rows.map((r, idx) => (
                  <tr key={r.id} className="hover:bg-muted/50 ">
                    <td className="p-3 pl-6 text-muted-fg font-mono whitespace-nowrap">{(currentPage - 1) * PAGE_SIZE + idx + 1}</td>
                    <td className="p-3 text-foreground whitespace-nowrap">{composeName(r)}</td>
                    <td className="p-3 text-muted-fg whitespace-nowrap">{capitalizeGender(r.gender)}</td>
                    <td className="p-3 text-muted-fg whitespace-nowrap">{formatDate(r.date_of_birth)}</td>
                    <td className="p-3 text-muted-fg whitespace-nowrap">{formatDate(r.date_of_death)}</td>
                    <td className="p-3 text-primary font-bold whitespace-nowrap">{r.contract?.contract_number || '—'}</td>
                    <td className="p-3 text-muted-fg whitespace-nowrap">{formatClientName(r.contract?.client) || '—'}</td>
                    <td className="p-3 whitespace-nowrap">
                      {r.contract?.plot ? (
                        <span className="px-2 py-0.5 rounded-md bg-success/10 text-success text-[10px] font-extrabold border border-success/25">
                          Lot #{r.contract.plot.plot_number} (Sec {r.contract.plot.section})
                        </span>
                      ) : (
                        <span className="text-muted-fg">{r.legacy_plot_location || r.plot?.plot_number || '—'}{r.legacy_plot_location && !r.plot ? ' (awaiting plot)' : ''}</span>
                      )}
                    </td>
                    <td className="p-3 text-right pr-6 space-x-1.5 shrink-0 whitespace-nowrap">
                      {!r.contract_id && (
                        <>
                          <button type="button" onClick={() => handleCreateContract(r.id)} title="Create a contract for this deceased record" className="p-1.5 bg-primary/10 hover:bg-primary/20 text-primary rounded-md cursor-pointer inline-flex border border-primary/25">
                            <FilePlus className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => setEditingRecord(r)} title="Edit deceased record and Tomb/Lot No." className="p-1.5 bg-muted hover:bg-muted text-muted-fg hover:text-foreground rounded-md cursor-pointer inline-flex border border-border">
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => setSelectedRecord(r)}
                        className="p-1.5 bg-muted hover:bg-muted text-muted-fg hover:text-foreground rounded-md cursor-pointer inline-flex border border-border"
                        title="View Record Details"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-border">
            {rows.map((r, idx) => (
              <div key={r.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] text-muted-fg font-mono">#{(currentPage - 1) * PAGE_SIZE + idx + 1}</span>
                    <span className="font-bold text-foreground block truncate">{composeName(r)}</span>
                    <span className="text-[10px] text-muted-fg font-medium block">{capitalizeGender(r.gender)}</span>
                  </div>
                  {r.contract?.plot && (
                    <span className="px-2 py-0.5 rounded-md bg-success/10 text-success text-[10px] font-extrabold border border-success/25 shrink-0">
                      Lot #{r.contract.plot.plot_number}
                    </span>
                  )}
                  {!r.contract_id && (r.legacy_plot_location || r.plot) && (
                    <span className="text-[10px] text-muted-fg">{r.legacy_plot_location || r.plot?.plot_number}{!r.plot ? ' (awaiting plot)' : ''}</span>
                  )}
                </div>

                <div className="flex items-center gap-2 text-[11px] text-muted-fg font-medium">
                  {r.contract?.contract_number && <span className="font-mono">Contract: {r.contract.contract_number}</span>}
                  {formatClientName(r.contract?.client) && <span>• Client: {formatClientName(r.contract?.client)}</span>}
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] text-muted-fg">
                  <div className="space-y-0.5">
                    <span className="text-muted-fg uppercase tracking-wider text-[9px] font-bold block">Born</span>
                    <span className="block">{formatDate(r.date_of_birth)}</span>
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-muted-fg uppercase tracking-wider text-[9px] font-bold block">Died</span>
                    <span className="block">{formatDate(r.date_of_death)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-0.5">
                  {!r.contract_id && (
                    <>
                      <button type="button" onClick={() => handleCreateContract(r.id)} title="Create a contract for this deceased record" className="p-1.5 bg-primary/10 hover:bg-primary/20 text-primary rounded-md cursor-pointer inline-flex border border-primary/25">
                        <FilePlus className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => setEditingRecord(r)} title="Edit deceased record and Tomb/Lot No." className="p-1.5 bg-muted hover:bg-muted text-muted-fg hover:text-foreground rounded-md cursor-pointer inline-flex border border-border">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => setSelectedRecord(r)}
                    className="p-1.5 bg-muted hover:bg-muted text-muted-fg hover:text-foreground rounded-md cursor-pointer inline-flex border border-border"
                    title="View Record Details"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          </>
        )}

        {/* Pagination */}
        <div className="flex items-center justify-between gap-4 px-6 py-3 border-t border-border">
          <span className="text-[11px] text-muted-fg font-semibold">
            Showing {total === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, total)} of {total.toLocaleString()} records
          </span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              className="p-1.5 rounded-md text-muted-fg hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer inline-flex"
              title="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 py-1 rounded-md bg-primary text-white text-[11px] font-bold">
              {currentPage} / {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              className="p-1.5 rounded-md text-muted-fg hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer inline-flex"
              title="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <DeceasedRecordModal record={selectedRecord} onClose={() => setSelectedRecord(null)} />
      {editingRecord && <DeceasedRecordModal record={editingRecord} mode="edit" onClose={() => setEditingRecord(null)} onSaved={() => {
        reload();
        window.dispatchEvent(new Event('himlayan_plots_updated'));
      }} />}
    </div>
  );
}
