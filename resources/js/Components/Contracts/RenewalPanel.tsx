import React, { useCallback, useEffect, useState } from 'react';
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    ExternalLink,
    Lock,
    Mail,
    MailCheck,
    RefreshCw,
    Send,
    X,
} from 'lucide-react';
import type { Contract } from '@/types';
import { formatClientName } from '@/lib/clientFormat';
import { formatDateOnly } from '@/lib/dateFormat';
import { getApiErrorMessage } from '@/lib/apiError';
import { formatPeso } from '@/lib/money';
import RenewContractModal from './RenewContractModal';

interface RenewalReminderRow {
    type: 'renewal' | 'renewal_expires_today' | 'renewal_overdue';
    status: 'sent' | 'failed';
    sent_at: string;
    email_on_file: boolean;
}

interface RenewalPreview {
    can_renew: boolean;
    renewal_available_at: string | null;
    fee: { amount: number; breakdown: string; ordinance: string | null } | null;
    term: { begin: string | null; end: string | null; days: number | null };
    reminders: RenewalReminderRow[];
    email_on_file: boolean;
}

const REMINDER_STAGE_LABEL: Record<string, string> = {
    renewal: '30-day',
    renewal_expires_today: 'Expiration day',
    renewal_overdue: 'Overdue',
};

const REMINDER_COOLDOWN_MS = 14 * 86_400_000;

function countdownLabel(days: number | null): string | null {
    if (days === null) return null;
    if (days < 0) return `${-days} day${days === -1 ? '' : 's'} overdue`;
    if (days === 0) return 'Expires today';
    return `${days} day${days === 1 ? '' : 's'} remaining`;
}

function Section({ title, icon: Icon, children }: { title: string; icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
    return (
        <section className="p-5 border-b border-border space-y-3">
            <h3 className="text-[10px] font-extrabold uppercase tracking-wider text-muted-fg flex items-center gap-1.5">
                <Icon className="w-3.5 h-3.5" />
                {title}
            </h3>
            {children}
        </section>
    );
}

function Skeleton() {
    return <div className="h-4 w-2/3 rounded bg-muted" />;
}

interface RenewalPanelProps {
    contract: Contract;
    onClose: () => void;
    /** Escape hatch: swap this panel for the full Contract Workspace. */
    onOpenFullContract: (contract: Contract) => void;
    /** Open the new cycle a confirmed renewal created. */
    onOpenContractById: (id: string) => void;
    onListRefresh: () => void;
    onToast: (type: 'success' | 'error', message: string) => void;
}

/**
 * Renewal-management drawer (renewals redesign spec §2): term countdown,
 * server-computed eligibility, the active-ordinance fee breakdown, reminder
 * history, and the action hierarchy — Process Renewal (primary, opens the
 * existing RenewContractModal), Send Reminder (secondary, manual endpoint),
 * Open Full Contract (tertiary escape hatch to the Contract Workspace).
 */
export default function RenewalPanel({ contract, onClose, onOpenFullContract, onOpenContractById, onListRefresh, onToast }: RenewalPanelProps) {
    const [preview, setPreview] = useState<RenewalPreview | null>(null);
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [showRenewModal, setShowRenewModal] = useState(false);

    const fetchPreview = useCallback(async () => {
        setLoading(true);
        try {
            const res = await window.axios.get(`/api/contracts/${contract.id}/renewal-preview`);
            if (res.data?.success) setPreview(res.data.data as RenewalPreview);
        } catch (err) {
            onToast('error', getApiErrorMessage(err, 'Failed to load renewal details.'));
        } finally {
            setLoading(false);
        }
    }, [contract.id, onToast]);

    useEffect(() => {
        void fetchPreview();
    }, [fetchPreview]);

    const latestReminder = preview?.reminders[0] ?? null;
    const inCooldown = latestReminder
        ? Date.now() - new Date(latestReminder.sent_at).getTime() < REMINDER_COOLDOWN_MS
        : false;
    const lockedUntil = preview?.renewal_available_at
        && preview.renewal_available_at > new Date().toISOString().slice(0, 10)
        ? preview.renewal_available_at
        : null;
    const fee = preview?.fee ?? null;
    const days = preview?.term.days ?? null;

    const handleSendReminder = async () => {
        setSending(true);
        try {
            const res = await window.axios.post(`/api/contracts/${contract.id}/renewal-reminder`);
            onToast('success', res.data?.message ?? 'Renewal reminder sent.');
            onListRefresh();
            await fetchPreview();
        } catch (err) {
            onToast('error', getApiErrorMessage(err, 'Failed to send the renewal reminder.'));
        } finally {
            setSending(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={onClose}>
            <aside
                className="absolute right-0 top-0 h-full w-full max-w-lg bg-card shadow-2xl flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <header className="flex items-start justify-between gap-3 p-5 border-b border-border">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-md bg-success/10 border border-success/25 flex items-center justify-center shrink-0">
                            <RefreshCw className="w-5 h-5 text-primary" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-sm font-extrabold text-foreground">Renew Lease</h2>
                            <p className="text-[11px] font-mono text-muted-fg truncate">{contract.contract_number}</p>
                            <p className="text-[11px] font-semibold text-muted-fg truncate">{formatClientName(contract.client) || 'N/A'}</p>
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        aria-label="Close renewal panel"
                        className="p-2 rounded-md hover:bg-muted text-muted-fg hover:text-muted-fg cursor-pointer shrink-0"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </header>

                <div className="flex-1 overflow-y-auto">
                    {/* Term & countdown */}
                    <Section title="Term" icon={Clock}>
                        {loading && !preview ? <Skeleton /> : (
                            <>
                                <div className="text-xs font-semibold text-muted-fg">
                                    {formatDateOnly(preview?.term.begin ?? contract.commencement_date)}
                                    {' → '}
                                    {formatDateOnly(preview?.term.end ?? contract.expiration_date)}
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider border ${
                                        days !== null && days <= 0
                                            ? 'bg-destructive/10 text-destructive border-destructive/25'
                                            : days !== null && days <= 30
                                                ? 'bg-secondary/10 text-secondary-fg border-secondary/40'
                                                : 'bg-muted text-muted-fg border-border'
                                    }`}>
                                        {countdownLabel(days) ?? 'No expiration'}
                                    </span>
                                    {contract.term_status && (
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-fg">
                                            term: {contract.term_status.replace('_', ' ')}
                                        </span>
                                    )}
                                </div>
                            </>
                        )}
                    </Section>

                    {/* Eligibility (server-computed — never derived here) */}
                    <Section title="Eligibility" icon={preview?.can_renew ? CheckCircle2 : Lock}>
                        {loading && !preview ? <Skeleton /> : preview?.can_renew ? (
                            <div className="flex items-center gap-2 text-primary">
                                <CheckCircle2 className="w-4 h-4" />
                                <span className="font-bold text-xs">Ready to renew</span>
                            </div>
                        ) : lockedUntil ? (
                            <div className="space-y-1.5">
                                <div className="flex items-center gap-2 text-muted-fg">
                                    <Lock className="w-4 h-4" />
                                    <span className="font-bold text-xs">Locked until {formatDateOnly(lockedUntil)}</span>
                                </div>
                                <p className="text-[11px] text-muted-fg font-medium">
                                    The 10-year ordinance gate re-opens on {formatDateOnly(lockedUntil)}. Renewal is not available before this date.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-1.5">
                                <div className="flex items-center gap-2 text-secondary-fg">
                                    <AlertTriangle className="w-4 h-4" />
                                    <span className="font-bold text-xs">Not yet eligible</span>
                                </div>
                                <p className="text-[11px] text-muted-fg font-medium">
                                    Renewal opens for approved or released contracts. Finish the contract workflow first.
                                </p>
                                <button
                                    onClick={() => onOpenFullContract(contract)}
                                    className="text-[11px] font-bold text-primary hover:text-primary underline underline-offset-2 cursor-pointer"
                                >
                                    Open Contract Workspace
                                </button>
                            </div>
                        )}
                    </Section>

                    {/* Renewal fee */}
                    <Section title="Renewal Fee" icon={RefreshCw}>
                        {loading && !preview ? <Skeleton /> : fee ? (
                            <div className="space-y-1.5">
                                <div className="text-xl font-extrabold text-foreground">
                                    {formatPeso(fee.amount)}
                                </div>
                                <p className="text-[11px] font-semibold text-muted-fg">{fee.breakdown}</p>
                                {fee.ordinance && (
                                    <span className="inline-flex px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider border bg-muted text-muted-fg border-border">
                                        Ordinance: {fee.ordinance}
                                    </span>
                                )}
                            </div>
                        ) : (
                            <p className="text-xs font-semibold text-muted-fg">No fee on file — plot not assigned.</p>
                        )}
                    </Section>

                    {/* Reminder history */}
                    <Section title="Reminder History" icon={Mail}>
                        {loading && !preview ? <Skeleton /> : (preview?.reminders.length ?? 0) === 0 ? (
                            <p className="text-xs font-semibold text-muted-fg">No reminders sent yet.</p>
                        ) : (
                            <ul className="space-y-2">
                                {preview?.reminders.map((row) => {
                                    const sentAt = new Date(row.sent_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
                                    const stage = REMINDER_STAGE_LABEL[row.type] ?? row.type;
                                    return (
                                        <li key={`${row.type}-${row.sent_at}`} className="flex items-center justify-between gap-2 text-[11px]">
                                            <span className="font-bold text-foreground">{stage} reminder</span>
                                            <span className="flex items-center gap-1.5 font-semibold text-muted-fg">
                                                {sentAt}
                                                {row.status === 'failed' ? (
                                                    <span className="inline-flex items-center gap-1 text-destructive font-bold"><Mail className="w-3 h-3" />Failed</span>
                                                ) : !row.email_on_file ? (
                                                    <span className="inline-flex items-center gap-1 text-secondary-fg font-bold" title="Reminder recorded, but the client has no email on file.">
                                                        <Mail className="w-3 h-3" />No email
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 text-success font-bold"><MailCheck className="w-3 h-3" />Sent</span>
                                                )}
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </Section>
                </div>

                {/* Actions */}
                <footer className="p-5 border-t border-border bg-muted space-y-2">
                    <button
                        onClick={() => setShowRenewModal(true)}
                        disabled={!preview?.can_renew}
                        className={`w-full font-bold px-4 py-2.5 rounded-md text-xs flex items-center justify-center gap-2 shadow-sm ${
                            preview?.can_renew
                                ? 'bg-primary hover:bg-primary text-white cursor-pointer '
                                : 'bg-border text-muted-fg cursor-not-allowed'
                        }`}
                    >
                        <RefreshCw className="w-4 h-4" />
                        Process Renewal
                    </button>
                    {lockedUntil && (
                        <p className="text-[10px] font-semibold text-muted-fg text-center">
                            Renewal re-opens on {formatDateOnly(lockedUntil)}.
                        </p>
                    )}
                    <button
                        onClick={() => { void handleSendReminder(); }}
                        disabled={sending || loading || !preview?.email_on_file || inCooldown}
                        className={`w-full font-bold px-4 py-2.5 rounded-md text-xs flex items-center justify-center gap-2 border ${
                            !preview?.email_on_file || inCooldown || loading
                                ? 'bg-card text-muted-fg border-border cursor-not-allowed'
                                : sending
                                    ? 'bg-card text-primary border-primary/30 cursor-wait'
                                    : 'bg-card hover:bg-success/10 text-success border-success/30 cursor-pointer'
                        }`}
                    >
                        <Send className="w-4 h-4" />
                        {sending ? 'Sending…' : inCooldown ? 'Reminder recently sent' : 'Send Reminder'}
                    </button>
                    {!loading && preview && !preview.email_on_file && (
                        <p className="text-[10px] font-semibold text-secondary-fg text-center">
                            No email on file — add a client email address before sending reminders.
                        </p>
                    )}
                    {inCooldown && latestReminder && (
                        <p className="text-[10px] font-semibold text-muted-fg text-center">
                            Last reminder {formatDateOnly(latestReminder.sent_at)} — cooldown blocks another send for 14 days.
                        </p>
                    )}
                    <button
                        onClick={() => onOpenFullContract(contract)}
                        className="w-full font-bold px-4 py-2 rounded-md text-[11px] text-muted-fg hover:text-foreground hover:bg-card flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Full Contract
                    </button>
                </footer>

                {/* Existing renewal flow (term preview, payment, deceased) */}
                {showRenewModal && (
                    <RenewContractModal
                        contract={contract}
                        onClose={() => setShowRenewModal(false)}
                        onRenewed={(message, documentEmail, newContractId) => {
                            setShowRenewModal(false);
                            onListRefresh();
                            onClose();
                            onOpenContractById(newContractId);
                            if (documentEmail?.status === 'failed') {
                                onToast('error', `${message} The PDF copy could not be emailed to the client.`);
                            } else if (documentEmail?.status === 'no_email') {
                                onToast('success', `${message} No email on file for the client, so no PDF copy was sent.`);
                            } else {
                                onToast('success', message);
                            }
                        }}
                        onError={(message) => onToast('error', message)}
                    />
                )}
            </aside>
        </div>
    );
}
