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
        <h2 className="text-lg font-display italic font-bold text-foreground">Import Contracts</h2>
        <p className="text-xs text-muted-fg mt-0.5">
          Bulk-load legacy deed contracts (.xls, .xlsx, .csv). Parsing runs in the browser; the server creates
          clients, contracts, optional payments, and deceased records with batch audit logs.
        </p>
      </div>

      <div className="bg-card border border-dashed border-primary/30 rounded-md p-8 text-center shadow-sm">
        <Upload className="w-8 h-8 text-primary mx-auto mb-3" />
        <p className="text-sm font-bold text-foreground">Upload a contract spreadsheet</p>
        <p className="text-xs text-muted-fg mt-1 mb-4">
          Use the official template or an existing ledger export. Nothing is saved until you confirm.
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="bg-primary hover:bg-primary text-white font-bold px-5 py-2.5 rounded-md text-xs inline-flex items-center gap-2 cursor-pointer shadow-sm "
        >
          <Upload className="w-4 h-4" />
          Open import dialog
        </button>
      </div>

      <div className="bg-muted border border-border rounded-md p-4 flex items-start gap-3 text-xs text-muted-fg">
        <Info className="w-4 h-4 text-muted-fg shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-foreground">What happens on import</p>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
            <li>Client → Contract (for plot assignment) → optional Payment → optional Deceased record</li>
            <li>Each row is isolated; failures are skipped and reported in the batch</li>
            <li>Batch ID, created / skipped counts, and errors appear under Import History</li>
          </ul>
          <button
            type="button"
            onClick={onGoHistory}
            className="mt-1 font-bold text-primary hover:text-primary underline cursor-pointer inline-flex items-center gap-1"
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
