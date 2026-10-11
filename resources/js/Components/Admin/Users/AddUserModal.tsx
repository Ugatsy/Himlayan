import React from 'react';
import {
    BadgeCheck,
    Check,
    Lock,
    Mail,
    Phone,
    ShieldCheck,
    User,
    UserPlus,
} from 'lucide-react';
import {
    ADMIN_READONLY_INPUT_CLASS,
    AdminAlert,
    AdminButton,
    AdminField,
    AdminInput,
    AdminModal,
} from '@/Components/Admin/AdminUi';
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

/** Navy chip + hairline rule — replaces bare stacked fields with sections. */
function FormSection({ icon, title }: { icon: React.ReactNode; title: string }) {
    return (
        <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-primary shrink-0">
                {icon}
            </span>
            <span className="text-[11px] font-bold uppercase tracking-widest text-primary">
                {title}
            </span>
            <span className="h-px flex-1 bg-border" aria-hidden="true" />
        </div>
    );
}

/** Radio-card shell shared by the access-role and sign-in-method pickers. */
function OptionCard({
    active,
    htmlFor,
    title,
    description,
    icon: Icon,
    children,
}: {
    active: boolean;
    htmlFor: string;
    title: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
    children: React.ReactNode;
}) {
    return (
        <label
            htmlFor={htmlFor}
            className={`flex items-start gap-2.5 rounded-md border px-3 py-2.5 cursor-pointer transition-colors ${
                active
                    ? 'border-primary bg-primary/5'
                    : 'border-border bg-card hover:bg-muted'
            } has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/30`}
        >
            <span
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                    active ? 'bg-primary text-primary-fg' : 'bg-muted text-muted-fg'
                }`}
            >
                <Icon className="w-3.5 h-3.5" />
            </span>
            <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold text-foreground">{title}</span>
                <span className="block text-[11px] text-muted-fg leading-snug">{description}</span>
            </span>
            <span
                aria-hidden="true"
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    active ? 'border-primary bg-primary text-primary-fg' : 'border-border bg-card'
                }`}
            >
                {active && <Check className="w-3 h-3" />}
            </span>
            {children}
        </label>
    );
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
            subtitle="Authorize portal personnel and configure their sign-in method"
            icon={<UserPlus className="w-4 h-4" />}
            headerVariant="band"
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
                        icon={submitting ? undefined : <UserPlus className="w-4 h-4" />}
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
                className="space-y-5"
            >
                <FormSection icon={<User className="w-3.5 h-3.5" />} title="Account details" />

                <div className="space-y-4">
                    <AdminField label="Full Name" htmlFor="add_full_name">
                        <AdminInput
                            id="add_full_name"
                            type="text"
                            required
                            value={form.fullName}
                            onChange={(e) => set('fullName', e.target.value)}
                            placeholder="e.g. Juan Dela Cruz"
                            icon={<User className="w-4 h-4" />}
                        />
                    </AdminField>

                    <AdminField label="Position / Title" htmlFor="add_title">
                        <AdminInput
                            id="add_title"
                            type="text"
                            value={form.title}
                            onChange={(e) => set('title', e.target.value)}
                            placeholder="e.g. Municipal Engineer"
                            icon={<BadgeCheck className="w-4 h-4" />}
                        />
                    </AdminField>

                    <AdminField label="Email Address" htmlFor="add_email">
                        <AdminInput
                            id="add_email"
                            type="email"
                            required
                            value={form.email}
                            onChange={(e) => set('email', e.target.value)}
                            placeholder="juan@himlayan.gov.ph"
                            icon={<Mail className="w-4 h-4" />}
                        />
                    </AdminField>

                    <AdminField
                        label="Phone Number"
                        htmlFor="add_phone"
                        hint={`${form.phone.length} of 11 digits — numbers only.`}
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
                            className="font-mono tracking-wide"
                            icon={<Phone className="w-4 h-4" />}
                            trailing={
                                form.phone.length === 11 ? (
                                    <Check className="w-4 h-4 text-success" />
                                ) : undefined
                            }
                        />
                    </AdminField>
                </div>

                <FormSection
                    icon={<ShieldCheck className="w-3.5 h-3.5" />}
                    title="Access &amp; sign-in"
                />

                <AdminField label="Access Role">
                    <div className="space-y-2">
                        {ROLE_OPTIONS.map((option) => (
                            <OptionCard
                                key={option.value}
                                active={form.role === option.value}
                                htmlFor={`add_role_${option.value}`}
                                title={option.label}
                                description={option.description}
                                icon={option.icon}
                            >
                                <input
                                    id={`add_role_${option.value}`}
                                    type="radio"
                                    name="add_role"
                                    value={option.value}
                                    checked={form.role === option.value}
                                    onChange={() => set('role', option.value)}
                                    className="sr-only"
                                />
                            </OptionCard>
                        ))}
                    </div>
                    <p className="text-[10px] text-muted-fg">
                        Roles are enforced server-side on every request.
                    </p>
                </AdminField>

                <AdminField
                    label="Authentication Method"
                    hint="The user sets their own password. You only authorize their email."
                >
                    <div className="space-y-2">
                        {AUTH_METHOD_OPTIONS.map((option) => (
                            <OptionCard
                                key={option.value}
                                active={form.authMethod === option.value}
                                htmlFor={`add_auth_${option.value}`}
                                title={option.title}
                                description={option.description}
                                icon={option.icon}
                            >
                                <input
                                    id={`add_auth_${option.value}`}
                                    type="radio"
                                    name="add_auth_method"
                                    value={option.value}
                                    checked={form.authMethod === option.value}
                                    onChange={() => set('authMethod', option.value)}
                                    className="sr-only"
                                />
                            </OptionCard>
                        ))}
                    </div>
                </AdminField>

                <div className="rounded-md border border-border bg-muted p-3 space-y-3">
                    <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-fg">
                        <Lock className="w-3 h-3" />
                        Managed in Administrative Settings
                    </p>
                    <AdminField label="Location Address" htmlFor="add_address">
                        <input
                            id="add_address"
                            type="text"
                            readOnly
                            value={form.address}
                            placeholder="Not set in Administrative Settings"
                            title="Set from Administrative Settings"
                            className={ADMIN_READONLY_INPUT_CLASS}
                        />
                    </AdminField>
                    <AdminField label="Institution / Department" htmlFor="add_department">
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

                <p className="rounded-md border border-secondary/40 bg-secondary/10 px-3.5 py-2.5 text-[11px] text-secondary-fg">
                    The account shows as <strong>Pending first login</strong> until the user signs in
                    with the method above.
                </p>

                {/* Keeps Enter-to-submit working without a visible second button. */}
                <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
            </form>
        </AdminModal>
    );
}
