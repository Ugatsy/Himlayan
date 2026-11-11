import { ButtonHTMLAttributes } from 'react';

/**
 * Two palettes:
 *   'legacy'   — the public parchment/gold palette, used by the auth screens
 *                (matches Login and ForgotPassword).
 *   'dashboard'— navy/gold, used by the profile/account area.
 */
export type ControlVariant = 'legacy' | 'dashboard';

const styles: Record<ControlVariant, string> = {
    legacy:
        'inline-flex cursor-pointer items-center justify-center gap-2 rounded-full bg-gold px-6 py-3.5 text-sm font-bold text-navy shadow-lg transition-all hover:bg-gold-soft focus:outline-none focus:ring-4 focus:ring-navy/15',
    dashboard:
        'inline-flex items-center rounded-md border border-transparent bg-primary px-4 py-2 text-xs font-semibold uppercase tracking-widest text-primary-fg hover:bg-primary-dark focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
};

export default function PrimaryButton({
    className = '',
    variant = 'legacy',
    disabled,
    children,
    ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ControlVariant }) {
    return (
        <button
            {...props}
            className={
                `${styles[variant]} ${disabled ? 'opacity-70' : ''} ` + className
            }
            disabled={disabled}
        >
            {children}
        </button>
    );
}
