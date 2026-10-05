import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Eye,
  MapPin,
  User,
  Download,
  Filter,
  X,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  Users,
  FileText,
} from 'lucide-react';
import { formatClientName, formatMiddleName } from '@/lib/clientFormat';
import { downloadCsv, downloadXlsx } from '@/lib/reportExport';
import Modal from '@/Components/Modal';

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

interface DeceasedRecord {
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

export default function DeceasedRecordsContent() {
  const [deceasedRecords, setDeceasedRecords] = useState<DeceasedRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState<string>('all');

  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [selectedRecord, setSelectedRecord] = useState<DeceasedRecord | null>(null);

  const formatDate = (d?: string | null) => {
    if (!d) return '—';
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return d;
    return dt.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const composeName = (r: DeceasedRecord) => {
    if (r.full_name) return r.full_name;
    const parts = [r.last_name, r.first_name].filter(Boolean);
    if (parts.length === 0) return '—';
    let name = parts.join(', ');
    const middle = formatMiddleName(r.middle_initial);
    if (middle) name += ` ${middle}`;
    return name;
  };

  const capitalizeGender = (g?: string | null) => {
    if (!g) return '—';
    return g.charAt(0).toUpperCase() + g.slice(1).toLowerCase();
  };

  const fetchDeceasedRecords = async () => {
    setLoading(true);
    try {
      const res = await window.axios.get('/api/deceased-records');
      if (res.data?.success) {
        setDeceasedRecords(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching deceased records:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDeceasedRecords();
  }, []);

  const filtered = useMemo(() => {
    return deceasedRecords.filter((r) => {
      const q = search.toLowerCase();
      const matchesSearch =
        composeName(r).toLowerCase().includes(q) ||
        (r.contract?.contract_number || '').toLowerCase().includes(q) ||
        (formatClientName(r.contract?.client) || '').toLowerCase().includes(q) ||
        (r.contract?.plot?.plot_number || '').toLowerCase().includes(q);

      const matchesGender = genderFilter === 'all' || (r.gender || '').toLowerCase() === genderFilter;

      return matchesSearch && matchesGender;
    });
  }, [deceasedRecords, search, genderFilter]);

  const exportHeaders = ['No.', 'Full Name', 'Gender', 'Date of Birth', 'Date of Death', 'Contract #', 'Client', 'Plot'];
  const exportRows = filtered.map((r, i) => [
    i + 1,
    composeName(r),
    capitalizeGender(r.gender),
    r.date_of_birth || '',
    r.date_of_death || '',
    r.contract?.contract_number || '',
    formatClientName(r.contract?.client) || '',
    r.contract?.plot ? `Lot #${r.contract.plot.plot_number} (${r.contract.plot.section})` : '',
  ]);

  const handleExportCsv = () => {
    downloadCsv('Deceased_Records_Export.csv', exportHeaders, exportRows);
  };

  const handleExportXlsx = async () => {
    await downloadXlsx('Deceased_Records_Export.xlsx', 'Deceased Records', [exportHeaders, ...exportRows], {
      colWidths: exportHeaders.map(() => ({ wch: 16 })),
    });
  };

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => {
    setPage(1);
  }, [search, genderFilter]);

  const totalWithContracts = deceasedRecords.filter(r => r.contract_id).length;
  const totalMale = deceasedRecords.filter(r => (r.gender || '').toLowerCase() === 'male').length;
  const totalFemale = deceasedRecords.filter(r => (r.gender || '').toLowerCase() === 'female').length;

  return (
    <div className="space-y-6">
      {/* Stats Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-card border border-border/80 rounded-md p-5 shadow-sm">
          <div className="flex items-center gap-2 text-muted-fg mb-1">
            <Users className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Total Deceased</span>
          </div>
          <p className="text-2xl font-display font-bold text-foreground">{deceasedRecords.length.toLocaleString()}</p>
        </div>
        <div className="bg-card border border-border/80 rounded-md p-5 shadow-sm">
          <div className="flex items-center gap-2 text-muted-fg mb-1">
            <FileText className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">With Contracts</span>
          </div>
          <p className="text-2xl font-display font-bold text-foreground">{totalWithContracts.toLocaleString()}</p>
        </div>
        <div className="bg-card border border-border/80 rounded-md p-5 shadow-sm">
          <div className="flex items-center gap-2 text-muted-fg mb-1">
            <User className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Male</span>
          </div>
          <p className="text-2xl font-display font-bold text-foreground">{totalMale.toLocaleString()}</p>
        </div>
        <div className="bg-card border border-border/80 rounded-md p-5 shadow-sm">
          <div className="flex items-center gap-2 text-muted-fg mb-1">
            <User className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Female</span>
          </div>
          <p className="text-2xl font-display font-bold text-foreground">{totalFemale.toLocaleString()}</p>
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
            onClick={handleExportCsv}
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
        {loading ? (
          <div className="p-16 text-center text-muted-fg text-xs">
            <div className="h-8 w-8 rounded-lg bg-muted mx-auto mb-3" />
            <p className="font-semibold text-muted-fg">Syncing deceased records...</p>
          </div>
        ) : filtered.length === 0 ? (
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
                {paginated.map((r, idx) => (
                  <tr key={r.id} className="hover:bg-muted/50 ">
                    <td className="p-3 pl-6 text-muted-fg font-mono whitespace-nowrap">{(currentPage - 1) * pageSize + idx + 1}</td>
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
                        <span className="text-muted-fg">—</span>
                      )}
                    </td>
                    <td className="p-3 text-right pr-6 space-x-1.5 shrink-0 whitespace-nowrap">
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
            {paginated.map((r, idx) => (
              <div key={r.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] text-muted-fg font-mono">#{(currentPage - 1) * pageSize + idx + 1}</span>
                    <span className="font-bold text-foreground block truncate">{composeName(r)}</span>
                    <span className="text-[10px] text-muted-fg font-medium block">{capitalizeGender(r.gender)}</span>
                  </div>
                  {r.contract?.plot && (
                    <span className="px-2 py-0.5 rounded-md bg-success/10 text-success text-[10px] font-extrabold border border-success/25 shrink-0">
                      Lot #{r.contract.plot.plot_number}
                    </span>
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
            Showing {filtered.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filtered.length)} of {filtered.length.toLocaleString()} records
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

      {/*
        MODAL: VIEW DETAILS

        Built on the shared <Modal>, not a hand-rolled `fixed inset-0` div. The
        hand-rolled version worked on a desktop and broke on a phone for four
        separate reasons, all of which the shared component already handles:

          1. No scroll. The card is ~500px tall before the contract block, which
             fits a laptop and overflows a phone. Without `overflow-y-auto`
             anywhere in the chain, the bottom of the card (the Close button,
             and the contract and plot rows that matter most) was simply
             unreachable, and because the panel was centred, both the top and the
             bottom were clipped at once.
          2. No Escape, no click-outside, no focus trap. The only way out was
             the two buttons inside the card, so on a phone, where the card fills
             the screen, "get me out" depended on hitting a 28px target.
          3. No body scroll lock. The page behind scrolled under the overlay
             while the card stayed put, which reads as the card being stuck.
          4. `max-w-lg` with `w-full` and no height cap. On a narrow phone the
             two-column detail grid collapsed to ~150px per cell and wrapped
             names mid-word.

        `motion="static"` is deliberate: the authenticated dashboards are
        motion-free by design (see `.dashboard-scope` in app.css), and an
        animated dialog is the one place that reads as a website rather than a
        records system.
      */}
      {selectedRecord && (
        <Modal show={selectedRecord !== null} onClose={() => setSelectedRecord(null)} maxWidth="lg" motion="static">
          <div className="relative max-h-[85dvh] overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-4 text-foreground">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-primary" aria-hidden="true" />
            <div className="flex items-center justify-between gap-3 border-b border-border pb-2">
              <h3 className="text-base sm:text-lg font-display italic font-bold text-foreground">
                Deceased Record Card
              </h3>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                aria-label="Close record detail"
                className="p-2 -m-1 hover:bg-muted rounded-md cursor-pointer shrink-0"
              >
                <X className="w-4 h-4 text-muted-fg" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 text-xs font-semibold">
              <div className="flex items-center gap-3 bg-muted p-3 rounded-md border border-border">
                <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center text-primary font-extrabold text-sm uppercase">
                  {composeName(selectedRecord).substring(0, 2)}
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-muted-fg">Deceased Full Name</div>
                  <div className="font-extrabold text-foreground text-sm mt-0.5">{composeName(selectedRecord)}</div>
                </div>
              </div>

              {/* One column on a phone: two 150px cells truncated dates and names
                  at exactly the width a visitor most needs to read them. */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-muted p-3 rounded-md border border-border">
                  <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Gender</span>
                  <span className="text-foreground block font-bold mt-1">{capitalizeGender(selectedRecord.gender)}</span>
                </div>
                <div className="bg-muted p-3 rounded-md border border-border">
                  <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Date of Birth</span>
                  <span className="text-foreground block font-bold mt-1">{formatDate(selectedRecord.date_of_birth)}</span>
                </div>
                <div className="bg-muted p-3 rounded-md border border-border">
                  <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Date of Death</span>
                  <span className="text-foreground block font-bold mt-1">{formatDate(selectedRecord.date_of_death)}</span>
                </div>
                <div className="bg-muted p-3 rounded-md border border-border">
                  <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Record Created</span>
                  <span className="text-foreground block font-bold mt-1">{formatDate(selectedRecord.created_at)}</span>
                </div>
              </div>

              {selectedRecord.contract && (
                <div className="bg-success/5 p-3.5 rounded-md border border-success/25 space-y-2">
                  <span className="text-primary text-[10px] uppercase tracking-wider block font-bold flex items-center gap-1"><FileText className="w-3 h-3" /> Contract Information</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Contract #</span>
                      <span className="font-bold text-foreground block mt-0.5">{selectedRecord.contract.contract_number || 'N/A'}</span>
                    </div>
                    {selectedRecord.contract.client && (
                      <div>
                        <span className="text-muted-fg text-[10px] uppercase tracking-wider block">Client</span>
                        <span className="font-bold text-foreground block mt-0.5">{formatClientName(selectedRecord.contract.client)}</span>
                        {selectedRecord.contract.client.contact_number && (
                          <span className="text-muted-fg text-[10px] block mt-0.5">{selectedRecord.contract.client.contact_number}</span>
                        )}
                      </div>
                    )}
                  </div>
                  {selectedRecord.contract.plot && (
                    <div className="pt-2 border-t border-primary/25">
                      <span className="text-muted-fg text-[10px] uppercase tracking-wider block flex items-center gap-1"><MapPin className="w-3 h-3" /> Plot Information</span>
                      {/* Wraps on a phone: three inline bits at 10px do not fit
                          a 320px screen without the lot number clipping. */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                        <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary text-[10px] font-extrabold">
                          Lot #{selectedRecord.contract.plot.plot_number}
                        </span>
                        <span className="text-muted-fg font-medium">Section {selectedRecord.contract.plot.section}</span>
                        <span className="text-muted-fg text-[10px]">
                          ({String(selectedRecord.contract.plot.lot_type ?? '').replace('_', ' ')})
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {selectedRecord.inquiry && (
                <div className="bg-sky-50/50 p-3 rounded-md border border-sky-100">
                  <span className="text-sky-700 text-[10px] uppercase tracking-wider block font-bold flex items-center gap-1"><User className="w-3 h-3" /> Inquiry</span>
                  <span className="text-foreground font-bold block mt-1">{selectedRecord.inquiry.full_name || 'N/A'}</span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSelectedRecord(null)}
              className="w-full min-h-[44px] bg-muted hover:bg-border text-foreground font-bold py-2.5 rounded-md text-xs cursor-pointer"
            >
              Close Record Detail
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
