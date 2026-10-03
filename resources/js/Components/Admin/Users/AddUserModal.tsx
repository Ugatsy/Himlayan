import React from 'react';
import {
    ADMIN_READONLY_INPUT_CLASS,
    AdminAlert,
    AdminButton,
    AdminField,
    AdminInput,
    AdminModal,
    AdminSelect,
} from '@/Components/Admin/AdminUi';
import { UserPlus } from 'lucide-react';
import {
    AUTH_METHOD_OPTIONS,
    ROLE_OPTIONS,
    sanitizePhone,
    type UserFormState,
} from './userForm';

interface AddUserModalProps {
    form: UserFormState;
    onChange: (form: UserFormState) => void;
    onSubmit: () => void;
    onClose: () => void;
    submitting: boolean;
    errorMsg: string | null;
}

/**
 * Create a staff account. Address is read-only — it is owned by
 * Administrative Settings and mirrored here, and the department/institution
 * default arrives pre-filled from the same source.
 */
export default function AddUserModal({
    form,
    onChange,
    onSubmit,
    onClose,
    submitting,
    errorMsg,
}: AddUserModalProps) {
    const set = <K extends keyof UserFormState>(key: K, value: UserFormState[K]) =>
        onChange({ ...form, [key]: value });

    return (
        <AdminModal
            title="Add Staff Account"
            subtitle="Create a new access account for portal personnel"
            icon={<UserPlus className="w-4 h-4" />}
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
                        {submitting ? 'Creating...' : 'Create Account'}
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
                <AdminField label="Full Name" htmlFor="add_full_name">
                    <AdminInput
                        id="add_full_name"
                        type="text"
                        required
                        value={form.fullName}
                        onChange={(e) => set('fullName', e.target.value)}
                        placeholder="e.g. Juan Dela Cruz"
                    />
                </AdminField>

                <AdminField label="Title" htmlFor="add_title">
                    <AdminInput
                        id="add_title"
                        type="text"
                        value={form.title}
                        onChange={(e) => set('title', e.target.value)}
                        placeholder="e.g. Municipal Engineer"
                    />
                </AdminField>

                <AdminField label="Email Address" htmlFor="add_email">
                    <AdminInput
                        id="add_email"
                        type="email"
                        required
                        value={form.email}
                        onChange={(e) => set('email', e.target.value)}
                        placeholder="e.g. juan@himlayan.gov.ph"
                    />
                </AdminField>

                <AdminField
                    label="Phone Number"
                    htmlFor="add_phone"
                    hint="Exactly 11 digits, numbers only."
                >
                    <AdminInput
                        id="add_phone"
                        type="tel"
                        inputMode="numeric"
                        required
                        maxLength={11}
                        value={form.phone}
                        onChange={(e) => set('phone', sanitizePhone(e.target.value))}
                        placeholder="09171234567"
                        className="font-mono"
                    />
                </AdminField>

                <AdminField
                    label="Authentication Method"
                    hint="The user sets their own password. You only authorize their email."
                >
                    <div className="space-y-1.5">
                        {AUTH_METHOD_OPTIONS.map((option) => {
                            const active = form.authMethod === option.value;
                            return (
                                <label
                                    key={option.value}
                                    className={`flex items-start gap-2.5 rounded-md border px-3 py-2.5 cursor-pointer ${
                                        active
                                            ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                                            : 'border-border bg-card hover:bg-muted'
                                    }`}
                                >
                                    <input
                                        type="radio"
                                        name="auth_method"
                                        value={option.value}
                                        checked={active}
                                        onChange={() => set('authMethod', option.value)}
                                        className="mt-0.5 accent-primary"
                                    />
                                    <span className="min-w-0">
                                        <span className="block text-xs font-bold text-foreground">
                                            {option.title}
                                        </span>
                                        <span className="block text-[11px] text-muted-fg">
                                            {option.description}
                                        </span>
                                    </span>
                                </label>
                            );
                        })}
                    </div>
                </AdminField>

                <AdminField
                    label="Location Address"
                    htmlFor="add_address"
                    hint="Managed in Administrative Settings."
                >
                    <input
                        id="add_address"
                        type="text"
                        readOnly
                        value={form.address}
                        placeholder="Set in Administrative Settings"
                        title="Set from Administrative Settings"
                        className={ADMIN_READONLY_INPUT_CLASS}
                    />
                </AdminField>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <AdminField label="Access Role" htmlFor="add_role">
                        <AdminSelect
                            id="add_role"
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

                    <AdminField
                        label="Institution"
                        htmlFor="add_department"
                        hint="Defaults from Administrative Settings."
                    >
                        <input
                            id="add_department"
                            type="text"
                            readOnly
                            value={form.department}
                            title={`Set in Administrative Settings → ${form.department}`}
                            className={ADMIN_READONLY_INPUT_CLASS}
                        />
                    </AdminField>
                </div>

                {/* Keeps Enter-to-submit working without a visible second button. */}
                <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
            </form>
        </AdminModal>
    );
}