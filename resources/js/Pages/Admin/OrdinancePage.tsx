import React, { useEffect, useState } from 'react';
import { BadgeCheck, Plus, Save, Settings, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import RccLayout from '@/Layouts/RccLayout';
import {
    AdminAlert,
    AdminButton,
    AdminField,
    AdminInput,
    AdminModal,
    AdminPageHeader,
    AdminPanel,
} from '@/Components/Admin/AdminUi';
import OrdinancePeriodTable, {
    type PeriodRow,
} from '@/Components/Ordinance/OrdinancePeriodTable';
import { formatPeso, formatPesoRate } from '@/lib/money';

const CONFIRM_KEYWORD = 'ORDINANCE';

export default function OrdinancePage() {
    const [periods, setPeriods] = useState<PeriodRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [showConfirmModal, setShowConfirmModal] = useState(false);
    const [confirmText, setConfirmText] = useState('');
    const [confirmError, setConfirmError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        const fetchFees = async () => {
            try {
                const res = await window.axios.get('/api/ordinance');
                if (res.data?.success) {
                    const fees = res.data.data ?? {};

                    // Zip the two rate tables into one aligned period list.
                    const ind: Array<{
                        max_year: number | null;
                        start_year?: number | null;
                        label?: string;
                        annual: number;
                        decade?: number | null;
                    }> = fees.individual_rates ?? [];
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
        void fetchFees();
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
            const open = prev.map((p, i) => ({ p, i })).filter((x) => x.p.max_year === null);
            if (open.length <= 1) return prev;

            // The newest-starting open row keeps Present; it must have a Year From.
            const sorted = [...open].sort(
                (a, b) => (b.p.start_year ?? -Infinity) - (a.p.start_year ?? -Infinity),
            );
            const keeper = sorted[0];
            if (keeper.p.start_year === null) return prev; // wait until the user types it

            let changed = false;
            const next = prev.map((r) => ({ ...r }));
            sorted.slice(1).forEach(({ i }) => {
                const row = next[i];
                const target = Math.max(
                    keeper.p.start_year! - 1,
                    row.start_year ?? keeper.p.start_year! - 1,
                );
                if (row.max_year !== target) {
                    row.max_year = target;
                    changed = true;
                }
            });
            return changed ? next : prev;
        });
    }, [periods]);

    /** Latest ordinance first (by "Year From", newest at the top). */
    function sortPeriods(rows: PeriodRow[]): PeriodRow[] {
        return [...rows].sort(
            (a, b) => (b.start_year ?? b.max_year ?? 0) - (a.start_year ?? a.max_year ?? 0),
        );
    }

    /**
     * Year options for a row's "Year To" dropdown: 1980 → next year, plus any
     * stored years outside that range. Years already taken by ANOTHER row are
     * excluded — two periods may never share the same end year.
     */
    const yearToOptions = (index: number): number[] => {
        const takenByOthers = new Set(
            periods
                .filter((p, i) => i !== index && p.max_year !== null)
                .map((p) => p.max_year as number),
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
        setPeriods((prev) =>
            sortPeriods([
                ...prev,
                {
                    start_year: null,
                    max_year: null,
                    label: '',
                    indAnnual: 0,
                    indDecade: 0,
                    famAnnual: 0,
                },
            ]),
        );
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
            window.setTimeout(() => setSaved(false), 3000);
        } catch (err) {
            console.error('Error saving ordinance fees:', err);
            setErrorMsg(
                (err as { response?: { data?: { message?: string } } }).response?.data?.message ||
                    'Failed to save ordinance fees.',
            );
        } finally {
            setSaving(false);
        }
    };

    const handleSave = (e: React.FormEvent) => {
        e.preventDefault();
        // A new Present row must have its Year From so the previous ordinance
        // can be closed automatically before anything is saved.
        if (periods.filter((p) => p.max_year === null).length > 1) {
            setErrorMsg(
                'Type the new ordinance\'s "Year From" first — the previous Present period will then be closed automatically.',
            );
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
        void performSave();
    };

    return (
        <div className="space-y-6 max-w-5xl">
            <AdminPageHeader
                eyebrow="Municipal Ordinance"
                title="Cemetery Lot Rental Schedule"
                description="§8.2.2 — The open-ended period (“Year To” empty) is the ordinance in force."
            />

            {/* Active ordinance fee summary */}
            {activePeriod && (
                <div className="bg-primary text-primary-fg rounded-lg p-5 shadow-sm flex flex-wrap items-center gap-x-8 gap-y-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <BadgeCheck className="w-6 h-6 shrink-0 text-secondary" />
                        <div className="min-w-0">
                            <p className="text-[10px] uppercase tracking-widest text-primary-fg/60 font-bold">
                                Active Ordinance
                            </p>
                            <p className="font-display font-bold text-base truncate">
                                {activePeriod.label.trim() ||
                                    `${activePeriod.start_year ?? '…'} – Present`}
                            </p>
                        </div>
                    </div>
                    <div className="border-l border-primary-fg/20 pl-6">
                        <p className="text-[10px] uppercase tracking-widest text-primary-fg/60 font-bold">
                            Individual Lot
                        </p>
                        <p className="font-bold text-sm">
                            {formatPesoRate(activePeriod.indAnnual)}/yr
                            <span className="text-primary-fg/70 font-medium">
                                {' '}
                                or {formatPeso(activePeriod.indDecade)} per 10 yrs
                            </span>
                        </p>
                    </div>
                    <div className="border-l border-primary-fg/20 pl-6">
                        <p className="text-[10px] uppercase tracking-widest text-primary-fg/60 font-bold">
                            Family Lot
                        </p>
                        <p className="font-bold text-sm">
                            Area × yrs × {formatPesoRate(activePeriod.famAnnual)}/yr
                        </p>
                    </div>
                </div>
            )}

            <AdminPanel>
                <form onSubmit={handleSave} className="p-5 space-y-5">
                    {loading ? (
                        <div className="p-8 text-center text-xs text-muted-fg">
                            Loading ordinance schedule...
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center gap-2">
                                <Settings className="w-4 h-4 text-primary" />
                                <h2 className="font-display text-sm font-bold text-foreground">
                                    Rental Rates per Period
                                </h2>
                            </div>

                            <OrdinancePeriodTable
                                periods={periods}
                                yearToOptions={yearToOptions}
                                onUpdate={updatePeriod}
                                onSetYearTo={setYearTo}
                                onRemove={removePeriod}
                            />

                            <div className="flex items-center justify-between gap-3 flex-wrap">
                                <AdminButton
                                    type="button"
                                    variant="primary"
                                    onClick={addPeriod}
                                    icon={<Plus className="w-4 h-4" />}
                                >
                                    Add Ordinance
                                </AdminButton>
                                <p className="text-[10px] text-muted-fg max-w-md leading-snug">
                                    Click Add Ordinance, then type its “Year From” — the previous
                                    Present row’s “Year To” fills in automatically (year − 1) and the
                                    new row becomes the ordinance in force.
                                </p>
                            </div>

                            {errorMsg && <AdminAlert title="Error:">{errorMsg}</AdminAlert>}

                            <div className="flex items-center gap-3 pt-4 border-t border-border">
                                <AdminButton
                                    type="submit"
                                    variant="primary"
                                    disabled={saving}
                                    icon={<Save className="w-4 h-4" />}
                                    className="px-6 py-3"
                                >
                                    {saving ? 'Saving...' : 'Save Ordinance Schedule'}
                                </AdminButton>
                                {saved && (
                                    <span className="text-xs font-semibold text-success">
                                        Ordinance schedule saved successfully.
                                    </span>
                                )}
                            </div>
                        </>
                    )}
                </form>
            </AdminPanel>

            {showConfirmModal && (
                <AdminModal
                    title="Confirm Ordinance Change"
                    subtitle={`Type ${CONFIRM_KEYWORD} to confirm`}
                    icon={<ShieldCheck className="w-4 h-4" />}
                    iconTone="danger"
                    onClose={() => setShowConfirmModal(false)}
                    footer={
                        <div className="flex items-center gap-3">
                            <AdminButton
                                variant="ghost"
                                onClick={() => setShowConfirmModal(false)}
                                className="flex-1"
                            >
                                Cancel
                            </AdminButton>
                            <AdminButton
                                variant="danger"
                                onClick={handleConfirmSave}
                                disabled={saving}
                                className="flex-1"
                            >
                                {saving ? 'Saving...' : 'Confirm & Save'}
                            </AdminButton>
                        </div>
                    }
                >
                    <p className="text-xs leading-relaxed text-muted-fg">
                        You are about to update the municipal ordinance rental schedule. This affects
                        lot pricing, renewal and back-rent computations across all contracts. To
                        prevent accidental changes, please type{' '}
                        <span className="font-bold font-mono text-destructive select-none">
                            “{CONFIRM_KEYWORD}”
                        </span>{' '}
                        to confirm.
                    </p>

                    <AdminField label={`Type ${CONFIRM_KEYWORD}`} htmlFor="ordinance_confirm">
                        <AdminInput
                            id="ordinance_confirm"
                            type="text"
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
                            className="font-mono uppercase tracking-widest border-destructive/40 focus:border-destructive focus:ring-destructive/20"
                        />
                    </AdminField>

                    {confirmError && <AdminAlert title="Error:">{confirmError}</AdminAlert>}
                </AdminModal>
            )}
        </div>
    );
}

OrdinancePage.layout = (page: ReactNode) => <RccLayout>{page}</RccLayout>;
