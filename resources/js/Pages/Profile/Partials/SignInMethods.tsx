import DangerButton from '@/Components/DangerButton';
import SecondaryButton from '@/Components/SecondaryButton';
import { router } from '@inertiajs/react';

interface SignInMethodsProps {
    className?: string;
    hasPassword: boolean;
    googleLinked: boolean;
    googleEmail: string | null;
    authMethod: string;
    lastPasswordChange: string | null;
}

const badgeClass = (active: boolean): string =>
    `inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
        active
            ? 'bg-success/10 text-success'
            : 'bg-muted text-muted-fg'
    }`;

export default function SignInMethods({
    className = '',
    hasPassword,
    googleLinked,
    googleEmail,
    authMethod,
    lastPasswordChange,
}: SignInMethodsProps) {
    const scrollToPasswordForm = () => {
        // Immediate scroll, not smooth. Animated scrolling is a known
        // vestibular trigger and this account area is meant to stay calm.
        document.getElementById('update-password')?.scrollIntoView();
    };

    const handleLinkGoogle = () => {
        window.location.href = route('google.link');
    };

    const handleUnlinkGoogle = () => {
        if (
            window.confirm(
                'Unlink your Google account? You will no longer be able to sign in with Google.',
            )
        ) {
            router.delete(route('google.unlink'));
        }
    };

    return (
        <section className={className}>
            <header>
                <h2 className="font-display text-sm font-bold text-foreground">
                    Sign-In Methods
                </h2>

                <p className="mt-1 text-sm text-muted-fg">
                    How you can sign in to your account. You currently sign in
                    with{' '}
                    {authMethod === 'both'
                        ? 'your password or Google'
                        : authMethod === 'google'
                          ? 'Google only'
                          : 'your password'}
                    .
                </p>
            </header>

            <div className="mt-6 grid gap-6 sm:grid-cols-2">
                <div className="rounded-md border border-border p-4">
                    <div className="flex items-center justify-between">
                        <h3 className="text-sm font-medium text-foreground">
                            Password
                        </h3>

                        <span className={badgeClass(hasPassword)}>
                            {hasPassword ? 'Set' : 'Not set'}
                        </span>
                    </div>

                    <p className="mt-2 text-sm text-muted-fg">
                        {hasPassword
                            ? lastPasswordChange
                                ? `Last changed ${new Date(
                                      lastPasswordChange,
                                  ).toLocaleDateString()}`
                                : 'Your password is set.'
                            : 'No password set. You sign in with Google only.'}
                    </p>

                    <div className="mt-4">
                        <SecondaryButton onClick={scrollToPasswordForm} variant="dashboard">
                            {hasPassword
                                ? 'Change password'
                                : 'Set a password'}
                        </SecondaryButton>
                    </div>
                </div>

                <div className="rounded-md border border-border p-4">
                    <div className="flex items-center justify-between">
                        <h3 className="text-sm font-medium text-foreground">
                            Google
                        </h3>

                        <span className={badgeClass(googleLinked)}>
                            {googleLinked ? 'Linked' : 'Not linked'}
                        </span>
                    </div>

                    <p className="mt-2 text-sm text-muted-fg">
                        {googleLinked
                            ? `Connected as ${googleEmail}`
                            : 'Not linked. Link Google to sign in with your Google account.'}
                    </p>

                    <div className="mt-4">
                        {googleLinked ? (
                            <DangerButton
                                onClick={handleUnlinkGoogle}
                                disabled={!hasPassword}
                                title={
                                    hasPassword
                                        ? 'Unlink Google account'
                                        : 'Set a password first'
                                }
                            >
                                Unlink
                            </DangerButton>
                        ) : (
                            <SecondaryButton onClick={handleLinkGoogle} variant="dashboard">
                                Link Google
                            </SecondaryButton>
                        )}
                    </div>
                </div>
            </div>
        </section>
    );
}
