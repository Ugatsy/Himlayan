import React from 'react';
import { Pencil } from 'lucide-react';
import {
    ADMIN_READONLY_INPUT_CLASS,
    AdminAlert,
    AdminButton,
    AdminField,
    AdminInput,
    AdminModal,
    AdminSelect,
} from '@/Components/Admin/AdminUi';
import {
    ROLE_OPTIONS,
    sanitizePhone,
    type UserFormState,
} from './userForm';

interface EditUserModalProps {
    form: UserFormState;
    onChange: (form: UserFormState) => void;
    onSubmit: () => void;
    onClose: () => void;
    submitting: boolean;
    errorMsg: string | null;
}

/**
 * Edit a staff account. Submitting only validates and hands off to the typed
 * UPDATE confirmation — this dialog never writes on its own.
 */
export default function EditUserModal({
    form,
    onChange,
    onSubmit,
    onClose,
    submitting,
    errorMsg,
}: EditUserModalProps) {
    const set = <K extends keyof UserFormState>(key: K, value: UserFormState[K]) =>
        onChange({ ...form, [key]: value });

    return (
        <AdminModal
            title="Edit Staff Account"
            subtitle="Update the details for this portal account"
            icon={<Pencil className="w-4 h-4" />}
            onClose={onClose}
            footer={
                <div className="flex items-center gap-3">
                    <AdminButton variant="ghost" onClick={onClose} className="flex-1">
                        Cancel
                    </AdminButton>
                    <AdminButton
                        variant="primary"
                        onClick={onSubmit}
                        disabled={submitting}
                        className="flex-1"
                    >
                        {submitting ? 'Saving...' : 'Continue'}
                    </AdminButton>
                </div>
            }
        >
            {errorMsg && <AdminAlert title="Error:">{errorMsg}</AdminAlert>}

            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    onSubmit();
                }}
                className="space-y-4"
            >
                <AdminField label="Full Name" htmlFor="edit_full_name">
                    <AdminInput
                        id="edit_full_name"
                        type="text"
                        required
                        value={form.fullName}
                        onChange={(e) => set('fullName', e.target.value)}
                    />
                </AdminField>

                <AdminField label="Title" htmlFor="edit_title">
                    <AdminInput
                        id="edit_title"
                        type="text"
                        value={form.title}
                        onChange={(e) => set('title', e.target.value)}
                        placeholder="e.g. Municipal Engineer"
                    />
                </AdminField>

                <AdminField label="Email Address" htmlFor="edit_email">
                    <AdminInput
                        id="edit_email"
                        type="email"
                        required
                        value={form.email}
                        onChange={(e) => set('email', e.target.value)}
                    />
                </AdminField>

                <AdminField label="Phone Number" htmlFor="edit_phone">
                    <AdminInput
                        id="edit_phone"
                        type="tel"
                        inputMode="numeric"
                        maxLength={11}
                        value={form.phone}
                        onChange={(e) => set('phone', sanitizePhone(e.target.value))}
                        placeholder="09171234567"
                        className="font-mono"
                    />
                </AdminField>

                <AdminField
                    label="Location Address"
                    htmlFor="edit_address"
                    hint="Managed in Administrative Settings."
                >
                    <input
                        id="edit_address"
                        type="text"
                        readOnly
                        value={form.address}
                        title="Set from Administrative Settings"
                        className={ADMIN_READONLY_INPUT_CLASS}
                    />
                </AdminField>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <AdminField label="Access Role" htmlFor="edit_role">
                        <AdminSelect
                            id="edit_role"
                            value={form.role}
                            onChange={(e) => set('role', e.target.value as UserFormState['role'])}
                        >
                            {ROLE_OPTIONS.map((role) => (
                                <option key={role.value} value={role.value}>
                                    {role.label}
                                </option>
                            ))}
                        </AdminSelect>
                    </AdminField>

                    <AdminField label="Institution" htmlFor="edit_department">
                        <AdminInput
                            id="edit_department"
                            type="text"
                            value={form.department}
                            onChange={(e) => set('department', e.target.value)}
                        />
                    </AdminField>
                </div>

                <p className="rounded-md border border-border bg-muted px-3.5 py-2.5 text-[11px] text-muted-fg">
                    Passwords are managed by the user in their own profile.
                </p>

                <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
            </form>
        </AdminModal>
    );
}