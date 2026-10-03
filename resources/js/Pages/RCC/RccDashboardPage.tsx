import React, { useEffect, useState } from 'react';
import {
    AlertTriangle,
    ArrowUpRight,
    BadgeCheck,
    Briefcase,
    CalendarDays,
    CheckCircle2,
    ClipboardCheck,
    CreditCard,
    FileCheck2,
    FilePlus2,
    Inbox,
    MapPinned,
    MessageSquare,
    Wallet,
} from 'lucide-react';
import { router } from '@inertiajs/react';
import type { ReactNode } from 'react';
import RccLayout from '@/Layouts/RccLayout';
import NextActionBadge from '@/Components/Contracts/NextActionBadge';

interface NextAction {
    key: string;
    label: string;
    description: string;
    icon: string;
    color: string;
}

interface QueueContract {
    id: string;
    contract_number: string | null;
    client_name: string | null;
    plot_number: string | null;
    status: string;
    total_amount: number;
    balance_remaining: number;
    is_imported: boolean;
    next_action: NextAction | null;
}

interface RccQueue {
    key: string;
    label: string;
    description: string;
    severity: 'urgent' | 'today' | 'next';
    count: number;
    contracts: QueueContract[];
}

interface RccSummary {
    needsAction: number;
    awaitingPlot: number;
    awaitingPayment: number;
    awaitingApproval: number;
    readyForRelease: number;
    renewalsDue: number;
    totalContracts: number;
    releasedContracts: number;
    cancelledContracts: number;
    totalPlots: number;
    availablePlots: number;
    occupiedPlots: number;
    fullPlots: number;
    occupancyRate: number;
    totalRevenue: number;
    collectedThisMonth: number;
    outstandingBalance: number;
    totalPayments: number;
    scheduledBurials: number;
    completedBurials: number;
    upcomingBurials: number;
    pendingInquiries: number;
    openInquiries: number;
    installmentsDue: number;
    importedUnassigned: number;
}

interface Interment {
    id: string;
    deceased_name: string | null;
    burial_date: string | null;
    plot_number: string | null;
    section: string | null;
    burial_status: string;
}

interface PendingInquiry {
    id: string;
    full_name: string;
    contact_number: string | null;
    cemetery_name: string | null;
    created_at: string | null;
}

interface ActivityRow {
    id: string;
    action: string;
    module: string;
    description: string;
    user_email: string | null;
    risk_level: string | null;
    created_at: string | null;
}

interface RccDashboardPayload {
    summary: RccSummary;
    queues: RccQueue[];
    mostUrgent: QueueContract[];
    upcomingInterments: Interment[];
    pendingInquiries: PendingInquiry[];
    recentActivity: ActivityRow[];
}

const peso = (value: number): string => `₱${Number(value ?? 0).toLocaleString('en-PH')}`;

const parseDate = (value: string | null): Date | null => {
    if (!value) return null;
    const parsed = new Date(value.replace(' ', 'T'));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const shortDate = (value: string | null): string => {
    const parsed = parseDate(value);
    return parsed ? parsed.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
};

const dateTime = (value: string | null): string => {
    const parsed = parseDate(value);
    return parsed ? parsed.toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
};

const severityClass = (severity: RccQueue['severity']): string => {
    if (severity === 'urgent') return 'bg-destructive/10 text-destructive';
    if (severity === 'today') return 'bg-secondary/20 text-secondary-fg';
    return 'bg-muted text-muted-fg';
};

export default function RccDashboardPage() {
    const [data, setData] = useState<RccDashboardPayload | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [expandedQueue, setExpandedQueue] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;

        const load = async () => {
            setLoading(true);
            setError(null);
            try {
                const res = await window.axios.get('/api/rcc/dashboard');
                if (cancelled) return;
                if (res.data?.success) {
                    setData(res.data.data as RccDashboardPayload);
                } else {
                    setError('The dashboard service returned an unexpected response.');
                }
            } catch (err) {
                if (cancelled) return;
                const status = (err as { response?: { status?: number } }).response?.status;
                setError(
                    status === 403
                        ? 'You do not have permission to view this dashboard.'
                        : 'Could not load dashboard metrics. Check your connection and retry.',
                );
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        void load();
        return () => {
            cancelled = true;
        };
    }, []);

    if (loading) {
        // Static skeletons — no pulsing, no spinner. Calm by default.
        return (
            <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
                <div className="h-16 w-64 rounded-md bg-muted" />
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="h-28 rounded-lg bg-muted" />
                    ))}
                </div>
                <div className="h-72 rounded-lg bg-muted" />
            </div>
        );
    }

    if (error || !data) {
        return (
            <div className="flex flex-col items-center justify-center py-24 text-center space-y-3">
                <AlertTriangle className="w-8 h-8 text-destructive" />
                <p className="text-sm font-semibold text-foreground">Dashboard unavailable</p>
                <p className="text-xs text-muted-fg max-w-sm">{error}</p>
                <button
                    onClick={() => window.location.reload()}
                    className="mt-2 px-4 py-2 rounded-md bg-primary hover:bg-primary-dark text-primary-fg text-xs font-bold cursor-pointer"
                >
                    Retry
                </button>
            </div>
        );
    }

    const { summary, queues, mostUrgent, upcomingInterments, pendingInquiries, recentActivity } = data;

    const activeQueues = queues.filter((queue) => queue.count > 0);
    const totalQueued = activeQueues.reduce((sum, queue) => sum + queue.count, 0);

    const kpis = [
        {
            label: 'Needs Action',
            value: summary.needsAction,
            detail: 'Contracts not yet finalised',
            icon: ClipboardCheck,
            attention: summary.needsAction > 0,
        },
        {
            label: 'Awaiting Plot',
            value: summary.awaitingPlot,
            detail: 'No cemetery plot assigned',
            icon: MapPinned,
            attention: summary.awaitingPlot > 0,
        },
        {
            label: 'Awaiting Payment',
            value: summary.awaitingPayment,
            detail: 'Balance outstanding',
            icon: CreditCard,
            attention: summary.awaitingPayment > 0,
        },
        {
            label: 'Awaiting Approval',
            value: summary.awaitingApproval,
            detail: 'Treasurer or mayor signature',
            icon: FileCheck2,
            attention: summary.awaitingApproval > 0,
        },
        {
            label: 'Ready for Release',
            value: summary.readyForRelease,
            detail: 'Approved, awaiting issue',
            icon: CheckCircle2,
            attention: summary.readyForRelease > 0,
        },
        {
            label: 'Renewals Due',
            value: summary.renewalsDue,
            detail: 'Renewal period available',
            icon: CalendarDays,
            attention: summary.renewalsDue > 0,
        },
    ];

    const quickActions = [
        { label: 'New Contract', to: '/rcc/contracts/create', icon: FilePlus2, primary: true },
        { label: 'Assign Plot', to: '/rcc/assign-plot', icon: MapPinned },
        { label: 'Record Payment', to: '/rcc/payments', icon: CreditCard },
        { label: 'Contracts', to: '/rcc/contracts', icon: FileCheck2 },
        { label: 'Burials', to: '/rcc/burials', icon: CalendarDays },
        { label: 'Reports', to: '/rcc/reports', icon: Briefcase },
    ];

    const openContract = (id: string) => router.visit(`/rcc/contracts?contract=${id}`);

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
                <div>
                    <span className="text-[11px] font-bold uppercase tracking-widest text-primary">
                        Today&rsquo;s processing desk
                    </span>
                    <h1 className="font-display text-2xl font-bold text-foreground mt-1">
                        RCC Dashboard
                    </h1>
                    <p className="text-xs text-muted-fg mt-1 max-w-2xl">
                        Prioritised contracts, plot assignments, payments, approvals and upcoming
                        interments — queue counts come from the contract workflow itself.
                    </p>
                </div>
                <p className="text-[11px] text-muted-fg">
                    {new Date().toLocaleDateString('en-PH', {
                        weekday: 'long',
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric',
                    })}
                </p>
            </div>

            {/* KPI cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                {kpis.map(({ label, value, detail, icon: Icon, attention }) => (
                    <div
                        key={label}
                        className={`bg-card border rounded-lg p-4 shadow-sm min-h-[104px] ${
                            attention ? 'border-secondary bg-secondary/10' : 'border-border'
                        }`}
                    >
                        <div className="flex items-start justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-fg">
                                {label}
                            </span>
                            <Icon
                                className={`w-4 h-4 shrink-0 ${
                                    attention ? 'text-secondary-fg' : 'text-primary'
                                }`}
                            />
                        </div>
                        <span className="font-display text-2xl font-bold text-foreground block mt-2">
                            {value.toLocaleString()}
                        </span>
                        <span className="text-[10px] text-muted-fg block mt-1">{detail}</span>
                    </div>
                ))}
            </div>

            {/* Needs attention + quick actions */}
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.7fr)]">
                <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
                    <div className="flex items-center justify-between border-b border-border px-5 py-4">
                        <div>
                            <h2 className="font-display font-bold text-foreground text-sm">
                                Needs attention
                            </h2>
                            <p className="text-[11px] text-muted-fg">
                                {totalQueued > 0
                                    ? `${totalQueued.toLocaleString()} contract${totalQueued === 1 ? '' : 's'} across ${activeQueues.length} queue${activeQueues.length === 1 ? '' : 's'}`
                                    : 'Nothing in the workflow needs action'}
                            </p>
                        </div>
                        <AlertTriangle
                            className={`w-5 h-5 ${
                                totalQueued > 0 ? 'text-secondary-fg' : 'text-muted-fg'
                            }`}
                        />
                    </div>

                    {activeQueues.length === 0 ? (
                        <div className="px-5 py-12 text-center">
                            <BadgeCheck className="w-7 h-7 text-success mx-auto mb-2" />
                            <p className="text-xs font-semibold text-foreground">
                                All contracts are finalised. Great work!
                            </p>
                            <p className="text-[11px] text-muted-fg mt-1">
                                No open work in any processing queue.
                            </p>
                        </div>
                    ) : (
                        <div className="divide-y divide-border">
                            {activeQueues.map((queue) => {
                                const isOpen = expandedQueue === queue.key;
                                return (
                                    <div key={queue.key}>
                                        <button
                                            onClick={() => setExpandedQueue(isOpen ? null : queue.key)}
                                            className="w-full grid grid-cols-[auto_1fr_auto] items-center gap-3 px-5 py-3 text-left hover:bg-muted cursor-pointer"
                                        >
                                            <span
                                                className={`min-w-16 rounded px-2 py-1 text-center text-[10px] font-bold uppercase ${severityClass(queue.severity)}`}
                                            >
                                                {queue.severity}
                                            </span>
                                            <span className="min-w-0">
                                                <span className="block text-sm font-semibold text-foreground">
                                                    {queue.label}
                                                </span>
                                                <span className="block text-[11px] text-muted-fg truncate">
                                                    {queue.description}
                                                </span>
                                            </span>
                                            <span className="flex items-center gap-3">
                                                <span className="font-display text-xl font-bold text-foreground">
                                                    {queue.count.toLocaleString()}
                                                </span>
                                                {/* Static chevron — no rotation, no
                                                    transform. Expanded state is
                                                    conveyed by the panel below. */}
                                                <ArrowUpRight className="w-4 h-4 text-muted-fg" />
                                            </span>
                                        </button>

                                        {isOpen && (
                                            <div className="bg-muted/50 border-t border-border px-5 py-3 space-y-2">
                                                {queue.contracts.length === 0 ? (
                                                    <p className="text-[11px] text-muted-fg">
                                                        Open the queue to review these contracts.
                                                    </p>
                                                ) : (
                                                    queue.contracts.map((contract) => (
                                                        <button
                                                            key={contract.id}
                                                            onClick={() => openContract(contract.id)}
                                                            className="w-full p-3 rounded-md bg-card border border-border hover:border-primary/40 hover:bg-card cursor-pointer text-left flex items-center justify-between gap-3"
                                                        >
                                                            <span className="min-w-0 flex-1">
                                                                <span className="flex items-center gap-2 flex-wrap">
                                                                    <span className="font-mono text-[10px] font-bold text-primary">
                                                                        {contract.contract_number ?? contract.id}
                                                                    </span>
                                                                    {contract.is_imported && (
                                                                        <span className="text-[9px] font-bold uppercase rounded px-1.5 py-0.5 bg-muted text-muted-fg">
                                                                            Imported
                                                                        </span>
                                                                    )}
                                                                    <NextActionBadge
                                                                        nextAction={contract.next_action}
                                                                        theme="dashboard"
                                                                    />
                                                                </span>
                                                                <span className="block text-xs font-semibold text-foreground mt-1 truncate">
                                                                    {contract.client_name ?? 'No client recorded'}
                                                                </span>
                                                                <span className="block text-[10px] text-muted-fg">
                                                                    {contract.plot_number
                                                                        ? `Lot #${contract.plot_number}`
                                                                        : 'No plot assigned'}
                                                                    {' · '}
                                                                    {peso(contract.total_amount)}
                                                                    {contract.balance_remaining > 0 &&
                                                                        ` · balance ${peso(contract.balance_remaining)}`}
                                                                </span>
                                                            </span>
                                                            <ArrowUpRight className="w-4 h-4 text-muted-fg shrink-0" />
                                                        </button>
                                                    ))
                                                )}
                                                <button
                                                    onClick={() => router.visit('/rcc/contracts')}
                                                    className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                                                >
                                                    Open all contracts
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="bg-primary text-primary-fg rounded-lg p-5 shadow-sm flex flex-col">
                    <div className="flex items-center justify-between">
                        <div>
                            <h2 className="font-display font-bold text-sm">Quick actions</h2>
                            <p className="text-[11px] text-primary-fg/60">Common processing tasks</p>
                        </div>
                            <FilePlus2 className="w-5 h-5 text-secondary" />
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-2 flex-1">
                        {quickActions.map(({ label, to, icon: Icon, primary }) => (
                            <button
                                key={label}
                                onClick={() => router.visit(to)}
                                className={`h-auto min-h-16 rounded-md px-3 py-3 text-xs font-semibold flex flex-col items-center justify-center gap-1.5 cursor-pointer ${
                                    primary
                                        ? 'bg-secondary text-secondary-fg hover:bg-secondary/85'
                                        : 'border border-primary-fg/20 bg-primary-fg/5 hover:bg-primary-fg/10'
                                }`}
                            >
                                <Icon className="w-4 h-4" />
                                {label}
                            </button>
                        ))}
                    </div>

                    <div className="mt-4 pt-4 border-t border-primary-fg/15 space-y-1.5">
                        <p className="text-[10px] uppercase tracking-wider text-primary-fg/50 font-bold">
                            Other queues
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                            <span className="text-[10px] font-semibold rounded px-2 py-0.5 bg-primary-fg/10 text-primary-fg/80">
                                Pending inquiries: {summary.pendingInquiries}
                            </span>
                            <span className="text-[10px] font-semibold rounded px-2 py-0.5 bg-primary-fg/10 text-primary-fg/80">
                                Interments (14 d): {summary.upcomingBurials}
                            </span>
                            <span className="text-[10px] font-semibold rounded px-2 py-0.5 bg-primary-fg/10 text-primary-fg/80">
                                Instalments due: {summary.installmentsDue}
                            </span>
                            {summary.importedUnassigned > 0 && (
                                <span className="text-[10px] font-semibold rounded px-2 py-0.5 bg-secondary/25 text-secondary-fg">
                                    Imported backlog: {summary.importedUnassigned}
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Most urgent contracts */}
            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
                <div className="flex items-center justify-between border-b border-border px-5 py-4">
                    <div>
                        <h2 className="font-display font-bold text-foreground text-sm">
                            Most urgent contracts
                        </h2>
                        <p className="text-[11px] text-muted-fg">
                            Longest-waiting open contracts with their next required step
                        </p>
                    </div>
                    <button
                        onClick={() => router.visit('/rcc/contracts')}
                        className="px-3 py-1.5 rounded-md border border-border text-xs font-semibold text-primary hover:bg-muted cursor-pointer inline-flex items-center gap-1"
                    >
                        View all <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                </div>

                {mostUrgent.length === 0 ? (
                    <div className="px-5 py-12 text-center">
                        <Inbox className="w-7 h-7 text-muted-fg mx-auto mb-2" />
                        <p className="text-xs font-semibold text-foreground">No open contracts.</p>
                    </div>
                ) : (
                    <>
                        <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-muted/70 uppercase text-muted-fg">
                                    <tr>
                                        <th className="px-5 py-3 font-bold">Contract no.</th>
                                        <th className="px-5 py-3 font-bold">Client</th>
                                        <th className="px-5 py-3 font-bold">Plot</th>
                                        <th className="px-5 py-3 font-bold">Next action</th>
                                        <th className="px-5 py-3 font-bold text-right">Amount</th>
                                        <th className="px-5 py-3 font-bold text-right">Balance</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {mostUrgent.map((contract) => (
                                        <tr
                                            key={contract.id}
                                            onClick={() => openContract(contract.id)}
                                            className="hover:bg-muted/50 cursor-pointer"
                                        >
                                            <td className="px-5 py-3 font-mono font-bold text-primary">
                                                {contract.contract_number ?? contract.id}
                                            </td>
                                            <td className="px-5 py-3 text-foreground">
                                                {contract.client_name ?? '—'}
                                            </td>
                                            <td className="px-5 py-3 font-mono text-muted-fg">
                                                {contract.plot_number ?? '—'}
                                            </td>
                                            <td className="px-5 py-3">
                                                <NextActionBadge nextAction={contract.next_action} theme="dashboard" />
                                            </td>
                                            <td className="px-5 py-3 text-right text-foreground">
                                                {peso(contract.total_amount)}
                                            </td>
                                            <td
                                                className={`px-5 py-3 text-right font-semibold ${
                                                    contract.balance_remaining > 0
                                                        ? 'text-destructive'
                                                        : 'text-success'
                                                }`}
                                            >
                                                {peso(contract.balance_remaining)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <div className="md:hidden divide-y divide-border">
                            {mostUrgent.map((contract) => (
                                <button
                                    key={contract.id}
                                    onClick={() => openContract(contract.id)}
                                    className="w-full px-5 py-3 text-left hover:bg-muted cursor-pointer"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono text-[10px] font-bold text-primary">
                                            {contract.contract_number ?? contract.id}
                                        </span>
                                        <NextActionBadge nextAction={contract.next_action} theme="dashboard" />
                                    </div>
                                    <p className="text-xs font-semibold text-foreground mt-1">
                                        {contract.client_name ?? 'No client recorded'}
                                    </p>
                                    <p className="text-[10px] text-muted-fg mt-0.5">
                                        {contract.plot_number ? `Lot #${contract.plot_number}` : 'No plot assigned'}
                                        {' · '}
                                        {peso(contract.total_amount)}
                                    </p>
                                </button>
                            ))}
                        </div>
                    </>
                )}
            </div>

            {/* Plots / Payments / Interments */}
            <div className="grid gap-4 md:grid-cols-3">
                <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-fg">
                        Plots
                    </p>
                    <p className="font-display text-2xl font-bold text-foreground mt-2">
                        {summary.availablePlots.toLocaleString()} available
                    </p>
                    <p className="text-[11px] text-muted-fg mt-1">
                        {summary.occupiedPlots.toLocaleString()} occupied ·{' '}
                        {summary.fullPlots.toLocaleString()} full · {summary.totalPlots.toLocaleString()}{' '}
                        mapped ({summary.occupancyRate}% utilised)
                    </p>
                    <button
                        onClick={() => router.visit('/rcc/reports?report=occupancy')}
                        className="mt-3 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                        Occupancy report
                    </button>
                </div>

                <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-fg">
                        Payments
                    </p>
                    <p className="font-display text-2xl font-bold text-foreground mt-2">
                        {peso(summary.collectedThisMonth)}
                    </p>
                    <p className="text-[11px] text-muted-fg mt-1">
                        Collected this month · {peso(summary.outstandingBalance)} outstanding ·{' '}
                        {summary.totalPayments.toLocaleString()} payments on record
                    </p>
                    <button
                        onClick={() => router.visit('/rcc/payments')}
                        className="mt-3 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                        Payment ledger
                    </button>
                </div>

                <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-fg">
                        Upcoming interments
                    </p>
                    <p className="font-display text-2xl font-bold text-foreground mt-2">
                        {summary.upcomingBurials.toLocaleString()} scheduled
                    </p>
                    <p className="text-[11px] text-muted-fg mt-1">
                        {summary.completedBurials.toLocaleString()} completed ·{' '}
                        {summary.scheduledBurials.toLocaleString()} scheduled in total
                    </p>
                    <button
                        onClick={() => router.visit('/rcc/burials')}
                        className="mt-3 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                        Burial schedule
                    </button>
                </div>
            </div>

            {/* Upcoming interments + pending inquiries */}
            <div className="grid gap-6 xl:grid-cols-2">
                <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
                    <div className="flex items-center justify-between border-b border-border px-5 py-4">
                        <div>
                            <h2 className="font-display font-bold text-foreground text-sm">
                                Upcoming interments
                            </h2>
                            <p className="text-[11px] text-muted-fg">Next 14 days</p>
                        </div>
                        <CalendarDays className="w-5 h-5 text-muted-fg" />
                    </div>
                    {upcomingInterments.length === 0 ? (
                        <div className="px-5 py-10 text-center">
                            <p className="text-xs text-muted-fg">
                                No burial services are currently scheduled in this window.
                            </p>
                        </div>
                    ) : (
                        <div className="divide-y divide-border">
                            {upcomingInterments.map((interment) => (
                                <div
                                    key={interment.id}
                                    className="flex items-center justify-between gap-3 px-5 py-3"
                                >
                                    <div className="min-w-0">
                                        <p className="text-sm font-semibold text-foreground truncate">
                                            {interment.deceased_name ?? 'Unnamed'}
                                        </p>
                                        <p className="text-[11px] text-muted-fg">
                                            {interment.plot_number
                                                ? `Lot ${interment.plot_number}`
                                                : 'No plot recorded'}
                                            {interment.section ? ` · Section ${interment.section}` : ''}
                                        </p>
                                    </div>
                                    <div className="text-right shrink-0">
                                        <p className="text-xs font-semibold text-foreground">
                                            {shortDate(interment.burial_date)}
                                        </p>
                                        <p className="text-[10px] text-secondary-fg font-semibold uppercase">
                                            {interment.burial_status}
                                        </p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
                    <div className="flex items-center justify-between border-b border-border px-5 py-4">
                        <div>
                            <h2 className="font-display font-bold text-foreground text-sm">
                                Pending inquiries
                            </h2>
                            <p className="text-[11px] text-muted-fg">
                                Public inquiries not yet converted to a contract
                            </p>
                        </div>
                        <MessageSquare className="w-5 h-5 text-muted-fg" />
                    </div>
                    {pendingInquiries.length === 0 ? (
                        <div className="px-5 py-10 text-center">
                            <p className="text-xs text-muted-fg">
                                No customer inquiries are awaiting a response.
                            </p>
                        </div>
                    ) : (
                        <div className="divide-y divide-border">
                            {pendingInquiries.map((inquiry) => (
                                <div
                                    key={inquiry.id}
                                    className="flex items-center justify-between gap-3 px-5 py-3"
                                >
                                    <div className="min-w-0">
                                        <p className="text-sm font-semibold text-foreground truncate">
                                            {inquiry.full_name || 'Unnamed inquirer'}
                                        </p>
                                        <p className="text-[11px] text-muted-fg">
                                            {inquiry.contact_number ?? 'No contact number'}
                                            {inquiry.cemetery_name ? ` · ${inquiry.cemetery_name}` : ''}
                                        </p>
                                    </div>
                                    <span className="text-[10px] font-semibold rounded px-2 py-0.5 bg-secondary/20 text-secondary-fg shrink-0 uppercase">
                                        Pending
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                    <div className="px-5 py-3 border-t border-border">
                        <button
                            onClick={() => router.visit('/rcc/inquiries')}
                            className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                        >
                            Open all inquiries
                        </button>
                    </div>
                </div>
            </div>

            {/* Recent activity */}
            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
                <div className="flex items-center justify-between border-b border-border px-5 py-4">
                    <div>
                        <h2 className="font-display font-bold text-foreground text-sm">
                            Recent activity
                        </h2>
                        <p className="text-[11px] text-muted-fg">
                            Contract, payment, burial and inquiry events
                        </p>
                    </div>
                    <Wallet className="w-5 h-5 text-muted-fg" />
                </div>
                {recentActivity.length === 0 ? (
                    <div className="px-5 py-10 text-center">
                        <p className="text-xs text-muted-fg">No recorded activity yet.</p>
                    </div>
                ) : (
                    <div className="divide-y divide-border">
                        {recentActivity.map((log) => (
                            <div key={log.id} className="flex items-start gap-3 px-5 py-3">
                                <div className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
                                    <BadgeCheck className="w-3.5 h-3.5" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-xs text-foreground">
                                        <span className="font-semibold text-primary">{log.action}</span>
                                        {' — '}
                                        {log.description}
                                    </p>
                                    <p className="text-[10px] text-muted-fg mt-0.5">
                                        {log.user_email ?? 'System'} · {dateTime(log.created_at)}
                                    </p>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

RccDashboardPage.layout = (page: ReactNode) => <RccLayout>{page}</RccLayout>;
