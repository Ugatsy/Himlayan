import React from 'react';
import { AlertTriangle, LogIn, Shield, ShieldAlert } from 'lucide-react';
import type { ActivityLog } from '@/types';
import { AdminBadge } from '@/Components/Admin/AdminUi';

/** Rows per page — matches the Cemetery Admin table pages. */
export const AUDIT_PAGE_SIZE = 25;

export const LOGIN_ACTIONS = new Set(['LOGIN_SUCCESS', 'GOOGLE_LOGIN_SUCCESS']);

export const FAILED_LOGIN_ACTIONS = new Set([
    'LOGIN_FAILED',
    'GOOGLE_LOGIN_REJECTED',
    'GOOGLE_LOGIN_UNKNOWN_USER',
    'SSO_REJECTED_UNAUTHORIZED',
    'GOOGLE_LOGIN_INACTIVE_USER',
]);

/** Select value → `category` query param understood by the API. */
export const CATEGORY_PARAMS: Record<string, string> = {
    LOGIN: 'login',
    FAILED: 'failed',
    RISK: 'risk',
    SYSTEM: 'system',
    SEARCH: 'search',
};

export const ACCOUNT_OPTIONS = [
    { value: 'ALL', label: 'All accounts' },
    { value: 'admin', label: 'Super Admin' },
];

export const ACTION_OPTIONS = [
    { value: 'ALL', label: 'All actions' },
    { value: 'LOGIN', label: 'User logins only' },
    { value: 'FAILED', label: 'Failed logins' },
    { value: 'RISK', label: 'Blocked access' },
    { value: 'SYSTEM', label: 'System & operations' },
    { value: 'SEARCH', label: 'Public searches' },
];

/** Module codes recorded by the backend, labelled for administrators. */
export const MODULE_LABELS: Record<string, string> = {
    RBAC: 'Access Control',
    Auth: 'Authentication',
    Users: 'User Accounts',
    Contracts: 'Contracts',
    Payments: 'Payments',
    Burials: 'Burials',
    Inquiries: 'Inquiries',
    'Control Panel': 'Control Panel',
    Settings: 'Settings',
    Collaboration: 'Collaboration',
    Renewals: 'Renewals',
    Mail: 'Mail',
    Profile: 'Profile',
    Clients: 'Clients',
    Ordinance: 'Ordinance',
    Map: 'Map',
};

export const formatTimestamp = (log: ActivityLog): string => {
    const raw = log.created_at ?? log.createdAt;
    if (!raw) return '—';
    // SQLite/MySQL return "YYYY-MM-DD HH:MM:SS"; make it parseable by Date.
    const date = new Date(raw.includes('T') ? raw : raw.replace(' ', 'T'));
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

/**
 * The active-filter chips above the table, mirroring the Cemetery Admin report chrome.
 */
export function auditFilterChips(account: string, action: string): string[] {
    const chips: string[] = [];
    if (account !== 'ALL') {
        const label = ACCOUNT_OPTIONS.find((o) => o.value === account)?.label ?? account;
        chips.push(`Account: ${label}`);
    }
    if (action !== 'ALL') {
        const label = ACTION_OPTIONS.find((o) => o.value === action)?.label ?? action;
        chips.push(`Action: ${label}`);
    }
    return chips;
}

export function ActionBadge({ action }: { action: string }) {
    if (action === 'ACCESS_DENIED') {
        return (
            <AdminBadge tone="danger" icon={<ShieldAlert className="w-3 h-3" />}>
                Access denied
            </AdminBadge>
        );
    }
    if (FAILED_LOGIN_ACTIONS.has(action)) {
        return (
            <AdminBadge tone="danger" icon={<AlertTriangle className="w-3 h-3" />}>
                {action.replace(/_/g, ' ')}
            </AdminBadge>
        );
    }
    if (LOGIN_ACTIONS.has(action)) {
        return (
            <AdminBadge tone="success" icon={<LogIn className="w-3 h-3" />}>
                {action.replace(/_/g, ' ')}
            </AdminBadge>
        );
    }
    return <AdminBadge tone="muted">{action.replace(/_/g, ' ')}</AdminBadge>;
}

export function UserBadge({ email, action }: { email?: string; action?: string }) {
    if (!email) {
        return <span className="text-[11px] text-muted-fg">{action === 'PUBLIC_SEARCH' ? 'Public visitor' : 'System'}</span>;
    }
    if (email.includes('admin@')) {
        return (
            <AdminBadge tone="primary" icon={<Shield className="w-3 h-3" />}>
                Super Admin
            </AdminBadge>
        );
    }
    return <span className="text-xs font-semibold text-foreground">{email}</span>;
}
