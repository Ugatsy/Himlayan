import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Calendar,
  Eye,
  MapPin,
  User,
  Edit,
  Trash2,
  Download,
  Upload,
  Filter,
  X,
  FileSpreadsheet,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Hash,
  ScrollText,
  Users,
  Printer,
  Lightbulb,
  FileText
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Burial, Plot, CemeterySection } from '@/types';
import AdminLayout from '@/Layouts/AdminLayout';
import Af58BurialPermit from '@/Components/Admin/Af58BurialPermit';

interface ImportRow {
  deceased_name: string;
  deceased_name_new: string;
  date_of_birth: string;
  date_of_death: string;
  date_of_death_new: string;
  burial_date: string;
  notes: string;
  ledger_number: string;
  section: string;
  tomb_lot_no: string;
  tomb_lot_letter: string;
  tomb_size: string;
  date_paid: string;
  receipt_number: string;
  amount_paid: string;
  term_begin: string;
  term_end: string;
  informant_name: string;
  informant_address_no: string;
  informant_address_street: string;
  informant_address_brgy: string;
  informant_address_town: string;
  remarks: string;
  plot_id: string;
}

export default function DeceasedRecordsPage() {
  const [burials, setBurials] = useState<Burial[]>([]);
  const [plots, setPlots] = useState<Plot[]>([]);
  const [sections, setSections] = useState<CemeterySection[]>([]);
  const [loading, setLoading] = useState(true);

  // Search & Filter State
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sectionFilter, setSectionFilter] = useState<string>('all');

  // Pagination State
  const [page, setPage] = useState(1);
  const pageSize = 25;

  // Modal State
  const [selectedBurial, setSelectedBurial] = useState<Burial | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingBurial, setEditingBurial] = useState<Burial | null>(null);
  const [deletingBurialId, setDeletingBurialId] = useState<string | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [printingAfBurial, setPrintingAfBurial] = useState<Burial | null>(null);
  const [nextAvailablePlot, setNextAvailablePlot] = useState<Plot | null>(null);
  const [nextAvailableLoading, setNextAvailableLoading] = useState(false);

  // Add Form State
  const [deceasedName, setDeceasedName] = useState('');
  const [deceasedNameNew, setDeceasedNameNew] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [dateOfDeath, setDateOfDeath] = useState('');
  const [dateOfDeathNew, setDateOfDeathNew] = useState('');
  const [burialDate, setBurialDate] = useState('');
  const [plotId, setPlotId] = useState('');
  const [notes, setNotes] = useState('');
  const [ledgerNumber, setLedgerNumber] = useState('');
  const [tombLotNo, setTombLotNo] = useState('');
  const [tombLotLetter, setTombLotLetter] = useState('');
  const [tombSize, setTombSize] = useState('');
  const [section, setSection] = useState('');
  const [datePaid, setDatePaid] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [amountPaid, setAmountPaid] = useState('');
  const [termBegin, setTermBegin] = useState('');
  const [termEnd, setTermEnd] = useState('');
  const [informantName, setInformantName] = useState('');
  const [informantAddressNo, setInformantAddressNo] = useState('');
  const [informantAddressStreet, setInformantAddressStreet] = useState('');
  const [informantAddressBrgy, setInformantAddressBrgy] = useState('');
  const [informantAddressTown, setInformantAddressTown] = useState('');
  const [remarks, setRemarks] = useState('');
  const [deathCertificateNumber, setDeathCertificateNumber] = useState('');
  const [afNumber, setAfNumber] = useState('');
  const [afDate, setAfDate] = useState('');

  // Edit Form State
  const [editDeceasedName, setEditDeceasedName] = useState('');
  const [editDeceasedNameNew, setEditDeceasedNameNew] = useState('');
  const [editDateOfBirth, setEditDateOfBirth] = useState('');
  const [editDateOfDeath, setEditDateOfDeath] = useState('');
  const [editDateOfDeathNew, setEditDateOfDeathNew] = useState('');
  const [editBurialDate, setEditBurialDate] = useState('');
  const [editBurialStatus, setEditBurialStatus] = useState<'scheduled' | 'completed' | 'cancelled'>('scheduled');
  const [editPlotId, setEditPlotId] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editLedgerNumber, setEditLedgerNumber] = useState('');
  const [editTombLotNo, setEditTombLotNo] = useState('');
  const [editTombLotLetter, setEditTombLotLetter] = useState('');
  const [editTombSize, setEditTombSize] = useState('');
  const [editSection, setEditSection] = useState('');
  const [editDatePaid, setEditDatePaid] = useState('');
  const [editReceiptNumber, setEditReceiptNumber] = useState('');
  const [editAmountPaid, setEditAmountPaid] = useState('');
  const [editTermBegin, setEditTermBegin] = useState('');
  const [editTermEnd, setEditTermEnd] = useState('');
  const [editInformantName, setEditInformantName] = useState('');
  const [editInformantAddressNo, setEditInformantAddressNo] = useState('');
  const [editInformantAddressStreet, setEditInformantAddressStreet] = useState('');
  const [editInformantAddressBrgy, setEditInformantAddressBrgy] = useState('');
  const [editInformantAddressTown, setEditInformantAddressTown] = useState('');
  const [editRemarks, setEditRemarks] = useState('');
  const [editDeathCertificateNumber, setEditDeathCertificateNumber] = useState('');
  const [editAfNumber, setEditAfNumber] = useState('');
  const [editAfDate, setEditAfDate] = useState('');

  // Import State
  const [importPreview, setImportPreview] = useState<ImportRow[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [importLoading, setImportLoading] = useState(false);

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

  const fetchBurials = async () => {
    setLoading(true);
    try {
      const res = await window.axios.get('/api/burials');
      if (res.data?.success) {
        setBurials(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching burials:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchPlots = async () => {
    try {
      const res = await window.axios.get('/api/plots');
      if (res.data?.success) {
        setPlots(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching plots:', err);
    }
  };

  const fetchNextAvailable = async () => {
    setNextAvailableLoading(true);
    try {
      const res = await window.axios.get('/api/plots/next-available');
      if (res.data?.success) {
        setNextAvailablePlot(res.data.data ?? null);
        if (res.data.data) {
          setPlotId(res.data.data.id);
        }
      }
    } catch (err) {
      console.error('Error fetching next available plot:', err);
    } finally {
      setNextAvailableLoading(false);
    }
  };

  const fetchSections = async () => {
    try {
      const res = await window.axios.get('/api/cemetery-sections');
      if (res.data?.success) {
        setSections(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching sections:', err);
    }
  };

  useEffect(() => {
    fetchBurials();
    fetchPlots();
    fetchSections();
  }, []);

  // Handle Edit Activation
  const handleOpenEdit = (b: Burial) => {
    setEditingBurial(b);
    setEditDeceasedName(b.deceased_name);
    setEditDeceasedNameNew(b.deceased_name_new || '');
    setEditDateOfBirth(b.date_of_birth || '');
    setEditDateOfDeath(b.date_of_death || '');
    setEditDateOfDeathNew(b.date_of_death_new || '');
    setEditBurialDate(b.burial_date ? new Date(b.burial_date).toISOString().slice(0, 16) : '');
    setEditBurialStatus(b.burial_status);
    setEditPlotId(b.plot_id || '');
    setEditNotes(b.notes || '');
    setEditLedgerNumber(b.ledger_number || '');
    setEditTombLotNo(b.tomb_lot_no || '');
    setEditTombLotLetter(b.tomb_lot_letter || '');
    setEditTombSize(b.tomb_size || '');
    setEditSection(getSectionLabel(b));
    setEditDatePaid(b.date_paid || '');
    setEditReceiptNumber(b.receipt_number || '');
    setEditAmountPaid(b.amount_paid !== undefined && b.amount_paid !== null ? String(b.amount_paid) : '');
    setEditTermBegin(b.term_begin || '');
    setEditTermEnd(b.term_end || '');
    setEditInformantName(b.informant_name || '');
    setEditInformantAddressNo(b.informant_address_no || '');
    setEditInformantAddressStreet(b.informant_address_street || '');
    setEditInformantAddressBrgy(b.informant_address_brgy || '');
    setEditInformantAddressTown(b.informant_address_town || '');
    setEditRemarks(b.remarks || '');
    setEditDeathCertificateNumber(b.death_certificate_number || '');
    setEditAfNumber(b.af_number || '');
    setEditAfDate(b.af_date || '');
  };

  // Create Burial Action
  const handleAddBurial = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await window.axios.post('/api/burials', {
        plot_id: plotId || null,
        deceased_name: deceasedName,
        deceased_name_new: deceasedNameNew || null,
        date_of_birth: dateOfBirth || null,
        date_of_death: dateOfDeath || null,
        date_of_death_new: dateOfDeathNew || null,
        burial_date: burialDate || null,
        notes,
        ledger_number: ledgerNumber || null,
        tomb_lot_no: tombLotNo || null,
        tomb_lot_letter: tombLotLetter || null,
        tomb_size: tombSize || null,
        section: section || null,
        date_paid: datePaid || null,
        receipt_number: receiptNumber || null,
        amount_paid: amountPaid || null,
        term_begin: termBegin || null,
        term_end: termEnd || null,
        informant_name: informantName || null,
        informant_address_no: informantAddressNo || null,
        informant_address_street: informantAddressStreet || null,
        informant_address_brgy: informantAddressBrgy || null,
        informant_address_town: informantAddressTown || null,
        remarks: remarks || null,
        death_certificate_number: deathCertificateNumber || null,
        af_number: afNumber || null,
        af_date: afDate || null,
      });

      if (res.data?.success) {
        setShowAddModal(false);
        setDeceasedName('');
        setNotes('');
        fetchBurials();
      }
    } catch (err) {
      console.error('Error adding burial:', err);
    }
  };

  // Update Burial Action
  const handleEditBurialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBurial) return;
    try {
      const res = await window.axios.put(`/api/burials/${editingBurial.id}`, {
        deceased_name: editDeceasedName,
        deceased_name_new: editDeceasedNameNew || null,
        date_of_birth: editDateOfBirth || null,
        date_of_death: editDateOfDeath || null,
        date_of_death_new: editDateOfDeathNew || null,
        burial_date: editBurialDate || null,
        burial_status: editBurialStatus,
        plot_id: editPlotId || null,
        notes: editNotes || null,
        ledger_number: editLedgerNumber || null,
        tomb_lot_no: editTombLotNo || null,
        tomb_lot_letter: editTombLotLetter || null,
        tomb_size: editTombSize || null,
        section: editSection || null,
        date_paid: editDatePaid || null,
        receipt_number: editReceiptNumber || null,
        amount_paid: editAmountPaid || null,
        term_begin: editTermBegin || null,
        term_end: editTermEnd || null,
        informant_name: editInformantName || null,
        informant_address_no: editInformantAddressNo || null,
        informant_address_street: editInformantAddressStreet || null,
        informant_address_brgy: editInformantAddressBrgy || null,
        informant_address_town: editInformantAddressTown || null,
        remarks: editRemarks || null,
        death_certificate_number: editDeathCertificateNumber || null,
        af_number: editAfNumber || null,
        af_date: editAfDate || null,
      });

      if (res.data?.success) {
        setEditingBurial(null);
        fetchBurials();
      }
    } catch (err) {
      console.error('Error updating record:', err);
    }
  };

  // Delete Burial Action
  const handleDeleteBurial = async (id: string) => {
    try {
      const res = await window.axios.delete(`/api/burials/${id}`);
      if (res.data?.success) {
        setDeletingBurialId(null);
        fetchBurials();
      }
    } catch (err) {
      console.error('Error deleting burial:', err);
    }
  };

  // CSV Import File Parser
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;

      try {
        const lines = text.split('\n');
        if (lines.length < 2) {
          setImportError('Empty CSV file or missing headers');
          return;
        }

        const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, '').toLowerCase());
        const parsedRows: ImportRow[] = [];

        for (let i = 1; i < lines.length; i++) {
          const line = lines[i]?.trim();
          if (!line) continue;

          const matches = line.match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g) || line.split(',');
          const values = matches.map(v => v.trim().replace(/^"|"$/g, ''));

          const item: ImportRow = {
            deceased_name: '',
            deceased_name_new: '',
            date_of_birth: '',
            date_of_death: '',
            date_of_death_new: '',
            burial_date: '',
            notes: '',
            ledger_number: '',
            section: '',
            tomb_lot_no: '',
            tomb_lot_letter: '',
            tomb_size: '',
            date_paid: '',
            receipt_number: '',
            amount_paid: '',
            term_begin: '',
            term_end: '',
            informant_name: '',
            informant_address_no: '',
            informant_address_street: '',
            informant_address_brgy: '',
            informant_address_town: '',
            remarks: '',
            plot_id: '',
          };

          headers.forEach((header, index) => {
            const val = values[index] || '';
            const h = header.toLowerCase();
            if (h.includes('name') && h.includes('old')) {
              item.deceased_name = val;
            } else if (h.includes('name') && h.includes('new')) {
              item.deceased_name_new = val;
            } else if (h.includes('name') || h === 'deceased') {
              item.deceased_name = val;
            } else if (h.includes('birth') || h === 'dob') {
              item.date_of_birth = val;
            } else if (h.includes('death') && h.includes('new')) {
              item.date_of_death_new = val;
            } else if (h.includes('death') || h === 'dod') {
              item.date_of_death = val;
            } else if (h.includes('burial') || h === 'date') {
              item.burial_date = val;
            } else if (h.includes('status')) {
              // ignored — imported rows default to completed
            } else if (h.includes('notes')) {
              item.notes = val;
            } else if (h.includes('ledger') || (h.includes('no') && !h.includes('addr') && !h.includes('street') && !h.includes('brgy') && !h.includes('bgy') && !h.includes('town'))) {
              item.ledger_number = val;
            } else if (h.includes('section')) {
              item.section = val;
            } else if (h.includes('tomb') || h.includes('lot')) {
              item.tomb_lot_no = val;
            } else if (h.includes('letter')) {
              item.tomb_lot_letter = val;
            } else if (h.includes('size')) {
              item.tomb_size = val;
            } else if (h.includes('paid') || h.includes('pay')) {
              item.date_paid = val;
            } else if (h.includes('receipt') || h.includes('or')) {
              item.receipt_number = val;
            } else if (h.includes('amount')) {
              item.amount_paid = val;
            } else if (h.includes('term') && h.includes('begin')) {
              item.term_begin = val;
            } else if (h.includes('term') && h.includes('end')) {
              item.term_end = val;
            } else if (h.includes('informant') && h.includes('address')) {
              item.informant_address_no = val;
            } else if (h.includes('informant')) {
              item.informant_name = val;
            } else if (h.includes('addr') && h.includes('no')) {
              item.informant_address_no = val;
            } else if (h.includes('addr') && (h.includes('street') || h.includes('st'))) {
              item.informant_address_street = val;
            } else if (h.includes('addr') && (h.includes('brgy') || h.includes('bgy') || h.includes('barangay'))) {
              item.informant_address_brgy = val;
            } else if (h.includes('addr') && h.includes('town')) {
              item.informant_address_town = val;
            } else if (h.includes('remarks')) {
              item.remarks = val;
            } else if (h.includes('plot') && h.includes('number')) {
              const matched = plots.find(p => p.plot_number.toLowerCase() === val.toLowerCase());
              item.plot_id = matched ? matched.id : '';
              if (matched) item.tomb_lot_no = matched.plot_number;
            }
          });

          // Fallbacks for empty required values
          if (!item.deceased_name) item.deceased_name = `Imported Deceased #${i}`;
          if (!item.date_of_death) item.date_of_death = '';
          if (!item.burial_date) item.burial_date = '';
          if (!item.plot_id) item.plot_id = '';

          parsedRows.push(item);
        }

        setImportPreview(parsedRows);
        setImportError(null);
      } catch (err) {
        setImportError('Failed to parse CSV file. Ensure it is comma-separated.');
      }
    };

    reader.readAsText(file);
  };

  // Submit Parsed CSV Rows to backend
  const handleConfirmImport = async () => {
    setImportLoading(true);
    try {
      const promises = importPreview.map(async (item) => {
        return window.axios.post('/api/burials', {
          plot_id: item.plot_id || null,
          deceased_name: item.deceased_name,
          deceased_name_new: item.deceased_name_new || null,
          date_of_birth: item.date_of_birth || null,
          date_of_death: item.date_of_death || null,
          date_of_death_new: item.date_of_death_new || null,
          burial_date: item.burial_date || null,
          burial_status: 'completed',
          notes: item.notes || 'Imported via CSV template.',
          ledger_number: item.ledger_number || null,
          section: item.section || null,
          tomb_lot_no: item.tomb_lot_no || null,
          tomb_lot_letter: item.tomb_lot_letter || null,
          tomb_size: item.tomb_size || null,
          date_paid: item.date_paid || null,
          receipt_number: item.receipt_number || null,
          amount_paid: item.amount_paid || null,
          term_begin: item.term_begin || null,
          term_end: item.term_end || null,
          informant_name: item.informant_name || null,
          informant_address_no: item.informant_address_no || null,
          informant_address_street: item.informant_address_street || null,
          informant_address_brgy: item.informant_address_brgy || null,
          informant_address_town: item.informant_address_town || null,
          remarks: item.remarks || null,
        });
      });

      await Promise.all(promises);
      setShowImportModal(false);
      setImportPreview([]);
      fetchBurials();
    } catch (err) {
      setImportError('Some records failed to import. Please check your data and retry.');
    } finally {
      setImportLoading(false);
    }
  };

  // Download Sample Excel CSV Template
  const handleDownloadTemplate = () => {
    const csvContent = "data:text/csv;charset=utf-8,"
      + "Ledger Number,Section,Tomb/Lot No.,Letter,Size,Name of Deceased (Old),Name of Deceased (New),Date of Birth,Date of Death (Old),Date of Death (New),Date Applied,Receipt/OR No.,Amount,Term Begin,Term End,Informant Name,Addr No.,Addr Street,Addr Brgy,Addr Town,Remarks,Burial Date,Notes\n"
      + "1001,LW,1,,L2,Juan Dela Cruz,,1960-05-15,2026-06-10,,2026-07-28,1598773,2000.00,2021,2031,Maria Dela Cruz,,,Curifang,,Chapel rites standard,2026-07-28T10:00,Imported\n"
      + "1002,NMC-North,2,A,FL,Jane Smith,,1948-11-20,2026-07-02,,2026-07-30,3961716,13280.00,2022,2032,John Smith,7,Espino St.,Pob. South,Bayombong,Family honor service,2026-07-30T13:30,Imported";

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "Deceased_Records_Import_Template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export to CSV/Excel Action
  const handleExportToExcel = () => {
    const headers = ['No.', 'Name of Deceased (Old)', 'Name of Deceased (New)', 'Born', 'Died (Old)', 'Died (New)', 'Loc.', 'Tomb/Lot No.', 'Letter', 'Tomb/Lot Size', 'Date Applied', 'Status'];
    const rows = filtered.map(b => [
      b.ledger_number || '',
      b.deceased_name,
      b.deceased_name_new || '',
      b.date_of_birth || '',
      b.date_of_death || '',
      b.date_of_death_new || '',
      getSectionLabel(b),
      b.tomb_lot_no || '',
      b.tomb_lot_letter || '',
      b.tomb_size || '',
      b.date_paid || '',
      b.burial_status
    ]);

    const csvContent = "data:text/csv;charset=utf-8,"
      + [headers.join(','), ...rows.map(e => e.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "Deceased_Records_Registry_Export.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Filter Logic
  const filtered = useMemo(() => {
    return burials.filter((b) => {
      const q = search.toLowerCase();
      const matchesSearch =
        b.deceased_name.toLowerCase().includes(q) ||
        (b.deceased_name_new || '').toLowerCase().includes(q) ||
        (b.plot?.plot_number || '').toLowerCase().includes(q) ||
        (b.tomb_lot_no || '').toLowerCase().includes(q) ||
        (b.ledger_number || '').toLowerCase().includes(q) ||
        (b.receipt_number || '').toLowerCase().includes(q) ||
        (b.informant_name || '').toLowerCase().includes(q) ||
        (b.informant_address_brgy || '').toLowerCase().includes(q) ||
        (b.informant_address_town || '').toLowerCase().includes(q) ||
        (b.notes || '').toLowerCase().includes(q);

      const matchesStatus = statusFilter === 'all' || b.burial_status === statusFilter;
      const matchesSection = sectionFilter === 'all' || getSectionLabel(b) === sectionFilter;

      return matchesSearch && matchesStatus && matchesSection;
    });
  }, [burials, search, statusFilter, sectionFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, sectionFilter]);

  return (
    <div className="space-y-6">
      {/* Header Area */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 border border-slate-200/80 rounded-3xl shadow-xs">
        {/* Header */}
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">Burial Registry</span>
          <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Deceased Records</h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Registry of interred individuals — names, dates, and tomb/lot locations.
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
          <p className="text-2xl font-heading font-bold text-slate-900">{burials.length.toLocaleString()}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center gap-2 text-slate-400 mb-1">
            <MapPin className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Tomb/Lot Entries</span>
          </div>
          <p className="text-2xl font-heading font-bold text-slate-900">{new Set(burials.map(b => b.tomb_lot_no || b.plot?.plot_number || '')).size.toLocaleString()}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center gap-2 text-slate-400 mb-1">
            <MapPin className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Sections Covered</span>
          </div>
          <p className="text-2xl font-heading font-bold text-slate-900">{new Set(burials.map(b => getSectionLabel(b)).filter(Boolean)).size.toLocaleString()}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center gap-2 text-slate-400 mb-1">
            <CheckCircle2 className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Completed Burials</span>
          </div>
          <p className="text-2xl font-heading font-bold text-slate-900">{burials.filter(b => b.burial_status === 'completed').length.toLocaleString()}</p>
        </div>
      </div>

      {/* Filter / Search Toolbar */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs flex flex-col lg:flex-row items-center justify-between gap-4">
        <div className="flex flex-col md:flex-row md:items-center gap-3 w-full">
          {/* Search Input */}
          <div className="relative w-full md:max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ledger no., tomb..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/10 transition-all font-medium"
            />
          </div>

          {/* Dropdowns filters */}
          <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              className="bg-transparent border-none text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="all">All Sections</option>
              {sections.map((s) => (
                <option key={s.id} value={s.code}>{s.label}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-transparent border-none text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="scheduled">Scheduled</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0 justify-end">
          <button
            onClick={() => setShowImportModal(true)}
            className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
            title="Import Excel or CSV dataset"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-700" />
            <span>Import</span>
          </button>

          <button
            onClick={handleExportToExcel}
            className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
            title="Export registry to Excel friendly CSV"
          >
            <Download className="w-3.5 h-3.5 text-emerald-700" />
            <span>Export to Excel</span>
          </button>

          <button
            onClick={() => {
              setShowAddModal(true);
              fetchNextAvailable();
            }}
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Deceased Record</span>
          </button>
        </div>
      </div>

      {/* Table Records Card */}
      <div className="bg-white border border-slate-200/80 rounded-3xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-slate-500 text-xs">
            <div className="animate-spin w-5 h-5 border-2 border-emerald-700 border-t-transparent rounded-full mx-auto mb-3" />
            <p className="font-semibold text-slate-400">Syncing registry records...</p>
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
                {/* Title Row */}
                <tr className="bg-slate-900 text-white">
                  <th colSpan={12} className="p-3 pl-6 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase">
                    Municipal Cemetery — Deceased Registry
                    <span className="ml-4 font-semibold tracking-normal normal-case opacity-80">As of October 20, 2025</span>
                  </th>
                </tr>
                {/* Header Row 1: Grouped */}
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                  <th rowSpan={3} className="p-3 pl-6 align-middle">No.</th>
                  <th colSpan={2} className="p-3 align-middle text-center">Name of Deceased</th>
                  <th colSpan={3} className="p-3 align-middle text-center">Date</th>
                  <th rowSpan={3} className="p-3 align-middle">Loc.</th>
                  <th colSpan={2} className="p-3 align-middle text-center">Tomb/Lot No.</th>
                  <th rowSpan={3} className="p-3 align-middle">Tomb/Lot Size</th>
                  <th rowSpan={3} className="p-3 align-middle">Date Applied</th>
                  <th rowSpan={3} className="p-3 align-middle text-right pr-6">Actions</th>
                </tr>
                {/* Header Row 2 */}
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                  <th className="p-3 text-center">Old</th>
                  <th className="p-3 text-center">New</th>
                  <th rowSpan={2} className="p-3 align-middle text-center">Born</th>
                  <th colSpan={2} className="p-3 align-middle text-center">Died</th>
                  <th rowSpan={2} className="p-3 align-middle text-center">Code</th>
                  <th rowSpan={2} className="p-3 align-middle text-center">Letter</th>
                </tr>
                {/* Header Row 3 */}
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200 font-bold">
                  <th className="p-3" aria-hidden />
                  <th className="p-3" aria-hidden />
                  <th className="p-3 text-center">Old</th>
                  <th className="p-3 text-center">New</th>
                  <th className="p-3" aria-hidden />
                  <th className="p-3" aria-hidden />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-semibold">
                {paginated.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="p-3 pl-6 text-slate-400 font-mono whitespace-nowrap">{b.ledger_number || '—'}</td>
                    <td className="p-3 text-slate-800 whitespace-nowrap">{b.deceased_name || '—'}</td>
                    <td className="p-3 text-slate-400 whitespace-nowrap">{b.deceased_name_new || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{formatDate(b.date_of_birth)}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{formatDate(b.date_of_death)}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{formatDate(b.date_of_death_new)}</td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[10px] font-extrabold border border-emerald-100 whitespace-nowrap">
                        {getSectionLabel(b) || '—'}
                      </span>
                    </td>
                    <td className="p-3 text-emerald-700 font-bold whitespace-nowrap">{b.tomb_lot_no || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.tomb_lot_letter || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{b.tomb_size || '—'}</td>
                    <td className="p-3 text-slate-500 whitespace-nowrap">{formatDate(b.date_paid)}</td>
                    <td className="p-3 text-right pr-6 space-x-1.5 shrink-0 whitespace-nowrap">
                      <button
                        onClick={() => setSelectedBurial(b)}
                        className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                        title="View Record Details"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => handleOpenEdit(b)}
                        className="p-1.5 bg-slate-50 hover:bg-amber-50 text-slate-600 hover:text-amber-800 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                        title="Edit Record"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => setPrintingAfBurial(b)}
                        className="p-1.5 bg-slate-50 hover:bg-sky-50 text-slate-600 hover:text-sky-800 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                        title="Print AF Form"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => setDeletingBurialId(b.id)}
                        className="p-1.5 bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                        title="Delete Record"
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
                    <span className="text-[10px] text-slate-400 font-mono">{b.ledger_number || '—'}</span>
                    <span className="font-bold text-slate-900 block truncate">{b.deceased_name || '—'}</span>
                    {b.deceased_name_new && b.deceased_name_new !== b.deceased_name && (
                      <span className="text-[10px] text-slate-400 font-medium block truncate">New: {b.deceased_name_new}</span>
                    )}
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[10px] font-extrabold border border-emerald-100 shrink-0">
                    {getSectionLabel(b) || '—'}
                  </span>
                </div>

                <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium">
                  <span className="font-mono">Tomb/Lot {b.tomb_lot_no || '—'}{b.tomb_lot_letter ? `-${b.tomb_lot_letter}` : ''}</span>
                  {b.tomb_size && <span>• Size: {b.tomb_size}</span>}
                  <span>• Applied: {formatDate(b.date_paid)}</span>
                </div>

                <div className="grid grid-cols-3 gap-x-3 gap-y-1.5 text-[11px] text-slate-600">
                  <div className="space-y-0.5">
                    <span className="text-slate-400 uppercase tracking-wider text-[9px] font-bold block">Born</span>
                    <span className="block">{formatDate(b.date_of_birth)}</span>
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-slate-400 uppercase tracking-wider text-[9px] font-bold block">Died (Old)</span>
                    <span className="block">{formatDate(b.date_of_death)}</span>
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-slate-400 uppercase tracking-wider text-[9px] font-bold block">Died (New)</span>
                    <span className="block">{formatDate(b.date_of_death_new)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    onClick={() => setSelectedBurial(b)}
                    className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                    title="View Record Details"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleOpenEdit(b)}
                    className="p-1.5 bg-slate-50 hover:bg-amber-50 text-slate-600 hover:text-amber-800 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                    title="Edit Record"
                  >
                    <Edit className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setPrintingAfBurial(b)}
                    className="p-1.5 bg-slate-50 hover:bg-sky-50 text-slate-600 hover:text-sky-800 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                    title="Print AF Form"
                  >
                    <Printer className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setDeletingBurialId(b.id)}
                    className="p-1.5 bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-lg transition-colors cursor-pointer inline-flex border border-slate-150"
                    title="Delete Record"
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

      {/* --- MODAL 1: VIEW DETAILS --- */}
      {selectedBurial && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 space-y-4 text-slate-900 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-emerald-600" />
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Deceased Record Card</h3>
              <button onClick={() => setSelectedBurial(null)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="space-y-4 text-xs font-semibold">
              <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-150">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-800 font-extrabold text-sm uppercase">
                  {selectedBurial.deceased_name.substring(0, 2)}
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Deceased Full Name</div>
                  <div className="font-extrabold text-slate-900 text-sm mt-0.5">{selectedBurial.deceased_name}</div>
                </div>
              </div>

              {/* Ledger info */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block flex items-center gap-1"><Hash className="w-3 h-3" /> Ledger No.</span>
                  <span className="text-slate-800 block font-bold mt-1">{selectedBurial.ledger_number || 'N/A'}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block flex items-center gap-1"><MapPin className="w-3 h-3" /> Section</span>
                  <span className="text-slate-800 block font-bold mt-1">{getSectionLabel(selectedBurial) || 'N/A'}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block flex items-center gap-1"><ScrollText className="w-3 h-3" /> Tomb/Lot</span>
                  <span className="text-slate-800 block font-bold mt-1">{selectedBurial.tomb_lot_no || selectedBurial.plot?.plot_number || 'N/A'}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Date of Birth</span>
                  <span className="text-slate-800 block font-bold mt-1">{formatDate(selectedBurial.date_of_birth)}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Date of Death</span>
                  <span className="text-slate-800 block font-bold mt-1">{formatDate(selectedBurial.date_of_death)}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Death Cert. No.</span>
                  <span className="text-slate-800 block font-bold mt-1">{selectedBurial.death_certificate_number || 'N/A'}</span>
                </div>
                <div className="bg-sky-50/50 p-3 rounded-2xl border border-sky-100">
                  <span className="text-sky-500 text-[10px] uppercase tracking-wider block flex items-center gap-1"><FileText className="w-3 h-3" /> AF Form</span>
                  <span className="text-slate-800 block font-bold mt-1">
                    {selectedBurial.af_number || 'N/A'}
                    {selectedBurial.af_date ? ` · ${formatDate(selectedBurial.af_date)}` : ''}
                  </span>
                </div>
              </div>

              {/* Payment details */}
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-150 space-y-2">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Date Paid</span>
                    <span className="font-bold text-slate-800 block mt-0.5">{formatDate(selectedBurial.date_paid)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase tracking-wider block">OR / Receipt No.</span>
                    <span className="font-bold text-slate-800 block mt-0.5">{selectedBurial.receipt_number || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Amount Paid</span>
                    <span className="font-bold text-emerald-700 block mt-0.5">{formatAmount(selectedBurial.amount_paid)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Term</span>
                    <span className="font-bold text-slate-800 block mt-0.5 font-mono">
                      {selectedBurial.term_begin || '?'}{selectedBurial.term_begin && selectedBurial.term_end ? '–' : ''}{selectedBurial.term_end || ''}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block">Interment Ceremony</span>
                  <span className="text-slate-800 font-bold block mt-1">
                    {selectedBurial.burial_date
                      ? new Date(selectedBurial.burial_date).toLocaleString('en-US', {
                          weekday: 'long',
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        })
                      : 'N/A'}
                  </span>
                </div>
              </div>

              {/* Informant */}
              {(selectedBurial.informant_name ||
                selectedBurial.informant_address_no ||
                selectedBurial.informant_address_street ||
                selectedBurial.informant_address_brgy ||
                selectedBurial.informant_address_town) && (
                <div className="bg-sky-50/50 p-3 rounded-2xl border border-sky-100">
                  <span className="text-sky-700 text-[10px] uppercase tracking-wider block font-bold flex items-center gap-1"><User className="w-3 h-3" /> Informant</span>
                  <span className="text-slate-800 font-bold block mt-1">{selectedBurial.informant_name || 'N/A'}</span>
                  {(selectedBurial.informant_address_no ||
                    selectedBurial.informant_address_street ||
                    selectedBurial.informant_address_brgy ||
                    selectedBurial.informant_address_town) && (
                    <span className="text-slate-500 font-medium text-[11px] block mt-0.5">
                      {[
                        selectedBurial.informant_address_no,
                        selectedBurial.informant_address_street,
                        selectedBurial.informant_address_brgy,
                        selectedBurial.informant_address_town,
                      ].filter(Boolean).join(', ')}
                    </span>
                  )}
                </div>
              )}

              {selectedBurial.notes && (
                <div className="bg-amber-50/40 p-3 rounded-2xl border border-amber-100">
                  <span className="text-amber-700 text-[10px] uppercase tracking-wider block font-bold">Registry Notes & Instructions</span>
                  <p className="text-slate-600 font-medium italic mt-1 font-sans">
                    "{selectedBurial.notes}"
                  </p>
                </div>
              )}

              {selectedBurial.remarks && (
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
                  <span className="text-slate-400 text-[10px] uppercase tracking-wider block font-bold">Remarks</span>
                  <p className="text-slate-600 font-medium mt-1">{selectedBurial.remarks}</p>
                </div>
              )}
            </div>

            <button
              onClick={() => setSelectedBurial(null)}
              className="w-full bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
            >
              Close Record Detail
            </button>
          </div>
        </div>
      )}

      {/* --- MODAL 2: ADD RECORD --- */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-2xl w-full p-6 space-y-4 text-slate-900 shadow-2xl relative my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Add Deceased Record</h3>
              <button onClick={() => setShowAddModal(false)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <form onSubmit={handleAddBurial} className="space-y-4 text-xs font-semibold">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Deceased Name (Old) *</label>
                <div className="relative">
                  <input
                    type="text"
                    required
                    value={deceasedName}
                    onChange={(e) => setDeceasedName(e.target.value)}
                    placeholder="e.g. Cadiente, Catalina P."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Deceased Name (New)</label>
                <input
                  type="text"
                  value={deceasedNameNew}
                  onChange={(e) => setDeceasedNameNew(e.target.value)}
                  placeholder="Corrected / updated name, if any"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Ledger No.</label>
                  <input
                    type="text"
                    value={ledgerNumber}
                    onChange={(e) => setLedgerNumber(e.target.value)}
                    placeholder="e.g. 1112"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Section</label>
                  <select
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium cursor-pointer"
                  >
                    <option value="">Select section...</option>
                    {sections.map((s) => (
                      <option key={s.id} value={s.code}>{s.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Tomb/Lot No.</label>
                  <input
                    type="text"
                    value={tombLotNo}
                    onChange={(e) => setTombLotNo(e.target.value)}
                    placeholder="e.g. 1"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Letter</label>
                  <input
                    type="text"
                    value={tombLotLetter}
                    onChange={(e) => setTombLotLetter(e.target.value)}
                    placeholder="e.g. A"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Size</label>
                  <input
                    type="text"
                    value={tombSize}
                    onChange={(e) => setTombSize(e.target.value)}
                    placeholder="e.g. L2"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Burial Date</label>
                  <input
                    type="datetime-local"
                    value={burialDate}
                    onChange={(e) => setBurialDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Date of Birth</label>
                  <input
                    type="date"
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Date of Death (Old)</label>
                  <input
                    type="date"
                    value={dateOfDeath}
                    onChange={(e) => setDateOfDeath(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Date of Death (New)</label>
                  <input
                    type="date"
                    value={dateOfDeathNew}
                    onChange={(e) => setDateOfDeathNew(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Death Certificate No.</label>
                  <input
                    type="text"
                    value={deathCertificateNumber}
                    onChange={(e) => setDeathCertificateNumber(e.target.value)}
                    placeholder="e.g. 2026-01234"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">AF Form No.</label>
                  <input
                    type="text"
                    value={afNumber}
                    onChange={(e) => setAfNumber(e.target.value)}
                    placeholder="e.g. AF-2026-001"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">AF Date</label>
                  <input
                    type="date"
                    value={afDate}
                    onChange={(e) => setAfDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Date Paid</label>
                  <input
                    type="date"
                    value={datePaid}
                    onChange={(e) => setDatePaid(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">OR / Receipt No.</label>
                  <input
                    type="text"
                    value={receiptNumber}
                    onChange={(e) => setReceiptNumber(e.target.value)}
                    placeholder="e.g. 1598773"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Amount Paid</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={amountPaid}
                    onChange={(e) => setAmountPaid(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Term Begin</label>
                  <input
                    type="text"
                    value={termBegin}
                    onChange={(e) => setTermBegin(e.target.value)}
                    placeholder="e.g. 2021"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Term End</label>
                  <input
                    type="text"
                    value={termEnd}
                    onChange={(e) => setTermEnd(e.target.value)}
                    placeholder="e.g. 2031"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div className="col-span-4">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Target Plot (optional)</label>
                  {nextAvailablePlot && (
                    <div className="mb-2 flex items-center justify-between gap-2 bg-emerald-50/70 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-7 h-7 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0">
                          <Lightbulb className="w-3.5 h-3.5" />
                        </span>
                        <div className="min-w-0">
                          <span className="block text-[11px] font-bold text-emerald-800">
                            Suggested next lot: #{nextAvailablePlot.plot_number} (Section {nextAvailablePlot.section})
                          </span>
                          <span className="block text-[10px] text-emerald-600 font-medium truncate">
                            Next available lot in sequence — no need to walk the cemetery.
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={fetchNextAvailable}
                        disabled={nextAvailableLoading}
                        className="shrink-0 text-[11px] font-bold text-emerald-700 bg-emerald-100 hover:bg-emerald-200 rounded-lg px-3 py-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {nextAvailableLoading ? 'Loading...' : 'Refresh'}
                      </button>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <select
                      value={plotId}
                      onChange={(e) => setPlotId(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium cursor-pointer"
                    >
                      <option value="">No plot link (ledger-only entry)</option>
                      {plots.map((p) => (
                        <option key={p.id} value={p.id}>
                          Lot #{p.plot_number} (Section {p.section}) — {p.lot_type.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={fetchNextAvailable}
                      disabled={nextAvailableLoading}
                      className="shrink-0 border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold px-3.5 py-2.5 rounded-xl text-xs transition-colors cursor-pointer disabled:opacity-50"
                      title="Use next available lot"
                    >
                      {nextAvailableLoading ? '...' : 'Use next available'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Informant Name</label>
                  <input
                    type="text"
                    value={informantName}
                    onChange={(e) => setInformantName(e.target.value)}
                    placeholder="e.g. Elmer Z. Lingayu"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Informant Address — No.</label>
                  <input
                    type="text"
                    value={informantAddressNo}
                    onChange={(e) => setInformantAddressNo(e.target.value)}
                    placeholder="e.g. 7"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Street</label>
                  <input
                    type="text"
                    value={informantAddressStreet}
                    onChange={(e) => setInformantAddressStreet(e.target.value)}
                    placeholder="e.g. Espino St."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Brgy</label>
                  <input
                    type="text"
                    value={informantAddressBrgy}
                    onChange={(e) => setInformantAddressBrgy(e.target.value)}
                    placeholder="e.g. Pob. South"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Town</label>
                  <input
                    type="text"
                    value={informantAddressTown}
                    onChange={(e) => setInformantAddressTown(e.target.value)}
                    placeholder="e.g. Solano"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Operational & Chapel Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Chapel rites standard, priest contact, canopy setup..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Remarks</label>
                <textarea
                  rows={2}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Optional ledger remarks..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                />
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer text-center"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-emerald-700 hover:bg-emerald-600 text-white font-bold py-2.5 rounded-xl text-xs transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  Save Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 3: EDIT RECORD --- */}
      {editingBurial && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-2xl w-full p-6 space-y-4 text-slate-900 shadow-2xl relative my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Edit Deceased Record</h3>
              <button onClick={() => setEditingBurial(null)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <form onSubmit={handleEditBurialSubmit} className="space-y-4 text-xs font-semibold">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Deceased Name (Old) *</label>
                <div className="relative">
                  <input
                    type="text"
                    required
                    value={editDeceasedName}
                    onChange={(e) => setEditDeceasedName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Deceased Name (New)</label>
                <input
                  type="text"
                  value={editDeceasedNameNew}
                  onChange={(e) => setEditDeceasedNameNew(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Ledger No.</label>
                  <input
                    type="text"
                    value={editLedgerNumber}
                    onChange={(e) => setEditLedgerNumber(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Section</label>
                  <select
                    value={editSection}
                    onChange={(e) => setEditSection(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium cursor-pointer"
                  >
                    <option value="">Select section...</option>
                    {sections.map((s) => (
                      <option key={s.id} value={s.code}>{s.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Tomb/Lot No.</label>
                  <input
                    type="text"
                    value={editTombLotNo}
                    onChange={(e) => setEditTombLotNo(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Letter</label>
                  <input
                    type="text"
                    value={editTombLotLetter}
                    onChange={(e) => setEditTombLotLetter(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Size</label>
                  <input
                    type="text"
                    value={editTombSize}
                    onChange={(e) => setEditTombSize(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Burial Date</label>
                  <input
                    type="datetime-local"
                    value={editBurialDate}
                    onChange={(e) => setEditBurialDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Date of Birth</label>
                  <input
                    type="date"
                    value={editDateOfBirth}
                    onChange={(e) => setEditDateOfBirth(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Date of Death (Old)</label>
                  <input
                    type="date"
                    value={editDateOfDeath}
                    onChange={(e) => setEditDateOfDeath(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Date of Death (New)</label>
                  <input
                    type="date"
                    value={editDateOfDeathNew}
                    onChange={(e) => setEditDateOfDeathNew(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Death Certificate No.</label>
                  <input
                    type="text"
                    value={editDeathCertificateNumber}
                    onChange={(e) => setEditDeathCertificateNumber(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">AF Form No.</label>
                  <input
                    type="text"
                    value={editAfNumber}
                    onChange={(e) => setEditAfNumber(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">AF Date</label>
                  <input
                    type="date"
                    value={editAfDate}
                    onChange={(e) => setEditAfDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Date Paid</label>
                  <input
                    type="date"
                    value={editDatePaid}
                    onChange={(e) => setEditDatePaid(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">OR / Receipt No.</label>
                  <input
                    type="text"
                    value={editReceiptNumber}
                    onChange={(e) => setEditReceiptNumber(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Amount Paid</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editAmountPaid}
                    onChange={(e) => setEditAmountPaid(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Term Begin</label>
                  <input
                    type="text"
                    value={editTermBegin}
                    onChange={(e) => setEditTermBegin(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Term End</label>
                  <input
                    type="text"
                    value={editTermEnd}
                    onChange={(e) => setEditTermEnd(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Burial Status</label>
                  <select
                    value={editBurialStatus}
                    onChange={(e) => setEditBurialStatus(e.target.value as 'scheduled' | 'completed' | 'cancelled')}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium cursor-pointer"
                  >
                    <option value="scheduled">Scheduled</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Target Plot (optional)</label>
                  <select
                    value={editPlotId}
                    onChange={(e) => setEditPlotId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium cursor-pointer"
                  >
                    <option value="">No plot link (ledger-only entry)</option>
                    {plots.map((p) => (
                      <option key={p.id} value={p.id}>
                        Lot #{p.plot_number} (Section {p.section}) — {p.lot_type.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Informant Name</label>
                  <input
                    type="text"
                    value={editInformantName}
                    onChange={(e) => setEditInformantName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Informant Address — No.</label>
                  <input
                    type="text"
                    value={editInformantAddressNo}
                    onChange={(e) => setEditInformantAddressNo(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Street</label>
                  <input
                    type="text"
                    value={editInformantAddressStreet}
                    onChange={(e) => setEditInformantAddressStreet(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Brgy</label>
                  <input
                    type="text"
                    value={editInformantAddressBrgy}
                    onChange={(e) => setEditInformantAddressBrgy(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Town</label>
                  <input
                    type="text"
                    value={editInformantAddressTown}
                    onChange={(e) => setEditInformantAddressTown(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Operational & Chapel Notes</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Remarks</label>
                <textarea
                  rows={2}
                  value={editRemarks}
                  onChange={(e) => setEditRemarks(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all font-medium"
                />
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingBurial(null)}
                  className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer text-center"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-amber-600 hover:bg-amber-500 text-white font-bold py-2.5 rounded-xl text-xs transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 4: DELETE CONFIRM --- */}
      {deletingBurialId && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-sm w-full p-6 space-y-4 text-slate-900 shadow-2xl relative text-center">
            <div className="w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center mx-auto text-rose-600">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900">Are you absolutely sure?</h3>
              <p className="text-xs text-slate-500 font-medium">
                This will delete the deceased record. This action cannot be undone and will decrement plot occupancy.
              </p>
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                onClick={() => setDeletingBurialId(null)}
                className="w-1/2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2 rounded-xl text-xs transition-colors cursor-pointer"
              >
                No, Keep
              </button>
              <button
                onClick={() => deletingBurialId && handleDeleteBurial(deletingBurialId)}
                className="w-1/2 bg-rose-600 hover:bg-rose-500 text-white font-bold py-2 rounded-xl text-xs transition-all cursor-pointer active:scale-95"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL 5: IMPORT EXCEL / CSV --- */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 space-y-4 text-slate-900 shadow-2xl relative my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Import Deceased Records</h3>
              <button onClick={() => { setShowImportModal(false); setImportPreview([]); }} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <p className="text-xs text-slate-500 font-medium leading-relaxed">
              Upload a comma-separated values (.csv) spreadsheet file. Use the template columns for the full
              <span className="font-bold text-slate-800"> lot-rental ledger </span>
              (Ledger No., Section, Tomb/Lot No., Size, Born/Died, Date Paid, OR No., Amount, Term, Informant, Address, Remarks).
            </p>

            {/* Template download & Select */}
            <div className="flex justify-between items-center bg-slate-50 p-3 rounded-xl border border-slate-200">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Download Starter Template:</span>
              <button
                onClick={handleDownloadTemplate}
                className="bg-white hover:bg-slate-100 border border-slate-200 px-3 py-1 rounded-lg text-[10px] font-bold text-emerald-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Template</span>
              </button>
            </div>

            {/* File Dropzone Input */}
            <div className="border-2 border-dashed border-slate-200 hover:border-emerald-600 bg-slate-50 hover:bg-emerald-50/5 rounded-2xl p-6 text-center cursor-pointer relative transition-all group">
              <input
                type="file"
                accept=".csv"
                onChange={handleFileChange}
                className="absolute inset-0 opacity-0 cursor-pointer"
              />
              <FileSpreadsheet className="w-8 h-8 text-slate-300 group-hover:text-emerald-600 mx-auto mb-2 transition-colors" />
              <span className="text-xs font-bold text-slate-700 block">Click or Drag & Drop Excel CSV</span>
              <span className="text-[10px] text-slate-400 font-medium block mt-1">Accepts strictly formatted .csv file up to 5MB</span>
            </div>

            {/* Parsing error display */}
            {importError && (
              <div className="p-3.5 bg-rose-50 border border-rose-150 rounded-2xl text-[11px] text-rose-700 font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{importError}</span>
              </div>
            )}

            {/* Parsing success preview table */}
            {importPreview.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider bg-emerald-50 px-2 py-0.5 rounded-md">
                    Parsed {importPreview.length} records successfully
                  </span>
                </div>
                <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl bg-slate-50/50 p-1">
                  <table className="w-full text-left text-[10px] text-slate-500">
                    <thead className="bg-slate-100 text-slate-500 uppercase text-[8px] tracking-wider font-bold">
                      <tr>
                        <th className="p-2">Ledger</th>
                        <th className="p-2">Name</th>
                        <th className="p-2">Section</th>
                        <th className="p-2">Tomb</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-medium">
                      {importPreview.slice(0, 5).map((row, index) => (
                        <tr key={index}>
                          <td className="p-2 text-slate-400 font-mono">{row.ledger_number || '—'}</td>
                          <td className="p-2 text-slate-800 font-bold">{row.deceased_name}</td>
                          <td className="p-2 text-emerald-700 font-semibold">{row.section || '—'}</td>
                          <td className="p-2 text-slate-600">{row.tomb_lot_no || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {importPreview.length > 5 && (
                    <div className="text-center text-[9px] text-slate-400 font-bold py-1.5 border-t border-slate-200">
                      and {importPreview.length - 5} other rows...
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Footer triggers */}
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => { setShowImportModal(false); setImportPreview([]); }}
                className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer text-center"
              >
                Cancel
              </button>
              <button
                disabled={importPreview.length === 0 || importLoading}
                onClick={handleConfirmImport}
                className="flex-1 bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-100 text-white disabled:text-slate-400 font-bold py-2.5 rounded-xl text-xs transition-all cursor-pointer shadow-sm active:scale-95 text-center"
              >
                {importLoading ? 'Importing Dataset...' : 'Confirm & Save Records'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* --- MODAL 5: PRINT AF FORM --- */}
      {printingAfBurial && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-[480px] shadow-2xl relative my-8">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 sticky top-0 bg-white rounded-t-3xl z-10">
              <h3 className="text-base font-heading italic font-bold text-slate-900">AF Form No. 58 — Burial Permit &amp; Fee Receipt</h3>
              <button onClick={() => setPrintingAfBurial(null)} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="p-5 overflow-x-auto">
              <Af58BurialPermit burial={printingAfBurial} />
            </div>

            <div className="flex gap-2.5 px-5 py-3 border-t border-slate-100 sticky bottom-0 bg-white rounded-b-3xl">
              <button
                type="button"
                onClick={() => setPrintingAfBurial(null)}
                className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer text-center"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 bg-sky-600 hover:bg-sky-500 text-white font-bold py-2.5 rounded-xl text-xs transition-all cursor-pointer shadow-sm active:scale-95"
              >
                <Printer className="w-3.5 h-3.5 inline-block mr-1.5 -mt-0.5" />
                Print AF Form
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

DeceasedRecordsPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;
