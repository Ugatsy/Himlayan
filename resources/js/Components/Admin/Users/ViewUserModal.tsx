import React from 'react';
import { UserCheck } from 'lucide-react';
import type { User } from '@/types';
import { AdminBadge, AdminButton, AdminModal } from '@/Components/Admin/AdminUi';
import {
    authLabel,
    authTitle,
    authTone,
    formatDateShort,
    formatDateTimeShort,
    roleTone,
    statusLabel,
    statusTone,
} from './userForm';

/** Read-only summary of one account: identity, access, and sign-in state. */
export default function ViewUserModal({
    user,
    online = {},
    onClose,
}: {
    user: User;
    /** Live roster from `admin.presence`, keyed by user id. */
    online?: Record<string, true>;
    onClose: () => void;
}) {
    const rows: Array<{ term: string; value: React.ReactNode }> = [
        { term: 'Full Name', value: user.full_name },
        { term: 'Title', value: user.title || '—' },
        { term: 'Email', value: <span className="font-mono text-[11px]">{user.email}</span> },
        { term: 'Phone Number', value: user.phone || '—' },
        { term: 'Address', value: user.address || '—' },
        { term: 'Institution', value: user.department || 'Himlayan Admin' },
        {
            term: 'Sign-in method',
            value: (
                <AdminBadge tone={authTone(user)} title={authTitle(user)}>
                    {authLabel(user)}
                </AdminBadge>
            ),
        },
        { term: 'Created', value: formatDateShort(user.created_at) },
        { term: 'Last login', value: formatDateTimeShort(user.last_login_at) },
    ];

    return (
        <AdminModal
            title="User Account Details"
            subtitle={user.email}
            icon={<UserCheck className="w-4 h-4" />}
            onClose={onClose}
            maxWidth="sm"
            footer={
                <AdminButton variant="ghost" onClick={onClose} className="w-full">
                    Close
                </AdminButton>
            }
        >
            <div className="flex items-center gap-2">
                <AdminBadge
                    tone={statusTone(user, online[user.id] === true)}
                    title={online[user.id] === true ? 'Online now' : undefined}
                >
                    {statusLabel(user, online[user.id] === true)}
                </AdminBadge>
                <AdminBadge tone={roleTone(user.role)}>{user.role.replace('_', ' ')}</AdminBadge>
                {user.has_pending_invite && (
                    <AdminBadge tone="warning">Invite pending</AdminBadge>
                )}
            </div>

            <dl className="divide-y divide-border">
                {rows.map((row) => (
                    <div key={row.term} className="flex items-center justify-between gap-4 py-2">
                        <dt className="text-[11px] text-muted-fg shrink-0">{row.term}</dt>
                        <dd className="text-xs font-semibold text-foreground text-right break-words">
                            {row.value}
                        </dd>
                    </div>
                ))}
            </dl>
        </AdminModal>
    );
}