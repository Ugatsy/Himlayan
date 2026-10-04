import type { Burial } from '@/types';
import type { AdminBadgeTone } from '@/Components/Admin/AdminUi';

export const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface CalendarDay {
    date: Date;
    isCurrentMonth: boolean;
    isToday: boolean;
}

export type BurialStatus = 'scheduled' | 'completed' | 'cancelled';

/**
 * Status maps onto the dashboard palette: gold for anything still awaiting an
 * action, green for genuinely completed, muted for cancelled.
 */
export const statusTone = (status?: string): AdminBadgeTone => {
    switch (status) {
        case 'completed':
            return 'success';
        case 'scheduled':
            return 'warning';
        default:
            return 'muted';
    }
};

const isSameDay = (a: Date, b: Date): boolean =>
    a.getDate() === b.getDate() &&
    a.getMonth() === b.getMonth() &&
    a.getFullYear() === b.getFullYear();

/**
 * Six weeks (42 cells) covering the requested month, padded with the
 * surrounding months so the grid height never jumps between months.
 */
export function getCalendarDays(year: number, month: number): CalendarDay[] {
    const today = new Date();
    const days: CalendarDay[] = [];

    const startDayOfWeek = new Date(year, month, 1).getDay();
    const prevMonthLast = new Date(year, month, 0).getDate();

    for (let i = startDayOfWeek - 1; i >= 0; i--) {
        const date = new Date(year, month - 1, prevMonthLast - i);
        days.push({ date, isCurrentMonth: false, isToday: isSameDay(date, today) });
    }

    const currentMonthLast = new Date(year, month + 1, 0).getDate();
    for (let i = 1; i <= currentMonthLast; i++) {
        const date = new Date(year, month, i);
        days.push({ date, isCurrentMonth: true, isToday: isSameDay(date, today) });
    }

    for (let i = 1; days.length < 42; i++) {
        const date = new Date(year, month + 1, i);
        days.push({ date, isCurrentMonth: false, isToday: isSameDay(date, today) });
    }

    return days;
}

export const getBurialsForDay = (burials: Burial[], dayDate: Date): Burial[] =>
    burials.filter((b) => isSameDay(new Date(b.burial_date), dayDate));

/** `datetime-local` wants `YYYY-MM-DDTHH:mm`; ceremonies default to 10:00. */
export function formatDateTimeLocal(date: Date): string {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}T10:00`;
}

export const formatTime = (value?: string | null): string =>
    value ? new Date(value).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '—';

export const formatShortDate = (value?: string | null): string =>
    value ? new Date(value).toLocaleDateString() : '—';

/** "Lot #12 (Section A)" — the lot is optional on a legacy row. */
export const plotLabel = (b: Burial): string =>
    `Lot #${b.plot?.plot_number || b.plot_id || 'N/A'} (Section ${b.plot?.section || 'A'})`;

/* ── Schedule form ───────────────────────────────────────────────────── */

export interface BurialFormState {
    deceasedName: string;
    dateOfBirth: string;
    dateOfDeath: string;
    burialDate: string;
    plotId: string;
    notes: string;
}

export const DEFAULT_BURIAL_FORM: BurialFormState = {
    deceasedName: '',
    dateOfBirth: '1950-01-01',
    dateOfDeath: '2026-01-01',
    burialDate: '2026-07-28T10:00',
    plotId: '',
    notes: '',
};
