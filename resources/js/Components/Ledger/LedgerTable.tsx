import React from 'react';
import { Edit, Eye, FileSpreadsheet, Trash2 } from 'lucide-react';
import type { Burial } from '@/types';
import {
    AdminEmptyState,
    AdminSkeleton,
    AdminTableBody,
    AdminTd,
    AdminTh,
    AdminTr,
} from '@/Components/Admin/AdminUi';
import { formatAmount, formatLedgerDate, getTombLabel } from './ledgerForm';

interface LedgerTableProps {
    entries: Burial[];
    loading: boolean;
    asOfLabel: string;
    onView: (entry: Burial) => void;
    onEdit: (entry: Burial) => void;
    onDelete: (entry: Burial) => void;
}

/**
 * The ledger grid.
 *
 * Desktop keeps the official two-tier header (grouped "Term of Contract" /
 * "Informant" columns over their sub-fields) because that shape mirrors the
 * printed ledger book. Mobile collapses each row to a stacked card, since an
 * 11-column financial table cannot be read on a phone.
 */
export default function LedgerTable({
    entries,
    loading,
    asOfLabel,
    onView,
    onEdit,
    onDelete,
}: LedgerTableProps) {
    if (loading) {
        return (
            <div className="p-12 space-y-3">
                <p className="text-center text-[11px] text-muted-fg">Syncing ledger records...</p>
                <AdminSkeleton className="h-10 w-full" />
                <AdminSkeleton className="h-10 w-full" />
                <AdminSkeleton className="h-10 w-full" />
            </div>
        );
    }

    if (entries.length === 0) {
        return (
            <AdminEmptyState
                icon={FileSpreadsheet}
                title="No ledger entries match the active criteria."
                description="Refine your search or filter options."
            />
        );
    }

    return (
        <>
            <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[1100px] border-collapse">
                    <thead>
                        {/* Title row */}
                        <tr className="bg-primary text-primary-fg">
                            <th
                                colSpan={11}
                                className="p-3 pl-6 text-center text-[11px] font-extrabold tracking-[0.2em] uppercase"
                            >
                                Municipal Cemetery — Lot Rental Ledger
                                <span className="ml-4 font-semibold tracking-normal normal-case opacity-70">
                                    As of {asOfLabel}
                                </span>
                            </th>
                        </tr>
                        {/* Grouped header */}
                        <tr className="bg-muted/70 text-muted-fg uppercase text-[10px] tracking-wider border-b border-border font-bold">
                            <th rowSpan={2} className="p-3 pl-6 align-middle">
                                Official Receipt No.
                            </th>
                            <th rowSpan={2} className="p-3 align-middle text-right">
                                Amount Paid
                            </th>
                            <th colSpan={2} className="p-3 align-middle text-center">
                                Term of Contract
                            </th>
                            <th colSpan={5} className="p-3 align-middle text-center">
                                Informant
                            </th>
                            <th rowSpan={2} className="p-3 align-middle">
                                Rem
                            </th>
                            <th rowSpan={2} className="p-3 align-middle text-right pr-6">
                                Actions
                            </th>
                        </tr>
                        {/* Sub-header */}
                        <tr className="bg-muted/70 text-muted-fg uppercase text-[10px] tracking-wider border-b border-border font-bold">
                            <th className="p-3 text-center">Beginning</th>
                            <th className="p-3 text-center">Termination</th>
                            <th className="p-3 text-center">Name</th>
                            <th className="p-3 text-center">No.</th>
                            <th className="p-3 text-center">Street</th>
                            <th className="p-3 text-center">Brgy</th>
                            <th className="p-3 text-center">Town</th>
                        </tr>
                    </thead>
                    <AdminTableBody>
                        {entries.map((b) => (
                            <AdminTr key={b.id}>
                                <AdminTd className="pl-6 whitespace-nowrap">
                                    <span className="font-mono text-foreground">
                                        {b.receipt_number || '—'}
                                    </span>
                                    <span className="block text-[10px] text-muted-fg mt-0.5">
                                        {b.deceased_name || '—'} • {getTombLabel(b)}
                                    </span>
                                </AdminTd>
                                <AdminTd className="text-right font-bold text-foreground whitespace-nowrap">
                                    {formatAmount(b.amount_paid)}
                                </AdminTd>
                                <AdminTd className="text-muted-fg whitespace-nowrap">
                                    {b.term_begin || '—'}
                                </AdminTd>
                                <AdminTd className="text-muted-fg whitespace-nowrap">
                                    {b.term_end || '—'}
                                </AdminTd>
                                <AdminTd className="text-foreground whitespace-nowrap">
                                    {b.informant_name || '—'}
                                </AdminTd>
                                <AdminTd className="text-muted-fg whitespace-nowrap">
                                    {b.informant_address_no || '—'}
                                </AdminTd>
                                <AdminTd className="text-muted-fg whitespace-nowrap">
                                    {b.informant_address_street || '—'}
                                </AdminTd>
                                <AdminTd className="text-muted-fg whitespace-nowrap">
                                    {b.informant_address_brgy || '—'}
                                </AdminTd>
                                <AdminTd className="text-muted-fg whitespace-nowrap">
                                    {b.informant_address_town || '—'}
                                </AdminTd>
                                <AdminTd
                                    className="text-muted-fg max-w-[160px] truncate italic"
                                    title={b.remarks || ''}
                                >
                                    {b.remarks || '—'}
                                </AdminTd>
                                <AdminTd className="text-right pr-6 whitespace-nowrap">
                                    <RowActions
                                        onView={() => onView(b)}
                                        onEdit={() => onEdit(b)}
                                        onDelete={() => onDelete(b)}
                                    />
                                </AdminTd>
                            </AdminTr>
                        ))}
                    </AdminTableBody>
                </table>
            </div>

            <div className="md:hidden divide-y divide-border">
                {entries.map((b) => (
                    <div key={b.id} className="px-4 py-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                                <span className="font-mono font-bold text-foreground text-xs block truncate">
                                    {b.receipt_number || 'No OR'}
                                </span>
                                <span className="font-semibold text-primary text-xs block truncate">
                                    {b.deceased_name || '—'}
                                </span>
                                <span className="text-[11px] text-muted-fg font-mono block truncate">
                                    {getTombLabel(b)}
                                </span>
                            </div>
                            <span className="font-display font-bold text-foreground text-xs shrink-0">
                                {formatAmount(b.amount_paid)}
                            </span>
                        </div>

                        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                            <div className="space-y-0.5 min-w-0">
                                <span className="text-muted-fg uppercase tracking-wider text-[9px] font-bold block">
                                    Contract
                                </span>
                                <span className="block text-foreground">
                                    Applied: {formatLedgerDate(b.date_paid)}
                                </span>
                                <span className="block text-foreground">
                                    Term: {b.term_begin || '—'} → {b.term_end || '—'}
                                </span>
                            </div>
                            <div className="space-y-0.5 min-w-0">
                                <span className="text-muted-fg uppercase tracking-wider text-[9px] font-bold block">
                                    Informant
                                </span>
                                <span className="block text-foreground truncate">
                                    {b.informant_name || '—'}
                                </span>
                                <span className="block text-foreground truncate">
                                    {[b.informant_address_brgy, b.informant_address_town]
                                        .filter(Boolean)
                                        .join(', ') || '—'}
                                </span>
                            </div>
                        </div>

                        {b.remarks && (
                            <p
                                className="text-[11px] text-muted-fg italic leading-snug truncate"
                                title={b.remarks}
                            >
                                {b.remarks}
                            </p>
                        )}

                        <RowActions
                            onView={() => onView(b)}
                            onEdit={() => onEdit(b)}
                            onDelete={() => onDelete(b)}
                        />
                    </div>
                ))}
            </div>
        </>
    );
}

function RowActions({
    onView,
    onEdit,
    onDelete,
}: {
    onView: () => void;
    onEdit: () => void;
    onDelete: () => void;
}) {
    return (
        <div className="flex items-center gap-1.5">
            <RowAction label="View entry details" onClick={onView} icon={<Eye className="w-3.5 h-3.5" />} />
            <RowAction
                label="Edit ledger entry"
                onClick={onEdit}
                icon={<Edit className="w-3.5 h-3.5" />}
                tone="warning"
            />
            <RowAction
                label="Delete entry"
                onClick={onDelete}
                icon={<Trash2 className="w-3.5 h-3.5" />}
                tone="danger"
            />
        </div>
    );
}

function RowAction({
    label,
    onClick,
    icon,
    tone = 'default',
}: {
    label: string;
    onClick: () => void;
    icon: React.ReactNode;
    tone?: 'default' | 'warning' | 'danger';
}) {
    const tones = {
        default: 'text-muted-fg hover:text-primary hover:bg-primary/10',
        warning: 'text-muted-fg hover:text-secondary-fg hover:bg-secondary/20',
        danger: 'text-muted-fg hover:text-destructive hover:bg-destructive/10',
    } as const;

    return (
        <button
            type="button"
            onClick={onClick}
            title={label}
            aria-label={label}
            className={`p-1.5 rounded-md inline-flex cursor-pointer ${tones[tone]}`}
        >
            {icon}
        </button>
    );
}