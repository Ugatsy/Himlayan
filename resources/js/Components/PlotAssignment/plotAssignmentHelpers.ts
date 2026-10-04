import type { AdminBadgeTone } from '@/Components/Admin/AdminUi';

export type TabKey = 'unassigned' | 'assigned' | 'verified';

/** A legacy imported contract as returned by /api/assign-plot. */
export interface AssignPlotContract {
    id: string;
    contract_number: string | null;
    contract_date: string;
    status: string;
    or_number: string | null;
    date_paid: string | null;
    location: string | null;
    legacy_plot_location: string | null;
    deceased_name_new: string | null;
    assignment_status: string | null;
    assigned_at: string | null;
    verified_at: string | null;
    client?: { id: string; full_name: string } | null;
    deceasedRecord?: { id: string; full_name: string | null } | null;
    plot?: { id: string; plot_number: string; section: string; computed_status: string } | null;
    importBatch?: { id: string; source_file: string } | null;
}

export interface AssignPlotStats {
    total: number;
    unassigned: number;
    assigned: number;
    verified: number;
}

export const TABS: Array<{ key: TabKey; label: string }> = [
    { key: 'unassigned', label: 'Unassigned' },
    { key: 'assigned', label: 'Assigned' },
    { key: 'verified', label: 'Verified' },
];

export const formatDate = (d?: string | null): string => {
    if (!d) return '—';
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return d;
    return dt.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
};

export const formatDateTime = (d?: string | null): string => {
    if (!d) return '—';
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return d;
    return dt.toLocaleDateString('en-PH', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
};

export const deceasedOf = (c: AssignPlotContract): string =>
    c.deceasedRecord?.full_name || c.deceased_name_new || '—';

/**
 * Verified is the only genuinely finished state, so it takes green. "Assigned"
 * is work still awaiting verification, so it takes gold rather than the
 * blue the legacy palette used.
 */
export const assignmentTone = (status?: string | null): AdminBadgeTone => {
    switch (status) {
        case 'verified':
            return 'success';
        case 'assigned':
            return 'warning';
        default:
            return 'muted';
    }
};

export const historyTone = (status?: string | null): AdminBadgeTone => {
    switch (status) {
        case 'verified':
            return 'success';
        case 'assigned':
            return 'warning';
        case 'unassigned':
            return 'danger';
        default:
            return 'muted';
    }
};
