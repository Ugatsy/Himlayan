import React, { useState } from 'react';
import { BadgeCheck, Check, CheckCircle2, Clock, AlertTriangle } from 'lucide-react';
import type { Contract } from '@/types';
import type { StageState } from '@/types/workspace-state';
import { getApiErrorMessage } from '@/lib/apiError';

interface ApprovalActionsProps {
  contract: Contract;
  approvalState?: StageState;
  importSource?: string | null;
  onApproved: (updated: Contract) => void;
}

export default function ApprovalActions({ contract, approvalState, importSource, onApproved }: ApprovalActionsProps) {
  const [loading, setLoading] = useState<'treasurer' | 'mayor' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleApproveTreasurer = async () => {
    setLoading('treasurer');
    setError(null);
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/approve-treasurer`);
      if (res.data?.success) {
        onApproved(res.data.data);
      } else {
        setError(res.data?.error || 'Failed to record treasurer verification.');
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to record treasurer verification.'));
    } finally {
      setLoading(null);
    }
  };

  const handleApproveMayor = async () => {
    setLoading('mayor');
    setError(null);
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/approve-mayor`);
      if (res.data?.success) {
        onApproved(res.data.data);
      } else {
        setError(res.data?.error || 'Failed to record mayor verification.');
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to record mayor verification.'));
    } finally {
      setLoading(null);
    }
  };

  const treasurerDone = !!contract.approved_by_treasurer_at;
  const mayorDone = !!contract.approved_by_mayor_at;
  const isPending = contract.status === 'pending_approval';

  // Historical approval display for imported contracts
  if (approvalState === 'historical') {
    return (
      <div className="bg-muted border border-border rounded-md p-4">
        <div className="flex items-center gap-2 mb-2">
          <BadgeCheck className="w-4 h-4 text-muted-fg" />
          <span className="text-xs font-bold text-foreground">Historical Approval</span>
        </div>
        <p className="text-[11px] text-muted-fg leading-relaxed">
          Approval was completed in the legacy record.
          {importSource && (
            <span className="block mt-1 text-[10px] text-muted-fg">
              Source: {importSource}
            </span>
          )}
          <span className="block mt-1 text-[10px] text-muted-fg">
            Treasurer/Mayor approval metadata is not available in the imported data.
          </span>
        </p>
      </div>
    );
  }

  // Complete approval display (both signed)
  if (approvalState === 'complete' && treasurerDone && mayorDone) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between bg-muted border border-border rounded-md px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full flex items-center justify-center bg-primary/10 text-primary">
              <BadgeCheck className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-bold text-foreground block">Treasurer</span>
              <span className="text-[10px] text-muted-fg font-medium">
                Approved {new Date(contract.approved_by_treasurer_at!).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
            </div>
          </div>
          <span className="flex items-center gap-1 text-primary text-[10px] font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" /> Signed
          </span>
        </div>
        <div className="flex items-center justify-between bg-muted border border-border rounded-md px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full flex items-center justify-center bg-primary/10 text-primary">
              <BadgeCheck className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-bold text-foreground block">Mayor</span>
              <span className="text-[10px] text-muted-fg font-medium">
                Approved {new Date(contract.approved_by_mayor_at!).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
            </div>
          </div>
          <span className="flex items-center gap-1 text-primary text-[10px] font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" /> Signed
          </span>
        </div>
      </div>
    );
  }

  // No approval state to display
  if (!isPending && !treasurerDone && !mayorDone) return null;

  return (
    <div className="space-y-3">
      {error && (
        <div className="bg-destructive/10 border border-destructive/25 text-destructive text-xs px-3 py-2 rounded-md flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          {error}
        </div>
      )}

      {/* Treasurer */}
      <div className="flex items-center justify-between bg-muted border border-border rounded-md px-4 py-3">
        <div className="flex items-center gap-3">
          <div className={`w-8 h-8 rounded-full flex items-center justify-center ${treasurerDone ? 'bg-primary/10 text-primary' : 'bg-border text-muted-fg'}`}>
            {treasurerDone ? <BadgeCheck className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
          </div>
          <div>
            <span className="text-xs font-bold text-foreground block">Treasurer</span>
            <span className="text-[10px] text-muted-fg font-medium">
              {treasurerDone
                ? `Approved ${new Date(contract.approved_by_treasurer_at!).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}`
                : 'Pending verification'}
            </span>
          </div>
        </div>
        {!treasurerDone && isPending && (
          <button
            onClick={handleApproveTreasurer}
            disabled={loading === 'treasurer'}
            className="bg-primary hover:bg-primary disabled:opacity-50 text-white font-bold px-3 py-1.5 rounded-md text-[11px] flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
          >
            {loading === 'treasurer' ? (
              <div className="w-3 h-3 rounded-sm bg-current opacity-60" />
            ) : (
              <Check className="w-3 h-3" />
            )}
            Verify
          </button>
        )}
        {treasurerDone && (
          <span className="flex items-center gap-1 text-primary text-[10px] font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" /> Signed
          </span>
        )}
      </div>

      {/* Mayor */}
      <div className="flex items-center justify-between bg-muted border border-border rounded-md px-4 py-3">
        <div className="flex items-center gap-3">
          <div className={`w-8 h-8 rounded-full flex items-center justify-center ${mayorDone ? 'bg-primary/10 text-primary' : treasurerDone ? 'bg-secondary/20 text-secondary-fg' : 'bg-border text-muted-fg'}`}>
            {mayorDone ? <BadgeCheck className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
          </div>
          <div>
            <span className="text-xs font-bold text-foreground block">Mayor</span>
            <span className="text-[10px] text-muted-fg font-medium">
              {mayorDone
                ? `Approved ${new Date(contract.approved_by_mayor_at!).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}`
                : treasurerDone
                  ? 'Ready for mayor verification'
                  : 'Requires treasurer approval first'}
            </span>
          </div>
        </div>
        {!mayorDone && treasurerDone && isPending && (
          <button
            onClick={handleApproveMayor}
            disabled={loading === 'mayor'}
            className="bg-primary hover:bg-primary-dark disabled:opacity-50 text-white font-bold px-3 py-1.5 rounded-md text-[11px] flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
          >
            {loading === 'mayor' ? (
              <div className="w-3 h-3 rounded-sm bg-current opacity-60" />
            ) : (
              <Check className="w-3 h-3" />
            )}
            Verify
          </button>
        )}
        {mayorDone && (
          <span className="flex items-center gap-1 text-primary text-[10px] font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" /> Signed
          </span>
        )}
      </div>
    </div>
  );
}
