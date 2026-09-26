import React, { useState } from 'react';
import { Head, Link, useForm } from '@inertiajs/react';
import { ArrowLeft, Lock, Mail, Eye, EyeOff, Loader2, CheckCircle, AlertTriangle } from 'lucide-react';
import { motion } from 'motion/react';

import untitledDesignImg from '@/assets/images/untitled_design_1784969951289.jpg';
import himlayanBackdropImg from '@/assets/images/himlayan_hero_bg_top_text_1785132444974.jpg';
import flowerGardenImg from '@/assets/images/peaceful_flower_garden_1784913922607.jpg';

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
            <Head title="Login" />
            <div className="h-screen bg-slate-50 flex flex-col lg:flex-row font-body text-slate-900 overflow-hidden">
                {/* Left Column: Atmospheric Media & Branding */}
                <div className="hidden lg:flex lg:w-[45%] h-full relative overflow-hidden bg-slate-950 flex-col justify-between p-12">
                    <img
                        src={himlayanBackdropImg}
                        alt="Himlayan Bright Cemetery Background"
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover object-center filter blur-[4px] brightness-110 contrast-105 scale-110 opacity-70 transition-opacity duration-700"
                    />
                    <div className="absolute inset-0 bg-gradient-to-br from-emerald-900/75 via-slate-900/85 to-slate-950/90" />

                    {/* Top Link Back */}
                    <div className="relative z-10 flex items-center justify-between">
                        <Link
                            href="/"
                            title="Back to Public Website"
                            className="w-10 h-10 rounded-full flex items-center justify-center bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/10 text-white transition-all shadow-lg"
                        >
                            <ArrowLeft className="w-5 h-5" />
                        </Link>
                    </div>

                    {/* Center Content */}
                    <div className="relative z-10 my-auto">
                        <motion.div
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.8, delay: 0.2 }}
                        >
                            <span className="font-heading italic font-extrabold text-emerald-300 text-3xl lg:text-4xl block mb-2 tracking-wide drop-shadow-md">
                                Himlayan
                            </span>
                            <h1 className="text-4xl lg:text-5xl font-heading font-bold italic text-white mb-6 leading-tight drop-shadow-sm">
                                Management Portal
                            </h1>
                            <p className="text-emerald-100/80 text-sm lg:text-base max-w-md leading-relaxed mb-8">
                                Access the centralized system to manage memorial lots, oversee park operations, and provide seamless service to our families.
                            </p>

                            <div className="space-y-4">
                                {[
                                    'Real-time interactive GIS mapping',
                                    'Comprehensive client record management',
                                    'Streamlined lot purchasing and transfers',
                                ].map((feature, idx) => (
                                    <div key={idx} className="flex items-center gap-3">
                                        <div className="w-6 h-6 rounded-full bg-emerald-500/20 flex items-center justify-center border border-emerald-500/30">
                                            <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                                        </div>
                                        <span className="text-slate-300 text-sm">{feature}</span>
                                    </div>
                                ))}
                            </div>
                        </motion.div>
                    </div>

                    {/* Bottom Trust Badge */}
                    <div className="relative z-10 text-xs text-slate-400">
                        <p>© 2026 Himlayan Cemetery</p>
                    </div>
                </div>

                {/* Right Column: Login Form */}
                <div className="w-full lg:w-[55%] h-full overflow-y-auto bg-slate-50 relative">
                    <div className="min-h-full flex items-center justify-center p-6 sm:p-12 lg:p-24 relative z-10">
                        {/* Decorative background elements for right side */}
                        <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-100/50 rounded-full blur-3xl pointer-events-none -mr-32 -mt-32"></div>
                        <div className="absolute bottom-0 left-0 w-64 h-64 bg-slate-200/50 rounded-full blur-3xl pointer-events-none -ml-32 -mb-32"></div>

                        <motion.div
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ duration: 0.5 }}
                            className="w-full max-w-md bg-white border border-slate-200/60 rounded-3xl p-8 sm:p-10 shadow-xl shadow-slate-200/50 relative z-20"
                        >
                            <div className="mb-8">
                                <span className="inline-block bg-emerald-50 text-emerald-700 rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-widest mb-4 border border-emerald-100">
                                    Authorized Personnel Only
                                </span>
                                <h2 className="text-3xl font-heading italic font-bold text-slate-900">Welcome Back</h2>
                                <p className="text-sm text-slate-500 mt-2">Sign in with your government email credentials to access the dashboard.</p>
                            </div>

                            {status && (
                                <div
                                    className={`mb-4 text-sm font-medium rounded-xl border px-4 py-3 ${
                                        status.toLowerCase().includes('suspended')
                                            ? 'bg-rose-50 border-rose-200 text-rose-700'
                                            : 'bg-emerald-50 border-emerald-200 text-green-700'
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
                                    className="bg-rose-50 border-2 border-rose-300 text-rose-800 p-5 rounded-2xl mb-6 shadow-lg shadow-rose-200/50"
                                >
                                    <div className="flex items-start gap-3">
                                        <div className="w-9 h-9 rounded-full bg-rose-100 border border-rose-200 flex items-center justify-center shrink-0">
                                            <AlertTriangle className="w-5 h-5 text-rose-600" />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-rose-900 mb-1">Sign-in failed</p>
                                            <p className="text-xs leading-relaxed text-rose-700">{errors.email || errors.password}</p>
                                        </div>
                                    </div>
                                </motion.div>
                            )}

                            {/* Form */}
                            <form onSubmit={handleLogin} className="space-y-5">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-2 uppercase tracking-wide">Email Address</label>
                                    <div className="relative group">
                                        <Mail className="w-5 h-5 text-slate-400 absolute left-4 top-3.5 group-focus-within:text-emerald-600 transition-colors" />
                                        <input
                                            type="email"
                                            required
                                            value={data.email}
                                            onChange={(e) => setData('email', e.target.value)}
                                            placeholder="name@himlayan.gov.ph"
                                            className="w-full bg-white border border-slate-200 rounded-xl pl-11 pr-4 py-3.5 text-sm text-slate-900 focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 transition-all placeholder:text-slate-400 shadow-sm"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide">Password</label>
                                        {canResetPassword && (
                                            <Link href={route('password.request')} className="text-xs text-emerald-600 hover:text-emerald-700 font-semibold hover:underline">Forgot?</Link>
                                        )}
                                    </div>
                                    <div className="relative group">
                                        <Lock className="w-5 h-5 text-slate-400 absolute left-4 top-3.5 group-focus-within:text-emerald-600 transition-colors" />
                                        <input
                                            type={showPassword ? 'text' : 'password'}
                                            required
                                            value={data.password}
                                            onChange={(e) => setData('password', e.target.value)}
                                            placeholder="••••••••"
                                            className="w-full bg-white border border-slate-200 rounded-xl pl-11 pr-12 py-3.5 text-sm text-slate-900 focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 transition-all placeholder:text-slate-400 shadow-sm"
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

                                <button
                                    type="submit"
                                    disabled={processing}
                                    className="w-full bg-slate-900 hover:bg-emerald-700 text-white font-bold py-4 rounded-xl text-sm flex items-center justify-center gap-2 shadow-lg shadow-slate-900/20 transition-all cursor-pointer disabled:opacity-70 mt-4"
                                >
                                    {processing ? (
                                        <>
                                            <Loader2 className="w-5 h-5 animate-spin" />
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
                                            <span className="w-full border-t border-slate-200" />
                                        </div>
                                        <div className="relative flex justify-center">
                                            <span className="bg-white px-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                                                or
                                            </span>
                                        </div>
                                    </div>

                                    <a
                                        href={route('google.redirect')}
                                        className="w-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 hover:border-slate-300 font-bold py-4 rounded-xl text-sm flex items-center justify-center gap-3 shadow-sm transition-all cursor-pointer"
                                    >
                                        <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                            <div className="text-center pt-8 lg:hidden">
                                <Link href="/" className="text-xs text-slate-500 hover:text-emerald-700 transition-colors inline-flex items-center gap-1 font-medium">
                                    <ArrowLeft className="w-3 h-3" /> Return to Website
                                </Link>
                            </div>
                        </motion.div>
                    </div>
                </div>
            </div>
        </>
    );
}
