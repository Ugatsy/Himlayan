import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Filter,
  Eye,
  Edit,
  Trash2,
  Download,
  X,
  Plus,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  NotebookText,
  CircleDollarSign,
  CalendarDays,
  ReceiptText,
  MapPin
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Burial } from '@/types';
import AdminLayout from '@/Layouts/AdminLayout';

export default function LotLedgerPage() {
  const [entries, setEntries] = useState<Burial[]>([]);
  const [loading, setLoading] = useState(true);

  // Search & Filter State
  const [search, setSearch] = useState('');
  const [termFilter, setTermFilter] = useState<string>('all');

  // Pagination State
  const [page, setPage] = useState(1);
  const pageSize = 25;

  // Modal State
  const [selectedEntry, setSelectedEntry] = useState<Burial | null>(null);
  const [editingEntry, setEditingEntry] = useState<Burial | null>(null);
  const [deletingEntryId, setDeletingEntryId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);

  // Add Form State
  const [addDeceasedName, setAddDeceasedName] = useState('');
  const [addSection, setAddSection] = useState('');
  const [addTombLotNo, setAddTombLotNo] = useState('');
  const [addTombLotLetter, setAddTombLotLetter] = useState('');
  const [addTombSize, setAddTombSize] = useState('');
  const [addLedgerNumber, setAddLedgerNumber] = useState('');
  const [addReceiptNumber, setAddReceiptNumber] = useState('');
  const [addDatePaid, setAddDatePaid] = useState('');
  const [addAmountPaid, setAddAmountPaid] = useState('');
  const [addTermBegin, setAddTermBegin] = useState('');
  const [addTermEnd, setAddTermEnd] = useState('');
  const [addInformantName, setAddInformantName] = useState('');
  const [addInformantAddressNo, setAddInformantAddressNo] = useState('');
  const [addInformantAddressStreet, setAddInformantAddressStreet] = useState('');
  const [addInformantAddressBrgy, setAddInformantAddressBrgy] = useState('');
  const [addInformantAddressTown, setAddInformantAddressTown] = useState('');
  const [addRemarks, setAddRemarks] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);

  // Edit Form State (ledger fields only)
  const [editReceiptNumber, setEditReceiptNumber] = useState('');
  const [editDatePaid, setEditDatePaid] = useState('');
  const [editAmountPaid, setEditAmountPaid] = useState('');
  const [editTermBegin, setEditTermBegin] = useState('');
  const [editTermEnd, setEditTermEnd] = useState('');
  const [editInformantName, setEditInformantName] = useState('');
  const [editInformantAddressNo, setEditInformantAddressNo] = useState('');
  const [editInformantAddressStreet, setEditInformantAddressStreet] = useState('');
  const [editInformantAddressBrgy, setEditInformantAddressBrgy] = useState('');
  const [editInformantAddressTown, setEditInformantAddressTown] = useState('');
  const [editRemarks, setEditRemarks] = useState('');

  // Formatting Helpers
  const formatDate = (d?: string) => {
    if (!d) return '—';
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return d;
    return dt.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const formatAmount = (v?: number | string) => {
    if (v === undefined || v === null || v === '') return '—';
    const n = Number(v);
    if (Number.isNaN(n)) return '—';
    return n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 2 });
  };

  const getSectionLabel = (b: Burial) => b.section || b.plot?.section || '';
  const getTombLabel = (b: Burial) => `${getSectionLabel(b) || '—'} ${b.tomb_lot_no || ''}${b.tomb_lot_letter ? `-${b.tomb_lot_letter}` : ''}`.trim();
  const currentYear = new Date().getFullYear();

  const fetchEntries = async () => {
    setLoading(true);
    try {
      const res = await window.axios.get('/api/burials');
      if (res.data?.success) {
        setEntries(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching ledger entries:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEntries();
  }, []);

  const resetAddForm = () => {
    setAddDeceasedName('');
    setAddSection('');
    setAddTombLotNo('');
    setAddTombLotLetter('');
    setAddTombSize('');
    setAddLedgerNumber('');
    setAddReceiptNumber('');
    setAddDatePaid('');
    setAddAmountPaid('');
    setAddTermBegin('');
    setAddTermEnd('');
    setAddInformantName('');
    setAddInformantAddressNo('');
    setAddInformantAddressStreet('');
    setAddInformantAddressBrgy('');
    setAddInformantAddressTown('');
    setAddRemarks('');
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addDeceasedName) return;
    setAddSubmitting(true);
    try {
      const res = await window.axios.post('/api/lot-ledger', {
        deceased_name: addDeceasedName,
        section: addSection || undefined,
        tomb_lot_no: addTombLotNo || undefined,
        tomb_lot_letter: addTombLotLetter || undefined,
        tomb_size: addTombSize || undefined,
        ledger_number: addLedgerNumber || undefined,
        receipt_number: addReceiptNumber || undefined,
        date_paid: addDatePaid || undefined,
        amount_paid: addAmountPaid || undefined,
        term_begin: addTermBegin || undefined,
        term_end: addTermEnd || undefined,
        informant_name: addInformantName || undefined,
        informant_address_no: addInformantAddressNo || undefined,
        informant_address_street: addInformantAddressStreet || undefined,
        informant_address_brgy: addInformantAddressBrgy || undefined,
        informant_address_town: addInformantAddressTown || undefined,
        remarks: addRemarks || undefined,
      });
      if (res.data?.success) {
        setShowAddModal(false);
        resetAddForm();
        fetchEntries();
      }
    } catch (err) {
      console.error('Error adding ledger entry:', err);
    } finally {
      setAddSubmitting(false);
    }
  };

  // Open Edit Modal with ledger fields
  const handleOpenEdit = (b: Burial) => {
    setEditingEntry(b);
    setEditReceiptNumber(b.receipt_number || '');
    setEditDatePaid(b.date_paid ? String(b.date_paid).split('T')[0] : '');
    setEditAmountPaid(b.amount_paid !== undefined && b.amount_paid !== null ? String(b.amount_paid) : '');
    setEditTermBegin(b.term_begin || '');
    setEditTermEnd(b.term_end || '');
    setEditInformantName(b.informant_name || '');
    setEditInformantAddressNo(b.informant_address_no || '');
    setEditInformantAddressStreet(b.informant_address_street || '');
    setEditInformantAddressBrgy(b.informant_address_brgy || '');
    setEditInformantAddressTown(b.informant_address_town || '');
    setEditRemarks(b.remarks || '');
  };

  // Update ledger entry (partial update — ledger fields only)
  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    try {
      const res = await window.axios.put(`/api/lot-ledger/${editingEntry.id}`, {
        receipt_number: editReceiptNumber || null,
        date_paid: editDatePaid || null,
        amount_paid: editAmountPaid || null,
        term_begin: editTermBegin || null,
        term_end: editTermEnd || null,
        informant_name: editInformantName || null,
        informant_address_no: editInformantAddressNo || null,
        informant_address_street: editInformantAddressStreet || null,
        informant_address_brgy: editInformantAddressBrgy || null,
        informant_address_town: editInformantAddressTown || null,
        remarks: editRemarks || null,
      });

      if (res.data?.success) {
        setEditingEntry(null);
        fetchEntries();
      }
    } catch (err) {
      console.error('Error updating ledger entry:', err);
    }
  };

  // Delete ledger entry
  const handleDeleteEntry = async (id: string) => {
    try {
      const res = await window.axios.delete(`/api/lot-ledger/${id}`);
      if (res.data?.success) {
        setDeletingEntryId(null);
        fetchEntries();
      }
    } catch (err) {
      console.error('Error deleting ledger entry:', err);
    }
  };

  // Export ledger columns to CSV/Excel
  const handleExportToExcel = () => {
    const headers = ['Official Receipt No.', 'Amount Paid', 'Term Beginning', 'Term Termination', 'Informant Name', 'Addr No.', 'Addr Street', 'Addr Brgy', 'Addr Town', 'Remarks'];
    const rows = filtered.map((b) => [
      b.receipt_number || '',
      b.amount_paid !== undefined && b.amount_paid !== null ? String(b.amount_paid) : '',
      b.term_begin || '',
      b.term_end || '',
      b.informant_name || '',
      b.informant_address_no || '',
      b.informant_address_street || '',
      b.informant_address_brgy || '',
      b.informant_address_town || '',
      b.remarks || ''
    ]);

    const csvContent = "data:text/csv;charset=utf-8,"
      + [headers.join(','), ...rows.map(e => e.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "Lot_Rental_Ledger_Export.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Filter Logic — searchable across identifying context + ledger fields
  const filtered = useMemo(() => {
    return entries.filter((b) => {
      const q = search.toLowerCase();
      const matchesSearch =
        (b.deceased_name || '').toLowerCase().includes(q) ||
        (b.deceased_name_new || '').toLowerCase().includes(q) ||
        getSectionLabel(b).toLowerCase().includes(q) ||
        (b.tomb_lot_no || '').toLowerCase().includes(q) ||
        (b.ledger_number || '').toLowerCase().includes(q) ||
        (b.receipt_number || '').toLowerCase().includes(q) ||
        (b.informant_name || '').toLowerCase().includes(q);

      const endYear = b.term_end ? parseInt(b.term_end, 10) : NaN;
      const matchesTerm =
        termFilter === 'all' ||
        (termFilter === 'active' && !Number.isNaN(endYear) && endYear >= currentYear) ||
        (termFilter === 'expired' && !Number.isNaN(endYear) && endYear < currentYear) ||
        (termFilter === 'open' && Number.isNaN(endYear));

      return matchesSearch && matchesTerm;
    });
  }, [entries, search, termFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const totalCollected = useMemo(() => entries.reduce((sum, b) => sum + (Number(b.amount_paid) || 0), 0), [entries]);
  const activeTerms = useMemo(() => entries.filter((b) => {
    const y = b.term_end ? parseInt(b.term_end, 10) : NaN;
    return !Number.isNaN(y) && y >= currentYear;
  }).length, [entries]);
  const missingOr = useMemo(() => entries.filter((b) => !b.receipt_number).length, [entries]);

  useEffect(() => {
    setPage(1);
  }, [search, termFilter]);

  const todayLabel = new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <div className="space-y-6">
      {/* Header Area */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 border border-slate-200/80 rounded-3xl shadow-xs">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">Municipal Cemetery</span>
          <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Lot Rental Ledger</h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Official receipts, amounts paid, contract terms, and informants for every rental lot.
          </p>
        </div>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center gap-2 text-slate-400 mb-1">
            <NotebookText className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Ledger Entries</span>
          </div>
          <p className="text-2xl font-heading font-bold text-slate-900">{entries.length.toLocaleString()}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center gap-2 text-slate-400 mb-1">
            <CircleDollarSign className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Total Collected</span>
          </div>
          <p className="text-2xl font-heading font-bold text-slate-900">{formatAmount(totalCollected)}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center gap-2 text-slate-400 mb-1">
            <CalendarDays className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Active Terms</span>
          </div>
          <p className="text-2xl font-heading font-bold text-slate-900">{activeTerms.toLocaleString()}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center gap-2 text-slate-400 mb-1">
            <ReceiptText className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Missing OR No.</span>
          </div>
          <p className="text-2xl font-heading font-bold text-slate-900">{missingOr.toLocaleString()}</p>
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
              placeholder="Search deceased, tomb, OR no., informant..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/10 transition-all font-medium"
            />
          </div>

          <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={termFilter}
              onChange={(e) => setTermFilter(e.target.value)}
              className="bg-transparent border-none text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="all">All Terms</option>
              <option value="active">Active</option>
              <option value="expired">Expired</option>
              <option value="open">No Term Recorded</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0 justify-end">
          <button
            onClick={() => setShowAddModal(true)}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add New Ledger</span>
          </button>
          <button
            onClick={handleExportToExcel}
            className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
            title="Export ledger to Excel friendly CSV"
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
            <p className="font-semibold text-slate-400">Syncing ledger records...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-16 text-center text-slate-400 text-xs space-y-2">
            <FileSpreadsheet className="w-10 h-10 text-slate-200 mx-auto" />
            <p className="font-bold text-slate-500">No ledger entries match the active criteria.</p>
            <p className="text-slate-400 text-[11px]">Refine your search or filter options.</p>
          </div>
        ) : (
          <>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-600 min-w-[1100px] border-collapse">
              <thead>
                {/* Title Row */}
                <tr className="bg-slate-900 text-white">
                  <th colSpan={11} className="p-3 pl-6 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                    Municipal Cemetery — Lot Rental Ledger
                    <span className="ml-4 font-semibold tracking-normal normal-case opacity-80">As of {todayLabel}</span>
                  </th>
                </tr>
                {/* Header Row 1: Grouped */}
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                  <th rowSpan={2} className="p-3 pl-6 align-middle">Official Receipt No.</th>
                  <th rowSpan={2} className="p-3 align-middle text-right">Amount Paid</th>
                  <th colSpan={2} className="p-3 align-middle text-center">Term of Contract</th>
                  <th colSpan={5} className="p-3 align-middle text-center">Informant</th>
                  <th rowSpan={2} className="p-3 align-middle">Rem</th>
                  <th rowSpan={2} className="p-3 align-middle text-right pr-6">Actions</th>
                </tr>
                {/* Header Row 2 */}
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                  <th className="p-3 text-center">Beginning</th>
                  <th className="p-3 text-center">Termination</th>
                  <th className="p-3 text-center">Name</th>
                  <th className="p-3 text-center">No.</th>
                  <th className="p-3 text-center">Street</th>
                  <th className="p-3 text-center">Brgy</th>
                  <th className="p-3 text-center">Town</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-semibold">
                {paginated.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="p-3 pl-6 whitespace-nowrap">
                      <span className="font-mono text-slate-800">{b.receipt_number || '—'}</span>
                      <span className="block text-[10px] text-slate-400 font-medium mt-0.5">
                        {b.deceased_name || '—'} • {getTombLabel(b)}
                      </span>
                    </td>
                    <td className="p-3 text-right font-bold text-slate-800 whitespace-nowrap">{formatAmount(b.amount_paid)}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.term_begin || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.term_end || '—'}</td>
                    <td className="p-3 text-slate-600 whitespace-nowrap">{b.informant_name || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.informant_address_no || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.informant_address_street || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.informant_address_brgy || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.informant_address_town || '—'}</td>
                    <td className="p-3 text-slate-400 max-w-[160px] truncate italic" title={b.remarks || ''}>{b.remarks || '—'}</td>
                    <td className="p-3 text-right pr-6 space-x-1.5 shrink-0 whitespace-nowrap">
                      <button
                        onClick={() => setSelectedEntry(b)}
                        className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                        title="View Entry Details"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => handleOpenEdit(b)}
                        className="p-1.5 bg-slate-50 hover:bg-amber-50 text-slate-600 hover:text-amber-800 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                        title="Edit Ledger Entry"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => setDeletingEntryId(b.id)}
                        className="p-1.5 bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                        title="Delete Entry"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-slate-100">
            {paginated.map((b) => (
              <div key={b.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-slate-900 text-sm block truncate">{b.receipt_number || 'No OR'}</span>
                    <span className="font-bold text-emerald-800 text-sm block truncate">{b.deceased_name || '—'}</span>
                    <span className="text-[11px] text-slate-500 font-mono block truncate">{getTombLabel(b)}</span>
                  </div>
                  <span className="font-bold text-slate-800 shrink-0">{formatAmount(b.amount_paid)}</span>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] text-slate-600">
                  <div className="space-y-0.5">
                    <span className="text-slate-400 uppercase tracking-wider text-[9px] font-bold block">Contract</span>
                    <span className="block">Applied: {formatDate(b.date_paid)}</span>
                    <span className="block">Term: {b.term_begin || '—'} → {b.term_end || '—'}</span>
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <span className="text-slate-400 uppercase tracking-wider text-[9px] font-bold block">Informant</span>
                    <span className="block truncate">{b.informant_name || '—'}</span>
                    <span className="block truncate">
                      {[b.informant_address_brgy, b.informant_address_town].filter(Boolean).join(', ') || '—'}
                    </span>
                  </div>
                </div>

                {b.remarks && (
                  <p className="text-[11px] text-slate-400 italic leading-snug truncate" title={b.remarks}>{b.remarks}</p>
                )}

                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    onClick={() => setSelectedEntry(b)}
                    className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                    title="View Entry Details"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleOpenEdit(b)}
                    className="p-1.5 bg-slate-50 hover:bg-amber-50 text-slate-600 hover:text-amber-800 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                    title="Edit Ledger Entry"
                  >
                    <Edit className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setDeletingEntryId(b.id)}
                    className="p-1.5 bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                    title="Delete Entry"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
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
            Showing {filtered.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filtered.length)} of {filtered.length.toLocaleString()} entries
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

      {/* --- MODAL 1: VIEW ENTRY DETAILS --- */}
      {selectedEntry && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 space-y-4 text-slate-900 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-emerald-600" />
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Ledger Entry Card</h3>
              <button onClick={() => setSelectedEntry(null)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="space-y-4 text-xs font-semibold">
              <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-150">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-800 font-extrabold text-sm uppercase">
                  {(selectedEntry.deceased_name || '?').substring(0, 2)}
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Deceased / Tomb-Lot</div>
                  <div className="font-extrabold text-slate-900 text-sm mt-0.5 truncate">{selectedEntry.deceased_name || '—'}</div>
                  <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1"><MapPin className="w-3 h-3 shrink-0" /> {getTombLabel(selectedEntry)}{selectedEntry.tomb_size ? ` • ${selectedEntry.tomb_size}` : ''}</div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block flex items-center gap-1"><ReceiptText className="w-3 h-3" /> OR No.</span>
                  <span className="text-slate-800 block font-bold mt-1 font-mono">{selectedEntry.receipt_number || 'N/A'}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block flex items-center gap-1"><CircleDollarSign className="w-3 h-3" /> Amount Paid</span>
                  <span className="font-bold text-emerald-700 block mt-0.5">{formatAmount(selectedEntry.amount_paid)}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block flex items-center gap-1"><CalendarDays className="w-3 h-3" /> Date Applied</span>
                  <span className="text-slate-800 block font-bold mt-1">{formatDate(selectedEntry.date_paid)}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Term of Contract — Beginning</span>
                  <span className="text-slate-800 block font-bold mt-1">{selectedEntry.term_begin || 'N/A'}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Term of Contract — Termination</span>
                  <span className="text-slate-800 block font-bold mt-1">{selectedEntry.term_end || 'N/A'}</span>
                </div>
              </div>

              <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Informant</span>
                <span className="text-slate-800 block font-bold mt-1">{selectedEntry.informant_name || 'N/A'}</span>
                <span className="text-slate-500 block font-medium mt-0.5">
                  {[selectedEntry.informant_address_no, selectedEntry.informant_address_street, selectedEntry.informant_address_brgy, selectedEntry.informant_address_town].filter(Boolean).join(', ') || 'No address recorded'}
                </span>
              </div>

              {selectedEntry.remarks && (
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Remarks</span>
                  <span className="text-slate-700 block font-medium mt-1 italic">{selectedEntry.remarks}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL 2: EDIT LEDGER ENTRY --- */}
      {editingEntry && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-2xl w-full max-h-[92vh] overflow-y-auto shadow-2xl relative">
            <div className="sticky top-0 bg-white/95 backdrop-blur border-b border-slate-200 px-6 py-4 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">Ledger Entry</span>
                <h3 className="text-base font-heading italic font-bold text-slate-900">
                  {editingEntry.deceased_name || 'Entry'} — {getTombLabel(editingEntry)}
                </h3>
              </div>
              <button onClick={() => setEditingEntry(null)} className="p-1.5 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Official Receipt No.</span>
                  <input
                    type="text"
                    value={editReceiptNumber}
                    onChange={(e) => setEditReceiptNumber(e.target.value)}
                    placeholder="e.g. 1598773"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-mono focus:outline-none focus:border-emerald-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Date Paid</span>
                  <input
                    type="date"
                    value={editDatePaid}
                    onChange={(e) => setEditDatePaid(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Amount Paid</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editAmountPaid}
                    onChange={(e) => setEditAmountPaid(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Term — Beginning</span>
                  <input
                    type="text"
                    value={editTermBegin}
                    onChange={(e) => setEditTermBegin(e.target.value)}
                    placeholder="e.g. 2021"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Term — Termination</span>
                  <input
                    type="text"
                    value={editTermEnd}
                    onChange={(e) => setEditTermEnd(e.target.value)}
                    placeholder="e.g. 2031"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Remarks</span>
                  <input
                    type="text"
                    value={editRemarks}
                    onChange={(e) => setEditRemarks(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider block mb-3">Informant Details</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Name</span>
                    <input
                      type="text"
                      value={editInformantName}
                      onChange={(e) => setEditInformantName(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">House No.</span>
                    <input
                      type="text"
                      value={editInformantAddressNo}
                      onChange={(e) => setEditInformantAddressNo(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Street</span>
                    <input
                      type="text"
                      value={editInformantAddressStreet}
                      onChange={(e) => setEditInformantAddressStreet(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Barangay</span>
                    <input
                      type="text"
                      value={editInformantAddressBrgy}
                      onChange={(e) => setEditInformantAddressBrgy(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Town</span>
                    <input
                      type="text"
                      value={editInformantAddressTown}
                      onChange={(e) => setEditInformantAddressTown(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                    />
                  </label>
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
                >
                  Save Ledger Changes
                </button>
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="flex-1 border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL: ADD NEW LEDGER --- */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-2xl w-full max-h-[92vh] overflow-y-auto shadow-2xl relative">
            <div className="sticky top-0 bg-white/95 backdrop-blur border-b border-slate-200 px-6 py-4 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">Add New Entry</span>
                <h3 className="text-base font-heading italic font-bold text-slate-900">New Lot Rental Ledger Entry</h3>
              </div>
              <button onClick={() => { setShowAddModal(false); resetAddForm(); }} className="p-1.5 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="p-6 space-y-4">
              <label className="space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Deceased Name <span className="text-rose-500">*</span></span>
                <input
                  type="text"
                  value={addDeceasedName}
                  onChange={(e) => setAddDeceasedName(e.target.value)}
                  placeholder="e.g. Juan Dela Cruz"
                  required
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-mono focus:outline-none focus:border-emerald-600"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Section</span>
                  <input
                    type="text"
                    value={addSection}
                    onChange={(e) => setAddSection(e.target.value)}
                    placeholder="e.g. Block A"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Tomb/Lot No.</span>
                  <input
                    type="text"
                    value={addTombLotNo}
                    onChange={(e) => setAddTombLotNo(e.target.value)}
                    placeholder="e.g. 120"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Lot Letter</span>
                  <input
                    type="text"
                    value={addTombLotLetter}
                    onChange={(e) => setAddTombLotLetter(e.target.value)}
                    placeholder="e.g. A"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Size</span>
                  <input
                    type="text"
                    value={addTombSize}
                    onChange={(e) => setAddTombSize(e.target.value)}
                    placeholder="e.g. 3.0"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Ledger No.</span>
                  <input
                    type="text"
                    value={addLedgerNumber}
                    onChange={(e) => setAddLedgerNumber(e.target.value)}
                    placeholder="e.g. 1636"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Official Receipt No.</span>
                  <input
                    type="text"
                    value={addReceiptNumber}
                    onChange={(e) => setAddReceiptNumber(e.target.value)}
                    placeholder="e.g. 1598773"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-mono focus:outline-none focus:border-emerald-600"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Date Paid</span>
                  <input
                    type="date"
                    value={addDatePaid}
                    onChange={(e) => setAddDatePaid(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Amount Paid</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={addAmountPaid}
                    onChange={(e) => setAddAmountPaid(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Remarks</span>
                  <input
                    type="text"
                    value={addRemarks}
                    onChange={(e) => setAddRemarks(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Term — Beginning</span>
                  <input
                    type="text"
                    value={addTermBegin}
                    onChange={(e) => setAddTermBegin(e.target.value)}
                    placeholder="e.g. 2021"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Term — Termination</span>
                  <input
                    type="text"
                    value={addTermEnd}
                    onChange={(e) => setAddTermEnd(e.target.value)}
                    placeholder="e.g. 2031"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                  />
                </label>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider block mb-3">Informant Details</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Name</span>
                    <input
                      type="text"
                      value={addInformantName}
                      onChange={(e) => setAddInformantName(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">House No.</span>
                    <input
                      type="text"
                      value={addInformantAddressNo}
                      onChange={(e) => setAddInformantAddressNo(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Street</span>
                    <input
                      type="text"
                      value={addInformantAddressStreet}
                      onChange={(e) => setAddInformantAddressStreet(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Barangay</span>
                    <input
                      type="text"
                      value={addInformantAddressBrgy}
                      onChange={(e) => setAddInformantAddressBrgy(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Town</span>
                    <input
                      type="text"
                      value={addInformantAddressTown}
                      onChange={(e) => setAddInformantAddressTown(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
                    />
                  </label>
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  disabled={!addDeceasedName || addSubmitting}
                  className="flex-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
                >
                  {addSubmitting ? 'Saving…' : 'Add Ledger Entry'}
                </button>
                <button
                  type="button"
                  onClick={() => { setShowAddModal(false); resetAddForm(); }}
                  className="flex-1 border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 3: DELETE CONFIRM --- */}
      {deletingEntryId && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-rose-600" />
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-rose-700" />
              </div>
              <div>
                <h3 className="text-base font-heading italic font-bold text-slate-900">Delete ledger entry?</h3>
                <p className="text-xs text-slate-500 font-medium mt-1">
                  This permanently removes the entire record — including its deceased data on the registry. Consider editing instead.
                </p>
              </div>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => handleDeleteEntry(deletingEntryId)}
                className="flex-1 bg-rose-600 hover:bg-rose-500 text-white font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
              >
                Delete Permanently
              </button>
              <button
                onClick={() => setDeletingEntryId(null)}
                className="flex-1 border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

LotLedgerPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;
