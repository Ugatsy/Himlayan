import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { Burial } from '@/types';
import {
    AdminBadge,
    AdminButton,
    AdminEmptyState,
    AdminTable,
    AdminTableBody,
    AdminTableHead,
    AdminTd,
    AdminTh,
    AdminTr,
} from '@/Components/Admin/AdminUi';
import { formatShortDate, formatTime, plotLabel, statusTone } from './burialHelpers';

interface BurialListTableProps {
    burials: Burial[];
    busy: boolean;
    onApprove: (burial: Burial) => void;
    onComplete: (burial: Burial) => void;
}

/** Tabular alternative to the month grid — every interment on one screen. */
export default function BurialListTable({
    burials,
    busy,
    onApprove,
    onComplete,
}: BurialListTableProps) {
    if (burials.length === 0) {
        return (
            <AdminEmptyState
                icon={CheckCircle2}
                title="No interments recorded"
                description="Schedule a burial from the calendar view to populate the register."
            />
        );
    }

    return (
        <AdminTable>
            <AdminTableHead>
                <AdminTh className="pl-5">Deceased Individual</AdminTh>
                <AdminTh>Plot Location</AdminTh>
                <AdminTh>Scheduled Date &amp; Time</AdminTh>
                <AdminTh>Burial Status</AdminTh>
                <AdminTh>Approved At</AdminTh>
                <AdminTh>Operational Notes</AdminTh>
                <AdminTh className="text-right pr-5">Quick Action</AdminTh>
            </AdminTableHead>
            <AdminTableBody>
                {burials.map((b) => (
                    <AdminTr key={b.id}>
                        <AdminTd className="pl-5">
                            <div className="flex items-center gap-2.5">
                                <span className="w-8 h-8 bg-muted border border-border rounded-md flex items-center justify-center text-[10px] font-bold uppercase shrink-0 text-muted-fg">
                                    {b.deceased_name.substring(0, 2)}
                                </span>
                                <span className="font-semibold text-foreground text-xs">
                                    {b.deceased_name}
                                </span>
                            </div>
                        </AdminTd>
                        <AdminTd className="font-semibold text-primary">{plotLabel(b)}</AdminTd>
                        <AdminTd>
                            <span className="block font-semibold text-foreground">
                                {formatShortDate(b.burial_date)}
                            </span>
                            <span className="block text-[10px] text-muted-fg mt-0.5 font-mono">
                                {formatTime(b.burial_date)}
                            </span>
                        </AdminTd>
                        <AdminTd>
                            <AdminBadge tone={statusTone(b.burial_status)}>
                                {b.burial_status}
                            </AdminBadge>
                        </AdminTd>
                        <AdminTd>
                            {b.approved_at ? (
                                <>
                                    <span className="block font-semibold text-foreground">
                                        {formatShortDate(b.approved_at)}
                                    </span>
                                    <span className="block text-[10px] text-muted-fg mt-0.5 font-mono">
                                        {formatTime(b.approved_at)}
                                    </span>
                                </>
                            ) : (
                                <span className="text-muted-fg">—</span>
                            )}
                        </AdminTd>
                        <AdminTd
                            className="text-muted-fg max-w-xs truncate italic"
                            title={b.notes || ''}
                        >
                            {b.notes || '—'}
                        </AdminTd>
                        <AdminTd className="text-right pr-5">
                            {b.burial_status === 'scheduled' && (
                                <div className="flex items-center justify-end gap-2">
                                    <AdminButton
                                        disabled={busy}
                                        onClick={() => onApprove(b)}
                                        icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                                        className="text-[10px] uppercase tracking-wider"
                                    >
                                        Approve
                                    </AdminButton>
                                    <AdminButton
                                        variant="primary"
                                        disabled={busy}
                                        onClick={() => onComplete(b)}
                                        className="text-[10px] uppercase tracking-wider"
                                    >
                                        Complete
                                    </AdminButton>
                                </div>
                            )}
                        </AdminTd>
                    </AdminTr>
                ))}
            </AdminTableBody>
        </AdminTable>
    );
}