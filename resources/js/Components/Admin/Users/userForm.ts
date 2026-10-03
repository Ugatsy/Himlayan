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
}

export const AUTH_METHOD_OPTIONS: AuthMethodOption[] = [
    {
        value: 'google',
        title: 'Google only',
        description: 'User signs in with Google — their Google email must match this address.',
    },
    {
        value: 'password',
        title: 'Password (invite link)',
        description: 'User gets an invite email to set their password.',
    },
    {
        value: 'both',
        title: 'Both (Google + password invite)',
        description: 'User can sign in with Google or set a password from the invite.',
    },
];

export const ROLE_OPTIONS: Array<{ value: UserRole; label: string }> = [
    { value: 'engineer', label: 'Engineer' },
    { value: 'rcc', label: 'RCC Clerk' },
    { value: 'super_admin', label: 'Super Admin' },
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
        case 'rcc':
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

/** Suspended wins; then accounts that have not completed first sign-in. */
export const statusLabel = (u: User): string => {
    if (u.is_active === false) return 'Suspended';
    if (!u.email_verified_at) return 'Pending first login';
    return 'Active';
};

export const statusTone = (u: User): AdminBadgeTone => {
    if (u.is_active === false) return 'danger';
    if (!u.email_verified_at) return 'warning';
    return 'success';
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