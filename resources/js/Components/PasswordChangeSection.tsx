import PinInput, { type PinInputHandle } from '@/Components/PinInput';
import { firstErrorMessage, jsonRequest } from '@/lib/jsonRequest';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const PIN_TTL_MS = 10 * 60 * 1000;
const PIN_LENGTH = 6;

type Step = 'form' | 'pin';

interface PasswordChangeSectionProps {
    /** false → Google-only account: no current-password field, no PIN step. */
    hasPassword: boolean;
    /** Called after the password is actually set/changed (parent refreshes has_password). */
    onChanged?: () => void;
    /** Top divider for embedding inside a profile modal body. */
    divider?: boolean;
}

/**
 * Self-service password change wired to the hardened PIN flow:
 * PATCH /profile/password → (202) → POST /profile/password/confirm.
 * A first-time set (no existing password) applies immediately with no PIN.
 */
export default function PasswordChangeSection({
    hasPassword,
    onChanged,
    divider = true,
}: PasswordChangeSectionProps) {
    const [step, setStep] = useState<Step>('form');
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showCurrent, setShowCurrent] = useState(false);
    const [pin, setPin] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);
    const [expiresAt, setExpiresAt] = useState<number | null>(null);
    const [secondsLeft, setSecondsLeft] = useState(0);
    const pinRef = useRef<PinInputHandle>(null);

    useEffect(() => {
        if (step !== 'pin' || expiresAt === null) return;

        const tick = () =>
            setSecondsLeft(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)));
        tick();
        const id = window.setInterval(tick, 1000);

        return () => window.clearInterval(id);
    }, [step, expiresAt]);

    const expired = step === 'pin' && secondsLeft <= 0;
    const countdown = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`;

    const resetFields = () => {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
    };

    const submitChange = async () => {
        setSuccess(null);
        setError(null);

        if (hasPassword && !currentPassword) {
            setError('Enter your current password.');
            return;
        }
        if (!newPassword) {
            setError('Enter a new password.');
            return;
        }
        if (newPassword !== confirmPassword) {
            setError('Passwords do not match.');
            return;
        }

        setSubmitting(true);
        try {
            const body: Record<string, unknown> = {
                password: newPassword,
                password_confirmation: confirmPassword,
            };
            if (hasPassword) {
                body.current_password = currentPassword;
            }

            const res = await jsonRequest(route('user-password.update'), 'PATCH', body);

            if (res.status === 422) {
                const bag = res.body.errors as Record<string, unknown> | undefined;
                setError(
                    firstErrorMessage(bag, 'current_password') ??
                        firstErrorMessage(bag, 'password') ??
                        (typeof res.body.message === 'string'
                            ? res.body.message
                            : 'Something went wrong.'),
                );
                return;
            }

            if (res.status === 202 && res.body.requires_confirmation === true) {
                setStep('pin');
                setPin('');
                setExpiresAt(Date.now() + PIN_TTL_MS);
                setSecondsLeft(PIN_TTL_MS / 1000);
                return;
            }

            if (res.status === 429) {
                setError('Too many attempts — please wait a few minutes before trying again.');
                return;
            }

            if (!res.ok) {
                setError(
                    typeof res.body.message === 'string'
                        ? res.body.message
                        : 'Something went wrong.',
                );
                return;
            }

            // First-time set (Google-only): applied immediately, no PIN.
            setSuccess(
                typeof res.body.message === 'string' ? res.body.message : 'Password set.',
            );
            resetFields();
            onChanged?.();
        } catch {
            setError('Something went wrong.');
        } finally {
            setSubmitting(false);
        }
    };

    const submitPin = async (value: string) => {
        if (submitting || value.length !== PIN_LENGTH) return;
        if (expired) {
            setError('The PIN has expired. Go back and send a new one.');
            return;
        }

        setSubmitting(true);
        setError(null);
        try {
            const res = await jsonRequest(route('user-password.confirm'), 'POST', { pin: value });

            if (res.ok) {
                setSuccess(
                    typeof res.body.message === 'string'
                        ? res.body.message
                        : 'Password changed.',
                );
                setStep('form');
                setPin('');
                setExpiresAt(null);
                resetFields();
                onChanged?.();
                return;
            }

            const message =
                firstErrorMessage(res.body.errors as Record<string, unknown> | undefined, 'pin') ??
                (typeof res.body.message === 'string' ? res.body.message : 'Invalid PIN.');
            setError(message);
            setPin('');
            pinRef.current?.focus();
        } catch {
            setError('Something went wrong.');
        } finally {
            setSubmitting(false);
        }
    };

    const goBack = () => {
        setStep('form');
        setPin('');
        setError(null);
    };

    const sectionClass = divider ? 'border-t border-slate-100 pt-4 space-y-3' : 'space-y-3';
    const inputClass =
        'w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/50';

    if (step === 'pin') {
        return (
            <div className={sectionClass}>
                <span className="block text-[11px] font-bold text-slate-600">
                    Confirm with your PIN
                </span>
                <p className="text-[10px] text-slate-400">
                    {expired ? (
                        'This PIN has expired. Go back and send a new one.'
                    ) : (
                        <>
                            We emailed you a 6-digit PIN. It expires in{' '}
                            <span className="font-bold text-slate-600">{countdown}</span>.
                        </>
                    )}
                </p>

                <PinInput
                    ref={pinRef}
                    value={pin}
                    onChange={setPin}
                    onComplete={(v) => void submitPin(v)}
                    disabled={submitting}
                    invalid={error !== null}
                    autoFocus
                />

                {error && (
                    <div
                        role="alert"
                        className="text-xs px-3.5 py-2.5 rounded-xl font-semibold bg-rose-50 border border-rose-100 text-rose-700"
                    >
                        {error}
                    </div>
                )}

                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={goBack}
                        disabled={submitting}
                        className="flex-1 px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
                    >
                        Back
                    </button>
                    <button
                        type="button"
                        onClick={() => void submitPin(pin)}
                        disabled={submitting || pin.length !== PIN_LENGTH || expired}
                        className="flex-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center gap-2"
                    >
                        {submitting ? (
                            <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Confirming...
                            </>
                        ) : (
                            'Confirm'
                        )}
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className={sectionClass}>
            <span className="block text-[11px] font-bold text-slate-600">
                {hasPassword ? 'Change Password' : 'Set password'}
            </span>

            {hasPassword && (
                <div className="relative">
                    <input
                        type={showCurrent ? 'text' : 'password'}
                        placeholder="Current password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        disabled={submitting}
                        autoComplete="current-password"
                        className={`${inputClass} pr-10`}
                    />
                    <button
                        type="button"
                        onClick={() => setShowCurrent((v) => !v)}
                        className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                        title={showCurrent ? 'Hide password' : 'Show password'}
                        aria-label={showCurrent ? 'Hide password' : 'Show password'}
                    >
                        {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                </div>
            )}

            <input
                type="password"
                placeholder="New password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={submitting}
                autoComplete="new-password"
                className={inputClass}
            />
            <input
                type="password"
                placeholder="Confirm new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={submitting}
                autoComplete="new-password"
                className={inputClass}
            />

            {error && (
                <div
                    role="alert"
                    className="text-xs px-3.5 py-2.5 rounded-xl font-semibold bg-rose-50 border border-rose-100 text-rose-700"
                >
                    {error}
                </div>
            )}
            {success && (
                <div className="text-xs px-3.5 py-2.5 rounded-xl font-semibold bg-emerald-50 border border-emerald-100 text-emerald-700">
                    {success}
                </div>
            )}

            <button
                type="button"
                onClick={() => void submitChange()}
                disabled={submitting}
                className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold py-2.5 rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center gap-2"
            >
                {submitting ? (
                    <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Working...
                    </>
                ) : hasPassword ? (
                    'Continue'
                ) : (
                    'Set password'
                )}
            </button>
        </div>
    );
}
