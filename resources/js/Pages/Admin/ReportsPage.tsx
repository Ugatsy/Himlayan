import React, { useEffect, useMemo, useState } from 'react';
import { Download, Printer, Filter, FileSpreadsheet, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { DashboardStats, Burial } from '@/types';
import AdminLayout from '@/Layouts/AdminLayout';
import type { ReactNode } from 'react';

const PAGE_SIZE = 25;

export default function ReportsPage() {
  const [reportType, setReportType] = useState('occupancy');
  const [dateFrom, setDateFrom] = useState('2026-01-01');
  const [dateTo, setDateTo] = useState('2026-12-31');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [entries, setEntries] = useState<Burial[]>([]);
  const [loadingLedger, setLoadingLedger] = useState(true);
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const res = await window.axios.get('/api/dashboard');
        if (res.data?.success) setStats(res.data.data);
      } catch (err) {
        console.error('Error fetching dashboard stats:', err);
      }
    };
    const fetchLedger = async () => {
      setLoadingLedger(true);
      try {
        const res = await window.axios.get('/api/burials');
        if (res.data?.success) setEntries(res.data.data);
      } catch (err) {
        console.error('Error fetching lot rental ledger:', err);
      } finally {
        setLoadingLedger(false);
      }
    };
    fetchStats();
    fetchLedger();
  }, []);

  const totalOccupied = stats ? stats.reservedPlots + stats.occupiedPlots : 25;
  const totalBurials = stats ? stats.completedBurials + stats.scheduledBurials : 2;

  // Combined ledger filter (searchable across all columns)
  const filteredLedger = useMemo(() => {
    return entries.filter((b) => {
      const q = ledgerSearch.toLowerCase();
      return (
        (b.deceased_name || '').toLowerCase().includes(q) ||
        (b.deceased_name_new || '').toLowerCase().includes(q) ||
        (b.section || b.plot?.section || '').toLowerCase().includes(q) ||
        (b.tomb_lot_no || '').toLowerCase().includes(q) ||
        (b.tomb_lot_letter || '').toLowerCase().includes(q) ||
        (b.ledger_number || '').toLowerCase().includes(q) ||
        (b.receipt_number || '').toLowerCase().includes(q) ||
        (b.informant_name || '').toLowerCase().includes(q) ||
        (b.remarks || '').toLowerCase().includes(q)
      );
    });
  }, [entries, ledgerSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredLedger.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginatedLedger = filteredLedger.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [ledgerSearch]);

  const getSectionLabel = (b: Burial) => b.section || b.plot?.section || '';

  /**
   * Export the combined Lot Rental Ledger in the official MTO worksheet layout:
   * title banner ("MUNICIPAL CEMETERY ... As of <date>"), grouped multi-row headers
   * (Name of Deceased Old/New, Date Born/Died Old/New, Tomb/Lot No. Code/Letter,
   * Term of Contract Beginning/Termination, Informant Name/Address) and one row
   * per ledger entry — mirroring CEMETERY-LOT-RENTAL-<year>-AS-OF-<date>.xls
   */
  const handleExportLedgerXlsx = async () => {
    const XLSX = await import('xlsx');
    const asOf = new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });

    // 21 columns (A..U)
    const COLS = 21;
    const aoa: unknown[][] = [];
    const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

    // Row 0 — title banner
    const titleRow: unknown[] = new Array(COLS).fill('');
    titleRow[0] = 'MUNICIPAL CEMETERY';
    titleRow[15] = 'As of';
    titleRow[16] = asOf;
    aoa.push(titleRow);
    merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 14 } });

    // Rows 1-3 — grouped headers
    const h1: unknown[] = new Array(COLS).fill('');
    h1[0] = 'No.';
    h1[1] = 'Name of Deceased';
    h1[3] = 'Date';
    h1[6] = 'Loc.';
    h1[7] = 'Tomb/Lot No.';
    h1[9] = 'Tomb/Lot Size';
    h1[10] = 'Date Paid';
    h1[11] = 'Official Receipt No.';
    h1[12] = 'Amount Paid';
    h1[13] = 'Term of Contract';
    h1[15] = 'INFORMANT';
    h1[20] = 'Remarks';
    aoa.push(h1);

    const h2: unknown[] = new Array(COLS).fill('');
    h2[1] = 'Old';
    h2[2] = 'New';
    h2[3] = 'Born';
    h2[4] = 'Died';
    h2[7] = 'Code';
    h2[8] = 'Letter';
    h2[13] = 'Beginning';
    h2[14] = 'Termination';
    h2[15] = 'Name';
    h2[16] = 'Address';
    aoa.push(h2);

    const h3: unknown[] = new Array(COLS).fill('');
    h3[4] = 'Old';
    h3[5] = 'New';
    h3[16] = 'No.';
    h3[17] = 'Street';
    h3[18] = 'Brgy';
    h3[19] = 'Town';
    aoa.push(h3);

    merges.push(
      { s: { r: 1, c: 0 }, e: { r: 3, c: 0 } },   // No.
      { s: { r: 1, c: 1 }, e: { r: 1, c: 2 } },   // Name of Deceased
      { s: { r: 1, c: 3 }, e: { r: 1, c: 5 } },   // Date
      { s: { r: 1, c: 6 }, e: { r: 3, c: 6 } },   // Loc.
      { s: { r: 1, c: 7 }, e: { r: 1, c: 8 } },   // Tomb/Lot No.
      { s: { r: 1, c: 9 }, e: { r: 3, c: 9 } },   // Tomb/Lot Size
      { s: { r: 1, c: 10 }, e: { r: 3, c: 10 } }, // Date Paid
      { s: { r: 1, c: 11 }, e: { r: 3, c: 11 } }, // OR No.
      { s: { r: 1, c: 12 }, e: { r: 3, c: 12 } }, // Amount Paid
      { s: { r: 1, c: 13 }, e: { r: 1, c: 14 } }, // Term of Contract
      { s: { r: 2, c: 13 }, e: { r: 3, c: 13 } }, // Beginning
      { s: { r: 2, c: 14 }, e: { r: 3, c: 14 } }, // Termination
      { s: { r: 1, c: 15 }, e: { r: 1, c: 19 } }, // INFORMANT
      { s: { r: 2, c: 15 }, e: { r: 3, c: 15 } }, // Name
      { s: { r: 2, c: 16 }, e: { r: 2, c: 19 } }, // Address
      { s: { r: 1, c: 20 }, e: { r: 3, c: 20 } }  // Remarks
    );

    // Data rows
    const str = (v?: string | number | null) => (v === undefined || v === null ? '' : String(v));
    filteredLedger.forEach((b) => {
      aoa.push([
        str(b.ledger_number),
        str(b.deceased_name),
        str(b.deceased_name_new),
        str(b.date_of_birth ? String(b.date_of_birth).split('T')[0] : ''),
        str(b.date_of_death ? String(b.date_of_death).split('T')[0] : ''),
        str(b.date_of_death_new ? String(b.date_of_death_new).split('T')[0] : ''),
        getSectionLabel(b),
        str(b.tomb_lot_no),
        str(b.tomb_lot_letter),
        str(b.tomb_size),
        str(b.date_paid ? String(b.date_paid).split('T')[0] : ''),
        str(b.receipt_number),
        Number(b.amount_paid) || 0,
        str(b.term_begin),
        str(b.term_end),
        str(b.informant_name),
        str(b.informant_address_no),
        str(b.informant_address_street),
        str(b.informant_address_brgy),
        str(b.informant_address_town),
        str(b.remarks),
      ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!merges'] = merges;
    ws['!cols'] = [
      { wch: 8 }, { wch: 28 }, { wch: 24 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
      { wch: 10 }, { wch: 12 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 16 },
      { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 26 }, { wch: 8 }, { wch: 18 },
      { wch: 16 }, { wch: 16 }, { wch: 24 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Lot Rental Ledger');

    const stamp = new Date();
    const yyyy = stamp.getFullYear();
    const mm = String(stamp.getMonth() + 1).padStart(2, '0');
    const dd = String(stamp.getDate()).padStart(2, '0');
    XLSX.writeFile(wb, `CEMETERY-LOT-RENTAL-${yyyy}-AS-OF-${mm}-${dd}.xlsx`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">Executive Intelligence</span>
          <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Cemetery Analytics & Reports</h1>
        </div>

      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs text-slate-900">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block text-slate-500 font-semibold mb-1">Report Category</label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            >
              <option value="occupancy">Plot Occupancy & Inventory Summary</option>
              <option value="revenue">Financial Collections & Ledger</option>
              <option value="burials">Burial Services History</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-500 font-semibold mb-1">Start Date</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label className="block text-slate-500 font-semibold mb-1">End Date</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>
        </div>
      </div>

      {/* Report Summary Card */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-8 shadow-xs space-y-6 text-slate-900">
        <div className="text-center border-b border-slate-200 pb-6">
          <h2 className="text-xl font-heading italic font-bold uppercase text-slate-900">
            HIMLAYAN MEMORIAL PARK
          </h2>
          <p className="text-xs text-slate-500 mt-1">Official Summary Report • Period: {dateFrom} to {dateTo}</p>
        </div>

        {reportType === 'occupancy' && (
          <div className="space-y-4 text-xs">
            <h3 className="font-bold text-emerald-700 text-sm">Plot Occupancy Breakdown</h3>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                <span className="text-slate-500 block mb-1">Total Mapped Lots</span>
                <span className="text-2xl font-bold font-heading text-slate-900">{stats?.totalPlots ?? 80}</span>
              </div>
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                <span className="text-slate-500 block mb-1">Available Lots</span>
                <span className="text-2xl font-bold font-heading text-emerald-700">{stats?.availablePlots ?? 55}</span>
              </div>
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                <span className="text-slate-500 block mb-1">Occupied / Reserved</span>
                <span className="text-2xl font-bold font-heading text-amber-700">{totalOccupied}</span>
              </div>
            </div>
          </div>
        )}

        {reportType === 'revenue' && (
          <div className="space-y-4 text-xs">
            <h3 className="font-bold text-emerald-700 text-sm">Collections Summary</h3>
            <div className="grid grid-cols-2 gap-4 text-center">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                <span className="text-slate-500 block mb-1">Total Collections Received</span>
                <span className="text-2xl font-bold font-heading text-emerald-700">
                  ₱{Number(stats?.totalRevenue ?? 25000).toLocaleString()}
                </span>
              </div>
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                <span className="text-slate-500 block mb-1">Total Outstanding Balances</span>
                <span className="text-2xl font-bold font-heading text-amber-700">₱{Number(stats?.totalRevenue ?? 25000).toLocaleString()}</span>
              </div>
            </div>
          </div>
        )}

        {reportType === 'burials' && (
          <div className="space-y-4 text-xs">
            <h3 className="font-bold text-emerald-700 text-sm">Burial Activity Log</h3>
            <p className="text-slate-700">
              Total burial services conducted in reporting period: <span className="font-bold text-slate-900">{totalBurials}</span>. All recorded in Section A and Section B.
            </p>
          </div>
        )}
      </div>

      {/* --- COMBINED LOT RENTAL LEDGER REPORT --- */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 border border-slate-200/80 rounded-3xl shadow-xs">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">Consolidated Registry</span>
          <h2 className="text-xl font-heading italic font-bold text-slate-900 mt-0.5">Lot Rental Ledger — Combined Report</h2>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Full cemetery worksheet — deceased details and rental payments in one table, exportable in the official MTO layout.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => window.print()}
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
          >
            <Printer className="w-4 h-4" />
            <span>Print Official Report</span>
          </button>
          <button
            onClick={handleExportLedgerXlsx}
            className="bg-slate-900 hover:bg-slate-800 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
            title="Download the combined ledger as an Excel workbook in the official layout"
          >
            <Download className="w-4 h-4" />
            <span>Export Official Excel (.xlsx)</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200/80 rounded-3xl shadow-xs overflow-hidden">
        {/* Ledger toolbar */}
        <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="relative w-full max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={ledgerSearch}
              onChange={(e) => setLedgerSearch(e.target.value)}
              placeholder="Search the combined ledger..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/10 transition-all font-medium"
            />
          </div>
          <span className="hidden sm:flex items-center gap-2 text-[11px] text-slate-400 font-semibold shrink-0">
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {filteredLedger.length.toLocaleString()} entries
          </span>
        </div>

        {loadingLedger ? (
          <div className="p-16 text-center text-slate-500 text-xs">
            <div className="animate-spin w-5 h-5 border-2 border-emerald-700 border-t-transparent rounded-full mx-auto mb-3" />
            <p className="font-semibold text-slate-400">Loading combined ledger...</p>
          </div>
        ) : paginatedLedger.length === 0 ? (
          <div className="p-16 text-center text-slate-400 text-xs space-y-2">
            <Filter className="w-10 h-10 text-slate-200 mx-auto" />
            <p className="font-bold text-slate-500">No ledger entries match your search.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-600 min-w-[1700px] border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th colSpan={21} className="p-3 pl-6 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                    Municipal Cemetery — Lot Rental Ledger
                    <span className="ml-4 font-semibold tracking-normal normal-case opacity-80">
                      As of {new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })}
                    </span>
                  </th>
                </tr>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                  <th rowSpan={3} className="p-3 pl-6 align-middle">No.</th>
                  <th colSpan={2} className="p-3 align-middle text-center">Name of Deceased</th>
                  <th colSpan={3} className="p-3 align-middle text-center">Date</th>
                  <th rowSpan={3} className="p-3 align-middle">Loc.</th>
                  <th colSpan={2} className="p-3 align-middle text-center">Tomb/Lot No.</th>
                  <th rowSpan={3} className="p-3 align-middle">Tomb/Lot Size</th>
                  <th rowSpan={3} className="p-3 align-middle">Date Applied</th>
                  <th rowSpan={3} className="p-3 align-middle">Official Receipt No.</th>
                  <th rowSpan={3} className="p-3 align-middle text-right">Amount Paid</th>
                  <th colSpan={2} className="p-3 align-middle text-center">Term of Contract</th>
                  <th colSpan={5} className="p-3 align-middle text-center">Informant</th>
                  <th rowSpan={3} className="p-3 align-middle">Rem</th>
                </tr>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                  <th className="p-3 text-center">Old</th>
                  <th className="p-3 text-center">New</th>
                  <th rowSpan={2} className="p-3 align-middle text-center">Born</th>
                  <th colSpan={2} className="p-3 align-middle text-center">Died</th>
                  <th rowSpan={2} className="p-3 align-middle text-center">Code</th>
                  <th rowSpan={2} className="p-3 align-middle text-center">Letter</th>
                  <th className="p-3 text-center">Beginning</th>
                  <th className="p-3 text-center">Termination</th>
                  <th rowSpan={2} className="p-3 align-middle text-center">Name</th>
                  <th colSpan={4} className="p-3 align-middle text-center">Address</th>
                </tr>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                  <th className="p-3" aria-hidden />
                  <th className="p-3" aria-hidden />
                  <th className="p-3 text-center">Old</th>
                  <th className="p-3 text-center">New</th>
                  <th className="p-3" aria-hidden />
                  <th className="p-3" aria-hidden />
                  <th className="p-3 text-center">No.</th>
                  <th className="p-3 text-center">Street</th>
                  <th className="p-3 text-center">Brgy</th>
                  <th className="p-3 text-center">Town</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-semibold">
                {paginatedLedger.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="p-3 pl-6 text-slate-400 font-mono whitespace-nowrap">{b.ledger_number || '—'}</td>
                    <td className="p-3 text-slate-800 whitespace-nowrap">{b.deceased_name || '—'}</td>
                    <td className="p-3 text-slate-400 whitespace-nowrap">{b.deceased_name_new || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{fmtDateString(b.date_of_birth)}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{fmtDateString(b.date_of_death)}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{fmtDateString(b.date_of_death_new)}</td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[10px] font-extrabold border border-emerald-100 whitespace-nowrap">
                        {getSectionLabel(b) || '—'}
                      </span>
                    </td>
                    <td className="p-3 text-emerald-700 font-bold whitespace-nowrap">{b.tomb_lot_no || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.tomb_lot_letter || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.tomb_size || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{fmtDateString(b.date_paid)}</td>
                    <td className="p-3 text-slate-500 font-mono whitespace-nowrap">{b.receipt_number || '—'}</td>
                    <td className="p-3 text-right font-bold text-slate-800 whitespace-nowrap">{fmtAmountString(b.amount_paid)}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.term_begin || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.term_end || '—'}</td>
                    <td className="p-3 text-slate-600 whitespace-nowrap">{b.informant_name || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.informant_address_no || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.informant_address_street || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.informant_address_brgy || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.informant_address_town || '—'}</td>
                    <td className="p-3 text-slate-400 max-w-[160px] truncate italic" title={b.remarks || ''}>{b.remarks || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="flex items-center justify-between gap-4 px-6 py-3 border-t border-slate-100">
          <span className="text-[11px] text-slate-500 font-semibold">
            Showing {filteredLedger.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filteredLedger.length)} of {filteredLedger.length.toLocaleString()} entries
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
    </div>
  );
}

function fmtDateString(d?: string) {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
}

function fmtAmountString(v?: number | string) {
  if (v === undefined || v === null || v === '') return '—';
  const n = Number(v);
  if (Number.isNaN(n)) return '—';
  return n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 2 });
}

ReportsPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;
