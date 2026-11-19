import React from 'react';
import { Link, usePage } from '@inertiajs/react';
import { motion } from 'motion/react';
import { ShieldAlert, FileQuestion, AlertTriangle, Home, LayoutDashboard, Wrench } from 'lucide-react';
import type { AuthUser } from '@/types/inertia';

interface ErrorPageProps {
    status: number;
}

const MESSAGES: Record<number, { title: string; blurb: string }> = {
    403: {
        title: 'Admin Access Only',
        blurb: 'This area is restricted to cemetery staff (Cemetery Admin / Super Admin). If you believe you should have access, please contact the administrator.',
    },
    404: {
        title: 'Page Not Found',
        blurb: "The page you're looking for doesn't exist or may have been moved.",
    },
    500: {
        title: 'Something Went Wrong',
        blurb: 'An unexpected error occurred on our side. Please try again in a moment.',
    },
    503: {
        title: 'Under Maintenance',
        blurb: 'The system is temporarily unavailable for maintenance. Please check back shortly.',
    },
};

export default function ErrorPage({ status }: ErrorPageProps) {
    const { props } = usePage();
    const user = (props.auth?.user as AuthUser | null) ?? null;
    const meta = MESSAGES[status] ?? {
        title: 'Unexpected Error',
        blurb: 'An error occurred while loading this page.',
    };

    const Icon = status === 403 ? ShieldAlert : status === 404 ? FileQuestion : AlertTriangle;

    return (
        <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 font-body">
            <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35 }}
                className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl p-8 text-center"
            >
                <div
                    className={`mx-auto w-16 h-16 rounded-2xl flex items-center justify-center mb-5 ${
                        status === 403 ? 'bg-rose-500/10 text-rose-400' : 'bg-amber-500/10 text-amber-400'
                    }`}
                >
                    <Icon className="w-8 h-8" />
                </div>

                <p className="text-[10px] uppercase tracking-[0.3em] text-slate-500 font-bold mb-1">
                    Himlayan Memorial Park · Error {status}
                </p>
                <h1 className="text-xl font-heading font-bold text-white mb-2">{meta.title}</h1>
                <p className="text-xs text-slate-400 leading-relaxed mb-7">{meta.blurb}</p>

                <div className="flex flex-col sm:flex-row items-stretch justify-center gap-2.5">
                    <Link
                        href="/"
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors cursor-pointer"
                    >
                        <Home className="w-3.5 h-3.5" />
                        Back to Home
                    </Link>

                    {status === 403 && user?.role === 'engineer' && (
                        <Link
                            href="/engineer"
                            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                            <Wrench className="w-3.5 h-3.5" />
                            My Workspace
                        </Link>
                    )}

                    {user && user.role !== 'engineer' && (
                        <Link
                            href={user.role === 'cemetery_admin' ? '/cemetery-admin/dashboard' : '/admin/dashboard'}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                            <LayoutDashboard className="w-3.5 h-3.5" />
                            Dashboard
                        </Link>
                    )}
                </div>
            </motion.div>
        </div>
    );
}
