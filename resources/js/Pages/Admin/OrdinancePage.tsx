import React, { useEffect, useState } from 'react';
import { Settings, Save, X, ShieldCheck, Plus, Trash2, BadgeCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import AdminLayout from '@/Layouts/AdminLayout';

/** One ordinance period row in the editable schedule (§8.2.2). */
interface PeriodRow {
  start_year: number | null;
  max_year: number | null;
  label: string;
  indAnnual: number;
  indDecade: number;
  famAnnual: number;
}

export default function OrdinancePage() {
  const [periods, setPeriods] = useState<PeriodRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const CONFIRM_KEYWORD = 'ORDINANCE';

  useEffect(() => {
    let cancelled = false;
    const fetchFees = async () => {
      try {
        const res = await window.axios.get('/api/ordinance');
        if (res.data?.success) {
          const fees = res.data.data ?? {};

          // Zip the two rate tables into one aligned period list.
          const ind: Array<{ max_year: number | null; start_year?: number | null; label?: string; annual: number; decade?: number | null }> = fees.individual_rates ?? [];
          const fam: Array<{ annual: number }> = fees.family_rates ?? [];
          const rows: PeriodRow[] = ind.map((r, i) => ({
            start_year: r.start_year ?? null,
            max_year: r.max_year ?? null,
            label: r.label && r.label !== '' ? r.label : '',
            indAnnual: Number(r.annual ?? 0),
            indDecade: Number(r.decade ?? 0),
            famAnnual: Number(fam[i]?.annual ?? 0),
          }));
          setPeriods(sortPeriods(rows));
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

  /** The row with an open-ended "Year To" is the ordinance in force. */
  const activePeriod = periods.find((p) => p.max_year === null) ?? null;

  const CURRENT_YEAR = new Date().getFullYear();

  /**
   * When a freshly added Present row gets its "Year From" typed in, every
   * OTHER still-open row is automatically closed at that year minus one —
   * the new ordinance takes over as the one in force.
   */
  useEffect(() => {
    setPeriods((prev) => {
      const open = prev
        .map((p, i) => ({ p, i }))
        .filter((x) => x.p.max_year === null);
      if (open.length <= 1) return prev;

      // The newest-starting open row keeps Present; it must have a Year From.
      const sorted = [...open].sort(
        (a, b) => (b.p.start_year ?? -Infinity) - (a.p.start_year ?? -Infinity)
      );
      const keeper = sorted[0];
      if (keeper.p.start_year === null) return prev; // wait until the user types it

      let changed = false;
      const next = prev.map((r) => ({ ...r }));
      sorted.slice(1).forEach(({ i }) => {
        const row = next[i];
        const target = Math.max(keeper.p.start_year! - 1, row.start_year ?? keeper.p.start_year! - 1);
        if (row.max_year !== target) {
          row.max_year = target;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [periods]);

  /** Latest ordinance first (by "Year From", newest at the top). */
  const sortPeriods = (rows: PeriodRow[]): PeriodRow[] =>
    [...rows].sort((a, b) => (b.start_year ?? b.max_year ?? 0) - (a.start_year ?? a.max_year ?? 0));

  /**
   * Year options for a row's "Year To" dropdown: 1980 → next year, plus any
   * stored years outside that range. Years already taken by ANOTHER row are
   * excluded — two periods may never share the same end year.
   */
  const yearToOptions = (index: number): number[] => {
    const takenByOthers = new Set(
      periods.filter((p, i) => i !== index && p.max_year !== null).map((p) => p.max_year as number)
    );
    const extra = [...takenByOthers].filter((y) => y < 1980 || y > CURRENT_YEAR + 1);
    const range: number[] = [];
    for (let y = CURRENT_YEAR + 1; y >= 1980; y--) {
      if (!takenByOthers.has(y)) range.push(y);
    }
    return [...range, ...extra.sort((a, b) => b - a)];
  };

  /** Selecting "Present" displaces it from any other row (only one in force). */
  const setYearTo = (index: number, value: number | null) => {
    setPeriods((prev) => {
      // Reject an end year another row already holds.
      if (value !== null && prev.some((p, i) => i !== index && p.max_year === value)) {
        return prev;
      }

      const next = prev.map((p) => ({ ...p }));
      if (value === null) {
        // This row becomes Present; close whichever row held it before.
        const startYear = next[index].start_year ?? CURRENT_YEAR;
        next.forEach((row, i) => {
          if (i !== index && row.max_year === null) {
            row.max_year = Math.max(startYear - 1, row.start_year ?? startYear - 1);
          }
        });
      }
      next[index].max_year = value;
      return next;
    });
  };

  const updatePeriod = (index: number, patch: Partial<PeriodRow>) => {
    setPeriods((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const addPeriod = () => {
    setPeriods((prev) => sortPeriods([
      ...prev,
      { start_year: null, max_year: null, label: '', indAnnual: 0, indDecade: 0, famAnnual: 0 },
    ]));
  };

  const removePeriod = (index: number) => {
    setPeriods((prev) => prev.filter((_, i) => i !== index));
  };

  const performSave = async () => {
    setSaving(true);
    setSaved(false);
    setErrorMsg(null);
    try {
      await window.axios.put('/api/ordinance', {
        fees: {
          individual_rates: periods.map((p) => ({
            max_year: p.max_year,
            start_year: p.start_year,
            label: p.label,
            annual: p.indAnnual,
            decade: p.indDecade || undefined,
          })),
          family_rates: periods.map((p) => ({
            max_year: p.max_year,
            start_year: p.start_year,
            label: p.label,
            annual: p.famAnnual,
          })),
        },
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err: any) {
      console.error('Error saving ordinance fees:', err);
      setErrorMsg(err.response?.data?.message || 'Failed to save ordinance fees.');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    // A new Present row must have its Year From so the previous ordinance
    // can be closed automatically before anything is saved.
    if (periods.filter((p) => p.max_year === null).length > 1) {
      setErrorMsg('Type the new ordinance\'s "Year From" first — the previous Present period will then be closed automatically.');
      return;
    }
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

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">Municipal Ordinance</span>
        <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-0.5">Cemetery Lot Rental Schedule</h1>
        <p className="text-xs text-slate-500 mt-1">
          §8.2.2 — The open-ended period ("Year To" empty) is the ordinance in force.
        </p>
      </div>

      {/* Active ordinance fee summary */}
      {activePeriod && (
        <div className="bg-emerald-600 rounded-2xl p-5 text-white shadow-lg flex flex-wrap items-center gap-x-8 gap-y-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BadgeCheck className="w-6 h-6 shrink-0" />
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-widest text-emerald-100 font-bold">Active Ordinance</p>
              <p className="font-heading font-bold italic text-base truncate">
                {activePeriod.label.trim() ||
                  `${activePeriod.start_year ?? '…'} – Present`}
              </p>
            </div>
          </div>
          <div className="border-l border-white/25 pl-6">
            <p className="text-[10px] uppercase tracking-widest text-emerald-100 font-bold">Individual Lot</p>
            <p className="font-bold text-sm">
              ₱{activePeriod.indAnnual.toLocaleString()}/yr
              <span className="text-emerald-100 font-medium"> or ₱{activePeriod.indDecade.toLocaleString()} per 10 yrs</span>
            </p>
          </div>
          <div className="border-l border-white/25 pl-6">
            <p className="text-[10px] uppercase tracking-widest text-emerald-100 font-bold">Family Lot</p>
            <p className="font-bold text-sm">
              Area × yrs × ₱{activePeriod.famAnnual.toLocaleString()}/yr
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-xs space-y-6 text-xs text-slate-900">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading ordinance schedule...</div>
        ) : (
          <>
            <div className="flex items-center gap-2 mb-2">
              <Settings className="w-4 h-4 text-emerald-700" />
              <label className="block text-slate-800 font-bold text-sm">Rental Rates per Period</label>
            </div>

            <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-xs min-w-[680px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                      <th className="px-4 py-3 text-left font-bold">Ordinance / Label</th>
                      <th className="px-3 py-3 text-center font-bold w-[92px]">Year From</th>
                      <th className="px-3 py-3 text-center font-bold w-[132px]">Year To</th>
                      <th className="px-3 py-3 text-center font-bold w-[104px]">Ind. ₱/yr</th>
                      <th className="px-3 py-3 text-center font-bold w-[112px]">Ind. ₱/10 yrs</th>
                      <th className="px-3 py-3 text-center font-bold w-[128px]">Fam. ₱/sqm/yr</th>
                      <th className="px-2 py-3 w-12"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {periods.map((p, i) => {
                      const isActive = p.max_year === null;
                      return (
                        <tr key={i} className={`transition-colors ${isActive ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}`}>
                          <td className={`pl-4 pr-2 py-2.5 ${isActive ? 'border-l-[3px] border-emerald-500' : ''}`}>
                            <input
                              type="text"
                              value={p.label}
                              placeholder={isActive
                                ? `${p.start_year ?? '…'} - Present`
                                : p.start_year !== null
                                  ? `${p.start_year} - ${p.max_year}`
                                  : `Before ${p.max_year}`}
                              onChange={(e) => updatePeriod(i, { label: e.target.value })}
                              className="w-full h-9 bg-transparent border border-transparent hover:border-slate-200 focus:border-emerald-600 focus:bg-white rounded-lg px-2.5 focus:outline-none transition-all"
                            />
                          </td>
                          <td className="px-2 py-2.5">
                            <input
                              type="number"
                              min="1900"
                              value={p.start_year ?? ''}
                              placeholder="—"
                              onChange={(e) => updatePeriod(i, { start_year: e.target.value === '' ? null : Number(e.target.value) })}
                              className="w-full h-9 bg-slate-50 border border-slate-200 rounded-lg px-2.5 text-center focus:outline-none focus:border-emerald-600 focus:bg-white transition-all"
                            />
                          </td>
                          <td className="px-2 py-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                inputMode="numeric"
                                list={`year-to-options-${i}`}
                                value={p.max_year ?? ''}
                                placeholder="Present"
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  if (raw === '') {
                                    setYearTo(i, null);
                                    return;
                                  }
                                  if (!/^\d{1,4}$/.test(raw)) return;
                                  setYearTo(i, Number(raw));
                                }}
                                className={`min-w-0 flex-1 h-9 border rounded-lg px-2.5 text-center focus:outline-none transition-all cursor-pointer ${
                                  isActive
                                    ? 'bg-emerald-50 border-emerald-400 text-emerald-800 font-semibold placeholder-emerald-600'
                                    : 'bg-slate-50 border-slate-200 focus:border-emerald-600 focus:bg-white'
                                }`}
                              />
                              <datalist id={`year-to-options-${i}`}>
                                {yearToOptions(i).map((y) => (
                                  <option key={y} value={y} />
                                ))}
                              </datalist>
                              {isActive && (
                                <span className="shrink-0 bg-emerald-600 text-white text-[8px] font-bold px-2 py-1 rounded-full uppercase tracking-wide shadow-sm">
                                  Active
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2.5">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={p.indAnnual}
                              onChange={(e) => {
                                const v = e.target.value === '' ? 0 : Number(e.target.value);
                                // §8.2.2a: decade defaults to annual x 10.
                                updatePeriod(i, { indAnnual: v, indDecade: v * 10 });
                              }}
                              className="w-full h-9 bg-slate-50 border border-slate-200 rounded-lg px-2.5 text-right focus:outline-none focus:border-emerald-600 focus:bg-white transition-all"
                            />
                          </td>
                          <td className="px-2 py-2.5">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={p.indDecade}
                              onChange={(e) => updatePeriod(i, { indDecade: e.target.value === '' ? 0 : Number(e.target.value) })}
                              className="w-full h-9 bg-slate-50 border border-slate-200 rounded-lg px-2.5 text-right focus:outline-none focus:border-emerald-600 focus:bg-white transition-all"
                            />
                          </td>
                          <td className="px-2 py-2.5">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={p.famAnnual}
                              onChange={(e) => updatePeriod(i, { famAnnual: e.target.value === '' ? 0 : Number(e.target.value) })}
                              className="w-full h-9 bg-slate-50 border border-slate-200 rounded-lg px-2.5 text-right focus:outline-none focus:border-emerald-600 focus:bg-white transition-all"
                            />
                          </td>
                          <td className="px-2 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => removePeriod(i)}
                              disabled={periods.length <= 1}
                              title={periods.length <= 1 ? 'At least one period is required' : 'Remove this period'}
                              className="p-2 text-slate-300 hover:text-rose-600 hover:bg-rose-50 disabled:hover:text-slate-300 disabled:hover:bg-transparent disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[10px] text-slate-400 px-4 py-2.5 bg-slate-50/60 border-t border-slate-100">
                "Year To" accepts any year — clear it (or pick from the suggestions) to mark a period as <span className="font-semibold text-emerald-700">Present</span>. Only one period may be Present at a time; selecting it elsewhere closes the previous holder automatically.
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap">
              <button
                type="button"
                onClick={addPeriod}
                className="bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs px-4 py-2.5 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-sm transition-colors"
              >
                <Plus className="w-4 h-4" />
                Add Ordinance
              </button>
              <p className="text-[10px] text-slate-400 max-w-md leading-snug">
                Click Add Ordinance, then type its "Year From" — the previous Present row's "Year To" fills in automatically (year − 1) and the new row becomes the ordinance in force.
              </p>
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
                <span>{saving ? 'Saving...' : 'Save Ordinance Schedule'}</span>
              </button>
              {saved && (
                <span className="text-emerald-600 font-semibold text-xs">Ordinance schedule saved successfully.</span>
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
              You are about to update the municipal ordinance rental schedule. This affects lot pricing, renewal and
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
