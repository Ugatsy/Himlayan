import DangerButton from '@/Components/DangerButton';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { Head, router, usePage, type PageProps } from '@inertiajs/react';
import { ShieldCheck } from 'lucide-react';
import { accountAvatarUrl, accountInitial, accountRoleLabel } from '@/Components/AccountMenu';
import DeleteUserForm from './Partials/DeleteUserForm';
import SignInMethods from './Partials/SignInMethods';
import UpdatePasswordForm from './Partials/UpdatePasswordForm';
import UpdateProfileInformationForm from './Partials/UpdateProfileInformationForm';

interface EditProps {
    mustVerifyEmail?: boolean;
    status?: string;
    hasPassword: boolean;
    googleLinked: boolean;
    googleEmail: string | null;
    authMethod: string;
    lastPasswordChange: string | null;
}

/**
 * Profile page.
 *
 * Structure: Account Summary → Profile Details → Sign-In & Security →
 * Danger Zone. Everything is visible on one scroll — no tabs, no animated
 * disclosure, no automatic focus. The avatar is static; the gold accent is a
 * plain border, never an animation.
 */
export default function Edit({
    mustVerifyEmail,
    status,
    hasPassword,
    googleLinked,
    googleEmail,
    authMethod,
    lastPasswordChange,
}: EditProps) {
    const { flash, errors, auth } = usePage<PageProps>().props;
    const user = auth?.user ?? null;

    const flashStatus =
        typeof flash?.status === 'string' ? flash.status : null;
    const flashError = typeof flash?.error === 'string' ? flash.error : null;
    const googleLinkError =
        typeof errors?.google_link === 'string' ? errors.google_link : null;

    const displayName = user?.full_name || user?.name || 'Account';
    // Uploaded photo wins; falls back to the linked Google picture.
    const avatar = accountAvatarUrl(user);
    const role = accountRoleLabel(user?.role);
    const initial = accountInitial(user);

    const emailVerified = Boolean(user?.email_verified_at);

    const handleSecureAccount = () => {
        if (
            window.confirm(
                'Secure this account? All other sessions will be signed out and you will receive an email to reset your password.',
            )
        ) {
            router.post(route('profile.secure'));
        }
    };

    const card = 'bg-card border border-border rounded-lg p-6 shadow-sm';
    const sectionHeading = 'font-display text-base font-bold text-foreground';
    const sectionSub = 'mt-1 text-sm text-muted-fg';

    return (
        <AuthenticatedLayout
            header={
                <div className="max-w-3xl space-y-6">
                    {/* Page header */}
                    <div>
                        <span className="text-[11px] font-bold uppercase tracking-widest text-primary">
                            Account settings
                        </span>
                        <h1 className="font-display text-2xl font-bold text-foreground mt-1">
                            My Profile
                        </h1>
                        <p className="text-xs text-muted-fg mt-1">
                            Your account details, sign-in methods and security.
                        </p>
                    </div>

                    {flashStatus && (
                        <div
                            role="status"
                            className="rounded-md bg-success/10 border border-success/30 px-4 py-3 text-sm font-medium text-success"
                        >
                            {flashStatus}
                        </div>
                    )}

                    {(flashError ?? googleLinkError) && (
                        <div
                            role="alert"
                            className="rounded-md bg-destructive/10 border border-destructive/30 px-4 py-3 text-sm font-medium text-destructive"
                        >
                            {flashError ?? googleLinkError}
                        </div>
                    )}

                    {/* ── Account Summary ─────────────────────────────────── */}
                    <section className={card}>
                        <div className="flex items-center gap-4">
                            {/* Static avatar: gold is a plain border, no animation. */}
                            <div className="h-16 w-16 shrink-0 rounded-full border-2 border-secondary bg-primary text-primary-fg font-display text-xl font-bold flex items-center justify-center overflow-hidden">
                                {avatar ? (
                                    <img src={avatar} alt="" className="w-full h-full object-cover" />
                                ) : (
                                    initial
                                )}
                            </div>

                            <div className="min-w-0">
                                <h2 className="font-display text-lg font-bold text-foreground truncate">
                                    {displayName}
                                </h2>
                                <p className="text-sm text-muted-fg truncate">{user?.email}</p>
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                    <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold bg-primary/10 text-primary">
                                        <ShieldCheck className="w-3 h-3" />
                                        {role}
                                    </span>
                                    <span
                                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                                            emailVerified
                                                ? 'bg-success/10 text-success'
                                                : 'bg-secondary/20 text-secondary-fg'
                                        }`}
                                    >
                                        {emailVerified ? 'Email verified' : 'Email unverified'}
                                    </span>
                                    <span
                                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                                            user?.is_active
                                                ? 'bg-success/10 text-success'
                                                : 'bg-destructive/10 text-destructive'
                                        }`}
                                    >
                                        {user?.is_active ? 'Active' : 'Suspended'}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ── 1. Profile Details ───────────────────────────────── */}
                    <section className={card}>
                        <header className="mb-5">
                            <h2 className={sectionHeading}>Profile Details</h2>
                            <p className={sectionSub}>
                                Your name, email address, phone number and photo.
                            </p>
                        </header>
                        <UpdateProfileInformationForm
                            mustVerifyEmail={mustVerifyEmail}
                            status={status}
                        />
                    </section>

                    {/* ── 2. Sign-In & Security ───────────────────────────── */}
                    <section className={card}>
                        <header className="mb-5">
                            <h2 className={sectionHeading}>Sign-In &amp; Security</h2>
                            <p className={sectionSub}>
                                How you sign in, your password, and ways to secure the
                                account.
                            </p>
                        </header>

                        <div className="space-y-8">
                            <SignInMethods
                                hasPassword={hasPassword}
                                googleLinked={googleLinked}
                                googleEmail={googleEmail}
                                authMethod={authMethod}
                                lastPasswordChange={lastPasswordChange}
                            />

                            <div className="border-t border-border pt-6">
                                <UpdatePasswordForm hasPassword={hasPassword} />
                            </div>

                            <div className="border-t border-border pt-6">
                                <header>
                                    <h3 className="text-sm font-bold text-foreground">
                                        Secure Account
                                    </h3>
                                    <p className={sectionSub}>
                                        Sign out all other devices, require a password
                                        change, and email yourself a secure password-reset
                                        link.
                                    </p>
                                </header>

                                <div className="mt-4">
                                    <DangerButton onClick={handleSecureAccount}>
                                        Secure Account
                                    </DangerButton>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ── 3. Danger Zone ──────────────────────────────────── */}
                    <section className="bg-card border border-destructive/30 rounded-lg p-6 shadow-sm">
                        <header className="mb-5">
                            <h2 className={`${sectionHeading} text-destructive`}>
                                Danger Zone
                            </h2>
                            <p className={sectionSub}>
                                Destructive account actions. These cannot be undone.
                            </p>
                        </header>
                        <DeleteUserForm />
                    </section>
                </div>
            }
        >
            <Head title="Profile" />
        </AuthenticatedLayout>
    );
}
