import { LabelHTMLAttributes, ReactNode } from 'react';
import type { ControlVariant } from './PrimaryButton';

const styles: Record<ControlVariant, string> = {
    legacy: 'block text-sm font-medium text-gray-700 ',
    dashboard: 'block text-[11px] font-bold uppercase tracking-wide text-muted-fg ',
};

export default function InputLabel({
    value,
    className = '',
    variant = 'legacy',
    children,
    ...props
}: LabelHTMLAttributes<HTMLLabelElement> & {
    value?: string;
    children?: ReactNode;
    variant?: ControlVariant;
}) {
    return (
        <label {...props} className={styles[variant] + className}>
            {value ? value : children}
        </label>
    );
}
