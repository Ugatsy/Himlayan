import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { AlertTriangle, CheckCircle2, Link2, Loader2, RefreshCw } from 'lucide-react';

interface ReconciliationRow {
  record_type: 'contract' | 'deceased_only';
  id: string;
  original_lot_reference: string | null;
  deceased_name: string | null;
  matched_plot_number: string | null;
  capacity: number | null;
  current_capacity_used: number | null;
  projected_capacity_used: number | null;
  result: 'MATCHED' | 'AMBIGUOUS' | 'UNMATCHED' | 'CAPACITY_EXCEEDED' | 'INVALID_REFERENCE';
  reason: string | null;
}

interface ReconciliationSummary {
  total_candidates: number;
  matched_contracts: number;
  matched_deceased: number;
  unmatched: number;
  ambiguous: number;
  capacity_conflicts: number;
  invalid_reference: number;
}

const RESULT_BADGE_STYLE: Record<ReconciliationRow['result'], string> = {
  MATCHED: 'bg-success/15 text-primary border-primary/25',
  AMBIGUOUS: 'bg-amber-100 text-amber-800 border-amber-300',
  UNMATCHED: 'bg-muted text-muted-fg border-border',
  CAPACITY_EXCEEDED: 'bg-destructive/10 text-destructive border-destructive/25',
  INVALID_REFERENCE: 'bg-destructive/10 text-destructive border-destructive/25',
};

const describeFailure = (err: unknown): string => {
  if (!axios.isAxiosError(err)) return 'Something went wrong.';
  const { response, request } = err;
  if (!response) {
    return request
      ? 'The server stopped responding. Check the server log and try again.'
      : 'Could not reach the server. Check your connection and try again.';
  }
  if (response.status === 404) {
    return 'Reconciliation is disabled for your account. A super admin must enable Contracts for your role.';
  }
  const body = response.data as { message?: string } | undefined;
  return body?.message
    ? `Request failed (HTTP ${response.status}): ${body.message}`
    : `Request failed (HTTP ${response.status}).`;
};

/**
 * Task 4 (docs/automatic-plot-matching-implementation.md, Phase 6): bulk
 * reconciliation of existing unassigned contracts/standalone deceased
 * records against plots drawn since their original import — reuses
 * ReconciliationController's preview/confirm pair exactly (same
 * PlotMatchingService batch matchers as the XLSX import preview), so this
 * is not a second matching engine. Nothing links until "Confirm & Link" is
 * pressed; preview is read-only and safe to re-run at any time.
 */
export default function ReconciliationPanel() {
  const [preview, setPreview] = useState<{ summary: ReconciliationSummary; rows: ReconciliationRow[] } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [confirmResult, setConfirmResult] = useState<ReconciliationSummary | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const runPreview = useCallback(async () => {
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const res = await window.axios.post('/api/reconciliation/preview', {});
      setPreview({ summary: res.data.summary, rows: res.data.rows });
    } catch (err) {
      setPreview(null);
      setPreviewError(describeFailure(err));
    } finally {
      setPreviewLoading(false);
    }
  }, []);

  useEffect(() => {
    void runPreview();
  }, [runPreview]);

  const matchedCount = (preview?.summary.matched_contracts ?? 0) + (preview?.summary.matched_deceased ?? 0);

  const handleConfirm = async () => {
    if (matchedCount === 0) return;
    setConfirmLoading(true);
    setConfirmError(null);
    setConfirmResult(null);
    try {
      const res = await window.axios.post('/api/reconciliation/confirm', {});
      setConfirmResult(res.data.summary);
      // Re-run so the table reflects reality — a record stops being
      // "pending" once matched, so the rows just linked fall out of the
      // next preview on their own (no local bookkeeping needed here).
      await runPreview();
    } catch (err) {
      setConfirmError(describeFailure(err));
    } finally {
      setConfirmLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-lg font-display italic font-bold text-foreground">Reconciliation</h2>
          <p className="text-xs text-muted-fg mt-0.5 max-w-xl">
            Re-check every unassigned imported contract and standalone historical deceased record against plots
            drawn since they were originally imported — without re-uploading a spreadsheet. Nothing is linked
            until you confirm.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void runPreview()}
            disabled={previewLoading}
            className="bg-muted hover:bg-border disabled:opacity-60 text-foreground font-bold px-4 py-2 rounded-md text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${previewLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={previewLoading || confirmLoading || matchedCount === 0}
            className="bg-primary hover:bg-primary disabled:bg-muted disabled:text-muted-fg text-white font-bold px-4 py-2 rounded-md text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            {confirmLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
            {confirmLoading ? 'Linking…' : `Confirm & Link ${matchedCount} Record${matchedCount === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>

      {previewError && (
        <div className="p-3.5 bg-destructive/10 border border-destructive/25 rounded-md text-[11px] text-destructive font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{previewError}</span>
        </div>
      )}

      {confirmError && (
        <div className="p-3.5 bg-destructive/10 border border-destructive/25 rounded-md text-[11px] text-destructive font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{confirmError}</span>
        </div>
      )}

      {confirmResult && (
        <div className="p-3.5 bg-success/10 border border-primary/25 rounded-md text-[11px] text-primary font-bold space-y-1">
          <p className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" /> Reconciliation complete!</p>
          <p>
            {confirmResult.matched_contracts} contract(s) and {confirmResult.matched_deceased} deceased record(s)
            linked to existing plots.
          </p>
        </div>
      )}

      {previewLoading && !preview && (
        <div className="flex items-center gap-2 text-xs text-muted-fg font-medium p-4">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Checking pending records against plotted graves…</span>
        </div>
      )}

      {preview && (
        <>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center">
            {([
              ['Total Pending', preview.summary.total_candidates, 'text-foreground'],
              ['Matched', matchedCount, 'text-primary'],
              ['Ambiguous', preview.summary.ambiguous, 'text-amber-700'],
              ['Unmatched', preview.summary.unmatched, 'text-muted-fg'],
              ['Capacity Conflicts', preview.summary.capacity_conflicts, 'text-destructive'],
              ['Invalid Ref.', preview.summary.invalid_reference, 'text-destructive'],
            ] as const).map(([label, value, colorClass]) => (
              <div key={label} className="bg-card border border-border rounded-md p-2 shadow-sm">
                <p className={`text-base font-bold ${colorClass}`}>{value}</p>
                <p className="text-[8px] uppercase tracking-wider text-muted-fg font-bold">{label}</p>
              </div>
            ))}
          </div>

          {preview.rows.length === 0 ? (
            <div className="bg-muted border border-dashed border-border rounded-md p-8 text-center text-xs text-muted-fg font-medium">
              No unassigned contracts or standalone deceased records are waiting on a plot right now.
            </div>
          ) : (
            <div className="max-h-96 overflow-y-auto border border-border rounded-md bg-muted/50">
              <table className="w-full text-left text-[10px] text-muted-fg">
                <thead className="bg-muted text-muted-fg uppercase text-[8px] tracking-wider font-bold sticky top-0">
                  <tr>
                    <th className="p-2">Type</th>
                    <th className="p-2">Tomb/Lot Ref.</th>
                    <th className="p-2">Deceased</th>
                    <th className="p-2">Matched Plot</th>
                    <th className="p-2">Occupancy</th>
                    <th className="p-2">Result</th>
                    <th className="p-2">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-medium">
                  {preview.rows.map((row) => (
                    <tr key={`${row.record_type}-${row.id}`}>
                      <td className="p-2 capitalize">{row.record_type === 'deceased_only' ? 'Deceased' : 'Contract'}</td>
                      <td className="p-2 font-mono">{row.original_lot_reference || '—'}</td>
                      <td className="p-2 text-foreground font-bold">{row.deceased_name || '—'}</td>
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
                      <td className="p-2 text-amber-700">{row.reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
