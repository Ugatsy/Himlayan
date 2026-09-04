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
  Hash,
  ScrollText,
  FileText,
} from 'lucide-react';
import type { ReactNode } from 'react';
import AdminLayout from '@/Layouts/AdminLayout';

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

export default function DeceasedRecordsPage() {
  const [deceasedRecords, setDeceasedRecords] = useState<DeceasedRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Search & Filter State
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState<string>('all');

  // Pagination State
  const [page, setPage] = useState(1);
  const pageSize = 25;

  // Modal State
  const [selectedRecord, setSelectedRecord] = useState<DeceasedRecord | null>(null);

  // Formatting Helpers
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
    if (r.middle_initial) name += ` ${r.middle_initial}.`;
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

  // Export to CSV
  const handleExportToExcel = () => {
    const headers = ['No.', 'Full Name', 'Gender', 'Date of Birth', 'Date of Death', 'Contract #', 'Client', 'Plot'];
    const rows = filtered.map((r, i) => [
      String(i + 1),
      composeName(r),
      capitalizeGender(r.gender),
      r.date_of_birth || '',
      r.date_of_death || '',
      r.contract?.contract_number || '',
      r.contract?.client?.full_name || '',
      r.contract?.plot ? `Lot #${r.contract.plot.plot_number} (${r.contract.plot.section})` : '',
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,'
      + [headers.join(','), ...rows.map(e => e.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', 'Deceased_Records_Export.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Filter Logic
  const filtered = useMemo(() => {
    return deceasedRecords.filter((r) => {
      const q = search.toLowerCase();
      const matchesSearch =
        composeName(r).toLowerCase().includes(q) ||
        (r.contract?.contract_number || '').toLowerCase().includes(q) ||
        (r.contract?.client?.full_name || '').toLowerCase().includes(q) ||
        (r.contract?.plot?.plot_number || '').toLowerCase().includes(q);

      const matchesGender = genderFilter === 'all' || (r.gender || '').toLowerCase() === genderFilter;

      return matchesSearch && matchesGender;
    });
  }, [deceasedRecords, search, genderFilter]);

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
      {/* Header Area */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 border border-slate-200/80 rounded-3xl shadow-xs">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">Deceased Registry</span>
          <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Deceased Records</h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Deceased records from contracts and inquiries.
          </p>
        </div>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center gap-2 text-slate-400 mb-1">
            <Users className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Total Deceased</span>
          </div>
          <p className="text-2xl font-heading font-bold text-slate-900">{deceasedRecords.length.toLocaleString()}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center gap-2 text-slate-400 mb-1">
            <FileText className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">With Contracts</span>
          </div>
          <p className="text-2xl font-heading font-bold text-slate-900">{totalWithContracts.toLocaleString()}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center gap-2 text-slate-400 mb-1">
            <User className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Male</span>
          </div>
          <p className="text-2xl font-heading font-bold text-slate-900">{totalMale.toLocaleString()}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center gap-2 text-slate-400 mb-1">
            <User className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Female</span>
          </div>
          <p className="text-2xl font-heading font-bold text-slate-900">{totalFemale.toLocaleString()}</p>
        </div>
      </div>

      {/* Filter / Search Toolbar */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs flex flex-col lg:flex-row items-center justify-between gap-4">
        <div className="flex flex-col md:flex-row md:items-center gap-3 w-full">
          <div className="relative w-full md:max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, contract no., plot..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/10 transition-all font-medium"
            />
          </div>

          <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value)}
              className="bg-transparent border-none text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="all">All Genders</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0 justify-end">
          <button
            onClick={handleExportToExcel}
            className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
            title="Export to CSV"
          >
            <Download className="w-3.5 h-3.5 text-emerald-700" />
            <span>Export to Excel</span>
          </button>
        </div>
      </div>

      {/* Table Records Card */}
      <div className="bg-white border border-slate-200/80 rounded-3xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-slate-500 text-xs">
            <div className="animate-spin w-5 h-5 border-2 border-emerald-700 border-t-transparent rounded-full mx-auto mb-3" />
            <p className="font-semibold text-slate-400">Syncing deceased records...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-16 text-center text-slate-400 text-xs space-y-2">
            <FileSpreadsheet className="w-10 h-10 text-slate-200 mx-auto" />
            <p className="font-bold text-slate-500">No records match the active criteria.</p>
            <p className="text-slate-400 text-[11px]">Refine your search or filter options.</p>
          </div>
        ) : (
          <>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-600 min-w-[900px] border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th colSpan={9} className="p-3 pl-6 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                    Municipal Cemetery — Deceased Registry
                  </th>
                </tr>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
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
              <tbody className="divide-y divide-slate-100 font-semibold">
                {paginated.map((r, idx) => (
                  <tr key={r.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="p-3 pl-6 text-slate-400 font-mono whitespace-nowrap">{(currentPage - 1) * pageSize + idx + 1}</td>
                    <td className="p-3 text-slate-800 whitespace-nowrap">{composeName(r)}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{capitalizeGender(r.gender)}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{formatDate(r.date_of_birth)}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{formatDate(r.date_of_death)}</td>
                    <td className="p-3 text-emerald-700 font-bold whitespace-nowrap">{r.contract?.contract_number || '—'}</td>
                    <td className="p-3 text-slate-600 whitespace-nowrap">{r.contract?.client?.full_name || '—'}</td>
                    <td className="p-3 whitespace-nowrap">
                      {r.contract?.plot ? (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[10px] font-extrabold border border-emerald-100">
                          Lot #{r.contract.plot.plot_number} (Sec {r.contract.plot.section})
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="p-3 text-right pr-6 space-x-1.5 shrink-0 whitespace-nowrap">
                      <button
                        onClick={() => setSelectedRecord(r)}
                        className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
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

          <div className="md:hidden divide-y divide-slate-100">
            {paginated.map((r, idx) => (
              <div key={r.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] text-slate-400 font-mono">#{(currentPage - 1) * pageSize + idx + 1}</span>
                    <span className="font-bold text-slate-900 block truncate">{composeName(r)}</span>
                    <span className="text-[10px] text-slate-400 font-medium block">{capitalizeGender(r.gender)}</span>
                  </div>
                  {r.contract?.plot && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[10px] font-extrabold border border-emerald-100 shrink-0">
                      Lot #{r.contract.plot.plot_number}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium">
                  {r.contract?.contract_number && <span className="font-mono">Contract: {r.contract.contract_number}</span>}
                  {r.contract?.client?.full_name && <span>• Client: {r.contract.client.full_name}</span>}
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] text-slate-600">
                  <div className="space-y-0.5">
                    <span className="text-slate-400 uppercase tracking-wider text-[9px] font-bold block">Born</span>
                    <span className="block">{formatDate(r.date_of_birth)}</span>
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-slate-400 uppercase tracking-wider text-[9px] font-bold block">Died</span>
                    <span className="block">{formatDate(r.date_of_death)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    onClick={() => setSelectedRecord(r)}
                    className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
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
        <div className="flex items-center justify-between gap-4 px-6 py-3 border-t border-slate-100">
          <span className="text-[11px] text-slate-500 font-semibold">
            Showing {filtered.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filtered.length)} of {filtered.length.toLocaleString()} records
          </span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer inline-flex"
              title="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold">
              {currentPage} / {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer inline-flex"
              title="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* --- MODAL: VIEW DETAILS --- */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 space-y-4 text-slate-900 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-emerald-600" />
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Deceased Record Card</h3>
              <button onClick={() => setSelectedRecord(null)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="space-y-4 text-xs font-semibold">
              <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-150">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-800 font-extrabold text-sm uppercase">
                  {composeName(selectedRecord).substring(0, 2)}
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Deceased Full Name</div>
                  <div className="font-extrabold text-slate-900 text-sm mt-0.5">{composeName(selectedRecord)}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Gender</span>
                  <span className="text-slate-800 block font-bold mt-1">{capitalizeGender(selectedRecord.gender)}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Date of Birth</span>
                  <span className="text-slate-800 block font-bold mt-1">{formatDate(selectedRecord.date_of_birth)}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Date of Death</span>
                  <span className="text-slate-800 block font-bold mt-1">{formatDate(selectedRecord.date_of_death)}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Record Created</span>
                  <span className="text-slate-800 block font-bold mt-1">{formatDate(selectedRecord.created_at)}</span>
                </div>
              </div>

              {selectedRecord.contract && (
                <div className="bg-emerald-50/50 p-3.5 rounded-2xl border border-emerald-100 space-y-2">
                  <span className="text-emerald-700 text-[10px] uppercase tracking-wider block font-bold flex items-center gap-1"><FileText className="w-3 h-3" /> Contract Information</span>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Contract #</span>
                      <span className="font-bold text-slate-800 block mt-0.5">{selectedRecord.contract.contract_number || 'N/A'}</span>
                    </div>
                    {selectedRecord.contract.client && (
                      <div>
                        <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Client</span>
                        <span className="font-bold text-slate-800 block mt-0.5">{selectedRecord.contract.client.full_name}</span>
                        {selectedRecord.contract.client.contact_number && (
                          <span className="text-slate-500 text-[10px] block mt-0.5">{selectedRecord.contract.client.contact_number}</span>
                        )}
                      </div>
                    )}
                  </div>
                  {selectedRecord.contract.plot && (
                    <div className="pt-2 border-t border-emerald-200">
                      <span className="text-slate-400 text-[10px] uppercase tracking-wider block flex items-center gap-1"><MapPin className="w-3 h-3" /> Plot Information</span>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                          Lot #{selectedRecord.contract.plot.plot_number}
                        </span>
                        <span className="text-slate-600 font-medium">Section {selectedRecord.contract.plot.section}</span>
                        <span className="text-slate-400 text-[10px]">({selectedRecord.contract.plot.lot_type.replace('_', ' ')})</span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {selectedRecord.inquiry && (
                <div className="bg-sky-50/50 p-3 rounded-2xl border border-sky-100">
                  <span className="text-sky-700 text-[10px] uppercase tracking-wider block font-bold flex items-center gap-1"><User className="w-3 h-3" /> Inquiry</span>
                  <span className="text-slate-800 font-bold block mt-1">{selectedRecord.inquiry.full_name || 'N/A'}</span>
                </div>
              )}
            </div>

            <button
              onClick={() => setSelectedRecord(null)}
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

DeceasedRecordsPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;
