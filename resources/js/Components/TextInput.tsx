import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { InputHTMLAttributes } from 'react';
import type { ControlVariant } from './PrimaryButton';

/**
 * White field, subtle border, dark text, static navy focus ring.
 * No focus animation, no scaling, no glow.
 */
const styles: Record<ControlVariant, string> = {
    legacy:
        'rounded-xl border border-parchment-line bg-parchment px-4 py-3.5 text-sm text-ink shadow-sm transition-all placeholder:text-ink-muted/70 focus:border-navy focus:outline-none focus:ring-4 focus:ring-navy/15 ',
    dashboard:
        'rounded-md border border-border bg-card px-3 py-2.5 text-sm text-foreground focus:border-primary focus:ring-2 focus:ring-ring/30 focus:outline-none ',
};

export default forwardRef<
    { focus: () => void },
    InputHTMLAttributes<HTMLInputElement> & {
        isFocused?: boolean;
        variant?: ControlVariant;
    }
>(function TextInput(
    { type = 'text', className = '', isFocused = false, variant = 'legacy', ...props },
    ref,
) {
        const localRef = useRef<HTMLInputElement>(null);

        useImperativeHandle(ref, () => ({
            focus: () => localRef.current?.focus(),
        }));

        // Opt-in only. The profile form deliberately does NOT set isFocused,
        // so opening /profile never moves the caret or pops a mobile keyboard.
        useEffect(() => {
            if (isFocused) {
                localRef.current?.focus();
            }
        }, [isFocused]);

        return (
            <input
                {...props}
                type={type}
                className={styles[variant] + className}
                ref={localRef}
            />
        );
    });
