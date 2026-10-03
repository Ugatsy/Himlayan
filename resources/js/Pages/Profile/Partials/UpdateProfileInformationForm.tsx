import InputError from '@/Components/InputError';
import InputLabel from '@/Components/InputLabel';
import PrimaryButton from '@/Components/PrimaryButton';
import TextInput from '@/Components/TextInput';
import { accountAvatarUrl, resolveAvatarUrl } from '@/Components/AccountMenu';
import { Link, useForm, usePage, type PageProps } from '@inertiajs/react';
import { FormEventHandler, useRef, useState } from 'react';
import { Camera } from 'lucide-react';

function initialsOf(name: string): string {
    return name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('');
}

export default function UpdateProfileInformation({
    mustVerifyEmail,
    status,
    className = '',
}: {
    mustVerifyEmail?: boolean;
    status?: string;
    className?: string;
}) {
    const user = usePage<PageProps>().props.auth.user;

    if (!user) {
        return null;
    }

    const { data, setData, patch, errors, processing, recentlySuccessful } =
        useForm({
            name: user.name,
            email: user.email,
            phone: user.phone ?? '',
            avatar: null as File | null,
        });

    const fileInputRef = useRef<HTMLInputElement>(null);
    // Starts from the best available picture (uploaded photo, else the linked
    // Google picture). Resetting "Remove" returns to the stored value.
    const [avatarPreview, setAvatarPreview] = useState<string | null>(() =>
        accountAvatarUrl(user),
    );

    const submit: FormEventHandler = (e) => {
        e.preventDefault();

        patch(route('profile.update'));
    };

    const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setData('avatar', file);
        setAvatarPreview(URL.createObjectURL(file));
    };

    const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 11);
        setData('phone', digits);
    };

    return (
        <section className={className}>
            <header>
                <h2 className="font-display text-sm font-bold text-foreground">
                    Profile Information
                </h2>

                <p className="mt-1 text-sm text-muted-fg">
                    Update your account's profile information and email address.
                </p>
            </header>

            <form onSubmit={submit} className="mt-6 space-y-6" encType="multipart/form-data">
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-primary/10 border border-primary/25 flex items-center justify-center text-primary font-display font-bold text-lg overflow-hidden shrink-0">
                        {avatarPreview ? (
                            <img
                                src={avatarPreview}
                                alt={data.name}
                                className="w-full h-full object-cover"
                            />
                        ) : (
                            <span>{initialsOf(data.name)}</span>
                        )}
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-semibold text-foreground">
                            Profile Picture
                        </span>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="inline-flex items-center gap-1.5 rounded-md border border-primary/25 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/15 cursor-pointer"
                            >
                                <Camera className="w-3.5 h-3.5" />
                                {data.avatar ? 'Change Photo' : 'Upload Photo'}
                            </button>
                            {data.avatar && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setData('avatar', null);
                                        setAvatarPreview(accountAvatarUrl(user));
                                        if (fileInputRef.current) {
                                            fileInputRef.current.value = '';
                                        }
                                    }}
                                    className="text-xs font-semibold text-destructive hover:underline cursor-pointer"
                                >
                                    Remove
                                </button>
                            )}
                        </div>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handleAvatarChange}
                            className="hidden"
                        />
                    </div>
                </div>

                <InputError variant="dashboard" message={errors.avatar} />

                <div>
                    <InputLabel htmlFor="name" value="Name" variant="dashboard" />

                    <TextInput
                        id="name"
                        variant="dashboard"
                        className="mt-1 block w-full"
                        value={data.name}
                        onChange={(e) => setData('name', e.target.value)}
                        required
                        autoComplete="name"
                    />

                    <InputError variant="dashboard" message={errors.name} />
                </div>

                <div>
                    <InputLabel htmlFor="email" value="Email" variant="dashboard" />

                    <TextInput
                        id="email"
                        type="email"
                        variant="dashboard"
                        className="mt-1 block w-full"
                        value={data.email}
                        onChange={(e) => setData('email', e.target.value)}
                        required
                        autoComplete="username"
                    />

                    <InputError variant="dashboard" message={errors.email} />
                </div>

                <div>
                    <InputLabel htmlFor="phone" value="Phone Number" variant="dashboard" />

                    <TextInput
                        id="phone"
                        type="tel"
                        inputMode="numeric"
                        variant="dashboard"
                        className="mt-1 block w-full"
                        value={data.phone}
                        onChange={handlePhoneChange}
                        maxLength={11}
                        placeholder="09171234567"
                        autoComplete="tel"
                    />

                    <InputError variant="dashboard" message={errors.phone} />
                </div>

                {mustVerifyEmail && user.email_verified_at === null && (
                    <div>
                        <p className="mt-2 text-sm text-foreground">
                            Your email address is unverified.
                            <Link
                                href={route('verification.send')}
                                method="post"
                                as="button"
                                className="rounded-md text-sm text-muted-fg underline hover:text-primary focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                            >
                                Click here to re-send the verification email.
                            </Link>
                        </p>

                        {status === 'verification-link-sent' && (
                            <div className="mt-2 text-sm font-medium text-success">
                                A new verification link has been sent to your
                                email address.
                            </div>
                        )}
                    </div>
                )}

                <div className="flex items-center gap-4">
                    <PrimaryButton disabled={processing} variant="dashboard">
                        Save
                    </PrimaryButton>

                    {recentlySuccessful && (
                        <p className="text-sm text-muted-fg" role="status">
                            Saved.
                        </p>
                    )}
                </div>
            </form>
        </section>
    );
}