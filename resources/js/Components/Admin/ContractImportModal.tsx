import React, { useState } from 'react';
import axios from 'axios';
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

interface MatchingPreviewRow {
  row: number;
  record_type: 'contract' | 'deceased_only';
  original_lot_reference: string | null;
  deceased_name: string | null;
  matched_plot_number: string | null;
  capacity: number | null;
  current_capacity_used: number | null;
  projected_capacity_used: number | null;
  result: 'MATCHED' | 'AMBIGUOUS' | 'UNMATCHED' | 'CAPACITY_EXCEEDED' | 'INVALID_REFERENCE';
  reason: string | null;
  lot_reference_warning: string | null;
}

interface MatchingPreviewSummary {
  total_rows: number;
  matched_contracts: number;
  matched_deceased: number;
  unmatched: number;
  ambiguous: number;
  capacity_conflicts: number;
  invalid_reference: number;
  rows_rejected: number;
}

const RESULT_BADGE_STYLE: Record<MatchingPreviewRow['result'], string> = {
  MATCHED: 'bg-success/15 text-primary border-primary/25',
  AMBIGUOUS: 'bg-amber-100 text-amber-800 border-amber-300',
  UNMATCHED: 'bg-muted text-muted-fg border-border',
  CAPACITY_EXCEEDED: 'bg-destructive/10 text-destructive border-destructive/25',
  INVALID_REFERENCE: 'bg-destructive/10 text-destructive border-destructive/25',
};

/**
 * Turn an axios failure into a message the RCC can act on.
 *
 * The old blanket "Failed to complete import process." hid every real cause —
 * a 422 validation failure, a feature-flag 404, a 413 payload rejection or a
 * PHP timeout all looked identical, which is why a 5000-row import gave no
 * clue that the server had died on memory/timeout.
 */
const describeImportFailure = (err: unknown): string => {
  if (!axios.isAxiosError(err)) {
    return 'Failed to complete import process.';
  }

  const { response, request } = err;

  if (!response) {
    // The request went out but nothing came back: PHP fatal, timeout, or the
    // connection dropped mid-request.
    return request
      ? 'The server stopped responding before finishing the import. Check the server log, then retry — rows already written are recorded in Import History.'
      : 'Could not reach the server. Check your connection and try again.';
  }

  const body = response.data as
    | { message?: string; errors?: Record<string, string[]> }
    | undefined;
  const detail =
    body?.message ??
    (body?.errors ? Object.values(body.errors).flat().join(' ') : null);

  if (response.status === 422) {
    return detail ? `Import rejected: ${detail}` : 'Import rejected by validation.';
  }

  if (response.status === 404) {
    return 'Import is disabled for your account. A super admin must enable Contracts for your role.';
  }

  if (response.status === 413) {
    return 'The file is too large to upload in one request. Split it into smaller batches.';
  }

  return detail
    ? `Import failed (HTTP ${response.status}): ${detail}`
    : `Import failed (HTTP ${response.status}).`;
};

export default function ContractImportModal({ open, onClose, onImported }: Props) {
  const [importPreview, setImportPreview] = useState<Record<string, unknown>[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  // Explicit, file-level opt-in only — never inferred from a blank client
  // name (see docs/automatic-plot-matching-implementation.md Task 4). The
  // existing column parser is tied to one legacy contract-ledger template
  // and already extracts deceased_name/date_of_birth/date_of_death/loc for
  // every row regardless of this flag, so flipping it on needs no change to
  // the parsing logic above — only to what gets sent in handleConfirmImport.
  const [standaloneDeceasedOnly, setStandaloneDeceasedOnly] = useState(false);
  // Independent of the toggle above: this is about EVIDENTIARY WEIGHT, not
  // row shape. An ordinary contract/rental ledger row's date of death is
  // never, by itself, treated as proof the person is buried in that plot —
  // only a file explicitly declared a verified historical occupancy
  // register gets that benefit (see
  // docs/automatic-plot-matching-implementation.md Task 1). This still
  // applies when standaloneDeceasedOnly is checked: an IMPORTED standalone
  // deceased row (this one) is not automatically trusted either — only a
  // manually created direct deceased record (no import_batch_id at all,
  // created straight through the Contracts UI, never through this modal)
  // counts unconditionally. Backend: ImportController::insertChunk() sets
  // deceased_records.historical_occupancy_confirmed from this same flag for
  // both row shapes (contract and deceased_only) — confirmed by reading the
  // controller, not assumed. The two checkboxes answer different questions
  // (row shape vs. evidentiary weight) and must both stay choosable at once.
  const [historicalOccupancyRegister, setHistoricalOccupancyRegister] = useState(false);
  const [importResult, setImportResult] = useState<{
    created: number;
    skipped: number;
    batch_id?: string;
    matched_contracts?: number;
    matched_deceased?: number;
    errors?: Array<{ row: number | null; error: string }>;
  } | null>(null);
  // Server-side matching preview (Task 3) — replaces the old client-side-only
  // guess with the actual PlotMatchingService batch dry-run, so "will this
  // row auto-link" is answered by the real matcher before anything is saved.
  const [matchingPreview, setMatchingPreview] = useState<{
    summary: MatchingPreviewSummary;
    rows: MatchingPreviewRow[];
  } | null>(null);
  const [matchingPreviewLoading, setMatchingPreviewLoading] = useState(false);
  const [matchingPreviewError, setMatchingPreviewError] = useState<string | null>(null);

  const reset = () => {
    setImportPreview([]);
    setImportError(null);
    setImportResult(null);
    setImportFileName('');
    setStandaloneDeceasedOnly(false);
    setHistoricalOccupancyRegister(false);
    setMatchingPreview(null);
    setMatchingPreviewError(null);
  };

  /** Mirrors handleConfirmImport's payload shape exactly, so the preview can never disagree with what confirm will actually send. */
  const buildImportRows = (parsedRows: Record<string, unknown>[], standaloneOnly: boolean) =>
    parsedRows.map(item =>
      standaloneOnly
        ? {
            record_type: 'deceased_only',
            deceased_name: item.deceased_name || null,
            date_of_birth: item.date_of_birth || null,
            date_of_death: item.date_of_death || null,
            loc: item.loc || null,
            tomb: item.tomb || null,
          }
        : {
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
          }
    );

  /** Dry-run server preview — never writes anything (ImportController::previewContracts). */
  const fetchMatchingPreview = async (parsedRows: Record<string, unknown>[], standaloneOnly: boolean) => {
    if (parsedRows.length === 0) {
      setMatchingPreview(null);
      return;
    }
    setMatchingPreviewLoading(true);
    setMatchingPreviewError(null);
    try {
      const res = await window.axios.post('/api/import/contracts/preview', {
        rows: buildImportRows(parsedRows, standaloneOnly),
      });
      setMatchingPreview({ summary: res.data.summary, rows: res.data.rows });
    } catch (err) {
      setMatchingPreview(null);
      setMatchingPreviewError(describeImportFailure(err));
    } finally {
      setMatchingPreviewLoading(false);
    }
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
        else if ((h.includes('tomb') || h.includes('lot')) && !h.includes('size')) colMap.tomb = idx;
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
          else if (h === 'beginning') colMap.term_begin = idx;
          else if (h === 'termination') colMap.term_end = idx;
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
          else if (h === 'bgy' || h.includes('barangay') || h.includes('brgy')) colMap.addr_brgy = idx;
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
        const amountPaid = parseFloat(get('amount_paid')) || 0;
        // Some ledgers carry a separate "Amount" (total due) column distinct
        // from "Amount Paid"; most legacy single-column ledgers do not, in
        // which case the paid amount is the total — not zero.
        const amount = colMap.amount !== undefined ? (parseFloat(get('amount')) || 0) : amountPaid;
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
          term_begin: getDate('term_begin') || columnJDate,
          term_end: getDate('term_end') || columnJDate,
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
      void fetchMatchingPreview(parsedRows, standaloneDeceasedOnly);
    } catch {
      setImportError('Failed to parse spreadsheet file. Ensure it is a valid .xls, .xlsx, or .csv file.');
    }
  };

  const handleToggleStandaloneDeceasedOnly = (checked: boolean) => {
    setStandaloneDeceasedOnly(checked);
    void fetchMatchingPreview(importPreview, checked);
  };

  const handleConfirmImport = async () => {
    setImportLoading(true);
    try {
      const res = await window.axios.post('/api/import/contracts', {
        rows: buildImportRows(importPreview, standaloneDeceasedOnly),
        source_file: importFileName || 'legacy-import.xlsx',
        historical_occupancy_register: historicalOccupancyRegister,
      });

      setImportResult({
        created: res.data?.created ?? 0,
        skipped: res.data?.skipped ?? 0,
        batch_id: res.data?.batch_id,
        matched_contracts: res.data?.matched_contracts ?? 0,
        matched_deceased: res.data?.matched_deceased ?? 0,
        errors: res.data?.errors ?? [],
      });
      setImportError(null);
      onImported();
    } catch (err) {
      setImportResult(null);
      setImportError(describeImportFailure(err));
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
      <div className={`bg-card border border-border rounded-md w-full p-6 space-y-4 text-foreground shadow-2xl relative ${matchingPreview ? 'max-w-3xl' : 'max-w-lg'}`}>
        <div className="flex items-center justify-between border-b border-border pb-2">
          <h3 className="text-lg font-display italic font-bold text-foreground">Import Deed Contracts</h3>
          <button onClick={handleClose} className="p-1 hover:bg-muted rounded-md">
            <X className="w-4 h-4 text-muted-fg" />
          </button>
        </div>

        <p className="text-xs text-muted-fg font-medium leading-relaxed">
          Upload an Excel spreadsheet (.xls, .xlsx) with legacy deed contract data.
          The system will auto-detect header columns.
        </p>

        <label className="flex items-start gap-2 text-[11px] font-medium text-muted-fg bg-muted p-3 rounded-md border border-border cursor-pointer">
          <input
            type="checkbox"
            checked={standaloneDeceasedOnly}
            onChange={(e) => handleToggleStandaloneDeceasedOnly(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            This file lists <strong className="text-foreground">historical deceased records only</strong> — no
            client or contract information (e.g. a burial register, not a deed ledger). Each row becomes a
            standalone record preserving its name and lot/location reference, matched to a plotted grave
            automatically when one exists.
          </span>
        </label>

        <label className="flex items-start gap-2 text-[11px] font-medium text-muted-fg bg-muted p-3 rounded-md border border-border cursor-pointer">
          <input
            type="checkbox"
            checked={historicalOccupancyRegister}
            onChange={(e) => setHistoricalOccupancyRegister(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            This file is a{' '}
            <strong className="text-foreground">verified historical grave-occupancy register</strong> — confirms
            actual physical interment, not just a name and a date on a ledger.{' '}
            {standaloneDeceasedOnly
              ? 'Leave unchecked if this burial register has not been verified against the actual grave: an unverified imported record never counts toward a plot\'s occupancy on its own.'
              : 'Leave unchecked for an ordinary deed/contract ledger: a date of death on its own is never treated as proof of burial in a specific plot unless this is checked.'}
          </span>
        </label>

        <div className="flex justify-between items-center bg-muted p-3 rounded-md border border-border">
          <span className="text-[10px] font-bold text-muted-fg uppercase tracking-wider">Starter Layout:</span>
          <button
            onClick={handleDownloadTemplate}
            className="bg-card hover:bg-muted border border-border px-3 py-1 rounded-md text-[10px] font-bold text-primary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Starter CSV</span>
          </button>
        </div>

        <div className="border-2 border-dashed border-border hover:border-primary bg-muted hover:bg-success/10/5 rounded-md p-6 text-center cursor-pointer relative group">
          <input
            type="file"
            accept=".xls,.xlsx,.csv"
            onChange={handleFileChange}
            className="absolute inset-0 opacity-0 cursor-pointer"
          />
          <FileSpreadsheet className="w-8 h-8 text-muted-fg group-hover:text-primary mx-auto mb-2 " />
          <span className="text-xs font-bold text-foreground block">Click or Drag & Drop Excel File</span>
          <span className="text-[10px] text-muted-fg font-medium block mt-1">Accepts .xls, .xlsx, or .csv files</span>
        </div>

        {importError && (
          <div className="p-3.5 bg-destructive/10 border border-destructive/25 rounded-md text-[11px] text-destructive font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{importError}</span>
          </div>
        )}

        {importResult && (
          <div className="p-3.5 bg-success/10 border border-primary/25 rounded-md text-[11px] text-primary font-bold space-y-1">
            <p className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" /> Import complete!</p>
            <p>{importResult.created} record(s) imported{importResult.skipped > 0 ? `, ${importResult.skipped} skipped` : ''}.</p>
            {((importResult.matched_contracts ?? 0) > 0 || (importResult.matched_deceased ?? 0) > 0) && (
              <p>
                Automatically linked to an existing plotted grave:{' '}
                {(importResult.matched_contracts ?? 0) > 0 && `${importResult.matched_contracts} contract(s)`}
                {(importResult.matched_contracts ?? 0) > 0 && (importResult.matched_deceased ?? 0) > 0 && ', '}
                {(importResult.matched_deceased ?? 0) > 0 && `${importResult.matched_deceased} deceased record(s)`}.
              </p>
            )}
            {importResult.batch_id && <p className="font-mono text-[10px] text-primary">Batch: {importResult.batch_id}</p>}
            {(importResult.errors?.length ?? 0) > 0 && (
              <div className="mt-2 pt-2 border-t border-primary/20 space-y-1">
                <p className="text-[10px] uppercase tracking-wider text-destructive font-bold">Skipped rows</p>
                <ul className="max-h-24 overflow-y-auto space-y-0.5 text-[10px] font-medium text-destructive/90">
                  {importResult.errors?.map((e, i) => (
                    <li key={i}>
                      {e.row === null ? '—' : `Row ${e.row + 1}`}: {e.error}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {importPreview.length > 0 && (
          <div className="space-y-2">
            <span className="text-[10px] font-bold text-primary uppercase tracking-wider bg-success/10 px-2 py-0.5 rounded-md">
              Parsed {importPreview.length} {standaloneDeceasedOnly ? 'historical deceased records' : 'deed contracts'} successfully
            </span>

            {matchingPreviewLoading && (
              <div className="flex items-center gap-2 text-[11px] text-muted-fg font-medium p-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Checking matches against plotted graves…</span>
              </div>
            )}

            {matchingPreviewError && (
              <div className="p-2.5 bg-destructive/10 border border-destructive/25 rounded-md text-[10px] text-destructive font-bold flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Could not reach the server to preview matches: {matchingPreviewError}</span>
              </div>
            )}

            {matchingPreview && (
              <>
                {/* Real PlotMatchingService batch-matcher counts (dry run) —
                    never a client-side guess at what will link. */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center">
                  {[
                    ['Total', matchingPreview.summary.total_rows, 'text-foreground'],
                    ['Matched', matchingPreview.summary.matched_contracts + matchingPreview.summary.matched_deceased, 'text-primary'],
                    ['Ambiguous', matchingPreview.summary.ambiguous, 'text-amber-700'],
                    ['Unmatched', matchingPreview.summary.unmatched, 'text-muted-fg'],
                    ['Capacity Conflicts', matchingPreview.summary.capacity_conflicts, 'text-destructive'],
                    ['Invalid Ref.', matchingPreview.summary.invalid_reference, 'text-destructive'],
                  ].map(([label, value, colorClass]) => (
                    <div key={label as string} className="bg-muted border border-border rounded-md p-1.5">
                      <p className={`text-sm font-bold ${colorClass}`}>{value}</p>
                      <p className="text-[8px] uppercase tracking-wider text-muted-fg font-bold">{label}</p>
                    </div>
                  ))}
                </div>

                <div className="max-h-48 overflow-y-auto border border-border rounded-md bg-muted/50">
                  <table className="w-full text-left text-[10px] text-muted-fg">
                    <thead className="bg-muted text-muted-fg uppercase text-[8px] tracking-wider font-bold sticky top-0">
                      <tr>
                        <th className="p-2">Row</th>
                        <th className="p-2">Tomb/Lot No.</th>
                        <th className="p-2">Deceased</th>
                        <th className="p-2">Contract</th>
                        <th className="p-2">Matched Plot</th>
                        <th className="p-2">Occupancy</th>
                        <th className="p-2">Result</th>
                        <th className="p-2">Warning</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border font-medium">
                      {matchingPreview.rows.map((row) => {
                        const sourceRow = importPreview[row.row];
                        return (
                          <tr key={row.row}>
                            <td className="p-2">{row.row + 1}</td>
                            <td className="p-2 font-mono">{row.original_lot_reference || '—'}</td>
                            <td className="p-2 text-foreground font-bold">{row.deceased_name || '—'}</td>
                            <td className="p-2">{row.record_type === 'deceased_only' ? '—' : String(sourceRow?.client_name || '—')}</td>
                            <td className="p-2 font-mono">{row.matched_plot_number || '—'}</td>
                            <td className="p-2">
                              {row.capacity != null
                                ? `${row.current_capacity_used ?? 0}/${row.capacity} → ${row.projected_capacity_used ?? row.current_capacity_used ?? 0}/${row.capacity}`
                                : '—'}
                            </td>
                            <td className="p-2">
                              <span className={`px-1.5 py-0.5 rounded border text-[8px] font-bold uppercase tracking-wide ${RESULT_BADGE_STYLE[row.result]}`}>
                                {row.result.replace('_', ' ')}
                              </span>
                            </td>
                            <td className="p-2 text-amber-700">{row.lot_reference_warning || '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={handleClose}
            className="w-1/3 bg-muted hover:bg-border text-foreground font-bold py-2.5 rounded-md text-center cursor-pointer"
          >
            Cancel
          </button>
          <button
            disabled={importPreview.length === 0 || importLoading}
            onClick={handleConfirmImport}
            className="flex-1 bg-primary hover:bg-primary disabled:bg-muted text-white disabled:text-muted-fg font-bold py-2.5 rounded-md text-xs text-center shadow-sm"
          >
            {importLoading ? (
              <span className="flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4" />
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
