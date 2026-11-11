import { ReactNode } from 'react';

import AuthSplitLayout from '@/Layouts/AuthSplitLayout';

/**
 * Card shell for the secondary auth screens (reset / confirm password, verify
 * email) — same split layout and parchment card as Login and ForgotPassword.
 */
export default function GuestLayout({
    badge,
    title,
    description,
    children,
}: {
    badge: string;
    title: string;
    description?: ReactNode;
    children: ReactNode;
}) {
    return (
        <AuthSplitLayout>
            <div className="relative z-20 w-full max-w-md rounded-3xl border border-parchment-line bg-parchment-card p-8 shadow-2xl sm:p-10">
                <div className="mb-8">
                    <span className="mb-4 inline-block rounded-full border border-parchment-line bg-parchment px-4 py-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-gold-deep">
                        {badge}
                    </span>
                    <h2 className="font-heading text-3xl font-bold italic text-ink">{title}</h2>
                    {description && (
                        <p className="mt-2 text-sm leading-relaxed text-ink-muted">{description}</p>
                    )}
                </div>
                {children}
            </div>
        </AuthSplitLayout>
    );
}
