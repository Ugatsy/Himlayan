import React, { useEffect, useState } from 'react';
import { Settings, Save, X, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import AdminLayout from '@/Layouts/AdminLayout';

interface OrdinanceRate {
  max_year: number | null;
  annual: number;
  decade?: number;
}

export default function OrdinancePage() {
  const [newLotFee, setNewLotFee] = useState('2000');
  const [individualRates, setIndividualRates] = useState<OrdinanceRate[]>([]);
  const [familyRates, setFamilyRates] = useState<OrdinanceRate[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const CONFIRM_KEYWORD = 'ORDINANCE';

  const PERIOD_LABELS: Record<string, string> = {
    '2001': 'Before 2002',
    '2013': '2002 – 2013',
    current: '2013 – Present',
  };

  const periodLabel = (rate: OrdinanceRate) =>
    PERIOD_LABELS[rate.max_year === null ? 'current' : String(rate.max_year)] ?? String(rate.max_year);

  useEffect(() => {
    let cancelled = false;
    const fetchFees = async () => {
      try {
        const res = await window.axios.get('/api/ordinance');
        if (res.data?.success) {
          const fees = res.data.data ?? {};
          setNewLotFee(fees.new_lot_fee !== undefined ? String(fees.new_lot_fee) : '2000');
          setIndividualRates(fees.individual_rates ?? []);
          setFamilyRates(fees.family_rates ?? []);
        }
      } catch (err) {
        console.error('Error fetching ordinance fees:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchFees();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleRateChange = (
    setter: React.Dispatch<React.SetStateAction<OrdinanceRate[]>>,
    index: number,
    field: 'annual' | 'decade',
    value: string
  ) => {
    setter((prev) =>
      prev.map((r, i) => (i === index ? { ...r, [field]: value === '' ? 0 : Number(value) } : r))
    );
  };

  const performSave = async () => {
    setSaving(true);
    setSaved(false);
    setErrorMsg(null);
    try {
      await window.axios.put('/api/ordinance', {
        fees: {
          new_lot_fee: newLotFee,
          individual_rates: individualRates,
          family_rates: familyRates,
        },
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err: any) {
      console.error('Error saving ordinance fees:', err);
      setErrorMsg(err.response?.data?.errors?.fees?.new_lot_fee?.[0] || err.response?.data?.message || 'Failed to save ordinance fees.');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setConfirmText('');
    setConfirmError(null);
    setShowConfirmModal(true);
  };

  const handleConfirmSave = () => {
    if (confirmText.trim().toUpperCase() !== CONFIRM_KEYWORD) {
      setConfirmError(`Please type "${CONFIRM_KEYWORD}" to confirm your changes.`);
      return;
    }
    setShowConfirmModal(false);
    performSave();
  };

  const rateInput = (rate: OrdinanceRate, i: number, key: 'annual' | 'decade', setter: React.Dispatch<React.SetStateAction<OrdinanceRate[]>>) => (
    <input
      type="number"
      min="0"
      step="0.01"
      value={rate[key] ?? 0}
      onChange={(e) => handleRateChange(setter, i, key, e.target.value)}
      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
    />
  );

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">Municipal Ordinance</span>
        <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Lot Rental Fees</h1>
        <p className="text-xs text-slate-500 mt-1 max-w-2xl">
          Update these when the municipal ordinance changes. New-lot fee applies to newly established lots; the
          per-period rates drive renewals and back-rent computation.
        </p>
      </div>

      <form onSubmit={handleSave} className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-xs space-y-6 text-xs text-slate-900">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading ordinance rates...</div>
        ) : (
          <>
            <div className="flex items-center gap-2 mb-1">
              <Settings className="w-4 h-4 text-emerald-700" />
              <label className="block text-slate-800 font-bold text-sm">Ordinance Rates</label>
            </div>

            <div className="max-w-xs mb-5">
              <label className="block text-slate-600 font-semibold mb-1">New Lot Fee (₱)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={newLotFee}
                onChange={(e) => setNewLotFee(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="border border-slate-200 rounded-xl p-4">
                <span className="block text-[11px] font-bold text-emerald-700 uppercase tracking-wider mb-3">
                  Individual Lots (per lot / year)
                </span>
                <div className="space-y-3">
                  {individualRates.map((rate, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <span className="w-32 text-[11px] text-slate-500 font-medium shrink-0">{periodLabel(rate)}</span>
                      {rateInput(rate, i, 'annual', setIndividualRates)}
                      {rateInput(rate, i, 'decade', setIndividualRates)}
                    </div>
                  ))}
                </div>
                <div className="flex justify-between mt-2 text-[9px] text-slate-400 font-bold uppercase tracking-wider">
                  <span>Annual</span>
                  <span>Decade</span>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl p-4">
                <span className="block text-[11px] font-bold text-emerald-700 uppercase tracking-wider mb-3">
                  Family Lots (per sqm / year)
                </span>
                <div className="space-y-3">
                  {familyRates.map((rate, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <span className="w-32 text-[11px] text-slate-500 font-medium shrink-0">{periodLabel(rate)}</span>
                      {rateInput(rate, i, 'annual', setFamilyRates)}
                      <div className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-400 text-center">
                        —
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between mt-2 text-[9px] text-slate-400 font-bold uppercase tracking-wider">
                  <span>Annual / sqm</span>
                  <span>—</span>
                </div>
              </div>
            </div>

            {errorMsg && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3.5 py-2.5 rounded-xl">
                <span className="font-bold">Error:</span> {errorMsg}
              </div>
            )}

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold px-6 py-3 rounded-xl flex items-center gap-2 cursor-pointer shadow-lg transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save Ordinance Rates'}</span>
              </button>
              {saved && (
                <span className="text-emerald-600 font-semibold text-xs">Ordinance rates saved successfully.</span>
              )}
            </div>
          </>
        )}
      </form>

      {showConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-2xl relative text-slate-900">
            <button
              onClick={() => setShowConfirmModal(false)}
              className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
              <div className="w-10 h-10 bg-rose-50 border border-rose-200 text-rose-600 rounded-xl flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-heading italic font-bold">Confirm Ordinance Change</h3>
            </div>

            <p className="text-xs text-slate-600 mt-4 leading-relaxed">
              You are about to update the municipal ordinance rental fees. This affects renewal and
              back-rent computations across all contracts. To prevent accidental changes, please type{' '}
              <span className="font-bold font-mono text-rose-600 select-none">"{CONFIRM_KEYWORD}"</span>{' '}
              to confirm.
            </p>

            <input
              type="text"
              autoFocus
              value={confirmText}
              onChange={(e) => {
                setConfirmText(e.target.value);
                setConfirmError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmSave();
                if (e.key === 'Escape') setShowConfirmModal(false);
              }}
              placeholder={`Type ${CONFIRM_KEYWORD}`}
              className="mt-4 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-mono uppercase tracking-widest text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20"
            />

            {confirmError && (
              <div className="mt-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3.5 py-2.5 rounded-xl">
                <span className="font-bold">Error:</span> {confirmError}
              </div>
            )}

            <div className="flex items-center gap-3 mt-5">
              <button
                onClick={() => setShowConfirmModal(false)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 px-4 rounded-xl transition-colors cursor-pointer text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmSave}
                disabled={saving}
                className="flex-1 bg-rose-600 hover:bg-rose-700 disabled:bg-rose-400 text-white font-bold py-2.5 px-4 rounded-xl shadow transition-colors cursor-pointer text-xs"
              >
                {saving ? 'Saving...' : 'Confirm & Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

OrdinancePage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;