import React, { useEffect, useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import { motion } from 'motion/react';
import { UserPlus, CheckCircle2, Sparkles, MapPin, LogIn, UserRoundPlus, ShieldCheck } from 'lucide-react';
import type { AuthUser } from '@/types/inertia';
import solanoLguSealImg from '@/assets/images/solano_lgu_seal_1784964597638.jpg';
import himlayanLogoOfficialImg from '@/assets/images/himlayan_ng_bayan_logo_2026.png';

interface InvitePreview {
    data?: {
        id: string;
        role: string;
        inviter?: { name: string } | null;
    };
    cemetery?: {
        id: string;
        name: string;
    };
    inviter?: { name: string; email: string } | null;
}

export default function InviteAcceptPage({ inviteToken }: { inviteToken: string }) {
    const { auth } = usePage().props;
    const user = auth.user as AuthUser | null;

    const [preview, setPreview] = useState<InvitePreview | null>(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [accepting, setAccepting] = useState(false);
    const [accepted, setAccepted] = useState(false);

    useEffect(() => {
        let active = true;
        window.axios
            .get(`/api/invites/${inviteToken}/preview`)
            .then((res) => {
                if (active) setPreview(res.data as InvitePreview);
            })
            .catch(() => {
                if (active) setError('This invite is invalid or has expired.');
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [inviteToken]);

    const handleAccept = async () => {
        if (!user) return;
        setAccepting(true);
        setError('');
        try {
            const res = await window.axios.post(`/api/invites/${inviteToken}/accept`);
            setAccepted(true);
            const cemeteryId = (res.data as { cemetery_id?: string }).cemetery_id;
            setTimeout(() => {
                router.visit(`/engineer/workspace?cemeteryId=${encodeURIComponent(cemeteryId || '')}`);
            }, 1200);
        } catch (err: unknown) {
            const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
            setError(msg || 'Unable to accept this invite. Please try again.');
            setAccepting(false);
        }
    };

    const cemeteryName = preview?.cemetery?.name || 'Himlayan Cemetery';
    const inviterName = preview?.inviter?.name || preview?.data?.inviter?.name || 'an engineer';

    return (
        <div className="min-h-screen bg-slate-950 font-body text-slate-900 relative overflow-hidden flex flex-col selection:bg-emerald-500 selection:text-white">
            {/* Ambient backdrop */}
            <div className="absolute inset-0 bg-gradient-to-br from-emerald-950 via-slate-950 to-purple-950" />
            <div className="absolute -top-32 -right-32 w-96 h-96 rounded-full bg-emerald-500/10 blur-3xl" />
            <div className="absolute -bottom-32 -left-32 w-96 h-96 rounded-full bg-purple-500/10 blur-3xl" />

            {/* Top bar */}
            <div className="relative z-10 px-6 sm:px-10 py-5 flex items-center gap-3">
                <img
                    src={solanoLguSealImg}
                    alt="LGU Solano Seal"
                    className="w-10 h-10 rounded-full object-cover border border-white/10 shadow-lg"
                />
                <span className="text-white/30 font-light text-xl select-none">|</span>
                <img
                    src={himlayanLogoOfficialImg}
                    alt="Himlayan ng Bayan Logo"
                    className="h-9 max-w-[200px] object-contain opacity-90"
                />
            </div>

            <main className="relative z-10 flex-1 flex items-center justify-center p-4">
                <motion.div
                    initial={{ opacity: 0, y: 16, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.35 }}
                    className="w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-white/10 overflow-hidden"
                >
                    <div className="bg-gradient-to-r from-emerald-600 to-teal-700 px-6 py-5 text-white">
                        <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                                <UserPlus className="w-5 h-5" />
                            </div>
                            <div>
                                <h1 className="font-heading font-bold text-lg leading-tight">Workspace Invite</h1>
                                <p className="text-[11px] text-emerald-100 font-medium flex items-center gap-1">
                                    <Sparkles className="w-3 h-3" />
                                    Collaborative cemetery editing
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="p-6">
                        {loading ? (
                            <div className="py-10 text-center text-slate-400 text-xs">Checking invite...</div>
                        ) : error && !preview ? (
                            <div className="text-center py-8">
                                <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mb-3">
                                    <UserPlus className="w-6 h-6" />
                                </div>
                                <p className="text-sm font-bold text-slate-800">{error}</p>
                                <Link
                                    href="/"
                                    className="inline-block mt-4 text-xs font-bold text-emerald-700 hover:underline"
                                >
                                    Back to home
                                </Link>
                            </div>
                        ) : (
                            <>
                                <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                                    <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                                        <MapPin className="w-5 h-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                            You're invited to edit
                                        </div>
                                        <div className="font-heading font-bold text-slate-900 truncate">{cemeteryName}</div>
                                    </div>
                                </div>

                                {accepted ? (
                                    <div className="mt-5 text-center py-6">
                                        <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
                                        <p className="font-bold text-slate-900 text-sm">You've joined the workspace!</p>
                                        <p className="text-xs text-slate-500 mt-1">Opening {cemeteryName}...</p>
                                    </div>
                                ) : user ? (
                                    <div className="mt-5 space-y-4">
                                        <div className="flex items-center gap-3 p-3 rounded-2xl bg-purple-50 border border-purple-100">
                                            <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-purple-500 to-indigo-500 flex items-center justify-center text-white font-bold text-sm shrink-0">
                                                {user.full_name?.charAt(0) || 'E'}
                                            </div>
                                            <div className="min-w-0">
                                                <div className="text-xs font-bold text-slate-900 truncate">
                                                    {user.full_name} {user.role === 'engineer' ? '' : `(${user.role.replace('_', ' ')})`}
                                                </div>
                                                <div className="text-[10px] text-slate-500 truncate">{user.email}</div>
                                            </div>
                                        </div>

                                        {error && (
                                            <p className="text-[11px] text-rose-600 font-bold bg-rose-50 border border-rose-100 rounded-xl px-3 py-2">
                                                {error}
                                            </p>
                                        )}

                                        <button
                                            onClick={handleAccept}
                                            disabled={accepting}
                                            className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                                        >
                                            <ShieldCheck className="w-4 h-4" />
                                            {accepting ? 'Accepting invite...' : `Accept Invite & Open ${cemeteryName}`}
                                        </button>

                                        {preview?.inviter && (
                                            <p className="text-[11px] text-slate-500 text-center">
                                                Invited by <strong className="text-slate-700">{inviterName}</strong> as{' '}
                                                <span className="font-bold text-purple-700 capitalize">
                                                    {preview.data?.role || 'editor'}
                                                </span>
                                            </p>
                                        )}
                                    </div>
                                ) : (
                                    <div className="mt-5 space-y-3">
                                        <p className="text-xs text-slate-600 text-center leading-relaxed">
                                            Sign in or create an account to join{' '}
                                            <strong className="text-slate-900">{cemeteryName}</strong> as a co-editor.
                                        </p>
                                        <button
                                            onClick={() => router.visit('/login', { preserveState: false })}
                                            className="w-full py-3 bg-slate-900 hover:bg-black text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer active:scale-95"
                                        >
                                            <LogIn className="w-4 h-4" />
                                            Log In to Accept
                                        </button>
                                        <button
                                            onClick={() => router.visit('/register', { preserveState: false })}
                                            className="w-full py-3 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-95"
                                        >
                                            <UserRoundPlus className="w-4 h-4" />
                                            Create an Account
                                        </button>
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </motion.div>
            </main>
        </div>
    );
}
