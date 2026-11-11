import PrimaryButton from '@/Components/PrimaryButton';
import GuestLayout from '@/Layouts/GuestLayout';
import { Link, useForm } from '@inertiajs/react';
import { FormEventHandler } from 'react';

export default function VerifyEmail({ status }: { status?: string }) {
    const { post, processing } = useForm({});

    const submit: FormEventHandler = (e) => {
        e.preventDefault();

        post(route('verification.send'));
    };

    return (
        <GuestLayout
            badge="Email Verification"
            title="Verify your email"
            description="Before getting started, please verify your email address by clicking the link we just emailed to you. If you didn't receive it, we will gladly send you another."
        >
            {status === 'verification-link-sent' && (
                <div className="mb-4 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm font-medium text-success">
                    A new verification link has been sent to your email address.
                </div>
            )}

            <form onSubmit={submit} className="flex flex-col items-center gap-4">
                <PrimaryButton className="w-full" disabled={processing}>
                    Resend Verification Email
                </PrimaryButton>

                <Link
                    href={route('logout')}
                    method="post"
                    as="button"
                    className="cursor-pointer text-xs font-semibold text-navy transition-colors hover:text-gold-deep"
                >
                    Log Out
                </Link>
            </form>
        </GuestLayout>
    );
}
