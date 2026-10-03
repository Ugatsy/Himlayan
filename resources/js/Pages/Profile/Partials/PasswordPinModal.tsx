import InputError from '@/Components/InputError';
import Modal from '@/Components/Modal';
import PinInput, { type PinInputHandle } from '@/Components/PinInput';
import PrimaryButton from '@/Components/PrimaryButton';
import SecondaryButton from '@/Components/SecondaryButton';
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
    const inputRef = useRef<PinInputHandle>(null);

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

    const handleChange = (next: string) => {
        setPin(next);
    };

    return (
        <Modal show={open} onClose={onClose} maxWidth="sm" motion="static">
            <div className="p-6">
                <h2 className="font-display text-sm font-bold text-foreground">
                    Confirmation PIN
                </h2>

                <p className="mt-1 text-sm text-muted-fg">
                    We emailed you a 6-digit PIN. Enter it to finish changing
                    your password. The PIN expires in 10 minutes.
                </p>

                <div className="mt-4">
                    <span className="block text-sm font-medium text-foreground">
                        6-digit PIN
                    </span>

                    <div className="mt-1">
                        <PinInput
                            ref={inputRef}
                            value={pin}
                            onChange={handleChange}
                            onComplete={(v) => void submitPin(v)}
                            autoFocus
                            disabled={processing}
                            invalid={error !== undefined}
                        />
                    </div>

                    <InputError message={error} variant="dashboard" />
                </div>

                <div className="mt-6 flex justify-end gap-3">
                    <SecondaryButton onClick={onClose} disabled={processing} variant="dashboard">
                        Cancel
                    </SecondaryButton>

                    <PrimaryButton
                        onClick={() => void submitPin(pin)}
                        disabled={processing || pin.length !== PIN_LENGTH}
                        variant="dashboard"
                    >
                        Confirm
                    </PrimaryButton>
                </div>
            </div>
        </Modal>
    );
}
