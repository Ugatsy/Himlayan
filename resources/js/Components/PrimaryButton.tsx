import { ButtonHTMLAttributes } from 'react';

/**
 * Two palettes:
 *   'legacy'   — the original gray/indigo styling, kept so pages outside the
 *                dashboard scope (auth screens) render exactly as before.
 *   'dashboard'— navy/gold, used by the profile/account area.
 */
export type ControlVariant = 'legacy' | 'dashboard';

const styles: Record<ControlVariant, string> = {
    legacy:
        'inline-flex items-center rounded-md border border-transparent bg-gray-800 px-4 py-2 text-xs font-semibold uppercase tracking-widest text-white hover:bg-gray-700 focus:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 active:bg-gray-900',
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
                `${styles[variant]} ${disabled ? 'opacity-25' : ''} ` + className
            }
            disabled={disabled}
        >
            {children}
        </button>
    );
}
