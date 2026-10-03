import React from 'react';
import { Trash2 } from 'lucide-react';
import type { User } from '@/types';
import { AdminAlert, AdminButton, AdminModal } from '@/Components/Admin/AdminUi';

interface DeleteUserModalProps {
    user: User;
    onClose: () => void;
    onRequestConfirm: () => void;
    errorMsg: string | null;
}

/**
 * First step of deletion. It only warns and asks to continue — the actual
 * delete happens after the typed DELETE confirmation.
 */
export default function DeleteUserModal({
    user,
    onClose,
    onRequestConfirm,
    errorMsg,
}: DeleteUserModalProps) {
    return (
        <AdminModal
            title="Delete User Account"
            subtitle={user.email}
            icon={<Trash2 className="w-4 h-4" />}
            iconTone="danger"
            onClose={onClose}
            maxWidth="sm"
            footer={
                <div className="flex items-center gap-3">
                    <AdminButton
                        variant="ghost"
                        onClick={onClose}
                        className="flex-1"
                    >
                        Cancel
                    </AdminButton>
                    <AdminButton
                        variant="danger"
                        onClick={onRequestConfirm}
                        icon={<Trash2 className="w-4 h-4" />}
                        className="flex-1"
                    >
                        Continue
                    </AdminButton>
                </div>
            }
        >
            {errorMsg && <AdminAlert title="Error:">{errorMsg}</AdminAlert>}

            <p className="text-xs leading-relaxed text-muted-fg">
                Are you sure you want to delete{' '}
                <span className="font-bold text-foreground">{user.full_name}</span>? This
                permanently removes the access account and cannot be undone.
            </p>
        </AdminModal>
    );
}