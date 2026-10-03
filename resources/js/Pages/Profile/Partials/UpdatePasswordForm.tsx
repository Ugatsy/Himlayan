import InputError from '@/Components/InputError';
import InputLabel from '@/Components/InputLabel';
import PrimaryButton from '@/Components/PrimaryButton';
import TextInput from '@/Components/TextInput';
import { firstErrorMessage, jsonRequest } from '@/lib/jsonRequest';
import { FormEventHandler, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import PasswordPinModal from './PasswordPinModal';

interface UpdatePasswordFormProps {
    className?: string;
    hasPassword: boolean;
}

export default function UpdatePasswordForm({
    className = '',
    hasPassword,
}: UpdatePasswordFormProps) {
    const passwordInput = useRef<{ focus: () => void }>(null);
    const currentPasswordInput = useRef<{ focus: () => void }>(null);
    const [showCurrentPassword, setShowCurrentPassword] = useState(false);
    const [errors, setErrors] = useState<Record<string, unknown>>({});
    const [processing, setProcessing] = useState(false);
    const [saved, setSaved] = useState<string | null>(null);
    const [pinOpen, setPinOpen] = useState(false);

    const [data, setData] = useState({
        current_password: '',
        password: '',
        password_confirmation: '',
    });

    const setField = (key: keyof typeof data, value: string) =>
        setData((prev) => ({ ...prev, [key]: value }));

    const reset = () =>
        setData({ current_password: '', password: '', password_confirmation: '' });

    const updatePassword: FormEventHandler = async (e) => {
        e.preventDefault();

        setErrors({});
        setSaved(null);
        setProcessing(true);

        try {
            const res = await jsonRequest(
                route('user-password.update'),
                'PATCH',
                {
                    current_password: data.current_password,
                    password: data.password,
                    password_confirmation: data.password_confirmation,
                },
            );

            if (res.status === 422) {
                const bag = res.body.errors as
                    | Record<string, unknown>
                    | undefined;
                setErrors(bag ?? {});
                if (firstErrorMessage(bag, 'password')) {
                    reset();
                    passwordInput.current?.focus();
                }
                if (firstErrorMessage(bag, 'current_password')) {
                    setField('current_password', '');
                    currentPasswordInput.current?.focus();
                }
                return;
            }

            if (res.status === 202 && res.body.requires_confirmation === true) {
                setPinOpen(true);
                return;
            }

            if (res.status === 429) {
                setErrors({
                    password:
                        'Too many attempts — please wait a few minutes before trying again.',
                });
                return;
            }

            if (!res.ok) {
                setErrors({
                    password:
                        typeof res.body.message === 'string'
                            ? res.body.message
                            : 'Something went wrong.',
                });
                return;
            }

            reset();
            setSaved(
                typeof res.body.message === 'string'
                    ? res.body.message
                    : 'Password changed.',
            );
        } catch {
            setErrors({ password: 'Something went wrong.' });
        } finally {
            setProcessing(false);
        }
    };

    return (
        <section id="update-password" className={className}>
            <header>
                <h2 className="font-display text-sm font-bold text-foreground">
                    {hasPassword ? 'Update Password' : 'Set a Password'}
                </h2>

                <p className="mt-1 text-sm text-muted-fg">
                    {hasPassword
                        ? 'Changes require a 6-digit confirmation PIN sent to your email (check spam if missing). Password changes sign out your other sessions.'
                        : 'Choose a long, random password. Password changes sign out your other sessions.'}
                </p>
            </header>

            <form onSubmit={updatePassword} className="mt-6 space-y-6">
                {hasPassword && (
                    <div>
                        <InputLabel
                            htmlFor="current_password"
                            value="Current Password"
                            variant="dashboard"
                        />

                        <div className="relative mt-1">
                            <TextInput
                                id="current_password"
                                ref={currentPasswordInput}
                                variant="dashboard"
                                value={data.current_password}
                                onChange={(e) =>
                                    setField('current_password', e.target.value)
                                }
                                type={showCurrentPassword ? 'text' : 'password'}
                                className="block w-full pr-10"
                                placeholder="Current Password"
                                autoComplete="current-password"
                            />

                            <button
                                type="button"
                                onClick={() =>
                                    setShowCurrentPassword((v) => !v)
                                }
                                className="absolute inset-y-0 right-0 flex items-center pr-3 text-muted-fg hover:text-foreground cursor-pointer"
                                title={
                                    showCurrentPassword
                                        ? 'Hide password'
                                        : 'Show password'
                                }
                                aria-label={
                                    showCurrentPassword
                                        ? 'Hide password'
                                        : 'Show password'
                                }
                            >
                                {showCurrentPassword ? (
                                    <EyeOff className="w-4 h-4" />
                                ) : (
                                    <Eye className="w-4 h-4" />
                                )}
                            </button>
                        </div>

                        <InputError
                            message={
                                firstErrorMessage(errors, 'current_password') ??
                                undefined
                            }
                            className=""
                            variant="dashboard"
                        />
                    </div>
                )}

                <div>
                    <InputLabel htmlFor="password" value="New Password" variant="dashboard" />

                    <TextInput
                        id="password"
                        ref={passwordInput}
                        variant="dashboard"
                        value={data.password}
                        onChange={(e) => setField('password', e.target.value)}
                        type="password"
                        className="mt-1 block w-full"
                        autoComplete="new-password"
                    />

                    <InputError
                        message={firstErrorMessage(errors, 'password')}
                        variant="dashboard"
                    />
                </div>

                <div>
                    <InputLabel
                        htmlFor="password_confirmation"
                        value="Confirm Password"
                        variant="dashboard"
                    />

                    <TextInput
                        id="password_confirmation"
                        variant="dashboard"
                        value={data.password_confirmation}
                        onChange={(e) =>
                            setField('password_confirmation', e.target.value)
                        }
                        type="password"
                        className="mt-1 block w-full"
                        autoComplete="new-password"
                    />

                    <InputError
                        message={firstErrorMessage(
                            errors,
                            'password_confirmation',
                        )}
                        variant="dashboard"
                    />
                </div>

                <div className="flex items-center gap-4">
                    <PrimaryButton disabled={processing} variant="dashboard">
                        {hasPassword ? 'Save' : 'Set password'}
                    </PrimaryButton>

                    {saved !== null && (
                        <p className="text-sm text-muted-fg" role="status">
                            {saved}
                        </p>
                    )}
                </div>
            </form>

            <PasswordPinModal
                open={pinOpen}
                onClose={() => setPinOpen(false)}
                onSuccess={() => {
                    setPinOpen(false);
                    reset();
                    setSaved('Password changed.');
                }}
            />
        </section>
    );
}
