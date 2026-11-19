import React from 'react';
import { AlertTriangle, FileText, Lock, Mail, MailCheck, MapPin } from 'lucide-react';
import type { Contract } from '@/types';
import { formatClientName } from '@/lib/clientFormat';
import { formatDateOnly, parseDateOnly } from '@/lib/dateFormat';
import { formatPeso } from '@/lib/money';
import PaginationRow from '@/Components/Reports/PaginationRow';

const TERM_STATUS_CONFIG: Record<string, { label: string; className: string }> = {
    active: { label: 'Active', className: 'bg-success/10 text-success border-success/25' },
    expiring_soon: { label: 'Expiring Soon', className: 'bg-secondary/10 text-secondary-fg border-secondary/40' },
    expired: { label: 'Expired', className: 'bg-destructive/10 text-destructive border-destructive/25' },
    renewed: { label: 'Renewed', className: 'bg-primary/10 text-primary border-primary/25' },
};

const REMINDER_STAGE_LABEL: Record<string, string> = {
    renewal: '30-day',
    renewal_expires_today: 'Expiration day',
    renewal_overdue: 'Overdue',
};

/** Renewal-tab only: tells the Cemetery Admin whether the reminder email actually went out. */
function RenewalEmailChip({ contract }: { contract: Contract }) {
    const notice = contract.renewal_email;
    const base = 'inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider border';

    if (!notice) {
        return (
            <span className={`${base} bg-muted text-muted-fg border-border`}>
                <Mail className="w-2.5 h-2.5" />
                No email sent yet
            </span>
        );
    }

    const sentAt = new Date(notice.sent_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
    const stage = REMINDER_STAGE_LABEL[notice.type] ?? notice.type;

    if (notice.status === 'failed') {
        return (
            <span className={`${base} bg-destructive/10 text-destructive border-destructive/25`} title={`Last ${stage} reminder on ${sentAt} failed to send.`}>
                <Mail className="w-2.5 h-2.5" />
                Email failed · {stage} · {sentAt}
            </span>
        );
    }

    if (!notice.email_on_file) {
        return (
            <span className={`${base} bg-secondary/10 text-secondary-fg border-secondary/40`} title={`Reminder recorded on ${sentAt}, but the client has no email address on file — nothing was delivered.`}>
                <Mail className="w-2.5 h-2.5" />
                No email on file · {stage} · {sentAt}
            </span>
        );
    }

    return (
        <span className={`${base} bg-success/10 text-success border-success/25`} title={`The ${stage} reminder was emailed on ${sentAt}.`}>
            <MailCheck className="w-2.5 h-2.5" />
            Email sent · {stage} · {sentAt}
        </span>
    );
}

/**
 * End-term attention state: countdown chip label/colors plus the styling for
 * the "Ends" date itself — rose at/after expiry, amber within 30 days, so an
 * Cemetery Admin can spot rows needing action now without reading the chip.
 */
function termCountdown(expirationDate?: string): { label: string; className: string; days: number | null; endClassName: string } {
    const expires = parseDateOnly(expirationDate);
    if (!expires) {
        return {
            label: 'No expiration',
            className: 'bg-muted text-muted-fg border-border',
            days: null,
            endClassName: 'text-muted-fg',
        };
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days = Math.round((expires.getTime() - today.getTime()) / 86_400_000);

    if (days < 0) {
        return {
            label: `${-days} day${days === -1 ? '' : 's'} overdue`,
            className: 'bg-destructive/10 text-destructive border-destructive/25',
            days,
            endClassName: 'text-destructive font-extrabold',
        };
    }
    if (days === 0) {
        return {
            label: 'Expires today',
            className: 'bg-destructive/10 text-destructive border-destructive/25',
            days,
            endClassName: 'text-destructive font-extrabold',
        };
    }
    if (days <= 30) {
        return {
            label: `Expires in ${days} day${days === 1 ? '' : 's'}`,
            className: 'bg-secondary/10 text-secondary-fg border-secondary/40',
            days,
            endClassName: 'text-secondary-fg font-bold',
        };
    }
    return {
        label: `${days} days remaining`,
        className: 'bg-muted text-muted-fg border-border',
        days,
        endClassName: 'text-foreground font-semibold',
    };
}

type RenewalAction =
    | { kind: 'renew'; label: string }
    | { kind: 'locked'; label: string }
    | { kind: 'workflow'; label: string };

/**
 * Single decision point for the Eligibility + Action columns — both read the
 * server-computed `can_renew` / `renewal_available_at` fields; nothing here
 * re-derives eligibility. Order: eligible → Process Renewal; date-locked →
 * Locked until; otherwise the contract still needs its workflow.
 */
function renewalAction(contract: Contract): RenewalAction {
    if (contract.can_renew) {
        return { kind: 'renew', label: 'Process Renewal' };
    }
    if (contract.renewal_available_at && contract.renewal_available_at > new Date().toISOString().slice(0, 10)) {
        return { kind: 'locked', label: `Locked until ${formatDateOnly(contract.renewal_available_at)}` };
    }
    return { kind: 'workflow', label: 'Open Contract' };
}

function eligibilityBadge(action: RenewalAction) {
    switch (action.kind) {
        case 'renew':
            return (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-success/10 text-success border-success/25">
                    Ready to renew
                </span>
            );
        case 'locked':
            return (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-muted text-muted-fg border-border" title="The 10-year ordinance gate has not opened yet.">
                    <Lock className="w-2.5 h-2.5" />
                    {action.label}
                </span>
            );
        default:
            return (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border bg-secondary/10 text-secondary-fg border-secondary/40" title="Finish the contract workflow (approved or released) before renewing.">
                    In contract workflow
                </span>
            );
    }
}

interface RenewalsTableProps {
    contracts: Contract[];
    loading: boolean;
    /** Paginated window of the renewal set; renders the pinned pager when given. */
    meta?: { current_page: number; per_page: number; total: number };
    onPageChange?: (page: number) => void;
    /** Overrides the default empty-state copy (e.g. when a filter/search narrowed the rows). */
    emptyMessage?: string;
    /** Row click / Process Renewal: open the RenewalPanel. */
    onOpen: (contract: Contract) => void;
    /** Escape hatch for workflow-stage rows: open the full Contract Workspace. */
    onOpenContract: (contract: Contract) => void;
}

export default function RenewalsTable({ contracts, loading, meta, onPageChange, emptyMessage, onOpen, onOpenContract }: RenewalsTableProps) {
    if (loading && contracts.length === 0) {
        return (
            <div className="bg-card border border-border/80 rounded-md shadow-sm">
                <div className="p-16 text-center text-muted-fg text-xs">
                    <div className="h-8 w-8 rounded-lg bg-muted mx-auto mb-3" />
                    <p className="font-semibold text-muted-fg">Loading renewals...</p>
                </div>
            </div>
        );
    }

    if (contracts.length === 0) {
        return (
            <div className="bg-card border border-border/80 rounded-md shadow-sm">
                <div className="p-16 text-center text-muted-fg text-xs space-y-2">
                    <FileText className="w-10 h-10 text-muted-fg/40 mx-auto" />
                    <p className="font-bold text-muted-fg">{emptyMessage ?? 'No contracts need renewal right now.'}</p>
                </div>
            </div>
        );
    }

    const renderAction = (c: Contract) => {
        const action = renewalAction(c);

        if (action.kind === 'renew') {
            return (
                <button
                    onClick={(e) => { e.stopPropagation(); onOpen(c); }}
                    className="bg-primary hover:bg-primary text-white font-bold px-3 py-1.5 rounded-md text-[11px] cursor-pointer shadow-sm"
                >
                    Process Renewal
                </button>
            );
        }

        if (action.kind === 'locked') {
            return (
                <button
                    disabled
                    title="The 10-year ordinance gate re-opens on this date."
                    className="bg-muted text-muted-fg font-bold px-3 py-1.5 rounded-md text-[11px] border border-border cursor-not-allowed inline-flex items-center gap-1"
                >
                    <Lock className="w-3 h-3" />
                    {action.label}
                </button>
            );
        }

        return (
            <button
                onClick={(e) => { e.stopPropagation(); onOpenContract(c); }}
                className="bg-card hover:bg-muted text-muted-fg font-bold px-3 py-1.5 rounded-md text-[11px] border border-border cursor-pointer shadow-sm"
            >
                Open Contract
            </button>
        );
    };

    return (
        <div className={`flex-1 min-h-0 flex flex-col bg-card border border-border/80 rounded-md shadow-sm overflow-hidden ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
            {/* Desktop table + mobile cards share one inner scroller so the header row can stick */}
            <div className="flex-1 min-h-0 overflow-auto">
                <table className="hidden md:table w-full text-left text-xs text-muted-fg font-semibold">
                    <thead className="bg-muted text-muted-fg uppercase text-[10px] tracking-wider font-bold">
                        <tr>
                            <th className="p-4 pl-6 sticky top-0 z-10 bg-muted border-b border-border">Client / Plot</th>
                            <th className="p-4 sticky top-0 z-10 bg-muted border-b border-border">Term</th>
                            <th className="p-4 sticky top-0 z-10 bg-muted border-b border-border">Renewal Fee</th>
                            <th className="p-4 sticky top-0 z-10 bg-muted border-b border-border">Eligibility</th>
                            <th className="p-4 sticky top-0 z-10 bg-muted border-b border-border">Reminder</th>
                            <th className="p-4 text-right pr-6 sticky top-0 z-10 bg-muted border-b border-border">Action</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                        {contracts.map((c) => {
                            const countdown = termCountdown(c.expiration_date);
                            const needsAttention = countdown.days !== null && countdown.days <= 0;
                            const action = renewalAction(c);
                            const plotAssigned = Boolean(c.plot_id || c.plot);

                            return (
                                <tr
                                    key={c.id}
                                    className="hover:bg-muted/50 cursor-pointer"
                                    onClick={() => onOpen(c)}
                                >
                                    <td className="p-4 pl-6">
                                        <div className="font-bold text-foreground text-sm">{formatClientName(c.client) || 'N/A'}</div>
                                        <span className="block text-[9px] font-mono text-muted-fg">{c.contract_number}</span>
                                        <div className="flex items-center gap-1.5 text-primary mt-1">
                                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                                            {plotAssigned ? (
                                                <span className="font-bold text-[11px]">Lot #{c.plot?.plot_number} (Sec {c.plot?.section})</span>
                                            ) : (
                                                <span className="italic text-secondary-fg font-medium text-[11px]">Not Assigned</span>
                                            )}
                                        </div>
                                    </td>
                                    <td className="p-4 space-y-1">
                                        <span className={`inline-block px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider border ${TERM_STATUS_CONFIG[c.term_status ?? '']?.className || 'bg-muted text-muted-fg border-border'}`}>
                                            {TERM_STATUS_CONFIG[c.term_status ?? '']?.label ?? c.term_status ?? '—'}
                                        </span>
                                        <div className="flex items-baseline gap-1.5 text-[10px]">
                                            <span className="w-9 shrink-0 uppercase tracking-wider text-[9px] font-bold text-muted-fg">Begins</span>
                                            <span className="text-muted-fg font-semibold">{formatDateOnly(c.commencement_date)}</span>
                                        </div>
                                        <div className="flex items-baseline gap-1.5 text-[10px]">
                                            <span className="w-9 shrink-0 uppercase tracking-wider text-[9px] font-bold text-muted-fg">Ends</span>
                                            <span className={countdown.endClassName}>{formatDateOnly(c.expiration_date)}</span>
                                        </div>
                                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider border ${countdown.className}`}>
                                            {needsAttention && <AlertTriangle className="w-3 h-3" />}
                                            {countdown.label}
                                        </span>
                                    </td>
                                    <td className="p-4">
                                        <div className="text-foreground font-bold">
                                            {c.renewal_fee != null ? formatPeso(c.renewal_fee) : '—'}
                                        </div>
                                        <div className="text-[10px] font-medium text-muted-fg">10-year ordinance term</div>
                                    </td>
                                    <td className="p-4">{eligibilityBadge(action)}</td>
                                    <td className="p-4"><RenewalEmailChip contract={c} /></td>
                                    <td className="p-4 text-right pr-6 whitespace-nowrap">{renderAction(c)}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>

                {/* Mobile cards */}
                <div className="md:hidden divide-y divide-border">
                {contracts.map((c) => {
                    const countdown = termCountdown(c.expiration_date);
                    const needsAttention = countdown.days !== null && countdown.days <= 0;
                    const action = renewalAction(c);

                    return (
                        <div key={`m-${c.id}`} className="p-4 space-y-2 cursor-pointer" onClick={() => onOpen(c)}>
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="font-bold text-foreground text-sm">{formatClientName(c.client) || 'N/A'}</div>
                                    <span className="block text-[9px] font-mono text-muted-fg">{c.contract_number}</span>
                                    <div className="text-[11px] font-bold text-primary mt-0.5">
                                        Lot #{c.plot?.plot_number ?? '—'} (Sec {c.plot?.section ?? '—'})
                                    </div>
                                </div>
                                <span className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider border ${countdown.className}`}>
                                    {needsAttention && <AlertTriangle className="w-3 h-3" />}
                                    {countdown.label}
                                </span>
                            </div>
                            <div className="space-y-0.5 text-[10px]">
                                <div className="flex items-baseline gap-1.5">
                                    <span className="w-9 shrink-0 uppercase tracking-wider text-[9px] font-bold text-muted-fg">Begins</span>
                                    <span className="text-muted-fg font-semibold">{formatDateOnly(c.commencement_date)}</span>
                                </div>
                                <div className="flex items-baseline gap-1.5">
                                    <span className="w-9 shrink-0 uppercase tracking-wider text-[9px] font-bold text-muted-fg">Ends</span>
                                    <span className={countdown.endClassName}>{formatDateOnly(c.expiration_date)}</span>
                                </div>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <div className="text-foreground font-bold text-xs">
                                    {c.renewal_fee != null ? formatPeso(c.renewal_fee) : '—'}
                                    <span className="text-[10px] font-medium text-muted-fg"> renewal fee</span>
                                </div>
                                {eligibilityBadge(action)}
                            </div>
                            <div><RenewalEmailChip contract={c} /></div>
                            <div onClick={(e) => e.stopPropagation()}>
                                {action.kind === 'renew' && (
                                    <button
                                        onClick={() => onOpen(c)}
                                        className="w-full bg-primary hover:bg-primary text-white font-bold px-3 py-2 rounded-md text-[11px] cursor-pointer shadow-sm"
                                    >
                                        Process Renewal
                                    </button>
                                )}
                                {action.kind === 'locked' && (
                                    <button
                                        disabled
                                        className="w-full bg-muted text-muted-fg font-bold px-3 py-2 rounded-md text-[11px] border border-border cursor-not-allowed inline-flex items-center justify-center gap-1"
                                    >
                                        <Lock className="w-3 h-3" />
                                        {action.label}
                                    </button>
                                )}
                                {action.kind === 'workflow' && (
                                    <button
                                        onClick={() => onOpenContract(c)}
                                        className="w-full bg-card hover:bg-muted text-muted-fg font-bold px-3 py-2 rounded-md text-[11px] border border-border cursor-pointer shadow-sm"
                                    >
                                        Open Contract
                                    </button>
                                )}
                            </div>
                        </div>
                    );
                })}
                </div>
            </div>

            {meta && onPageChange && (
                <PaginationRow page={meta.current_page} pageSize={meta.per_page} total={meta.total} unit="renewals" onPageChange={onPageChange} />
            )}
        </div>
    );
}
