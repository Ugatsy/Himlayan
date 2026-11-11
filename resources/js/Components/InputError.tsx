import { HTMLAttributes } from 'react';
import type { ControlVariant } from './PrimaryButton';

const styles: Record<ControlVariant, string> = {
    legacy: 'text-xs font-medium text-destructive ',
    dashboard: 'mt-1.5 text-xs font-medium text-destructive ',
};

export default function InputError({
    message,
    className = '',
    variant = 'legacy',
    ...props
}: HTMLAttributes<HTMLParagraphElement> & {
    message?: string;
    variant?: ControlVariant;
}) {
    return message ? (
        <p role="alert" {...props} className={styles[variant] + className}>
            {message}
        </p>
    ) : null;
}
