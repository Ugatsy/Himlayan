import type { ComponentType } from 'react';
import { ClipboardList, HardHat, KeyRound, Layers, Mail, ShieldCheck } from 'lucide-react';
import type { User, UserRole } from '@/types';
import type { AdminBadgeTone } from '@/Components/Admin/AdminUi';

/** Shared staff-account form shape for the create and edit dialogs. */
export interface UserFormState {
    fullName: string;
    title: string;
    email: string;
    phone: string;
    address: string;
    role: UserRole;
    department: string;
    authMethod: AuthMethod;
}

export type AuthMethod = 'google' | 'password' | 'both';

export const EMPTY_USER_FORM: UserFormState = {
    fullName: '',
    title: '',
    email: '',
    phone: '',
    address: '',
    role: 'engineer',
    department: 'Himlayan Admin',
    authMethod: 'password',
};

export interface AuthMethodOption {
    value: AuthMethod;
    title: string;
    description: string;
    icon: ComponentType<{ className?: string }>;
}

export const AUTH_METHOD_OPTIONS: AuthMethodOption[] = [
    {
        value: 'google',
        title: 'Google only',
        description: 'Signs in with Google — the Google email must match this address.',
        icon: Mail,
    },
    {
        value: 'password',
        title: 'Password (invite link)',
        description: 'Receives an invite email to set their own password.',
        icon: KeyRound,
    },
    {
        value: 'both',
        title: 'Both (Google + password)',
        description: 'Can sign in with Google or set a password from the invite.',
        icon: Layers,
    },
];

export interface RoleOption {
    value: UserRole;
    label: string;
    description: string;
    icon: ComponentType<{ className?: string }>;
}

export const ROLE_OPTIONS: RoleOption[] = [
    {
        value: 'engineer',
        label: 'Engineer',
        description: 'GIS editing workspace and cemetery map tools.',
        icon: HardHat,
    },
    {
        value: 'cemetery_admin',
        label: 'Cemetery Admin',
        description: 'Records, contracts, payments and reports.',
        icon: ClipboardList,
    },
    {
        value: 'super_admin',
        label: 'Super Admin',
        description: 'Everything, including settings and access control.',
        icon: ShieldCheck,
    },
];

/** Phone is stored as exactly 11 digits, no separators. */
export function sanitizePhone(value: string): string {
    return value.replace(/\D/g, '').slice(0, 11);
}

export function userFormFromUser(u: User): UserFormState {
    return {
        fullName: u.full_name,
        title: u.title || '',
        email: u.email,
        phone: u.phone || '',
        address: u.address || '',
        role: u.role,
        department: u.department || 'Himlayan Admin',
        authMethod: (u.auth_method ?? 'password') as AuthMethod,
    };
}

/**
 * Create-time validation. Edit intentionally skips the phone rule so an
 * administrator can correct other fields on an account whose phone was never
 * captured.
 */
export function validateUserForm(form: UserFormState, options: { requirePhone: boolean }): string | null {
    if (!form.fullName.trim() || !form.email.trim() || !form.role) {
        return 'All fields are required.';
    }
    if (options.requirePhone && form.phone.length !== 11) {
        return 'Phone number must be exactly 11 digits (numbers only).';
    }
    return null;
}

/* ── Badge helpers ───────────────────────────────────────────────────── */

export const roleTone = (role: string): AdminBadgeTone => {
    switch (role) {
        case 'super_admin':
            return 'primary';
        case 'cemetery_admin':
            return 'success';
        default:
            return 'muted';
    }
};

export const authLabel = (u: User): string => {
    switch (u.auth_method) {
        case 'google':
            return 'Google';
        case 'both':
            return 'Both';
        case 'password':
            return 'Password';
        default:
            // Legacy rows without auth_method: derive from what actually exists.
            return u.google_linked ? (u.has_password ? 'Both' : 'Google') : 'Password';
    }
};

export const authTone = (u: User): AdminBadgeTone => {
    switch (authLabel(u)) {
        case 'Google':
            return 'primary';
        case 'Both':
            return 'warning';
        default:
            return 'muted';
    }
};

export const authTitle = (u: User): string => {
    if (u.google_linked && u.has_password) return 'Google linked + password';
    if (u.google_linked) return 'Google linked (no password)';
    if (u.has_password) return 'Password set';
    return 'No password set yet';
};

/**
 * Recently-active window for the status badge: offline for under an hour
 * still reads as Active with its age appended, an hour or more reads
 * Inactive.
 */
const ACTIVE_WINDOW_MS = 60 * 60 * 1000;

/** "just now" / "12m ago" / "3h ago" / "2d ago" — the badge's age suffix. */
export const timeAgoLabel = (value: string, now: number): string => {
    const then = new Date(value).getTime();
    if (Number.isNaN(then)) return '';
    const minutes = Math.floor((now - then) / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
};

/**
 * Account status for the directory and the view dialog.
 *
 * Precedence: suspension beats everything, then an account that has never
 * signed in, then live presence on `admin.presence`, then how recently
 * `last_seen_at` says the account was around. `last_login_at` stands in
 * while `last_seen_at` is still empty (accounts that predate the column).
 */
export const statusLabel = (u: User, isOnline = false, now = Date.now()): string => {
    if (u.is_active === false) return 'Suspended';
    if (!u.last_login_at && !u.last_seen_at) return 'Pending';
    if (isOnline) return 'Active';
    const seen = u.last_seen_at ?? u.last_login_at;
    if (!seen) return 'Inactive';
    if (now - new Date(seen).getTime() >= ACTIVE_WINDOW_MS) return 'Inactive';
    const ago = timeAgoLabel(seen, now);
    return ago ? `Active ${ago}` : 'Active';
};

export const statusTone = (u: User, isOnline = false): AdminBadgeTone => {
    if (u.is_active === false) return 'danger';
    if (!u.last_login_at && !u.last_seen_at) return 'warning';
    if (isOnline) return 'success';
    return 'muted';
};

/* ── Formatters ──────────────────────────────────────────────────────── */

export const formatDateShort = (value?: string | null): string => {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? '—'
        : date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
};

export const formatDateTimeShort = (value?: string | null): string => {
    if (!value) return 'Never';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
};