import type { ReactNode } from 'react';
import { Link } from '@inertiajs/react';
import { motion } from 'motion/react';
import { ArrowLeft, CheckCircle } from 'lucide-react';

import himlayanBackdropImg from '@/assets/images/himlayan_hero_bg_top_text_1785132444974.jpg';

/** Capability lines on the brand panel, shared by both auth screens. */
const authFeatures = [
    'Real-time interactive GIS mapping',
    'Comprehensive client record management',
    'Streamlined lot purchasing and transfers',
];

interface AuthSplitLayoutProps {
    children: ReactNode;
}

/**
 * Split-screen shell for the login and forgot-password screens.
 *
 * Same construction as the landing hero: a navy brand panel (photograph under
 * a navy wash, gold hairline seam on the join) on the left, and the parchment
 * column the form card sits on at the right. Colours, Playfair headings and
 * the pill badges all come from the public palette, so the auth screens read
 * as part of the site instead of the retired emerald/slate theme.
 *
 * The brand panel is `hidden lg:flex`; below lg the form column takes the
 * full width and each page renders its own back link.
 */
export default function AuthSplitLayout({ children }: AuthSplitLayoutProps) {
    return (
        <div className="flex h-screen flex-col overflow-hidden bg-parchment font-body text-ink lg:flex-row">
            {/* Left: navy brand panel */}
            <div className="relative hidden h-full flex-col justify-between overflow-hidden bg-navy p-12 lg:flex lg:w-[45%]">
                <img
                    src={himlayanBackdropImg}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 h-full w-full scale-110 object-cover object-center opacity-45 blur-[3px]"
                />
                <div className="absolute inset-0 bg-gradient-to-br from-navy/85 via-navy/80 to-navy-deep" />
                {/* Gold hairline along the join — the brand seam from the navbar. */}
                <span className="pointer-events-none absolute inset-y-0 right-0 w-px bg-gradient-to-b from-transparent via-gold/60 to-transparent" />

                <div className="relative z-10 flex items-center justify-between">
                    <Link
                        href="/"
                        title="Back to Public Website"
                        className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/10 text-white shadow-lg backdrop-blur-md transition-all hover:bg-white/20"
                    >
                        <ArrowLeft className="h-5 w-5" />
                    </Link>
                </div>

                <div className="relative z-10 my-auto">
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.8, delay: 0.2 }}
                    >
                        <span className="mb-3 block text-[11px] font-bold uppercase tracking-[0.3em] text-gold">
                            Municipality of Solano
                        </span>
                        <h1 className="mb-6 font-heading text-4xl font-bold italic leading-tight text-navy-fg drop-shadow-sm lg:text-5xl">
                            Management Portal
                        </h1>
                        <p className="mb-8 max-w-md text-sm leading-relaxed text-navy-fg/75 lg:text-base">
                            Access the centralized system to manage memorial lots, oversee park
                            operations, and provide seamless service to our families.
                        </p>

                        <ul className="space-y-4">
                            {authFeatures.map((feature) => (
                                <li key={feature} className="flex items-center gap-3">
                                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-gold/30 bg-gold/15">
                                        <CheckCircle className="h-3.5 w-3.5 text-gold" />
                                    </span>
                                    <span className="text-sm text-navy-fg/85">{feature}</span>
                                </li>
                            ))}
                        </ul>
                    </motion.div>
                </div>

                <div className="relative z-10 text-xs text-navy-fg/55">
                    <p>&copy; 2026 Himlayan Cemetery</p>
                </div>
            </div>

            {/* Right: parchment form column */}
            <div className="relative h-full w-full overflow-y-auto bg-parchment lg:w-[55%]">
                <div className="pointer-events-none absolute -right-32 -top-32 h-64 w-64 rounded-full bg-gold/15 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-32 -left-32 h-64 w-64 rounded-full bg-navy-soft/15 blur-3xl" />

                <div className="relative z-10 flex min-h-full items-center justify-center p-6 sm:p-12 lg:p-24">
                    {children}
                </div>
            </div>
        </div>
    );
}
