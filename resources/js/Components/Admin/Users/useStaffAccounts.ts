import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@/types';
import type { AdminToastTone } from '@/Components/Admin/AdminUi';
import {
    EMPTY_USER_FORM,
    userFormFromUser,
    validateUserForm,
    type UserFormState,
} from './userForm';

const TOAST_TIMEOUT_MS = 4000;
const PAGE_SIZE = 10;

/** Server pagination metadata, as returned by GET /api/users?page=N. */
export interface StaffPagination {
    page: number;
    perPage: number;
    total: number;
    totalPages: number;
}

/**
 * Which account dialog is on screen. `view` and `delete` carry the account they
 * apply to, so the page never has to keep a parallel selection state in sync.
 */
export type StaffDialog =
    | { kind: 'none' }
    | { kind: 'add' }
    | { kind: 'edit' }
    | { kind: 'view'; user: User }
    | { kind: 'delete'; user: User }
    | { kind: 'editConfirm' }
    | { kind: 'deleteConfirm' };

export interface StaffCounts {
    total: number;
    active: number;
    suspended: number;
    pendingFirstLogin: number;
    outstandingInvites: number;
}

/**
 * All staff-account state and API calls for the User Accounts page.
 *
 * Every mutation is server-enforced (routes/web.php guards /api/users with
 * role:super_admin); this hook only mirrors the responses back into the table.
 * Errors are surfaced through `errorMsg` on the open dialog rather than
 * window.alert, so a failure is always attached to the form that caused it.
 */
export function useStaffAccounts() {
    const [users, setUsers] = useState<User[]>([]);
    const [loading, setLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [page, setPage] = useState(1);
    const [pagination, setPagination] = useState<StaffPagination | null>(null);
    /** Whole-table card counts from the server; null until the first response. */
    const [serverCounts, setServerCounts] = useState<StaffCounts | null>(null);
    /** Discard responses that lose the race to a newer request. */
    const requestSeq = useRef(0);

    const [dialog, setDialog] = useState<StaffDialog>({ kind: 'none' });
    /** The account a pending deletion targets; survives the two-step dialog. */
    const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
    const [form, setForm] = useState<UserFormState>(EMPTY_USER_FORM);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [editConfirmWord, setEditConfirmWord] = useState('');
    const [deleteConfirmWord, setDeleteConfirmWord] = useState('');

    const [toast, setToast] = useState<{ type: AdminToastTone; message: string } | null>(null);
    const toastTimer = useRef<number | null>(null);

    const showToast = useCallback((type: AdminToastTone, message: string) => {
        setToast({ type, message });
        if (toastTimer.current) window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToast(null), TOAST_TIMEOUT_MS);
    }, []);

    useEffect(
        () => () => {
            if (toastTimer.current) window.clearTimeout(toastTimer.current);
        },
        [],
    );

    /**
     * Fetches the current page. `silent` refreshes without the full-page
     * skeleton — used after mutations so the table doesn't blank out.
     */
    const loadUsers = useCallback(
        async (opts?: { silent?: boolean }) => {
            const seq = ++requestSeq.current;
            if (!opts?.silent) setLoading(true);
            setErrorMsg(null);
            try {
                const res = await window.axios.get('/api/users', {
                    params: { page, per_page: PAGE_SIZE },
                });
                if (seq !== requestSeq.current || !res.data?.success) {
                    if (res.data?.success === false) {
                        setErrorMsg('The server returned an unexpected response.');
                    }
                    return;
                }
                setUsers(res.data.data ?? []);
                setPagination(res.data.pagination ?? null);
                setServerCounts(res.data.counts ?? null);
                // The current page emptied out (e.g. last row deleted) — step
                // back; the page change triggers a fresh fetch.
                const totalPages = res.data.pagination?.totalPages ?? 1;
                if ((res.data.data ?? []).length === 0 && page > totalPages && totalPages >= 1) {
                    setPage(totalPages);
                }
            } catch (err) {
                if (seq !== requestSeq.current) {
                    console.error('Error fetching users:', err);
                    setErrorMsg('Could not load staff accounts. Check your connection and retry.');
                }
            } finally {
                if (seq === requestSeq.current && !opts?.silent) setLoading(false);
            }
        },
        [page],
    );

    useEffect(() => {
        void loadUsers();
    }, [loadUsers]);

    /** Mirrors the Institution and Address defaults from Administrative Settings. */
    const loadSettingsDefaults = useCallback(async () => {
        try {
            const res = await window.axios.get('/api/settings');
            if (!res.data?.success) return;
            const s = res.data.data;
            setForm((prev) => ({
                ...prev,
                department: s.default_department || prev.department,
                address: s.address || prev.address,
            }));
        } catch (err) {
            console.error('Error fetching settings defaults:', err);
        }
    }, []);

    const apiError = (err: unknown, fallback: string): string =>
        (err as { response?: { data?: { error?: string } } }).response?.data?.error || fallback;

    /* ── Dialog open/close ──────────────────────────────────────────── */

    const openAdd = () => {
        setErrorMsg(null);
        setForm(EMPTY_USER_FORM);
        setDialog({ kind: 'add' });
        void loadSettingsDefaults();
    };

    const openEdit = (u: User) => {
        setErrorMsg(null);
        setEditingId(u.id);
        setForm(userFormFromUser(u));
        setEditConfirmWord('');
        setDialog({ kind: 'edit' });
    };

    const openView = (u: User) => setDialog({ kind: 'view', user: u });

    const openDelete = (u: User) => {
        setErrorMsg(null);
        setDeleteConfirmWord('');
        setDeleteTarget(u);
        setDialog({ kind: 'delete', user: u });
    };

    const closeDialog = () => {
        setDialog({ kind: 'none' });
        setErrorMsg(null);
    };

    /* ── Create ─────────────────────────────────────────────────────── */

    const createAccount = async () => {
        const invalid = validateUserForm(form, { requirePhone: true });
        if (invalid) {
            setErrorMsg(invalid);
            return;
        }

        setSubmitting(true);
        setErrorMsg(null);
        try {
            const res = await window.axios.post('/api/users', {
                full_name: form.fullName,
                title: form.title,
                email: form.email,
                role: form.role,
                department: form.department,
                phone: form.phone,
                address: form.address,
                auth_method: form.authMethod,
            });

            const created = res.data?.data as (User & { invite_sent?: boolean }) | undefined;
            if (!res.data?.success || !created) {
                setErrorMsg(res.data?.error || 'Failed to create user account');
                return;
            }

            // Newest-first ordering means the new account belongs on page 1.
            // A page change refetches via the effect; when already on page 1
            // refresh silently so the table doesn't blank out.
            if (page === 1) {
                await loadUsers({ silent: true });
            } else {
                setPage(1);
            }
            setDialog({ kind: 'none' });

            if (created.auth_method === 'google') {
                showToast('success', 'User created. They can sign in with Google.');
            } else if (created.invite_sent === true) {
                showToast('success', `Invite sent to ${form.email}.`);
            } else {
                showToast(
                    'warning',
                    "User created, but the invite failed. Use 'Resend invite' from the list.",
                );
            }
        } catch (err) {
            console.error('Error creating user:', err);
            setErrorMsg(apiError(err, 'An error occurred while creating the user.'));
        } finally {
            setSubmitting(false);
        }
    };

    /* ── Update ─────────────────────────────────────────────────────── */

    /** Validates, then hands off to the typed UPDATE confirmation. */
    const requestEditSave = () => {
        const invalid = validateUserForm(form, { requirePhone: false });
        if (invalid) {
            setErrorMsg(invalid);
            return;
        }
        setEditConfirmWord('');
        setErrorMsg(null);
        setDialog({ kind: 'editConfirm' });
    };

    const confirmEdit = async () => {
        if (!editingId) return;
        if (editConfirmWord.trim().toUpperCase() !== 'UPDATE') {
            setErrorMsg('Type "UPDATE" to confirm your changes.');
            return;
        }

        setSubmitting(true);
        setErrorMsg(null);
        try {
            const res = await window.axios.put(`/api/users/${editingId}`, {
                full_name: form.fullName,
                title: form.title,
                email: form.email,
                role: form.role,
                department: form.department,
                phone: form.phone,
                address: form.address,
            });

            if (!res.data?.success) {
                setErrorMsg(res.data?.error || 'Failed to update user account');
                return;
            }

            setUsers((prev) => prev.map((u) => (u.id === editingId ? (res.data.data as User) : u)));
            setEditingId(null);
            setDialog({ kind: 'none' });
            showToast('success', 'Account updated.');
        } catch (err) {
            console.error('Error updating user:', err);
            setErrorMsg(apiError(err, 'An error occurred while updating the account.'));
        } finally {
            setSubmitting(false);
        }
    };

    /* ── Delete ─────────────────────────────────────────────────────── */

    const requestDeleteConfirm = () => {
        setDeleteConfirmWord('');
        setErrorMsg(null);
        setDialog({ kind: 'deleteConfirm' });
    };

    const confirmDelete = async () => {
        if (!deleteTarget) return;

        if (deleteConfirmWord.trim().toUpperCase() !== 'DELETE') {
            setErrorMsg('Type "DELETE" to confirm deletion.');
            return;
        }

        const target = deleteTarget;
        setDeleting(true);
        setErrorMsg(null);
        try {
            const res = await window.axios.delete(`/api/users/${target.id}`);
            if (!res.data?.success) {
                setErrorMsg(res.data?.error || 'Failed to delete user account');
                return;
            }
            // Local filter for instant feedback; the silent reload corrects
            // pagination totals and step-back if the page emptied out.
            setUsers((prev) => prev.filter((u) => u.id !== target.id));
            void loadUsers({ silent: true });
            setDialog({ kind: 'none' });
            showToast('success', `Deleted ${target.email}.`);
        } catch (err) {
            console.error('Error deleting user:', err);
            setErrorMsg(apiError(err, 'An error occurred while deleting the account.'));
        } finally {
            setDeleting(false);
        }
    };

    /* ── Account state ──────────────────────────────────────────────── */

    const toggleSuspend = async (target: User) => {
        const action = target.is_active ? 'suspend' : 'reactivate';
        try {
            const res = await window.axios.post(`/api/users/${target.id}/${action}`);
            if (res.data?.success && res.data.data) {
                setUsers((prev) =>
                    prev.map((u) => (u.id === target.id ? (res.data.data as User) : u)),
                );
            }
        } catch (err) {
            console.error(`Error trying to ${action} user:`, err);
            showToast('error', apiError(err, `Failed to ${action} the account.`));
        }
    };

    const resendInvite = async (target: User) => {
        try {
            const res = await window.axios.post(`/api/users/${target.id}/send-invite`);
            if (!res.data?.success) {
                showToast('error', res.data?.error || 'Failed to send invite.');
                return;
            }
            setUsers((prev) =>
                prev.map((u) => (u.id === target.id ? { ...u, has_pending_invite: true } : u)),
            );
            showToast(
                res.data.invite_sent === true ? 'success' : 'warning',
                res.data.invite_sent === true
                    ? `Invite sent to ${target.email}.`
                    : `Invite email failed for ${target.email} — copy the link manually.`,
            );
        } catch (err) {
            console.error('Error sending invite:', err);
            showToast('error', apiError(err, 'Failed to send invite.'));
        }
    };

    /**
     * Reads back the link of the invite that is already valid and puts it on the
     * clipboard — the fallback whenever the inbox is not a dependable channel
     * (the message went to Spam, SMTP bounced, or the invite link host is only
     * reachable from this machine). Read-only: it never mints a new token, so it
     * cannot invalidate a link already sitting in the invitee's inbox.
     */
    const copyInviteLink = async (target: User) => {
        try {
            const res = await window.axios.get(`/api/users/${target.id}/invite-url`);
            const url = res.data?.data?.invite_url as string | undefined;

            if (!res.data?.success || !url) {
                showToast('error', res.data?.error || 'No valid invite link to copy.');
                return;
            }

            try {
                await navigator.clipboard.writeText(url);
            } catch {
                showToast('error', 'Could not access the clipboard — the link is in the console.');
                console.info(`Invite link for ${target.email}: ${url}`);
                return;
            }

            showToast(
                res.data.data.locally_reachable === true ? 'warning' : 'success',
                res.data.data.locally_reachable === true
                    ? 'Link copied, but it points at this machine — the invitee cannot open it. Set INVITE_BASE_URL to your public host.'
                    : `Invite link copied for ${target.email}.`,
            );
        } catch (err) {
            console.error('Error reading invite link:', err);
            showToast('error', apiError(err, 'Failed to read the invite link.'));
        }
    };

    const revokeInvites = async (target: User) => {
        try {
            const res = await window.axios.delete(`/api/users/${target.id}/invites`);
            if (!res.data?.success) {
                showToast('error', res.data?.error || 'Failed to revoke invites.');
                return;
            }
            setUsers((prev) =>
                prev.map((u) => (u.id === target.id ? { ...u, has_pending_invite: false } : u)),
            );
            showToast(
                'success',
                `Revoked ${res.data.revoked_count} invite(s) for ${target.email}.`,
            );
        } catch (err) {
            console.error('Error revoking invites:', err);
            showToast('error', apiError(err, 'Failed to revoke invites.'));
        }
    };

    /* ── Card counts: server aggregates, page-derived fallback ───────── */

    const derivedCounts = useMemo<StaffCounts>(
        () => ({
            total: users.length,
            active: users.filter((u) => u.is_active !== false).length,
            suspended: users.filter((u) => u.is_active === false).length,
            pendingFirstLogin: users.filter(
                (u) => u.is_active !== false && !u.email_verified_at,
            ).length,
            outstandingInvites: users.filter((u) => u.has_pending_invite).length,
        }),
        [users],
    );

    const counts = serverCounts ?? derivedCounts;

    const dismissToast = () => setToast(null);

    return {
        users,
        loading,
        errorMsg,
        counts,
        page,
        setPage,
        pagination,
        toast,
        dialog,
        /** The account a pending deletion targets, across both delete steps. */
        deleteTarget,
        form,
        submitting,
        deleting,
        editConfirmWord,
        deleteConfirmWord,
        setForm,
        setEditConfirmWord,
        setDeleteConfirmWord,
        reload: loadUsers,
        openAdd,
        openEdit,
        openView,
        openDelete,
        closeDialog,
        createAccount,
        requestEditSave,
        confirmEdit,
        requestDeleteConfirm,
        confirmDelete,
        toggleSuspend,
        resendInvite,
        copyInviteLink,
        revokeInvites,
        dismissToast,
    };
}