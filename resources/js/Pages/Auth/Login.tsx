import React, { useState } from 'react';
import { Link, useForm } from '@inertiajs/react';
import { NoIndex } from '@/Components/Public/NoIndex';
import { ArrowLeft, Lock, Mail, Eye, EyeOff, Loader2, AlertTriangle } from 'lucide-react';
import { motion } from 'motion/react';

import AuthSplitLayout from '@/Layouts/AuthSplitLayout';

export default function Login({
    status,
    canResetPassword,
    googleAuthEnabled = false,
}: {
    status?: string;
    canResetPassword?: boolean;
    googleAuthEnabled?: boolean;
}) {
    const { data, setData, post, processing, errors, reset } = useForm({
        email: '',
        password: '',
        remember: false,
    });
    const [showPassword, setShowPassword] = useState(false);

    const handleLogin = (e: React.FormEvent) => {
        e.preventDefault();
        post(route('login'), {
            onFinish: () => reset('password'),
        });
    };

    return (
        <>
            <NoIndex title="Staff Login" path="/login" />
            <AuthSplitLayout>
                <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.5 }}
                    className="relative z-20 w-full max-w-md rounded-3xl border border-parchment-line bg-parchment-card p-8 shadow-2xl sm:p-10"
                >
                    <div className="mb-8">
                        <span className="mb-4 inline-block rounded-full border border-parchment-line bg-parchment px-4 py-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-gold-deep">
                            Authorized Personnel Only
                        </span>
                        <h2 className="font-heading text-3xl font-bold italic text-ink">
                            Welcome Back
                        </h2>
                        <p className="mt-2 text-sm text-ink-muted">
                            Sign in with your government email credentials to access the
                            dashboard.
                        </p>
                    </div>

                    {status && (
                        <div
                            className={`mb-4 rounded-xl border px-4 py-3 text-sm font-medium ${
                                status.toLowerCase().includes('suspended')
                                    ? 'border-destructive/30 bg-destructive/10 text-destructive'
                                    : 'border-success/30 bg-success/10 text-success'
                            }`}
                        >
                            {status}
                        </div>
                    )}

                    {(errors.email || errors.password) && (
                        <motion.div
                            initial={{ opacity: 0, y: -10 }}
                            animate={{ opacity: 1, y: 0 }}
                            role="alert"
                            aria-live="assertive"
                            className="mb-6 rounded-2xl border-2 border-destructive/30 bg-destructive/10 p-5"
                        >
                            <div className="flex items-start gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-destructive/25 bg-destructive/15">
                                    <AlertTriangle className="h-5 w-5 text-destructive" />
                                </div>
                                <div className="min-w-0">
                                    <p className="mb-1 text-sm font-bold text-destructive">
                                        Sign-in failed
                                    </p>
                                    <p className="text-xs leading-relaxed text-destructive/80">
                                        {errors.email || errors.password}
                                    </p>
                                </div>
                            </div>
                        </motion.div>
                    )}

                    {/* Form */}
                    <form onSubmit={handleLogin} className="space-y-5">
                        <div>
                            <label className="mb-2 block text-xs font-bold uppercase tracking-[0.12em] text-ink">
                                Email Address
                            </label>
                            <div className="group relative">
                                <Mail className="absolute left-4 top-3.5 h-5 w-5 text-ink-muted transition-colors group-focus-within:text-navy" />
                                <input
                                    type="email"
                                    required
                                    value={data.email}
                                    onChange={(e) => setData('email', e.target.value)}
                                    placeholder="name@himlayan.gov.ph"
                                    className="w-full rounded-xl border border-parchment-line bg-parchment py-3.5 pl-11 pr-4 text-sm text-ink shadow-sm transition-all placeholder:text-ink-muted/70 focus:border-navy focus:outline-none focus:ring-4 focus:ring-navy/15"
                                />
                            </div>
                        </div>

                        <div>
                            <div className="mb-2 flex items-center justify-between">
                                <label className="block text-xs font-bold uppercase tracking-[0.12em] text-ink">
                                    Password
                                </label>
                                {canResetPassword && (
                                    <Link
                                        href={route('password.request')}
                                        className="text-xs font-semibold text-navy transition-colors hover:text-gold-deep hover:underline"
                                    >
                                        Forgot?
                                    </Link>
                                )}
                            </div>
                            <div className="group relative">
                                <Lock className="absolute left-4 top-3.5 h-5 w-5 text-ink-muted transition-colors group-focus-within:text-navy" />
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    required
                                    value={data.password}
                                    onChange={(e) => setData('password', e.target.value)}
                                    placeholder="••••••••"
                                    className="w-full rounded-xl border border-parchment-line bg-parchment py-3.5 pl-11 pr-12 text-sm text-ink shadow-sm transition-all placeholder:text-ink-muted/70 focus:border-navy focus:outline-none focus:ring-4 focus:ring-navy/15"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-4 top-3.5 cursor-pointer text-ink-muted transition-colors hover:text-navy"
                                >
                                    {showPassword ? (
                                        <EyeOff className="h-5 w-5" />
                                    ) : (
                                        <Eye className="h-5 w-5" />
                                    )}
                                </button>
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={processing}
                            className="mt-4 flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-gold px-6 py-4 text-sm font-bold text-navy shadow-lg transition-all hover:bg-gold-soft disabled:opacity-70"
                        >
                            {processing ? (
                                <>
                                    <Loader2 className="h-5 w-5 animate-spin" />
                                    <span>Authenticating...</span>
                                </>
                            ) : (
                                <span>Access Dashboard</span>
                            )}
                        </button>
                    </form>

                    {/* Google SSO — same users table, linked by email */}
                    {googleAuthEnabled && (
                        <div className="mt-6">
                            <div className="relative my-5">
                                <div className="absolute inset-0 flex items-center" aria-hidden="true">
                                    <span className="w-full border-t border-parchment-line" />
                                </div>
                                <div className="relative flex justify-center">
                                    <span className="bg-parchment-card px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-ink-muted">
                                        or
                                    </span>
                                </div>
                            </div>

                            <a
                                href={route('google.redirect')}
                                className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-full border border-parchment-line bg-parchment-card px-6 py-4 text-sm font-bold text-ink shadow-sm transition-all hover:bg-parchment"
                            >
                                <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                                </svg>
                                <span>Sign in with Google</span>
                            </a>
                        </div>
                    )}

                    {/* Mobile Back Link */}
                    <div className="pt-8 text-center lg:hidden">
                        <Link
                            href="/"
                            className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted transition-colors hover:text-navy"
                        >
                            <ArrowLeft className="h-3 w-3" /> Return to Website
                        </Link>
                    </div>
                </motion.div>
            </AuthSplitLayout>
        </>
    );
}
