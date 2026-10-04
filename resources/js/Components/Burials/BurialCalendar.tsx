import React from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { Burial } from '@/types';
import { AdminButton, AdminPanel } from '@/Components/Admin/AdminUi';
import {
    MONTH_NAMES,
    WEEKDAY_LABELS,
    getBurialsForDay,
    getCalendarDays,
    statusTone,
} from './burialHelpers';

interface BurialCalendarProps {
    burials: Burial[];
    year: number;
    month: number;
    selectedDate: Date;
    onSelectDate: (date: Date) => void;
    onPrevMonth: () => void;
    onNextMonth: () => void;
    onGoToToday: () => void;
    /** Quick-schedule from a day cell. */
    onQuickAdd: (date: Date) => void;
}

/**
 * Month grid for interment scheduling.
 *
 * Each cell shows up to two services plus an overflow count; the gold dot marks
 * a day that has a scheduled service even when the cell is too small to show it.
 */
export default function BurialCalendar({
    burials,
    year,
    month,
    selectedDate,
    onSelectDate,
    onPrevMonth,
    onNextMonth,
    onGoToToday,
    onQuickAdd,
}: BurialCalendarProps) {
    const days = getCalendarDays(year, month);

    return (
        <AdminPanel className="p-5">
            {/* Month navigator */}
            <div className="flex items-center justify-between pb-3 border-b border-border">
                <div className="flex items-center gap-2">
                    <NavButton label="Previous month" onClick={onPrevMonth}>
                        <ChevronLeft className="w-4 h-4" />
                    </NavButton>
                    <h2 className="font-display font-bold text-foreground px-2 min-w-[150px] text-center text-sm">
                        {MONTH_NAMES[month]} {year}
                    </h2>
                    <NavButton label="Next month" onClick={onNextMonth}>
                        <ChevronRight className="w-4 h-4" />
                    </NavButton>
                </div>

                <AdminButton onClick={onGoToToday}>Today</AdminButton>
            </div>

            {/* Weekday labels */}
            <div className="grid grid-cols-7 gap-1 text-center pb-2 pt-3">
                {WEEKDAY_LABELS.map((d) => (
                    <div
                        key={d}
                        className="text-[10px] font-bold uppercase tracking-wider text-muted-fg py-1"
                    >
                        {d}
                    </div>
                ))}
            </div>

            {/* Day cells */}
            <div className="grid grid-cols-7 gap-1.5">
                {days.map((day, idx) => {
                    const dayBurials = getBurialsForDay(burials, day.date);
                    const hasScheduled = dayBurials.some((b) => b.burial_status === 'scheduled');
                    const isSelected =
                        day.date.getDate() === selectedDate.getDate() &&
                        day.date.getMonth() === selectedDate.getMonth() &&
                        day.date.getFullYear() === selectedDate.getFullYear();

                    return (
                        <div
                            key={idx}
                            onClick={() => onSelectDate(day.date)}
                            className={`min-h-[100px] p-2 border rounded-md flex flex-col justify-between cursor-pointer relative group ${
                                day.isCurrentMonth ? 'bg-card' : 'bg-muted/50 text-muted-fg'
                            } ${
                                isSelected
                                    ? 'border-primary ring-2 ring-primary/15'
                                    : 'border-border hover:border-primary/40'
                            }`}
                        >
                            <div className="flex items-center justify-between">
                                <span
                                    className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                                        day.isToday
                                            ? 'bg-primary text-primary-fg'
                                            : isSelected
                                              ? 'bg-muted text-foreground'
                                              : day.isCurrentMonth
                                                ? 'text-foreground'
                                                : 'text-muted-fg'
                                    }`}
                                >
                                    {day.date.getDate()}
                                </span>

                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onQuickAdd(day.date);
                                    }}
                                    className="opacity-0 group-hover:opacity-100 p-0.5 rounded bg-muted text-muted-fg hover:text-primary cursor-pointer"
                                    title="Quick schedule burial on this day"
                                    aria-label={`Schedule a burial on ${day.date.toDateString()}`}
                                >
                                    <Plus className="w-3.5 h-3.5" />
                                </button>
                            </div>

                            <div className="mt-1.5 space-y-1 overflow-y-auto max-h-[64px]">
                                {dayBurials.slice(0, 2).map((b) => {
                                    const tone = statusTone(b.burial_status);
                                    return (
                                        <div
                                            key={b.id}
                                            title={`${b.deceased_name} (${b.burial_status})`}
                                            className={`text-[9px] px-1.5 py-0.5 rounded truncate font-bold border ${
                                                tone === 'warning'
                                                    ? 'bg-secondary/20 border-secondary/40 text-secondary-fg'
                                                    : tone === 'success'
                                                      ? 'bg-success/10 border-success/25 text-success'
                                                      : 'bg-muted border-border text-muted-fg'
                                            }`}
                                        >
                                            {new Date(b.burial_date).toLocaleTimeString('en-US', {
                                                hour: '2-digit',
                                                minute: '2-digit',
                                                hour12: false,
                                            })}{' '}
                                            {b.deceased_name.split(' ')[0]}
                                        </div>
                                    );
                                })}
                                {dayBurials.length > 2 && (
                                    <div className="text-[8px] font-bold text-muted-fg pl-1">
                                        + {dayBurials.length - 2} more
                                    </div>
                                )}

                                {hasScheduled && dayBurials.length === 0 && (
                                    <span className="absolute bottom-1 right-1 w-2 h-2 rounded-full bg-secondary" />
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </AdminPanel>
    );
}

function NavButton({
    label,
    onClick,
    children,
}: {
    label: string;
    onClick: () => void;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            title={label}
            aria-label={label}
            className="p-1.5 rounded-md border border-border text-muted-fg hover:text-primary hover:bg-muted cursor-pointer"
        >
            {children}
        </button>
    );
}