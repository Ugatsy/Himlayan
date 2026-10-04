import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarIcon, CalendarDays, Grid, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Burial, Plot } from '@/types';
import RccLayout from '@/Layouts/RccLayout';
import {
    AdminButton,
    AdminPageHeader,
    AdminPanel,
    AdminSkeleton,
    AdminStatCard,
    AdminToast,
    type AdminToastTone,
} from '@/Components/Admin/AdminUi';
import BurialCalendar from '@/Components/Burials/BurialCalendar';
import BurialDayPanel from '@/Components/Burials/BurialDayPanel';
import BurialListTable from '@/Components/Burials/BurialListTable';
import { ApproveBurialModal, ScheduleBurialModal } from '@/Components/Burials/BurialDialogs';
import {
    DEFAULT_BURIAL_FORM,
    formatDateTimeLocal,
    getBurialsForDay,
    MONTH_NAMES,
    type BurialFormState,
} from '@/Components/Burials/burialHelpers';

const TOAST_TIMEOUT_MS = 3500;

type ViewMode = 'calendar' | 'list';

type BurialDialog = { kind: 'none' } | { kind: 'schedule' } | { kind: 'approve'; burial: Burial };

export default function BurialSchedulingPage() {
    const [burials, setBurials] = useState<Burial[]>([]);
    const [plots, setPlots] = useState<Plot[]>([]);
    const [loading, setLoading] = useState(true);
    const [viewMode, setViewMode] = useState<ViewMode>('calendar');

    const [year, setYear] = useState(new Date().getFullYear());
    const [month, setMonth] = useState(new Date().getMonth());
    const [selectedDate, setSelectedDate] = useState<Date>(new Date());

    const [dialog, setDialog] = useState<BurialDialog>({ kind: 'none' });
    const [form, setForm] = useState<BurialFormState>(DEFAULT_BURIAL_FORM);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [toast, setToast] = useState<{ type: AdminToastTone; message: string } | null>(null);
    const toastTimer = useRef<number | null>(null);

    const showToast = (type: AdminToastTone, message: string) => {
        setToast({ type, message });
        if (toastTimer.current) window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToast(null), TOAST_TIMEOUT_MS);
    };

    const fetchBurials = useCallback(async () => {
        setLoading(true);
        try {
            const res = await window.axios.get('/api/burials');
            if (res.data?.success) {
                setBurials(res.data.data);
            }
        } catch (err) {
            console.error('Error fetching burials:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const fetchPlots = async () => {
            try {
                const res = await window.axios.get('/api/plots');
                if (res.data?.success) {
                    const loaded: Plot[] = res.data.data;
                    setPlots(loaded);
                    setForm((prev) => ({
                        ...prev,
                        plotId: prev.plotId || (loaded[0]?.id ?? ''),
                    }));
                }
            } catch (err) {
                console.error('Error fetching plots:', err);
            }
        };

        void fetchBurials();
        void fetchPlots();

        return () => {
            if (toastTimer.current) window.clearTimeout(toastTimer.current);
        };
    }, [fetchBurials]);

    /** Focus the calendar on the next scheduled service, else the latest one. */
    useEffect(() => {
        if (burials.length === 0) return;
        const scheduled = burials.filter((b) => b.burial_status === 'scheduled');
        const reference = scheduled[0] ?? burials[0];
        const refDate = new Date(reference.burial_date);
        if (Number.isNaN(refDate.getTime())) return;
        setYear(refDate.getFullYear());
        setMonth(refDate.getMonth());
        setSelectedDate(refDate);
    }, [burials]);

    const openSchedule = (date?: Date) => {
        setForm((prev) => ({
            ...prev,
            plotId: prev.plotId || (plots[0]?.id ?? ''),
            burialDate: formatDateTimeLocal(date ?? selectedDate),
        }));
        setDialog({ kind: 'schedule' });
    };

    const handleSchedule = async () => {
        if (!form.deceasedName.trim() || !form.plotId) return;
        try {
            const res = await window.axios.post('/api/burials', {
                deceased_name: form.deceasedName,
                date_of_birth: form.dateOfBirth,
                date_of_death: form.dateOfDeath,
                burial_date: form.burialDate,
                plot_id: form.plotId,
                notes: form.notes,
            });
            if (res.data?.success) {
                setDialog({ kind: 'none' });
                setForm((prev) => ({ ...prev, deceasedName: '', notes: '' }));
                await fetchBurials();
                showToast('success', 'Burial scheduled.');
            }
        } catch (err) {
            console.error('Error scheduling burial:', err);
            showToast('error', 'Failed to schedule the burial.');
        }
    };

    const handleUpdateStatus = async (burial: Burial, status: 'completed' | 'cancelled') => {
        setBusyId(burial.id);
        try {
            const res = await window.axios.put(`/api/burials/${burial.id}`, {
                burial_status: status,
            });
            if (res.data?.success) {
                await fetchBurials();
            }
        } catch (err) {
            console.error('Error updating burial status:', err);
            showToast('error', 'Failed to update the burial status.');
        } finally {
            setBusyId(null);
        }
    };

    const handleApprove = async (burial: Burial) => {
        setBusyId(burial.id);
        try {
            const res = await window.axios.post(`/api/burials/${burial.id}/approve`);
            if (res.data?.success) {
                setDialog({ kind: 'none' });
                await fetchBurials();
                showToast('success', 'Burial approved successfully.');
            }
        } catch (err) {
            console.error('Error approving burial:', err);
            showToast('error', 'Failed to approve burial.');
        } finally {
            setBusyId(null);
        }
    };

    const shiftMonth = (delta: number) => {
        const next = new Date(year, month + delta, 1);
        setYear(next.getFullYear());
        setMonth(next.getMonth());
    };

    const goToToday = () => {
        const today = new Date();
        setYear(today.getFullYear());
        setMonth(today.getMonth());
        setSelectedDate(today);
    };

    const selectedDayBurials = useMemo(
        () => getBurialsForDay(burials, selectedDate),
        [burials, selectedDate],
    );

    const stats = useMemo(() => {
        const scheduled = burials.filter((b) => b.burial_status === 'scheduled');
        const completed = burials.filter((b) => b.burial_status === 'completed');
        const now = new Date();
        const upcoming = scheduled.filter(
            (b) => new Date(b.burial_date).getTime() >= now.getTime(),
        );
        return { scheduled: scheduled.length, completed: completed.length, upcoming: upcoming.length };
    }, [burials]);

    const statCards: Array<{
        label: string;
        value: number;
        detail: ReactNode;
        icon: React.ComponentType<{ className?: string }>;
        attention?: boolean;
    }> = [
        {
            label: 'Scheduled Interments',
            value: stats.scheduled,
            detail: `${stats.upcoming} still upcoming`,
            icon: CalendarIcon,
            attention: stats.scheduled > 0,
        },
        {
            label: 'Completed',
            value: stats.completed,
            detail: 'Ceremonies carried out',
            icon: CalendarDays,
        },
        {
            label: 'This Month',
            value: burials.filter((b) => {
                const d = new Date(b.burial_date);
                return d.getFullYear() === year && d.getMonth() === month;
            }).length,
            detail: `${MONTH_NAMES[month]} ${year}`,
            icon: Grid,
        },
        {
            label: 'Total Register',
            value: burials.length,
            detail: 'Interments on record',
            icon: CalendarDays,
        },
    ];

    const initialLoading = loading && burials.length === 0;

    return (
        <div className="space-y-6">
            <AdminPageHeader
                eyebrow="Field Operations"
                title="Burial Service Calendar &amp; Schedule"
                description="Organize plot placements, schedule ceremonies, and audit reserved interments."
                actions={
                    <>
                        <SegmentedControl viewMode={viewMode} onChange={setViewMode} />
                        <AdminButton
                            variant="primary"
                            onClick={() => openSchedule()}
                            icon={<Plus className="w-4 h-4" />}
                        >
                            Schedule Burial
                        </AdminButton>
                    </>
                }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {statCards.map(({ label, value, detail, icon, attention }) => (
                    <AdminStatCard
                        key={label}
                        label={label}
                        value={value.toLocaleString()}
                        detail={detail}
                        icon={icon}
                        attention={attention}
                    />
                ))}
            </div>

            {initialLoading ? (
                <AdminPanel className="p-6 space-y-3">
                    <p className="text-center text-[11px] text-muted-fg">
                        Loading burials workspace...
                    </p>
                    <AdminSkeleton className="h-96 w-full" />
                </AdminPanel>
            ) : viewMode === 'calendar' ? (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="lg:col-span-2">
                        <BurialCalendar
                            burials={burials}
                            year={year}
                            month={month}
                            selectedDate={selectedDate}
                            onSelectDate={setSelectedDate}
                            onPrevMonth={() => shiftMonth(-1)}
                            onNextMonth={() => shiftMonth(1)}
                            onGoToToday={goToToday}
                            onQuickAdd={(date) => {
                                setSelectedDate(date);
                                openSchedule(date);
                            }}
                        />
                    </div>

                    <BurialDayPanel
                        date={selectedDate}
                        burials={selectedDayBurials}
                        busy={busyId !== null}
                        onComplete={(b) => void handleUpdateStatus(b, 'completed')}
                        onCancel={(b) => void handleUpdateStatus(b, 'cancelled')}
                        onAdd={() => openSchedule()}
                    />
                </div>
            ) : (
                <AdminPanel className="overflow-hidden">
                    <BurialListTable
                        burials={burials}
                        busy={busyId !== null}
                        onApprove={(b) => setDialog({ kind: 'approve', burial: b })}
                        onComplete={(b) => void handleUpdateStatus(b, 'completed')}
                    />
                </AdminPanel>
            )}

            {dialog.kind === 'schedule' && (
                <ScheduleBurialModal
                    form={form}
                    plots={plots}
                    onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
                    onSubmit={() => void handleSchedule()}
                    onClose={() => setDialog({ kind: 'none' })}
                />
            )}

            {dialog.kind === 'approve' && (
                <ApproveBurialModal
                    burial={dialog.burial}
                    onConfirm={() => void handleApprove(dialog.burial)}
                    onClose={() => setDialog({ kind: 'none' })}
                    busy={busyId === dialog.burial.id}
                />
            )}

            {toast && (
                <AdminToast
                    tone={toast.type}
                    message={toast.message}
                    onDismiss={() => setToast(null)}
                />
            )}
        </div>
    );
}

/** Calendar / list switch, styled as a quiet segmented control. */
function SegmentedControl({
    viewMode,
    onChange,
}: {
    viewMode: ViewMode;
    onChange: (mode: ViewMode) => void;
}) {
    const options: Array<{ mode: ViewMode; label: string; icon: ReactNode }> = [
        { mode: 'calendar', label: 'Calendar Grid', icon: <CalendarIcon className="w-3.5 h-3.5" /> },
        { mode: 'list', label: 'Table List', icon: <Grid className="w-3.5 h-3.5" /> },
    ];

    return (
        <div className="bg-muted p-1 rounded-md border border-border flex items-center shrink-0">
            {options.map(({ mode, label, icon }) => {
                const active = viewMode === mode;
                return (
                    <button
                        key={mode}
                        type="button"
                        onClick={() => onChange(mode)}
                        aria-pressed={active}
                        className={`px-3 py-1.5 rounded text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                            active
                                ? 'bg-card text-foreground border border-border'
                                : 'text-muted-fg hover:text-foreground'
                        }`}
                    >
                        {icon}
                        <span>{label}</span>
                    </button>
                );
            })}
        </div>
    );
}

BurialSchedulingPage.layout = (page: ReactNode) => <RccLayout>{page}</RccLayout>;