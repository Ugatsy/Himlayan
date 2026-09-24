import React, { useState } from 'react';
import { X, CreditCard, CheckCircle2, AlertTriangle, DollarSign, Plus } from 'lucide-react';
import type { Contract } from '@/types';
import { formatClientName } from '@/lib/clientFormat';

interface RecordPaymentModalProps {
  contract: Contract;
  onClose: () => void;
  onRecorded: (updatedContract?: Contract) => void;
}

export default function RecordPaymentModal({ contract, onClose, onRecorded }: RecordPaymentModalProps) {
  const effectiveTotal = contract.total_amount || 0;
  const balance = Math.max(0, effectiveTotal + (contract.additional_fees_total || 0) - (contract.amount_paid || 0));
  const [amount, setAmount] = useState(balance > 0 ? String(balance) : '');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [receiptNumber, setReceiptNumber] = useState(contract.or_number ?? '');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const [showAddFee, setShowAddFee] = useState(false);
  const [feeType, setFeeType] = useState<string>('penalty');
  const [feeAmount, setFeeAmount] = useState('');
  const [feeDescription, setFeeDescription] = useState('');
  const [feeSubmitting, setFeeSubmitting] = useState(false);

  const handleAddFee = async () => {
    if (!feeAmount || parseFloat(feeAmount) <= 0) return;
    setFeeSubmitting(true);
    try {
      const res = await window.axios.post(`/api/contracts/${contract.id}/fees`, {
        fee_type: feeType, amount: parseFloat(feeAmount), description: feeDescription || null,
      });
      if (res.data?.success) {
        setShowAddFee(false); setFeeAmount(''); setFeeDescription('');
        const updatedContract = res.data.data?.contract as Contract | undefined;
        onRecorded(updatedContract);
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      setError(axiosErr.response?.data?.error || 'Failed to add fee.');
    } finally { setFeeSubmitting(false); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || parseFloat(amount) <= 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await window.axios.post('/api/payments', {
        contract_id: contract.id,
        amount: parseFloat(amount),
        payment_date: paymentDate,
        receipt_number: receiptNumber || null,
        payment_method: paymentMethod,
        notes: notes || null,
      });
      if (res.data?.success) {
        setSuccess(true);
        const updatedContract = res.data.data?.contract as Contract | undefined;
        setTimeout(() => {
          onRecorded(updatedContract);
          onClose();
        }, 1200);
      } else {
        setError(res.data?.error || 'Failed to record payment.');
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } } };
      setError(axiosErr.response?.data?.error || 'Failed to record payment.');
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return (
      <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-3xl max-w-sm w-full p-8 text-center shadow-2xl">
          <div className="w-14 h-14 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 className="w-7 h-7 text-emerald-600" />
          </div>
          <h3 className="text-lg font-heading font-bold text-slate-900">Payment Recorded</h3>
          <p className="text-xs text-slate-500 mt-2">The payment has been successfully recorded.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full shadow-2xl relative max-h-[90vh] overflow-y-auto">
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-emerald-600" />
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">Record Payment</span>
            <h3 className="text-base font-heading italic font-bold text-slate-900">
              Contract #{contract.contract_number || contract.id.slice(-8)}
            </h3>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-slate-100 rounded-lg">
            <X className="w-4 h-4 text-slate-400" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs font-semibold">
          {/* Contract info + Balance summary */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold block">Client</span>
                <span className="text-sm font-heading font-bold text-slate-900">
                  {formatClientName(contract.client) || '—'}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold block">Status</span>
                <span className="text-[10px] font-bold text-slate-700 uppercase">{contract.status?.replace(/_/g, ' ')}</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 pt-1 border-t border-slate-200">
              <div>
                <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold block">Plot Price</span>
                <span className="text-sm font-heading font-bold text-slate-900">₱{effectiveTotal.toLocaleString()}</span>
              </div>
              <div>
                <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold block">Fees</span>
                <span className="text-sm font-heading font-bold text-amber-700">₱{(contract.additional_fees_total || 0).toLocaleString()}</span>
              </div>
              <div>
                <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold block">Total Due</span>
                <span className="text-sm font-heading font-bold text-slate-900">₱{(effectiveTotal + (contract.additional_fees_total || 0)).toLocaleString()}</span>
              </div>
              <div>
                <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold block">Paid</span>
                <span className="text-sm font-heading font-bold text-emerald-700">₱{(contract.amount_paid || 0).toLocaleString()}</span>
              </div>
              <div className="col-span-2">
                <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold block">Balance</span>
                <span className="text-sm font-heading font-bold text-amber-700">₱{balance.toLocaleString()}</span>
              </div>
            </div>
          </div>

          {error && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-4 py-3 rounded-xl flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Amount (₱) *</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                max={balance}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                required
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
              />
              {amount && parseFloat(amount) > 0 && (
                <p className="text-[9px] text-slate-400 mt-1">
                  Remaining after: ₱{Math.max(0, balance - parseFloat(amount)).toLocaleString()}
                </p>
              )}
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Payment Date *</label>
              <input
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                required
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">OR Number</label>
              <input
                type="text"
                value={receiptNumber}
                onChange={(e) => setReceiptNumber(e.target.value)}
                placeholder="e.g. OR-2026-00001"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 font-mono text-xs focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
              >
                <option value="cash">Cash</option>
                <option value="check">Check</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="gcash">GCash</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-emerald-600"
            />
          </div>

          {/* Add Fee Section */}
          <div className="border border-amber-200 rounded-xl bg-amber-50/50">
            <button
              type="button"
              onClick={() => setShowAddFee(!showAddFee)}
              className="w-full flex items-center justify-between px-4 py-2.5 text-[11px] font-bold text-amber-700 hover:bg-amber-100/50 transition-colors rounded-xl"
            >
              <span className="inline-flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Add Fee
              </span>
              <span className="text-[9px] text-amber-500 font-medium">{showAddFee ? 'Collapse' : 'Expand'}</span>
            </button>
            {showAddFee && (
              <div className="px-4 pb-4 space-y-3 border-t border-amber-200 pt-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Fee Type</label>
                  <select value={feeType} onChange={(e) => setFeeType(e.target.value)}
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-amber-500">
                    <option value="penalty">Penalty</option><option value="surcharge">Surcharge</option><option value="adjustment">Adjustment</option><option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Amount (₱) *</label>
                  <input type="number" min="0.01" step="0.01" value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} placeholder="0.00" required
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-amber-500" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Description</label>
                  <input type="text" value={feeDescription} onChange={(e) => setFeeDescription(e.target.value)} placeholder="Optional reason for this fee"
                    className="w-full mt-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-amber-500" />
                </div>
                <button type="button" onClick={handleAddFee} disabled={feeSubmitting || !feeAmount || parseFloat(feeAmount) <= 0}
                  className="w-full bg-amber-600 hover:bg-amber-500 text-white font-bold py-2 rounded-lg text-[11px] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                  {feeSubmitting ? <div className="animate-spin w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full" /> : <DollarSign className="w-3.5 h-3.5" />}
                  {feeSubmitting ? 'Adding...' : 'Add Fee'}
                </button>
              </div>
            )}
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !amount || parseFloat(amount) <= 0}
              className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
              ) : (
                <CreditCard className="w-4 h-4" />
              )}
              {submitting ? 'Recording...' : 'Record Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
