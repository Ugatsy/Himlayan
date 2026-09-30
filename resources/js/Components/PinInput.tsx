import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

export const PIN_LENGTH = 6;

export interface PinInputHandle {
    focus: () => void;
}

export interface PinInputProps {
    /** Controlled value: up to 6 digits, contiguous from the left. */
    value: string;
    onChange: (next: string) => void;
    /** Fired once when the code becomes complete (not-full → full transition). */
    onComplete?: (value: string) => void;
    disabled?: boolean;
    invalid?: boolean;
    autoFocus?: boolean;
}

/**
 * Six-box OTP entry. One digit per box with auto-advance, backspace,
 * arrow-key navigation, and paste-to-fill. No dependencies beyond React.
 */
const PinInput = forwardRef<PinInputHandle, PinInputProps>(function PinInput(
    { value, onChange, onComplete, disabled = false, invalid = false, autoFocus = false },
    ref,
) {
    const boxes = useRef<Array<HTMLInputElement | null>>([]);
    const didAutoFocus = useRef(false);

    const focusBox = (index: number) => {
        boxes.current[index]?.focus();
    };

    useImperativeHandle(ref, () => ({
        focus: () => focusBox(Math.min(value.length, PIN_LENGTH - 1)),
    }));

    useEffect(() => {
        if (autoFocus && !didAutoFocus.current) {
            didAutoFocus.current = true;
            boxes.current[0]?.focus();
        }
    }, [autoFocus]);

    const handleBoxChange = (index: number, raw: string) => {
        const filtered = raw.replace(/\D/g, '');

        if (filtered.length === 0) {
            if (index < value.length) {
                onChange(value.slice(0, index) + value.slice(index + 1));
            }
            return;
        }

        const chars = value.split('');
        filtered.split('').forEach((digit, offset) => {
            chars[index + offset] = digit;
        });
        const next = chars.join('').slice(0, PIN_LENGTH);

        onChange(next);
        focusBox(Math.min(index + filtered.length, PIN_LENGTH - 1));

        if (next.length === PIN_LENGTH && value.length !== PIN_LENGTH) {
            onComplete?.(next);
        }
    };

    const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Backspace') {
            event.preventDefault();
            if (disabled) return;

            if (index < value.length) {
                onChange(value.slice(0, index) + value.slice(index + 1));
                focusBox(index);
            } else if (value.length > 0) {
                const next = value.slice(0, -1);
                onChange(next);
                focusBox(Math.max(0, next.length));
            }
        } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            focusBox(Math.max(0, index - 1));
        } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            focusBox(Math.min(PIN_LENGTH - 1, index + 1));
        } else if (event.key === 'Delete') {
            event.preventDefault();
            if (disabled) return;
            if (index < value.length) {
                onChange(value.slice(0, index) + value.slice(index + 1));
            }
        }
    };

    const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
        event.preventDefault();
        if (disabled) return;

        const pasted = event.clipboardData
            .getData('text')
            .replace(/\D/g, '')
            .slice(0, PIN_LENGTH);
        if (!pasted) return;

        onChange(pasted);
        focusBox(Math.min(pasted.length, PIN_LENGTH - 1));

        if (pasted.length === PIN_LENGTH && value.length !== PIN_LENGTH) {
            onComplete?.(pasted);
        }
    };

    const handleFocus = (index: number) => {
        // Digits are contiguous — clicking past the end snaps to the first gap.
        if (index > value.length) {
            focusBox(value.length);
        }
    };

    return (
        <div role="group" aria-label="6-digit PIN" className="flex gap-2">
            {Array.from({ length: PIN_LENGTH }, (_, index) => (
                <input
                    key={index}
                    ref={(el) => {
                        boxes.current[index] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete={index === 0 ? 'one-time-code' : 'off'}
                    aria-label={`PIN digit ${index + 1} of ${PIN_LENGTH}`}
                    aria-invalid={invalid || undefined}
                    maxLength={1}
                    disabled={disabled}
                    value={value[index] ?? ''}
                    onChange={(e) => handleBoxChange(index, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(index, e)}
                    onPaste={handlePaste}
                    onFocus={() => handleFocus(index)}
                    className={`h-12 min-w-0 flex-1 rounded-xl border bg-slate-50 text-center text-base font-bold text-slate-900 transition-all focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/50 ${
                        invalid
                            ? 'border-rose-300 bg-rose-50 ring-2 ring-rose-200'
                            : 'border-slate-200'
                    } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                />
            ))}
        </div>
    );
});

export default PinInput;
