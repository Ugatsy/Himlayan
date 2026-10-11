import React from 'react';
import type { ReactNode } from 'react';
import {
    AlertTriangle,
    Ban,
    Eye,
    Link2,
    Mail,
    Pencil,
    Trash2,
    Undo2,
    UserCheck,
    UserPlus,
} from 'lucide-react';
import type { User } from '@/types';
import {
    AdminBadge,
    AdminButton,
    AdminEmptyState,
    AdminTable,
    AdminTableBody,
    AdminTableHead,
    AdminTd,
    AdminTh,
    AdminTr,
} from '@/Components/Admin/AdminUi';
import {
    authLabel,
    authTitle,
    authTone,
    formatDateTimeShort,
    roleTone,
    statusLabel,
    statusTone,
} from './userForm';

interface UserDirectoryTableProps {
    users: User[];
    loading: boolean;
    /** Set when the directory itself could not be loaded. */
    loadError: string | null;
    /**
     * Live roster from `admin.presence`, keyed by user id. Absent while the
     * channel is not up, in which case every row falls back to last-seen.
     */
    online?: Record<string, true>;
    onView: (user: User) => void;
    onEdit: (user: User) => void;
    onDelete: (user: User) => void;
    onToggleSuspend: (user: User) => void;
    onResendInvite: (user: User) => void;
    onCopyInviteLink: (user: User) => void;
    onRevokeInvites: (user: User) => void;
}

/**
 * The staff account directory.
 *
 * Deliberately trimmed to the columns an administrator scans for: who the
 * account is, what it may reach, whether it can sign in, and when it was last
 * used. Full details live in the view dialog.
 */
export default function UserDirectoryTable({
    users,
    loading,
    loadError,
    online = {},
    onView,
    onEdit,
    onDelete,
    onToggleSuspend,
    onResendInvite,
    onCopyInviteLink,
    onRevokeInvites,
}: UserDirectoryTableProps) {
    if (loading) {
        return (
            <div className="p-12 text-center">
                <p className="text-[11px] text-muted-fg">Loading user accounts...</p>
            </div>
        );
    }

    if (loadError) {
        return (
            <AdminEmptyState
                icon={AlertTriangle}
                title="Accounts unavailable"
                description={loadError}
            />
        );
    }

    if (users.length === 0) {
        return (
            <AdminEmptyState
                icon={UserPlus}
                title="No staff accounts yet"
                description="Add the first account to authorize someone for portal access."
            />
        );
    }

    return (
        <AdminTable>
            <AdminTableHead>
                <AdminTh>Full Name</AdminTh>
                <AdminTh>Title</AdminTh>
                <AdminTh>Email</AdminTh>
                <AdminTh>Phone</AdminTh>
                <AdminTh>Role</AdminTh>
                <AdminTh>Institution</AdminTh>
                <AdminTh>Status</AdminTh>
                <AdminTh>Auth</AdminTh>
                <AdminTh>Last Login</AdminTh>
                <AdminTh className="text-right">Actions</AdminTh>
            </AdminTableHead>
            <AdminTableBody>
                {users.map((u) => (
                    <AdminTr key={u.id}>
                        <AdminTd>
                            <span className="block font-semibold text-foreground max-w-[180px] truncate">
                                {u.full_name}
                            </span>
                            <span className="block text-[10px] text-muted-fg max-w-[180px] truncate">
                                {u.address || '—'}
                            </span>
                        </AdminTd>
                        <AdminTd className="text-muted-fg">{u.title || '—'}</AdminTd>
                        <AdminTd className="font-mono text-[10px] text-muted-fg">
                            <span className="block max-w-[200px] truncate">{u.email}</span>
                        </AdminTd>
                        <AdminTd className="text-muted-fg whitespace-nowrap">{u.phone || '—'}</AdminTd>
                        <AdminTd>
                            <AdminBadge tone={roleTone(u.role)}>{u.role.replace('_', ' ')}</AdminBadge>
                        </AdminTd>
                        <AdminTd className="text-muted-fg">
                            {u.department || 'Himlayan Admin'}
                        </AdminTd>
                        <AdminTd>
                            <AdminBadge
                                tone={statusTone(u, online[u.id] === true)}
                                title={online[u.id] === true ? 'Online now' : undefined}
                            >
                                {statusLabel(u, online[u.id] === true)}
                            </AdminBadge>
                        </AdminTd>
                        <AdminTd>
                            <div className="flex flex-wrap items-center gap-1">
                                <AdminBadge tone={authTone(u)} title={authTitle(u)}>
                                    {authLabel(u)}
                                </AdminBadge>
                                {u.has_pending_invite && (
                                    <AdminBadge
                                        tone="warning"
                                        title="An unused invite link is still valid"
                                    >
                                        Invite pending
                                    </AdminBadge>
                                )}
                            </div>
                        </AdminTd>
                        <AdminTd className="text-muted-fg whitespace-nowrap">
                            {formatDateTimeShort(u.last_login_at)}
                        </AdminTd>
                        <AdminTd>
                            <div className="flex items-center justify-end gap-1">
                                {u.auth_method !== 'google' && !u.has_password && (
                                    <>
                                        <AdminButton
                                            onClick={() => onResendInvite(u)}
                                            title="Resend invite"
                                            icon={<Mail className="w-3 h-3" />}
                                            className="px-2 py-1 text-[10px]"
                                        >
                                            Resend
                                        </AdminButton>
                                        {u.has_pending_invite && (
                                            <AdminButton
                                                onClick={() => onCopyInviteLink(u)}
                                                title="Copy invite link"
                                                icon={<Link2 className="w-3 h-3" />}
                                                className="px-2 py-1 text-[10px]"
                                            >
                                                Copy link
                                            </AdminButton>
                                        )}
                                    </>
                                )}
                                {u.has_pending_invite && (
                                    <AdminButton
                                        onClick={() => onRevokeInvites(u)}
                                        title="Revoke unused invites"
                                        icon={<Undo2 className="w-3 h-3" />}
                                        className="px-2 py-1 text-[10px]"
                                    >
                                        Revoke
                                    </AdminButton>
                                )}
                                <IconAction
                                    label="View account"
                                    onClick={() => onView(u)}
                                    icon={<Eye className="w-4 h-4" />}
                                />
                                <IconAction
                                    label="Edit account"
                                    onClick={() => onEdit(u)}
                                    icon={<Pencil className="w-4 h-4" />}
                                />
                                {u.role !== 'super_admin' && (
                                    <IconAction
                                        label={
                                            u.is_active === false
                                                ? 'Reactivate account'
                                                : 'Suspend account — blocks sign-in'
                                        }
                                        onClick={() => onToggleSuspend(u)}
                                        icon={
                                            u.is_active === false ? (
                                                <UserCheck className="w-4 h-4" />
                                            ) : (
                                                <Ban className="w-4 h-4" />
                                            )
                                        }
                                        tone={u.is_active === false ? 'success' : 'warning'}
                                    />
                                )}
                                <IconAction
                                    label="Delete account"
                                    onClick={() => onDelete(u)}
                                    icon={<Trash2 className="w-4 h-4" />}
                                    tone="danger"
                                />
                            </div>
                        </AdminTd>
                    </AdminTr>
                ))}
            </AdminTableBody>
        </AdminTable>
    );
}

/** Square icon-only action. Tone drives the hover colour only. */
function IconAction({
    label,
    onClick,
    icon,
    tone = 'default',
}: {
    label: string;
    onClick: () => void;
    icon: ReactNode;
    tone?: 'default' | 'success' | 'warning' | 'danger';
}) {
    const tones = {
        default: 'text-muted-fg hover:text-primary hover:bg-primary/10',
        success: 'text-muted-fg hover:text-success hover:bg-success/10',
        warning: 'text-muted-fg hover:text-secondary-fg hover:bg-secondary/20',
        danger: 'text-muted-fg hover:text-destructive hover:bg-destructive/10',
    } as const;

    return (
        <button
            type="button"
            onClick={onClick}
            title={label}
            aria-label={label}
            className={`p-2 rounded-md cursor-pointer ${tones[tone]}`}
        >
            {icon}
        </button>
    );
}