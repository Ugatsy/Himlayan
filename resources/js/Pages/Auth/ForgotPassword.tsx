import { Link, useForm } from '@inertiajs/react';
import { NoIndex } from '@/Components/Public/NoIndex';
import { ArrowLeft, Loader2, Lock, Mail } from 'lucide-react';
import { motion } from 'motion/react';
import type { FormEventHandler } from 'react';

import AuthSplitLayout from '@/Layouts/AuthSplitLayout';

export default function ForgotPassword({ status }: { status?: string }) {
    const { data, setData, post, processing, errors } = useForm({
        email: '',
    });

    const submit: FormEventHandler = (e) => {
        e.preventDefault();

        post(route('password.email'));
    };

    return (
        <>
            <NoIndex title="Forgot Password" path="/forgot-password" />
            <AuthSplitLayout>
                <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.5 }}
                    className="relative z-20 w-full max-w-md rounded-3xl border border-parchment-line bg-parchment-card p-8 shadow-2xl sm:p-10"
                >
                    <div className="mb-8">
                        <span className="mb-4 inline-block rounded-full border border-parchment-line bg-parchment px-4 py-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-gold-deep">
                            Password Reset
                        </span>
                        <h2 className="font-heading text-3xl font-bold italic text-ink">
                            Forgot your password?
                        </h2>
                        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                            No problem. Just let us know your email address and we will email you
                            a password reset link that will allow you to choose a new one.
                        </p>
                    </div>

                    {status && (
                        <div className="mb-4 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm font-medium text-success">
                            {status}
                        </div>
                    )}

                    <form onSubmit={submit} className="space-y-5">
                        <div>
                            <label
                                htmlFor="email"
                                className="mb-2 block text-xs font-bold uppercase tracking-[0.12em] text-ink"
                            >
                                Email Address
                            </label>
                            <div className="group relative">
                                <Mail className="absolute left-4 top-3.5 h-5 w-5 text-ink-muted transition-colors group-focus-within:text-navy" />
                                <input
                                    id="email"
                                    type="email"
                                    name="email"
                                    required
                                    value={data.email}
                                    onChange={(e) => setData('email', e.target.value)}
                                    placeholder="name@himlayan.gov.ph"
                                    className="w-full rounded-xl border border-parchment-line bg-parchment py-3.5 pl-11 pr-4 text-sm text-ink shadow-sm transition-all placeholder:text-ink-muted/70 focus:border-navy focus:outline-none focus:ring-4 focus:ring-navy/15"
                                />
                            </div>
                            {errors.email && (
                                <p role="alert" className="mt-2 text-xs font-medium text-destructive">
                                    {errors.email}
                                </p>
                            )}
                        </div>

                        <button
                            type="submit"
                            disabled={processing}
                            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-gold px-6 py-4 text-sm font-bold text-navy shadow-lg transition-all hover:bg-gold-soft disabled:opacity-70"
                        >
                            {processing ? (
                                <>
                                    <Loader2 className="h-5 w-5 animate-spin" />
                                    <span>Sending Reset Link...</span>
                                </>
                            ) : (
                                <span>Email Password Reset Link</span>
                            )}
                        </button>
                    </form>

                    <div className="flex flex-col items-center gap-4 pt-8 text-center text-xs">
                        <Link
                            href={route('login')}
                            className="inline-flex items-center gap-1.5 font-semibold text-navy transition-colors hover:text-gold-deep"
                        >
                            <Lock className="h-3.5 w-3.5" />
                            Back to Sign In
                        </Link>
                        <Link
                            href="/"
                            className="inline-flex items-center gap-1 text-ink-muted transition-colors hover:text-navy lg:hidden"
                        >
                            <ArrowLeft className="h-3 w-3" /> Return to Website
                        </Link>
                    </div>
                </motion.div>
            </AuthSplitLayout>
        </>
    );
}
