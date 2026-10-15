import React, { useState } from 'react';
import { Link, useForm } from '@inertiajs/react';
import { NoIndex } from '@/Components/Public/NoIndex';
import { AlertTriangle, ArrowLeft, Check, Eye, EyeOff, Loader2, Lock, Mail, X } from 'lucide-react';

export default function SetPasswordFromInvite({
    token,
    email,
    name,
}: {
    token: string;
    email: string;
    name: string;
}) {
    const { data, setData, post, processing, errors } = useForm({
        password: '',
        password_confirmation: '',
    });
    const [showPassword, setShowPassword] = useState(false);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        post(route('invite.store', { token }));
    };

    const strengthChecks = [
        { label: 'At least 8 characters', met: data.password.length >= 8 },
        { label: 'One uppercase letter', met: /[A-Z]/.test(data.password) },
        { label: 'One lowercase letter', met: /[a-z]/.test(data.password) },
        { label: 'One number', met: /[0-9]/.test(data.password) },
    ];

    const inputClass =
        'w-full bg-white border border-slate-200 rounded-xl pl-11 pr-12 py-3.5 text-sm text-slate-900 focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 transition-all placeholder:text-slate-400 shadow-sm';

    return (
        <>
            <NoIndex title="Set Your Password" path="/reset-password" />
            <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 font-body text-slate-900">
                <div className="w-full max-w-md bg-white border border-slate-200/60 rounded-3xl p-8 sm:p-10 shadow-xl">
                    <div className="mb-6">
                        <span className="inline-block bg-emerald-50 text-emerald-700 rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-widest border border-emerald-100">
                            Account Invitation
                        </span>
                        <h1 className="text-3xl font-heading italic font-bold text-slate-900 mt-4">
                            Welcome, {name}
                        </h1>
                        <p className="text-sm text-slate-500 mt-2">
                            You've been invited to the Himlayan Cemetery Management System.
                            Choose a password for <span className="font-semibold text-slate-700">{email}</span>.
                        </p>
                    </div>

                    {Object.keys(errors).length > 0 && (
                        <div role="alert" className="bg-rose-50 border-2 border-rose-300 text-rose-800 p-4 rounded-2xl mb-6 flex items-start gap-3">
                            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                            <div className="text-sm">
                                {errors.password && <p>{errors.password}</p>}
                                {errors.password_confirmation && <p>{errors.password_confirmation}</p>}
                            </div>
                        </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-5">
                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-2 uppercase tracking-wide">
                                New Password
                            </label>
                            <div className="relative group">
                                <Lock className="w-5 h-5 text-slate-400 absolute left-4 top-3.5 group-focus-within:text-emerald-600 transition-colors" />
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    required
                                    autoComplete="new-password"
                                    value={data.password}
                                    onChange={(e) => setData('password', e.target.value)}
                                    placeholder="••••••••"
                                    className={inputClass}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-4 top-3.5 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                                >
                                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                                </button>
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-2 uppercase tracking-wide">
                                Confirm Password
                            </label>
                            <div className="relative group">
                                <Lock className="w-5 h-5 text-slate-400 absolute left-4 top-3.5 group-focus-within:text-emerald-600 transition-colors" />
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    required
                                    autoComplete="new-password"
                                    value={data.password_confirmation}
                                    onChange={(e) => setData('password_confirmation', e.target.value)}
                                    placeholder="••••••••"
                                    className={inputClass}
                                />
                            </div>
                        </div>

                        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                            {strengthChecks.map((check) => (
                                <li
                                    key={check.label}
                                    className={`flex items-center gap-2 text-xs font-medium ${
                                        check.met ? 'text-emerald-700' : 'text-slate-400'
                                    }`}
                                >
                                    {check.met ? (
                                        <Check className="w-4 h-4 shrink-0" />
                                    ) : (
                                        <X className="w-4 h-4 shrink-0" />
                                    )}
                                    {check.label}
                                </li>
                            ))}
                        </ul>

                        <button
                            type="submit"
                            disabled={processing}
                            className="w-full bg-slate-900 hover:bg-emerald-700 text-white font-bold py-4 rounded-xl text-sm flex items-center justify-center gap-2 shadow-lg shadow-slate-900/20 transition-all cursor-pointer disabled:opacity-70"
                        >
                            {processing ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>Setting password...</span>
                                </>
                            ) : (
                                <span>Set password &amp; sign in</span>
                            )}
                        </button>
                    </form>

                    <div className="mt-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                        <Mail className="w-3.5 h-3.5" />
                        Invite sent to {email}
                    </div>

                    <div className="text-center pt-6">
                        <Link
                            href="/login"
                            className="text-xs text-emerald-600 hover:text-emerald-700 font-semibold inline-flex items-center gap-1"
                        >
                            <ArrowLeft className="w-3.5 h-3.5" /> Back to sign in
                        </Link>
                    </div>
                </div>
            </div>
        </>
    );
}
