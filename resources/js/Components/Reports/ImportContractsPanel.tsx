import React, { useState } from 'react';
import { FileSpreadsheet, Info, Upload } from 'lucide-react';
import ContractImportModal from '@/Components/Admin/ContractImportModal';

interface ImportContractsPanelProps {
  onImported?: () => void;
  onGoHistory?: () => void;
}

/**
 * Import Contracts tab — reuses ContractImportModal + existing
 * POST /api/import/contracts flow (no second implementation).
 */
export default function ImportContractsPanel({ onImported, onGoHistory }: ImportContractsPanelProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-heading italic font-bold text-slate-900">Import Contracts</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Bulk-load legacy deed contracts (.xls, .xlsx, .csv). Parsing runs in the browser; the server creates
          clients, contracts, optional payments, and deceased records with batch audit logs.
        </p>
      </div>

      <div className="bg-white border border-dashed border-emerald-300 rounded-3xl p-8 text-center shadow-xs">
        <Upload className="w-8 h-8 text-emerald-600 mx-auto mb-3" />
        <p className="text-sm font-bold text-slate-800">Upload a contract spreadsheet</p>
        <p className="text-xs text-slate-500 mt-1 mb-4">
          Use the official template or an existing ledger export. Nothing is saved until you confirm.
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-5 py-2.5 rounded-xl text-xs inline-flex items-center gap-2 cursor-pointer shadow-sm active:scale-95"
        >
          <Upload className="w-4 h-4" />
          Open import dialog
        </button>
      </div>

      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-slate-600">
        <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-slate-700">What happens on import</p>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
            <li>Client → Contract (for plot assignment) → optional Payment → optional Deceased record</li>
            <li>Each row is isolated; failures are skipped and reported in the batch</li>
            <li>Batch ID, created / skipped counts, and errors appear under Import History</li>
          </ul>
          <button
            type="button"
            onClick={onGoHistory}
            className="mt-1 font-bold text-emerald-700 hover:text-emerald-800 underline cursor-pointer inline-flex items-center gap-1"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            View Import History
          </button>
        </div>
      </div>

      <ContractImportModal
        open={open}
        onClose={() => setOpen(false)}
        onImported={() => {
          setOpen(false);
          onImported?.();
        }}
      />
    </div>
  );
}
