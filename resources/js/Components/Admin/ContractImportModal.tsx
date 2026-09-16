import React, { useState } from 'react';
import {
  Upload,
  Download,
  FileSpreadsheet,
  X,
  CheckCircle2,
  AlertTriangle,
  Loader2,
} from 'lucide-react';

interface Props {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

export default function ContractImportModal({ open, onClose, onImported }: Props) {
  const [importPreview, setImportPreview] = useState<Record<string, unknown>[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importResult, setImportResult] = useState<{ created: number; skipped: number; batch_id?: string } | null>(null);

  const reset = () => {
    setImportPreview([]);
    setImportError(null);
    setImportResult(null);
    setImportFileName('');
  };

  const handleClose = () => {
    reset();
    onClose();
  };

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
        else if (h.includes('amount paid')) colMap.amount_paid = idx;
        else if (h.includes('amount')) colMap.amount = idx;
        else if (h.includes('informant')) colMap.informant = idx;
        else if (h.includes('loc')) colMap.loc = idx;
        else if (h.includes('tomb') || h.includes('lot')) colMap.tomb = idx;
        else if (h.includes('payment') || h.includes('paid')) {
          if (colMap.date_contract === undefined) colMap.date_contract = idx;
        }
      });

      if (colMap.date_contract === undefined) {
        colMap.date_contract = 9;
      }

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
            else if (colMap.died2 === undefined && idx !== colMap.died) colMap.died2 = idx;
          }
          else if (h === 'no.' || h === 'no') colMap.addr_no = idx;
          else if (h === 'street') colMap.addr_street = idx;
          else if (h.includes('barangay') || h.includes('brgy')) colMap.addr_brgy = idx;
          else if (h === 'town') colMap.addr_town = idx;
        });
      }

      if (colMap.died !== undefined && colMap.died2 === undefined) {
        const nextIdx = colMap.died + 1;
        const nextHdr = hdrs[nextIdx] ?? '';
        if (nextHdr === '' || nextHdr === hdrs[colMap.died]) {
          colMap.died2 = nextIdx;
        }
      }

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
        const amountPaid = parseFloat(get('amount_paid')) || 0;
        const columnJDate = getDate('date_contract');

        const dateOfBirth = getDate('born');
        const dateOfDeath = getDate('died') || getDate('died2');

        parsedRows.push({
          contract_number: '',
          client_name: informantName,
          client_phone: '',
          plot_number: '',
          contract_type: 'new',
          total_amount: amount,
          amount_paid: amountPaid,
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
        amount_paid: item.amount_paid || 0,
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
      onImported();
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

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 space-y-4 text-slate-900 shadow-2xl relative">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <h3 className="text-lg font-heading italic font-bold text-slate-900">Import Deed Contracts</h3>
          <button onClick={handleClose} className="p-1 hover:bg-slate-100 rounded-lg">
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
            onClick={handleClose}
            className="w-1/3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-center cursor-pointer"
          >
            Cancel
          </button>
          <button
            disabled={importPreview.length === 0 || importLoading}
            onClick={handleConfirmImport}
            className="flex-1 bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-100 text-white disabled:text-slate-400 font-bold py-2.5 rounded-xl text-xs text-center shadow-sm"
          >
            {importLoading ? (
              <span className="flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Importing Deeds...
              </span>
            ) : (
              'Confirm & Import Records'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
