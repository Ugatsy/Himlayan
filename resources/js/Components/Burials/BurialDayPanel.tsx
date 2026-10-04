import React from 'react';
import { CalendarDays, CheckCircle2, Clock, MapPin, Plus } from 'lucide-react';
import type { Burial } from '@/types';
import { AdminBadge, AdminButton, AdminPanel, AdminPanelHeader } from '@/Components/Admin/AdminUi';
import { formatTime, plotLabel, statusTone } from './burialHelpers';

interface BurialDayPanelProps {
    date: Date;
    burials: Burial[];
    /** Any status mutation in flight disables the row actions. */
    busy: boolean;
    onComplete: (burial: Burial) => void;
    onCancel: (burial: Burial) => void;
    onAdd: () => void;
}

/** Operations console for the selected day, beside the month grid. */
export default function BurialDayPanel({
    date,
    burials,
    busy,
    onComplete,
    onCancel,
    onAdd,
}: BurialDayPanelProps) {
    return (
        <AdminPanel>
            <AdminPanelHeader
                title="Selected Date Details"
                subtitle={date.toLocaleDateString('en-US', {
                    weekday: 'long',
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                })}
                action={
                    <AdminBadge tone="muted">
                        {burials.length} Event{burials.length === 1 ? '' : 's'}
                    </AdminBadge>
                }
            />

            <div className="p-5">
                {burials.length === 0 ? (
                    <div className="py-10 text-center border border-dashed border-border rounded-md bg-muted/30 px-4">
                        <CalendarDays className="w-7 h-7 text-muted-fg mx-auto mb-2" />
                        <p className="text-xs font-semibold text-muted-fg">
                            No services scheduled on this date.
                        </p>
                        <AdminButton
                            variant="primary"
                            onClick={onAdd}
                            icon={<Plus className="w-3.5 h-3.5" />}
                            className="mt-3"
                        >
                            Schedule Interment
                        </AdminButton>
                    </div>
                ) : (
                    <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
                        {burials.map((b) => (
                            <BurialDayCard
                                key={b.id}
                                burial={b}
                                busy={busy}
                                onComplete={() => onComplete(b)}
                                onCancel={() => onCancel(b)}
                            />
                        ))}

                        <AdminButton onClick={onAdd} icon={<Plus className="w-4 h-4" />} className="w-full">
                            Add Service on this Date
                        </AdminButton>
                    </div>
                )}
            </div>
        </AdminPanel>
    );
}

function BurialDayCard({
    burial,
    busy,
    onComplete,
    onCancel,
}: {
    burial: Burial;
    busy: boolean;
    onComplete: () => void;
    onCancel: () => void;
}) {
    const tone = statusTone(burial.burial_status);

    return (
        <div
            className={`p-4 rounded-md border space-y-3 relative overflow-hidden ${
                tone === 'warning'
                    ? 'border-secondary/50 bg-secondary/5'
                    : tone === 'success'
                      ? 'border-success/30 bg-success/5'
                      : 'border-border bg-muted/40'
            }`}
        >
            {/* Status spine — a static rule, not an animation. */}
            {burial.burial_status === 'scheduled' && (
                <span className="absolute top-0 left-0 w-1.5 h-full bg-secondary" />
            )}
            {burial.burial_status === 'completed' && (
                <span className="absolute top-0 left-0 w-1.5 h-full bg-success" />
            )}

            <div className="flex items-start justify-between gap-2 pl-1">
                <div className="min-w-0">
                    <h4 className="font-bold text-foreground text-sm truncate">
                        {burial.deceased_name}
                    </h4>
                    <div className="flex items-center gap-1.5 text-[10px] text-muted-fg mt-1">
                        <Clock className="w-3.5 h-3.5" />
                        {formatTime(burial.burial_date)}
                    </div>
                </div>
                <AdminBadge tone={tone}>{burial.burial_status}</AdminBadge>
            </div>

            <div className="space-y-1.5 text-xs bg-muted border border-border rounded-md p-3 pl-4 ml-1">
                <div className="flex items-center gap-2 text-foreground">
                    <MapPin className="w-3.5 h-3.5 text-muted-fg shrink-0" />
                    <span>{plotLabel(burial)}</span>
                </div>
                {burial.notes && (
                    <p className="text-[11px] text-muted-fg italic mt-2 pl-3 border-l-2 border-border">
                        “{burial.notes}”
                    </p>
                )}
            </div>

            {burial.burial_status === 'scheduled' && (
                <div className="grid grid-cols-2 gap-2 pt-1 ml-1">
                    <AdminButton
                        variant="primary"
                        disabled={busy}
                        onClick={onComplete}
                        icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                        className="text-[10px] uppercase tracking-wider"
                    >
                        Mark Done
                    </AdminButton>
                    <AdminButton
                        disabled={busy}
                        onClick={onCancel}
                        className="text-[10px] uppercase tracking-wider text-destructive hover:bg-destructive/10"
                    >
                        Cancel
                    </AdminButton>
                </div>
            )}
        </div>
    );
}