import React, { useEffect, useState } from 'react';
import {
  History,
  FileText,
  Loader2,
  AlertTriangle,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Eye,
  ArrowLeft,
  User,
  Clock,
  CheckCircle2,
  XCircle,
  Pencil,
  RotateCcw,
  Upload,
  Download,
  FileSpreadsheet,
  X,
} from 'lucide-react';
import AdminLayout from '@/Layouts/AdminLayout';

interface ImportBatch {
  id: string;
  source_file: string;
  file_type: string;
  rows_total: number;
  rows_imported: number;
  rows_skipped: number;
  status: string;
  errors: { row: number; error: string }[] | null;
  created_at: string;
  user?: { id: number; name: string };
}

interface ImportBatchLog {
  id: string;
  import_batch_id: string;
  action: 'created' | 'updated' | 'deleted' | 'reimported';
  entity_type: string;
  entity_id: string | null;
  changes: Record<string, { old: unknown; new: unknown }> | null;
  summary: string | null;
  performed_at: string;
  user?: { id: number; name: string };
}

interface BatchDetail extends ImportBatch {
  logs: ImportBatchLog[];
  clients_count?: number;
  contracts_count?: number;
  deceased_records_count?: number;
}

const formatDate = (d?: string | null) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const statusBadge = (s: string) => {
  if (s === 'completed') return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"><CheckCircle2 className="w-3 h-3" /> Completed</span>;
  if (s === 'partial') return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200"><AlertTriangle className="w-3 h-3" /> Partial</span>;
  if (s === 'failed') return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200"><XCircle className="w-3 h-3" /> Failed</span>;
  return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-50 text-slate-600 border border-slate-200">{s}</span>;
};

const actionIcon = (action: string) => {
  if (action === 'created') return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />;
  if (action === 'deleted') return <Trash2 className="w-3.5 h-3.5 text-rose-600" />;
  if (action === 'updated') return <Pencil className="w-3.5 h-3.5 text-blue-600" />;
  if (action === 'reimported') return <RotateCcw className="w-3.5 h-3.5 text-amber-600" />;
  return <Clock className="w-3.5 h-3.5 text-slate-500" />;
};

const entityLabel = (type: string) => {
  if (type.includes('Client')) return 'Client';
  if (type.includes('Contract')) return 'Contract';
  if (type.includes('DeceasedRecord')) return 'Deceased Record';
  if (type.includes('Payment')) return 'Payment';
  if (type.includes('ImportBatch')) return 'Batch';
  return type.split('.').pop() || type;
};

export default function DocumentsPage() {
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 15;

  const [selectedBatch, setSelectedBatch] = useState<BatchDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Import modal state
  const [showImportModal, setShowImportModal] = useState(false);
  const [importPreview, setImportPreview] = useState<Record<string, unknown>[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importResult, setImportResult] = useState<{ created: number; skipped: number; batch_id?: string } | null>(null);

  const fetchBatches = async (p: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await window.axios.get('/api/import-batches', { params: { page: p, per_page: pageSize } });
      if (res.data?.success) {
        setBatches(res.data.data);
        setTotalPages(res.data.meta?.last_page ?? 1);
        setTotal(res.data.meta?.total ?? 0);
      }
    } catch {
      setError('Failed to load import batches.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBatches(page);
  }, [page]);

  const handleViewDetail = async (batch: ImportBatch) => {
    setSelectedBatch(null);
    setDetailLoading(true);
    try {
      const res = await window.axios.get(`/api/import-batches/${batch.id}`);
      if (res.data?.success) {
        setSelectedBatch(res.data.data);
      }
    } catch {
      setError('Failed to load batch details.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDeleteBatch = async (batchId: string) => {
    if (!window.confirm('Delete this entire import batch and all linked records? This cannot be undone.')) return;
    setDeleting(true);
    try {
      await window.axios.delete(`/api/import-batches/${batchId}`);
      setSelectedBatch(null);
      fetchBatches(page);
    } catch {
      setError('Failed to delete batch.');
    } finally {
      setDeleting(false);
    }
  };

  // ── Import Logic ────────────────────────────────────────────────────
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    setImportResult(null);

    try {
      const XLSX = await import('xlsx');
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: 'array', cellDates: true });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      const raw: string[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

      if (raw.length === 0) {
        setImportError('File is empty or has no data rows');
        return;
      }

      let headerRowIdx = -1;
      for (let r = 0; r < Math.min(raw.length, 6); r++) {
        const cells = raw[r].map(c => String(c).toLowerCase().trim());
        if (cells.some(c => c.includes('informant')) || cells.some(c => c.includes('name of deceased'))) {
          headerRowIdx = r;
          break;
        }
      }

      if (headerRowIdx === -1) {
        setImportError('Could not find header row (expected "Name of Deceased" or "INFORMANT")');
        return;
      }

      const colMap: Record<string, number> = {};
      const hdrs = raw[headerRowIdx].map(c => String(c).toLowerCase().trim());
      hdrs.forEach((h, idx) => {
        if (h.includes('name of deceased') || h === 'name of deceased') colMap.name = idx;
        else if (h.includes('official receipt') || h.includes('or no')) colMap.or_number = idx;
        else if (h.includes('amount paid') || h.includes('amount')) colMap.amount = idx;
        else if (h.includes('informant')) colMap.informant = idx;
        else if (h.includes('loc')) colMap.loc = idx;
        else if (h.includes('tomb') || h.includes('lot')) colMap.tomb = idx;
        else if (h.includes('payment') || h.includes('paid')) {
          if (colMap.date_contract === undefined) colMap.date_contract = idx;
        }
      });

      // Fallback: column J is always index 9 in the legacy spreadsheet.
      // sheet_to_json can trim trailing empty header cells, so don't
      // gate on hdrs.length — just use index 9 if detection failed.
      if (colMap.date_contract === undefined) {
        colMap.date_contract = 9;
      }

      // eslint-disable-next-line no-console
      console.log('[ImportDebug] hdrs:', hdrs, 'colMap:', JSON.stringify(colMap));

      if (headerRowIdx + 1 < raw.length) {
        const subHdrs = raw[headerRowIdx + 1].map(c => String(c).toLowerCase().trim());
        subHdrs.forEach((h, idx) => {
          if (h === 'old' && colMap.name === undefined) colMap.name = idx;
          else if (h === 'new' && colMap.name_new === undefined) colMap.name_new = idx;
          else if (h === 'born') colMap.born = idx;
          else if (h === 'died') {
            if (colMap.died === undefined) colMap.died = idx;
            else if (colMap.died2 === undefined) colMap.died2 = idx;
          }
          else if (h === 'name' && colMap.informant_name === undefined) colMap.informant_name = idx;
        });
      }

      if (headerRowIdx + 2 < raw.length) {
        const sub2 = raw[headerRowIdx + 2].map(c => String(c).toLowerCase().trim());
        sub2.forEach((h, idx) => {
          if (h === 'new' || h === 'old') {
            if (colMap.died === undefined) colMap.died = idx;
            // Skip entries at the same index as colMap.died — those are
            // sub-sub-headers labeling the same column, not a second one.
            else if (colMap.died2 === undefined && idx !== colMap.died) colMap.died2 = idx;
          }
          else if (h === 'no.' || h === 'no') colMap.addr_no = idx;
          else if (h === 'street') colMap.addr_street = idx;
          else if (h.includes('barangay') || h.includes('brgy')) colMap.addr_brgy = idx;
          else if (h === 'town') colMap.addr_town = idx;
        });
      }

      // Fallback: if "Died" is a merged cell spanning 2 columns, the second
      // column has an empty header.  Detect this by checking if the cell
      // right after colMap.died is empty or same text in the main header.
      if (colMap.died !== undefined && colMap.died2 === undefined) {
        const nextIdx = colMap.died + 1;
        const nextHdr = hdrs[nextIdx] ?? '';
        if (nextHdr === '' || nextHdr === hdrs[colMap.died]) {
          colMap.died2 = nextIdx;
        }
      }

      // eslint-disable-next-line no-console
      console.log('[ImportDebug] raw hdrs:', raw[headerRowIdx], 'colMap:', JSON.stringify(colMap));
      // eslint-disable-next-line no-console
      if (headerRowIdx + 1 < raw.length) console.log('[ImportDebug] sub-hdr row1:', raw[headerRowIdx + 1]);
      // eslint-disable-next-line no-console
      if (headerRowIdx + 2 < raw.length) console.log('[ImportDebug] sub-hdr row2:', raw[headerRowIdx + 2]);

      if (colMap.name === undefined && colMap.informant_name === undefined) {
        setImportError('Could not identify deceased name or informant columns');
        return;
      }

      const dataStart = headerRowIdx + 3;
      const parsedRows: Record<string, unknown>[] = [];

      const toYmd = (v: unknown): string => {
        if (v instanceof Date && !Number.isNaN(v.getTime())) {
          const y = v.getFullYear();
          const m = String(v.getMonth() + 1).padStart(2, '0');
          const day = String(v.getDate()).padStart(2, '0');
          return `${y}-${m}-${day}`;
        }
        if (typeof v === 'number' && v > 40000 && v < 300000) {
          const epoch = new Date(1899, 11, 30);
          const d = new Date(epoch.getTime() + v * 86400000);
          const y = d.getFullYear();
          const m = String(d.getMonth() + 1).padStart(2, '0');
          const day = String(d.getDate()).padStart(2, '0');
          return `${y}-${m}-${day}`;
        }
        const s = String(v ?? '').trim();
        if (!s) return '';
        const d = new Date(s);
        if (!Number.isNaN(d.getTime())) {
          const y = d.getFullYear();
          const m = String(d.getMonth() + 1).padStart(2, '0');
          const day = String(d.getDate()).padStart(2, '0');
          return `${y}-${m}-${day}`;
        }
        return s;
      };

      for (let r = dataStart; r < raw.length; r++) {
        const row = raw[r];
        if (!row || row.length === 0) continue;

        const get = (key: string) => {
          const idx = colMap[key];
          return idx !== undefined ? String(row[idx] ?? '').trim() : '';
        };

        const getDate = (key: string) => {
          const idx = colMap[key];
          return idx !== undefined ? toYmd(row[idx]) : '';
        };

        const deceasedName = get('name') || get('name_new');
        if (!deceasedName || deceasedName === '' || deceasedName.toLowerCase() === 'name of deceased') continue;

        const informantName = get('informant_name') || get('informant');
        const addrParts = [get('addr_no'), get('addr_street'), get('addr_brgy'), get('addr_town')].filter(Boolean);
        const amount = parseFloat(get('amount')) || 0;
        const columnJDate = getDate('date_contract');

        const dateOfBirth = getDate('born');
        const dateOfDeath = getDate('died') || getDate('died2');

        // eslint-disable-next-line no-console
        if (parsedRows.length < 5) {
          console.log(`[ImportDebug] row ${r}: died_idx=${colMap.died} died2_idx=${colMap.died2} raw_died=${String(row[colMap.died] ?? '')} raw_died2=${String(row[colMap.died2] ?? '')} parsed_dod=${dateOfDeath}`);
        }

        parsedRows.push({
          contract_number: '',
          client_name: informantName,
          client_phone: '',
          plot_number: '',
          contract_type: 'new',
          total_amount: amount,
          payment_type: 'cash',
          deceased_name: deceasedName,
          address: addrParts.join(', '),
          term_begin: columnJDate,
          term_end: columnJDate,
          or_number: get('or_number'),
          loc: get('loc'),
          tomb: get('tomb'),
          date_of_birth: dateOfBirth,
          date_of_death: dateOfDeath,
          date_paid: columnJDate,
        });
      }

      setImportPreview(parsedRows);
      setImportError(null);
    } catch {
      setImportError('Failed to parse spreadsheet file. Ensure it is a valid .xls, .xlsx, or .csv file.');
    }
  };

  const handleConfirmImport = async () => {
    setImportLoading(true);
    try {
      const rows = importPreview.map(item => ({
        client_name: item.client_name || null,
        client_phone: item.client_phone || null,
        address: item.address || null,
        deceased_name: item.deceased_name || null,
        contract_type: item.contract_type || 'new',
        total_amount: item.total_amount || 0,
        amount_paid: item.total_amount || 0,
        payment_type: item.payment_type || 'cash',
        or_number: item.or_number || null,
        date_paid: item.date_paid || null,
        location: item.loc || null,
        loc: item.loc || null,
        tomb: item.tomb || null,
        commencement_date: item.date_paid || null,
        date_of_birth: item.date_of_birth || null,
        date_of_death: item.date_of_death || null,
      }));

      const res = await window.axios.post('/api/import/contracts', { rows, source_file: importFileName || 'legacy-import.xlsx' });

      setImportResult({
        created: res.data?.created ?? 0,
        skipped: res.data?.skipped ?? 0,
        batch_id: res.data?.batch_id,
      });
      setImportError(null);
      fetchBatches(1);
      setPage(1);
    } catch {
      setImportError('Failed to complete import process.');
    } finally {
      setImportLoading(false);
    }
  };

  const handleDownloadTemplate = () => {
    const csvContent = "data:text/csv;charset=utf-8,Contract Number,Client Name,Contact Number,Plot Number,Contract Type,Total Amount,Payment Type\n"
      + "HMC-2026-9011,Cassandra Webb,0915-098-7654,A-04,new,15000,cash\n"
      + "HMC-2026-9012,Peter Parker,0917-234-5678,A-05,renewal,35000,installment";
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', 'Contracts_Import_Template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // ── Export Logic ─────────────────────────────────────────────────────
  const handleExportAll = async () => {
    try {
      const XLSX = await import('xlsx');
      const res = await window.axios.get('/api/contracts', { params: { per_page: 99999 } });
      const contracts = res.data?.data ?? [];

      const COLS = 20;
      const aoa: unknown[][] = [];
      const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

      // ── Row 0: title banner ──
      const titleRow: unknown[] = new Array(COLS).fill('');
      titleRow[0] = 'MUNICIPAL CEMETERY — DEED CONTRACTS';
      aoa.push(titleRow);
      merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 14 } });

      // ── Rows 1-4: grouped headers matching the imported Excel format ──
      // Row 1 (top-level groups)
      const h1: unknown[] = new Array(COLS).fill('');
      h1[0] = 'Name of Deceased';
      h1[2] = 'Date';
      h1[5] = 'Loc.';
      h1[6] = 'No. of Tomb/lot';
      h1[8] = 'Tomb/Lot Size';
      h1[9] = 'Date';
      h1[10] = 'Official Receipt No.';
      h1[11] = 'Amount Paid';
      h1[12] = 'Term of Contract';
      h1[14] = 'INFORMANT';
      h1[19] = 'Rem';
      aoa.push(h1);

      // Row 2
      const h2: unknown[] = new Array(COLS).fill('');
      h2[0] = 'Old';
      h2[1] = 'New';
      h2[2] = 'Born';
      h2[3] = 'Died';
      h2[12] = 'Beginning';
      h2[13] = 'Termination';
      h2[14] = 'Name';
      h2[15] = 'ADDRESS';
      aoa.push(h2);

      // Row 3
      const h3: unknown[] = new Array(COLS).fill('');
      h3[3] = 'Old';
      h3[4] = 'New';
      h3[15] = 'No.';
      h3[16] = 'Street';
      h3[17] = 'Barangay';
      h3[18] = 'Town';
      aoa.push(h3);

      // Row 4: empty separator
      aoa.push(new Array(COLS).fill(''));

      merges.push(
        // Name of Deceased: A2:B2
        { s: { r: 1, c: 0 }, e: { r: 1, c: 1 } },
        // Old/New sub-cols: A3:A4, B3:B4
        { s: { r: 2, c: 0 }, e: { r: 3, c: 0 } },
        { s: { r: 2, c: 1 }, e: { r: 3, c: 1 } },
        // Date: C2:E2
        { s: { r: 1, c: 2 }, e: { r: 1, c: 4 } },
        // Born/Died sub-cols
        { s: { r: 2, c: 2 }, e: { r: 3, c: 2 } },
        { s: { r: 2, c: 3 }, e: { r: 2, c: 4 } },
        { s: { r: 3, c: 3 }, e: { r: 3, c: 3 } },
        { s: { r: 3, c: 4 }, e: { r: 3, c: 4 } },
        // Loc.: F2:F4
        { s: { r: 1, c: 5 }, e: { r: 3, c: 5 } },
        // No. of Tomb/lot: G2:H4
        { s: { r: 1, c: 6 }, e: { r: 3, c: 7 } },
        // Tomb/Lot Size: I2:I4
        { s: { r: 1, c: 8 }, e: { r: 3, c: 8 } },
        // Date Paid: J2:J4
        { s: { r: 1, c: 9 }, e: { r: 3, c: 9 } },
        // Official Receipt No.: K2:K4
        { s: { r: 1, c: 10 }, e: { r: 3, c: 10 } },
        // Amount Paid: L2:L4
        { s: { r: 1, c: 11 }, e: { r: 3, c: 11 } },
        // Term of Contract: M2:N2
        { s: { r: 1, c: 12 }, e: { r: 1, c: 13 } },
        // Beginning/Termination
        { s: { r: 2, c: 12 }, e: { r: 3, c: 12 } },
        { s: { r: 2, c: 13 }, e: { r: 3, c: 13 } },
        // INFORMANT: O2:S2
        { s: { r: 1, c: 14 }, e: { r: 1, c: 18 } },
        // Name sub-col
        { s: { r: 2, c: 14 }, e: { r: 3, c: 14 } },
        // Address sub-cols
        { s: { r: 2, c: 15 }, e: { r: 2, c: 18 } },
        // Rem: T2:T4
        { s: { r: 1, c: 19 }, e: { r: 3, c: 19 } }
      );

      // ── Data rows ──
      const str = (v?: string | number | null) => (v === undefined || v === null ? '' : String(v));
      const toDateStr = (v?: string | null) => {
        if (!v) return '';
        const d = new Date(v);
        if (Number.isNaN(d.getTime())) return '';
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      };
      const toYear = (v?: string | null) => {
        if (!v) return '';
        const d = new Date(v);
        if (Number.isNaN(d.getTime())) return '';
        return String(d.getFullYear());
      };

      contracts.forEach((c: Record<string, unknown>) => {
        const plot = (c.plot ?? {}) as Record<string, unknown>;
        const client = (c.client ?? {}) as Record<string, unknown>;

        const addr = str(client.address as string);
        const addrParts = addr ? addr.split(',').map(s => s.trim()) : [];
        const addressNo = addrParts[0] || '';
        const addressStreet = addrParts[1] || '';
        const addressBrgy = addrParts[2] || '';
        const addressTown = addrParts[3] || '';

        aoa.push([
          str(c.deceased_name_old as string),
          str(c.deceased_name_new as string),
          toDateStr(c.born_on_new as string),
          toDateStr(c.died_on_old as string),
          toDateStr(c.died_on_new as string),
          str(plot.section as string),
          str(plot.plot_number as string),
          '',
          (plot.actual_width_m && plot.actual_length_m)
            ? `${plot.actual_width_m} × ${plot.actual_length_m}`
            : str(c.dimension as string) || str(c.lot_area as string),
          toDateStr(c.date_paid as string),
          str(c.or_number as string),
          Number(c.total_amount) || 0,
          toYear(c.commencement_date as string),
          toYear(c.expiration_date as string),
          str(client.full_name as string),
          addressNo,
          addressStreet,
          addressBrgy,
          addressTown,
          str(c.status as string),
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!merges'] = merges;

      // ── Column widths (matching imported Excel) ──
      ws['!cols'] = [
        { wch: 21 },  // A: Name Old
        { wch: 8 },   // B: Name New
        { wch: 7.3 }, // C: Born
        { wch: 15.6 },// D: Died Old
        { wch: 8 },   // E: Died New
        { wch: 7.1 }, // F: Loc.
        { wch: 5.7 }, // G: Tomb/lot Code
        { wch: 4.4 }, // H: Tomb/lot Letter
        { wch: 9.3 }, // I: Tomb/Lot Size
        { wch: 15.6 },// J: Date Paid
        { wch: 10.3 },// K: OR No.
        { wch: 8 },   // L: Amount Paid
        { wch: 6 },   // M: Term Beginning
        { wch: 8 },   // N: Term Termination
        { wch: 23.4 },// O: Informant Name
        { wch: 3.7 }, // P: Addr No.
        { wch: 14 },  // Q: Addr Street
        { wch: 8 },   // R: Addr Barangay
        { wch: 7.3 }, // S: Addr Town
        { wch: 5.6 }, // T: Remarks
      ];

      // ── Row heights ──
      ws['!rows'] = aoa.map(() => ({ hpt: 12.75 }));

      // ── Apply cell styles (fonts, alignment, borders) ──
      const thinBorder = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
      const centerAlign = { horizontal: 'center', vertical: 'center', wrapText: true };

      // Style title row (row 0)
      const titleCell = ws['A1'];
      if (titleCell) {
        titleCell.s = { font: { name: 'Arial', sz: 10, bold: true }, alignment: { horizontal: 'left', vertical: 'center' } };
      }

      // Style header rows (rows 1-3, Excel rows 2-4)
      for (let r = 1; r <= 3; r++) {
        for (let c = 0; c < COLS; c++) {
          const addr = XLSX.utils.encode_cell({ r, c });
          const cell = ws[addr];
          if (cell) {
            const isSmallFont = (r === 1 && (c === 6 || c === 8 || c === 10))  // No. of Tomb/lot, Tomb/Lot Size, OR No.
              || (r === 2 && (c === 12 || c === 13)); // Beginning, Termination
            const isBold = (r === 1 && (c === 14 || c === 19))  // INFORMANT, Rem
              || (r === 2 && c === 15); // ADDRESS
            cell.s = {
              font: { name: 'Arial', sz: isSmallFont ? 7 : 10, bold: isBold },
              alignment: centerAlign,
              border: thinBorder,
            };
          }
        }
      }

      // Style data rows (row 4+)
      for (let r = 4; r < aoa.length; r++) {
        for (let c = 0; c < COLS; c++) {
          const addr = XLSX.utils.encode_cell({ r, c });
          const cell = ws[addr];
          if (cell) {
            const cellStyle: Record<string, unknown> = {
              font: { name: 'Arial', sz: 8 },
              border: thinBorder,
            };
            // Date columns (D=3, J=9): use date format
            if ((c === 3 || c === 9) && cell.v) {
              cell.z = 'mmmm d", "yyyy';
            }
            // Amount column (L=11): use number format
            if (c === 11 && typeof cell.v === 'number') {
              cell.z = '#,##0';
            }
            cell.s = cellStyle;
          }
        }
      }

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Deed Contracts');

      const stamp = new Date();
      const yyyy = stamp.getFullYear();
      const mm = String(stamp.getMonth() + 1).padStart(2, '0');
      const dd = String(stamp.getDate()).padStart(2, '0');
      XLSX.writeFile(wb, `CEMETERY-DEED-CONTRACTS-${yyyy}-AS-OF-${mm}-${dd}.xlsx`);
    } catch {
      setError('Failed to export contracts.');
    }
  };

  // ── Detail View ──────────────────────────────────────────────────────
  if (selectedBatch) {
    return (
      <AdminLayout>
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSelectedBatch(null)}
              className="p-2 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-slate-600" />
            </button>
            <div className="flex-1">
              <h1 className="text-lg font-heading font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-5 h-5 text-emerald-700" />
                Batch Detail
              </h1>
              <p className="text-xs text-slate-500 mt-0.5 font-mono">{selectedBatch.id}</p>
            </div>
            <button
              onClick={() => handleDeleteBatch(selectedBatch.id)}
              disabled={deleting}
              className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Batch
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { label: 'Source File', value: selectedBatch.source_file },
              { label: 'Imported By', value: selectedBatch.user?.name || '—' },
              { label: 'Date', value: formatDate(selectedBatch.created_at) },
              { label: 'Total Rows', value: String(selectedBatch.rows_total) },
              { label: 'Status', value: statusBadge(selectedBatch.status) },
            ].map((card) => (
              <div key={card.label} className="bg-white border border-slate-200 rounded-xl px-3 py-2.5">
                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">{card.label}</p>
                <div className="mt-1 text-xs font-semibold text-slate-800 truncate">{card.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-3">
            {[
              { label: 'Clients Created', value: selectedBatch.rows_imported, color: 'emerald' },
              { label: 'Records Skipped', value: selectedBatch.rows_skipped, color: selectedBatch.rows_skipped > 0 ? 'rose' : 'slate' },
              { label: 'Audit Log Entries', value: selectedBatch.logs?.length ?? 0, color: 'blue' },
            ].map((stat) => (
              <div key={stat.label} className={`bg-${stat.color}-50 border border-${stat.color}-200 rounded-xl px-3 py-2.5`}>
                <p className={`text-[9px] font-bold text-${stat.color}-500 uppercase tracking-wider`}>{stat.label}</p>
                <p className={`text-lg font-bold text-${stat.color}-700 mt-0.5`}>{stat.value}</p>
              </div>
            ))}
          </div>

          {selectedBatch.errors && selectedBatch.errors.length > 0 && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">
              <p className="text-xs font-bold text-rose-700 mb-2">Import Errors</p>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {selectedBatch.errors.map((err, i) => (
                  <p key={i} className="text-[11px] text-rose-600 font-mono">Row {err.row}: {err.error}</p>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
              <h2 className="text-xs font-bold text-slate-700 flex items-center gap-2">
                <History className="w-4 h-4 text-emerald-700" />
                Audit Log ({selectedBatch.logs?.length ?? 0} entries)
              </h2>
            </div>
            {selectedBatch.logs && selectedBatch.logs.length > 0 ? (
              <div className="divide-y divide-slate-100">
                {selectedBatch.logs.map((log) => (
                  <div key={log.id} className="px-4 py-3 flex items-start gap-3">
                    <div className="mt-0.5">{actionIcon(log.action)}</div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-slate-800">
                        {log.summary || `${log.action} ${entityLabel(log.entity_type)}`}
                      </p>
                      <div className="flex items-center gap-3 mt-1">
                        <span className="text-[10px] text-slate-500 flex items-center gap-1">
                          <User className="w-3 h-3" />
                          {log.user?.name || 'System'}
                        </span>
                        <span className="text-[10px] text-slate-500 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDate(log.performed_at)}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {entityLabel(log.entity_type)}
                          {log.entity_id ? ` · ${log.entity_id}` : ''}
                        </span>
                      </div>
                      {log.changes && Object.keys(log.changes).length > 0 && (
                        <div className="mt-2 bg-slate-50 rounded-lg px-3 py-2">
                          {Object.entries(log.changes).map(([field, change]) => (
                            <p key={field} className="text-[10px] text-slate-600 font-mono">
                              <span className="font-bold">{field}:</span>{' '}
                              <span className="text-rose-500 line-through">{String(change.old)}</span>
                              {' → '}
                              <span className="text-emerald-600">{String(change.new)}</span>
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-10">
                <History className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-xs text-slate-500">No audit log entries yet.</p>
              </div>
            )}
          </div>
        </div>
      </AdminLayout>
    );
  }

  // ── List View ────────────────────────────────────────────────────────
  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-heading font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-5 h-5 text-emerald-700" />
              Documents
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Import legacy data, export records, and view batch import history.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => { setShowImportModal(true); setImportResult(null); setImportError(null); setImportPreview([]); }}
              className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
            >
              <Upload className="w-3.5 h-3.5 text-emerald-700" />
              <span>Import</span>
            </button>
            <button
              onClick={handleExportAll}
              className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-3.5 py-2 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" />
              <span>Export to Excel</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-4 py-3 rounded-xl flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {/* Batch History */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
            <h2 className="text-xs font-bold text-slate-700 flex items-center gap-2">
              <History className="w-4 h-4 text-emerald-700" />
              Batch Import History ({total} batch{total !== 1 ? 'es' : ''})
            </h2>
          </div>
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-6 h-6 text-emerald-700 animate-spin" />
            </div>
          ) : batches.length === 0 ? (
            <div className="text-center py-16">
              <History className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="text-sm font-bold text-slate-700">No import batches yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Click the Import button above to upload your first file.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Source File</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Imported By</th>
                    <th className="text-left px-4 py-3 font-bold text-slate-600">Date</th>
                    <th className="text-center px-4 py-3 font-bold text-slate-600">Rows</th>
                    <th className="text-center px-4 py-3 font-bold text-slate-600">Imported</th>
                    <th className="text-center px-4 py-3 font-bold text-slate-600">Skipped</th>
                    <th className="text-center px-4 py-3 font-bold text-slate-600">Status</th>
                    <th className="text-right px-4 py-3 font-bold text-slate-600">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.id} className="border-b border-slate-100 hover:bg-slate-50/50">
                      <td className="px-4 py-3 font-semibold text-slate-800 flex items-center gap-2">
                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                        {b.source_file}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{b.user?.name || '—'}</td>
                      <td className="px-4 py-3 text-slate-600">{formatDate(b.created_at)}</td>
                      <td className="px-4 py-3 text-center font-semibold text-slate-700">{b.rows_total}</td>
                      <td className="px-4 py-3 text-center font-semibold text-emerald-700">{b.rows_imported}</td>
                      <td className="px-4 py-3 text-center font-semibold text-slate-700">{b.rows_skipped}</td>
                      <td className="px-4 py-3 text-center">{statusBadge(b.status)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleViewDetail(b)}
                            className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-2.5 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" /> View
                          </button>
                          <button
                            onClick={() => handleDeleteBatch(b.id)}
                            disabled={deleting}
                            className="bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold px-2.5 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-slate-500">
              Page {page} of {totalPages}
            </p>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="bg-slate-100 hover:bg-slate-200 disabled:bg-slate-50 disabled:text-slate-300 text-slate-700 font-bold px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="bg-slate-100 hover:bg-slate-200 disabled:bg-slate-50 disabled:text-slate-300 text-slate-700 font-bold px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── IMPORT MODAL ─────────────────────────────────────────────── */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 space-y-4 text-slate-900 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-lg font-heading italic font-bold text-slate-900">Import Deed Contracts</h3>
              <button onClick={() => { setShowImportModal(false); setImportPreview([]); setImportResult(null); }} className="p-1 hover:bg-slate-100 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <p className="text-xs text-slate-500 font-medium leading-relaxed">
              Upload an Excel spreadsheet (.xls, .xlsx) with legacy deed contract data.
              The system will auto-detect header columns.
            </p>

            <div className="flex justify-between items-center bg-slate-50 p-3 rounded-xl border border-slate-200">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Starter Layout:</span>
              <button
                onClick={handleDownloadTemplate}
                className="bg-white hover:bg-slate-100 border border-slate-200 px-3 py-1 rounded-lg text-[10px] font-bold text-emerald-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Starter CSV</span>
              </button>
            </div>

            <div className="border-2 border-dashed border-slate-200 hover:border-emerald-600 bg-slate-50 hover:bg-emerald-50/5 rounded-2xl p-6 text-center cursor-pointer relative transition-all group">
              <input
                type="file"
                accept=".xls,.xlsx,.csv"
                onChange={handleFileChange}
                className="absolute inset-0 opacity-0 cursor-pointer"
              />
              <FileSpreadsheet className="w-8 h-8 text-slate-300 group-hover:text-emerald-600 mx-auto mb-2 transition-colors" />
              <span className="text-xs font-bold text-slate-700 block">Click or Drag & Drop Excel File</span>
              <span className="text-[10px] text-slate-400 font-medium block mt-1">Accepts .xls, .xlsx, or .csv files</span>
            </div>

            {importError && (
              <div className="p-3.5 bg-rose-50 border border-rose-150 rounded-2xl text-[11px] text-rose-700 font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{importError}</span>
              </div>
            )}

            {importResult && (
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-[11px] text-emerald-700 font-bold space-y-1">
                <p className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" /> Import complete!</p>
                <p>{importResult.created} record(s) imported{importResult.skipped > 0 ? `, ${importResult.skipped} skipped` : ''}.</p>
                {importResult.batch_id && <p className="font-mono text-[10px] text-emerald-600">Batch: {importResult.batch_id}</p>}
              </div>
            )}

            {importPreview.length > 0 && (
              <div className="space-y-2">
                <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider bg-emerald-50 px-2 py-0.5 rounded-md">
                  Parsed {importPreview.length} deed contracts successfully
                </span>
                <div className="max-h-32 overflow-y-auto border border-slate-200 rounded-xl bg-slate-50/50 p-1">
                  <table className="w-full text-left text-[10px] text-slate-500">
                    <thead className="bg-slate-100 text-slate-500 uppercase text-[8px] tracking-wider font-bold">
                      <tr>
                        <th className="p-2">Deceased</th>
                        <th className="p-2">Client Name</th>
                        <th className="p-2">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-medium">
                      {importPreview.slice(0, 4).map((row, index) => (
                        <tr key={index}>
                          <td className="p-2 text-slate-800 font-bold">{String(row.deceased_name || row.contract_number)}</td>
                          <td className="p-2">{String(row.client_name || '—')}</td>
                          <td className="p-2 text-emerald-700 font-bold">{row.total_amount ? `₱${Number(row.total_amount).toLocaleString()}` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => { setShowImportModal(false); setImportPreview([]); setImportResult(null); }}
                className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-center cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={importPreview.length === 0 || importLoading}
                onClick={handleConfirmImport}
                className="flex-1 bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-100 text-white disabled:text-slate-400 font-bold py-2.5 rounded-xl text-xs text-center shadow-sm"
              >
                {importLoading ? 'Importing Deeds...' : 'Confirm & Import Records'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
