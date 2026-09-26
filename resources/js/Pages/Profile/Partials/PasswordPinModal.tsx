import InputError from '@/Components/InputError';
import Modal from '@/Components/Modal';
import PrimaryButton from '@/Components/PrimaryButton';
import SecondaryButton from '@/Components/SecondaryButton';
import TextInput from '@/Components/TextInput';
import { firstErrorMessage, jsonRequest } from '@/lib/jsonRequest';
import { useEffect, useRef, useState } from 'react';

const PIN_LENGTH = 6;

export default function PasswordPinModal({
    open,
    onClose,
    onSuccess,
}: {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
}) {
    const [pin, setPin] = useState('');
    const [error, setError] = useState<string | undefined>(undefined);
    const [processing, setProcessing] = useState(false);
    const inputRef = useRef<{ focus: () => void }>(null);

    useEffect(() => {
        if (open) {
            setPin('');
            setError(undefined);
        }
    }, [open]);

    const submitPin = async (value: string) => {
        if (processing || value.length !== PIN_LENGTH) {
            return;
        }

        setProcessing(true);
        setError(undefined);

        try {
            const res = await jsonRequest(route('user-password.confirm'), 'POST', {
                pin: value,
            });

            if (res.ok) {
                onSuccess();
                return;
            }

            const message =
                firstErrorMessage(
                    res.body.errors as Record<string, unknown> | undefined,
                    'pin',
                ) ??
                (typeof res.body.message === 'string'
                    ? res.body.message
                    : 'Invalid PIN.');

            setError(message);
            setPin('');
            inputRef.current?.focus();
        } catch {
            setError('Something went wrong.');
        } finally {
            setProcessing(false);
        }
    };

    const handleChange = (e: { target: { value: string } }) => {
        const next = e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH);
        setPin(next);

        if (next.length === PIN_LENGTH) {
            void submitPin(next);
        }
    };

    return (
        <Modal show={open} onClose={onClose} maxWidth="sm">
            <div className="p-6">
                <h2 className="text-lg font-medium text-gray-900">
                    Confirmation PIN
                </h2>

                <p className="mt-1 text-sm text-gray-600">
                    We emailed you a 6-digit PIN. Enter it to finish changing
                    your password. The PIN expires in 10 minutes.
                </p>

                <div className="mt-4">
                    <label
                        htmlFor="password-pin"
                        className="block text-sm font-medium text-gray-700"
                    >
                        6-digit PIN
                    </label>

                    <TextInput
                        id="password-pin"
                        ref={inputRef}
                        value={pin}
                        onChange={handleChange}
                        isFocused
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={PIN_LENGTH}
                        disabled={processing}
                        placeholder="000000"
                        className="mt-1 block w-full text-center tracking-[0.5em]"
                    />

                    <InputError message={error} className="mt-2" />
                </div>

                <div className="mt-6 flex justify-end gap-3">
                    <SecondaryButton onClick={onClose} disabled={processing}>
                        Cancel
                    </SecondaryButton>

                    <PrimaryButton
                        onClick={() => void submitPin(pin)}
                        disabled={processing || pin.length !== PIN_LENGTH}
                    >
                        Confirm
                    </PrimaryButton>
                </div>
            </div>
        </Modal>
    );
}
