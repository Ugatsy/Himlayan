import React from 'react';
import { CalendarDays, CircleDollarSign, MapPin, NotebookText, ReceiptText } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Burial } from '@/types';
import { AdminButton, AdminModal } from '@/Components/Admin/AdminUi';
import { formatAmount, formatLedgerDate, getInformantAddress, getTombLabel } from './ledgerForm';

/** One labelled fact tile in the view dialog. */
function LedgerFact({
    icon,
    label,
    value,
    tone = 'default',
}: {
    icon?: ReactNode;
    label: string;
    value: ReactNode;
    tone?: 'default' | 'primary' | 'muted';
}) {
    const valueTone =
        tone === 'primary' ? 'text-primary' : tone === 'muted' ? 'text-muted-fg' : 'text-foreground';

    return (
        <div className="bg-muted border border-border rounded-md p-3">
            <span className="text-muted-fg text-[10px] uppercase tracking-wider block flex items-center gap-1">
                {icon}
                {label}
            </span>
            <span className={`block font-bold mt-1 break-words ${valueTone}`}>{value}</span>
        </div>
    );
}

/**
 * Read-only view of a single ledger row: who it is for, what was paid, the
 * contract term, and the informant on record.
 */
export default function LedgerViewModal({
    entry,
    onClose,
}: {
    entry: Burial;
    onClose: () => void;
}) {
    return (
        <AdminModal
            title="Ledger Entry Card"
            subtitle={entry.receipt_number || 'No official receipt number'}
            icon={<NotebookText className="w-4 h-4" />}
            onClose={onClose}
            footer={
                <AdminButton variant="ghost" onClick={onClose} className="w-full">
                    Close
                </AdminButton>
            }
        >
            {/* Deceased / tomb-lot identity */}
            <div className="flex items-center gap-3 bg-muted border border-border rounded-md p-3">
                <div className="w-10 h-10 rounded-md bg-primary/10 text-primary font-display font-bold text-sm uppercase flex items-center justify-center shrink-0">
                    {(entry.deceased_name || '?').substring(0, 2)}
                </div>
                <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-muted-fg">
                        Deceased / Tomb-Lot
                    </div>
                    <div className="font-display font-bold text-foreground text-sm mt-0.5 truncate">
                        {entry.deceased_name || '—'}
                    </div>
                    <div className="text-[11px] text-muted-fg font-mono flex items-center gap-1">
                        <MapPin className="w-3 h-3 shrink-0" />
                        {getTombLabel(entry)}
                        {entry.tomb_size ? ` • ${entry.tomb_size}` : ''}
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
                <LedgerFact
                    icon={<ReceiptText className="w-3 h-3" />}
                    label="OR No."
                    value={entry.receipt_number || 'N/A'}
                />
                <LedgerFact
                    icon={<CircleDollarSign className="w-3 h-3" />}
                    label="Amount Paid"
                    value={formatAmount(entry.amount_paid)}
                    tone="primary"
                />
                <LedgerFact
                    icon={<CalendarDays className="w-3 h-3" />}
                    label="Date Applied"
                    value={formatLedgerDate(entry.date_paid)}
                />
            </div>

            <div className="grid grid-cols-2 gap-3">
                <LedgerFact
                    label="Term of Contract — Beginning"
                    value={entry.term_begin || 'N/A'}
                />
                <LedgerFact
                    label="Term of Contract — Termination"
                    value={entry.term_end || 'N/A'}
                />
            </div>

            <LedgerFact label="Informant" value={entry.informant_name || 'N/A'} />
            <p className="text-[11px] text-muted-fg -mt-2 pl-3">{getInformantAddress(entry)}</p>

            {entry.remarks && (
                <div className="bg-muted border border-border rounded-md p-3">
                    <span className="text-muted-fg text-[10px] uppercase tracking-wider block">
                        Remarks
                    </span>
                    <span className="block text-foreground mt-1 italic break-words">
                        {entry.remarks}
                    </span>
                </div>
            )}
        </AdminModal>
    );
}

/** Deletion removes the whole row, including its registry link — warn clearly. */
export function LedgerDeleteModal({
    onConfirm,
    onClose,
    deleting,
}: {
    onConfirm: () => void;
    onClose: () => void;
    deleting: boolean;
}) {
    return (
        <AdminModal
            title="Delete ledger entry?"
            subtitle="This cannot be undone"
            icon={<NotebookText className="w-4 h-4" />}
            iconTone="danger"
            onClose={onClose}
            maxWidth="sm"
            footer={
                <div className="flex items-center gap-3">
                    <AdminButton variant="ghost" onClick={onClose} className="flex-1">
                        Cancel
                    </AdminButton>
                    <AdminButton
                        variant="danger"
                        onClick={onConfirm}
                        disabled={deleting}
                        className="flex-1"
                    >
                        {deleting ? 'Deleting...' : 'Delete Permanently'}
                    </AdminButton>
                </div>
            }
        >
            <p className="text-xs leading-relaxed text-muted-fg">
                This permanently removes the entire record — including its deceased data on the
                registry. Consider editing the entry instead.
            </p>
        </AdminModal>
    );
}