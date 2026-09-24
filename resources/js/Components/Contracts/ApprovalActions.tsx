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
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
        <div className="flex items-center gap-2 mb-2">
          <BadgeCheck className="w-4 h-4 text-slate-400" />
          <span className="text-xs font-bold text-slate-700">Historical Approval</span>
        </div>
        <p className="text-[11px] text-slate-500 leading-relaxed">
          Approval was completed in the legacy record.
          {importSource && (
            <span className="block mt-1 text-[10px] text-slate-400">
              Source: {importSource}
            </span>
          )}
          <span className="block mt-1 text-[10px] text-slate-400">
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
        <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full flex items-center justify-center bg-emerald-100 text-emerald-700">
              <BadgeCheck className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-bold text-slate-900 block">Treasurer</span>
              <span className="text-[10px] text-slate-500 font-medium">
                Approved {new Date(contract.approved_by_treasurer_at!).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
            </div>
          </div>
          <span className="flex items-center gap-1 text-emerald-700 text-[10px] font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" /> Signed
          </span>
        </div>
        <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full flex items-center justify-center bg-emerald-100 text-emerald-700">
              <BadgeCheck className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-bold text-slate-900 block">Mayor</span>
              <span className="text-[10px] text-slate-500 font-medium">
                Approved {new Date(contract.approved_by_mayor_at!).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
            </div>
          </div>
          <span className="flex items-center gap-1 text-emerald-700 text-[10px] font-bold">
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
        <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3 py-2 rounded-xl flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          {error}
        </div>
      )}

      {/* Treasurer */}
      <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
        <div className="flex items-center gap-3">
          <div className={`w-8 h-8 rounded-full flex items-center justify-center ${treasurerDone ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'}`}>
            {treasurerDone ? <BadgeCheck className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
          </div>
          <div>
            <span className="text-xs font-bold text-slate-900 block">Treasurer</span>
            <span className="text-[10px] text-slate-500 font-medium">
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
            className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            {loading === 'treasurer' ? (
              <div className="animate-spin w-3 h-3 border-2 border-white border-t-transparent rounded-full" />
            ) : (
              <Check className="w-3 h-3" />
            )}
            Verify
          </button>
        )}
        {treasurerDone && (
          <span className="flex items-center gap-1 text-emerald-700 text-[10px] font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" /> Signed
          </span>
        )}
      </div>

      {/* Mayor */}
      <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
        <div className="flex items-center gap-3">
          <div className={`w-8 h-8 rounded-full flex items-center justify-center ${mayorDone ? 'bg-emerald-100 text-emerald-700' : treasurerDone ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-500'}`}>
            {mayorDone ? <BadgeCheck className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
          </div>
          <div>
            <span className="text-xs font-bold text-slate-900 block">Mayor</span>
            <span className="text-[10px] text-slate-500 font-medium">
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
            className="bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            {loading === 'mayor' ? (
              <div className="animate-spin w-3 h-3 border-2 border-white border-t-transparent rounded-full" />
            ) : (
              <Check className="w-3 h-3" />
            )}
            Verify
          </button>
        )}
        {mayorDone && (
          <span className="flex items-center gap-1 text-emerald-700 text-[10px] font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" /> Signed
          </span>
        )}
      </div>
    </div>
  );
}
