import React from 'react';
import type { ReactNode } from 'react';
import { Mail, Plus, RefreshCw, ShieldCheck, UserCog, Users, Trash2, Pencil } from 'lucide-react';
import type { User } from '@/types';
import AdminLayout from '@/Layouts/AdminLayout';
import {
    AdminButton,
    AdminPageHeader,
    AdminPagination,
    AdminPanel,
    AdminPanelHeader,
    AdminStatCard,
    AdminToast,
} from '@/Components/Admin/AdminUi';
import AddUserModal from '@/Components/Admin/Users/AddUserModal';
import ConfirmWordModal from '@/Components/Admin/Users/ConfirmWordModal';
import DeleteUserModal from '@/Components/Admin/Users/DeleteUserModal';
import EditUserModal from '@/Components/Admin/Users/EditUserModal';
import UserDirectoryTable from '@/Components/Admin/Users/UserDirectoryTable';
import ViewUserModal from '@/Components/Admin/Users/ViewUserModal';
import { useAdminPresenceContext } from '@/Components/Admin/AdminPresenceProvider';
import { useStaffAccounts } from '@/Components/Admin/Users/useStaffAccounts';

export default function UsersPage() {
    const staff = useStaffAccounts();
    // Live roster from `admin.presence`, mounted by AdminLayout. Null while
    // no provider wraps the page, in which case every row shows last-seen.
    const online = useAdminPresenceContext()?.online ?? {};

    const statCards: Array<{
        label: string;
        value: number;
        detail: ReactNode;
        icon: React.ComponentType<{ className?: string }>;
        attention?: boolean;
    }> = [
        {
            label: 'Staff Accounts',
            value: staff.counts.total,
            detail: `${staff.counts.active} active`,
            icon: Users,
        },
        {
            label: 'Suspended Accounts',
            value: staff.counts.suspended,
            detail: staff.counts.suspended > 0 ? 'Requires review' : 'None suspended',
            icon: ShieldCheck,
            attention: staff.counts.suspended > 0,
        },
        {
            label: 'Pending First Login',
            value: staff.counts.pendingFirstLogin,
            detail: 'Authorized but never signed in',
            icon: UserCog,
        },
        {
            label: 'Outstanding Invites',
            value: staff.counts.outstandingInvites,
            detail: 'Unused password links still valid',
            icon: Mail,
        },
    ];

    const { dialog, deleteTarget } = staff;

    return (
        <div className="space-y-6">
            <AdminPageHeader
                eyebrow="Security &amp; RBAC"
                title="Staff User Accounts"
                description="Authorize portal personnel, assign access roles, and control sign-in methods. Role changes take effect on the account's next request."
                actions={
                    <>
                        <AdminButton
                            onClick={() => void staff.reload()}
                            icon={<RefreshCw className="w-3.5 h-3.5" />}
                        >
                            Refresh
                        </AdminButton>
                        <AdminButton
                            variant="primary"
                            onClick={staff.openAdd}
                            icon={<Plus className="w-4 h-4" />}
                        >
                            Add Staff Account
                        </AdminButton>
                    </>
                }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {statCards.map(({ label, value, detail, icon, attention }) => (
                    <AdminStatCard
                        key={label}
                        label={label}
                        value={value.toLocaleString()}
                        detail={detail}
                        icon={icon}
                        attention={attention}
                    />
                ))}
            </div>

            <AdminPanel className="overflow-hidden">
                <AdminPanelHeader
                    title="Account directory"
                    subtitle={
                        staff.loading
                            ? 'Loading staff accounts...'
                            : `${staff.counts.total} account${
                                  staff.counts.total === 1 ? '' : 's'
                              } on record`
                    }
                />

                <UserDirectoryTable
                    users={staff.users}
                    loading={staff.loading}
                    loadError={staff.loading ? null : staff.errorMsg}
                    online={online}
                    onView={staff.openView}
                    onEdit={staff.openEdit}
                    onDelete={staff.openDelete}
                    onToggleSuspend={(u: User) => void staff.toggleSuspend(u)}
onResendInvite={(u: User) => void staff.resendInvite(u)}
                onCopyInviteLink={(u: User) => void staff.copyInviteLink(u)}
                onRevokeInvites={(u: User) => void staff.revokeInvites(u)}
                />

                {staff.pagination && !staff.loading && !staff.errorMsg && (
                    <AdminPagination
                        page={staff.page}
                        totalPages={staff.pagination.totalPages}
                        totalItems={staff.pagination.total}
                        pageSize={staff.pagination.perPage}
                        onChange={staff.setPage}
                    />
                )}
            </AdminPanel>

            {dialog.kind === 'add' && (
                <AddUserModal
                    form={staff.form}
                    onChange={staff.setForm}
                    onSubmit={() => void staff.createAccount()}
                    onClose={staff.closeDialog}
                    submitting={staff.submitting}
                    errorMsg={staff.errorMsg}
                />
            )}

            {dialog.kind === 'edit' && (
                <EditUserModal
                    form={staff.form}
                    onChange={staff.setForm}
                    onSubmit={staff.requestEditSave}
                    onClose={staff.closeDialog}
                    submitting={staff.submitting}
                    errorMsg={staff.errorMsg}
                />
            )}

            {dialog.kind === 'view' && (
                <ViewUserModal user={dialog.user} online={online} onClose={staff.closeDialog} />
            )}

            {dialog.kind === 'delete' && (
                <DeleteUserModal
                    user={dialog.user}
                    errorMsg={staff.errorMsg}
                    onRequestConfirm={staff.requestDeleteConfirm}
                    onClose={staff.closeDialog}
                />
            )}

            {dialog.kind === 'editConfirm' && (
                <ConfirmWordModal
                    title="Confirm Update"
                    subtitle="Type UPDATE to save your changes"
                    icon={<Pencil className="w-4 h-4" />}
                    word="UPDATE"
                    value={staff.editConfirmWord}
                    onChange={staff.setEditConfirmWord}
                    onConfirm={() => void staff.confirmEdit()}
                    onClose={staff.closeDialog}
                    busy={staff.submitting}
                    confirmLabel="Confirm Update"
                    errorMsg={staff.errorMsg}
                />
            )}

            {dialog.kind === 'deleteConfirm' && deleteTarget && (
                <ConfirmWordModal
                    title="Confirm Delete"
                    subtitle={`Type DELETE to permanently remove ${deleteTarget.email}`}
                    icon={<Trash2 className="w-4 h-4" />}
                    word="DELETE"
                    value={staff.deleteConfirmWord}
                    onChange={staff.setDeleteConfirmWord}
                    onConfirm={() => void staff.confirmDelete()}
                    onClose={staff.closeDialog}
                    busy={staff.deleting}
                    confirmLabel="Confirm Delete"
                    errorMsg={staff.errorMsg}
                />
            )}

            {staff.toast && (
                <AdminToast
                    tone={staff.toast.type}
                    message={staff.toast.message}
                    onDismiss={staff.dismissToast}
                />
            )}
        </div>
    );
}

UsersPage.layout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;