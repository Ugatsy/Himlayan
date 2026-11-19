import React, { useEffect, useState } from 'react';
import { BadgeCheck, Plus, Save, Settings, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import CemeteryAdminLayout from '@/Layouts/CemeteryAdminLayout';
import {
    AdminAlert,
    AdminButton,
    AdminField,
    AdminInput,
    AdminModal,
    AdminPageHeader,
    AdminPanel,
} from '@/Components/Admin/AdminUi';
import OrdinancePeriodTable from '@/Components/Ordinance/OrdinancePeriodTable';
import { formatPeso, formatPesoRate } from '@/lib/money';
import { getApiErrorMessage } from '@/lib/apiError';
import {
    addOrdinance,
    periodLabel,
    removePeriod,
    rowsFromFees,
    setStartYear,
    toPayload,
    validate,
    type OrdinanceFees,
    type PeriodRow,
} from '@/lib/ordinanceSchedule';

const CONFIRM_KEYWORD = 'ORDINANCE';

export default function OrdinancePage() {
    const [periods, setPeriods] = useState<PeriodRow[]>([]);
    /** false = nothing saved yet; the rows are the system's built-in fallback rates. */
    const [isSaved, setIsSaved] = useState(true);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [showConfirmModal, setShowConfirmModal] = useState(false);
    const [confirmText, setConfirmText] = useState('');
    const [confirmError, setConfirmError] = useState<string | null>(null);

    const applyFees = (fees: OrdinanceFees) => {
        setPeriods(rowsFromFees(fees));
        setIsSaved(fees.is_saved !== false);
    };

    useEffect(() => {
        let cancelled = false;
        window.axios
            .get('/api/ordinance')
            .then((res) => {
                if (!cancelled && res.data?.success) applyFees(res.data.data ?? {});
            })
            .catch((err) => {
                if (!cancelled) setErrorMsg(getApiErrorMessage(err, 'Failed to load the ordinance schedule.'));
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    /** The row with an open-ended "Year To" is the ordinance in force. */
    const activePeriod = periods.find((p) => p.max_year === null) ?? null;

    const handleChange = (next: PeriodRow[]) => {
        setPeriods(next);
        setErrorMsg(null);
    };
    const updatePeriod = (index: number, patch: Partial<PeriodRow>) =>
        handleChange(periods.map((p, i) => (i === index ? { ...p, ...patch } : p)));

    const performSave = async () => {
        setSaving(true);
        setSaved(false);
        setErrorMsg(null);
        try {
            const res = await window.axios.put('/api/ordinance', toPayload(periods));
            // Reload from the response so new rows carry their ids — a second
            // save must update them, not create them again.
            applyFees(res.data?.data ?? {});
            setSaved(true);
            window.setTimeout(() => setSaved(false), 3000);
        } catch (err) {
            setErrorMsg(getApiErrorMessage(err, 'Failed to save the ordinance schedule.'));
        } finally {
            setSaving(false);
        }
    };

    const handleSave = (e: React.FormEvent) => {
        e.preventDefault();
        const problem = validate(periods);
        if (problem !== null) {
            setErrorMsg(problem);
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

            {!loading && !isSaved && (
                <AdminAlert title="Not saved yet:">
                    No ordinance schedule has been saved for this office. The rates below are the
                    system&apos;s built-in defaults, and lot prices and renewal fees are computed from
                    them until you check them against your municipal ordinance and save.
                </AdminAlert>
            )}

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
                                {activePeriod.label.trim() || periodLabel(activePeriod.start_year, null)}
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
                                onUpdate={updatePeriod}
                                onStartYearChange={(i, start) => handleChange(setStartYear(periods, i, start))}
                                onRemove={(i) => handleChange(removePeriod(periods, i))}
                            />

                            <div className="flex items-center justify-between gap-3 flex-wrap">
                                <AdminButton
                                    type="button"
                                    variant="primary"
                                    onClick={() => handleChange(addOrdinance(periods, new Date().getFullYear()))}
                                    disabled={periods.some((p) => p.id === null && p.max_year === null)}
                                    icon={<Plus className="w-4 h-4" />}
                                >
                                    Add Ordinance
                                </AdminButton>
                                <p className="text-[10px] text-muted-fg max-w-md leading-snug">
                                    Add Ordinance enacts a new period starting this year and running to
                                    Present, with the current rates copied in for you to change. The
                                    previous ordinance closes the year before; change the new
                                    “Year From” and it follows.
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

OrdinancePage.layout = (page: ReactNode) => <CemeteryAdminLayout>{page}</CemeteryAdminLayout>;
