import { ButtonHTMLAttributes } from 'react';
import type { ControlVariant } from './PrimaryButton';

const styles: Record<ControlVariant, string> = {
    legacy:
        'inline-flex items-center rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-semibold uppercase tracking-widest text-gray-700 shadow-sm hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2',
    dashboard:
        'inline-flex items-center rounded-md border border-border bg-card px-4 py-2 text-xs font-semibold uppercase tracking-widest text-primary hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
};

export default function SecondaryButton({
    type = 'button',
    className = '',
    variant = 'legacy',
    disabled,
    children,
    ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ControlVariant }) {
    return (
        <button
            {...props}
            type={type}
            className={`${styles[variant]} ${disabled ? 'opacity-25' : ''} ` + className}
            disabled={disabled}
        >
            {children}
        </button>
    );
}
