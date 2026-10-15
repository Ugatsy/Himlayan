import React from 'react';
import { Link } from '@inertiajs/react';
import { NoIndex } from '@/Components/Public/NoIndex';
import { ArrowLeft, Clock, Link2, Lock, UserX } from 'lucide-react';

type InviteInvalidReason = 'not_found' | 'expired' | 'used' | 'locked';

const MESSAGES: Record<
    InviteInvalidReason,
    { title: string; body: string; icon: React.ReactNode }
> = {
    not_found: {
        title: 'Invalid invite link',
        body: 'This invite link is invalid.',
        icon: <Link2 className="w-6 h-6" />,
    },
    expired: {
        title: 'Invite expired',
        body: 'This invite link has expired. Contact an administrator.',
        icon: <Clock className="w-6 h-6" />,
    },
    used: {
        title: 'Invite already used',
        body: 'This invite has already been used. Sign in instead.',
        icon: <UserX className="w-6 h-6" />,
    },
    locked: {
        title: 'Invite locked',
        body: 'Too many failed attempts. Contact an administrator.',
        icon: <Lock className="w-6 h-6" />,
    },
};

export default function InviteInvalid({ reason }: { reason: InviteInvalidReason }) {
    const message = MESSAGES[reason] ?? MESSAGES.not_found;

    return (
        <>
            <NoIndex title={message.title} path="/login" />
            <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 font-body text-slate-900">
                <div className="w-full max-w-md bg-white border border-slate-200/60 rounded-3xl p-8 sm:p-10 shadow-xl text-center">
                    <div className="mx-auto w-14 h-14 rounded-full bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600 mb-5">
                        {message.icon}
                    </div>

                    <span className="inline-block bg-slate-100 text-slate-600 rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-widest border border-slate-200">
                        Account Invitation
                    </span>

                    <h1 className="text-2xl font-heading italic font-bold text-slate-900 mt-4">
                        {message.title}
                    </h1>
                    <p className="text-sm text-slate-500 mt-3 leading-relaxed">{message.body}</p>

                    <Link
                        href="/login"
                        className="mt-8 inline-flex w-full items-center justify-center gap-2 bg-slate-900 hover:bg-emerald-700 text-white font-bold py-4 rounded-xl text-sm shadow-lg shadow-slate-900/20 transition-all"
                    >
                        <ArrowLeft className="w-4 h-4" /> Go to sign in
                    </Link>
                </div>
            </div>
        </>
    );
}
