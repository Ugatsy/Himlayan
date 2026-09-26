import DangerButton from '@/Components/DangerButton';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { Head, router, usePage, type PageProps } from '@inertiajs/react';
import DeleteUserForm from './Partials/DeleteUserForm';
import SignInMethods from './Partials/SignInMethods';
import UpdatePasswordForm from './Partials/UpdatePasswordForm';
import UpdateProfileInformationForm from './Partials/UpdateProfileInformationForm';

interface EditProps {
    mustVerifyEmail?: boolean;
    status?: string;
    hasPassword: boolean;
    googleLinked: boolean;
    googleEmail: string | null;
    authMethod: string;
    lastPasswordChange: string | null;
}

export default function Edit({
    mustVerifyEmail,
    status,
    hasPassword,
    googleLinked,
    googleEmail,
    authMethod,
    lastPasswordChange,
}: EditProps) {
    const { flash, errors } = usePage<PageProps>().props;

    const flashStatus =
        typeof flash?.status === 'string' ? flash.status : null;
    const flashError = typeof flash?.error === 'string' ? flash.error : null;
    const googleLinkError =
        typeof errors?.google_link === 'string' ? errors.google_link : null;

    const handleSecureAccount = () => {
        if (
            window.confirm(
                'Secure this account? All other sessions will be signed out and you will receive an email to reset your password.',
            )
        ) {
            router.post(route('profile.secure'));
        }
    };

    return (
        <AuthenticatedLayout
            header={
                <h2 className="text-xl font-semibold leading-tight text-gray-800">
                    Profile
                </h2>
            }
        >
            <Head title="Profile" />

            <div className="py-12">
                <div className="mx-auto max-w-7xl space-y-6 sm:px-6 lg:px-8">
                    {flashStatus && (
                        <div className="rounded-md bg-green-50 px-4 py-3 text-sm font-medium text-green-800">
                            {flashStatus}
                        </div>
                    )}

                    {(flashError ?? googleLinkError) && (
                        <div className="rounded-md bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
                            {flashError ?? googleLinkError}
                        </div>
                    )}

                    <div className="bg-white p-4 shadow sm:rounded-lg sm:p-8">
                        <UpdateProfileInformationForm
                            mustVerifyEmail={mustVerifyEmail}
                            status={status}
                            className="max-w-xl"
                        />
                    </div>

                    <div className="bg-white p-4 shadow sm:rounded-lg sm:p-8">
                        <SignInMethods
                            className="max-w-xl"
                            hasPassword={hasPassword}
                            googleLinked={googleLinked}
                            googleEmail={googleEmail}
                            authMethod={authMethod}
                            lastPasswordChange={lastPasswordChange}
                        />
                    </div>

                    <div className="bg-white p-4 shadow sm:rounded-lg sm:p-8">
                        <UpdatePasswordForm
                            className="max-w-xl"
                            hasPassword={hasPassword}
                        />
                    </div>

                    <div className="bg-white p-4 shadow sm:rounded-lg sm:p-8">
                        <section className="max-w-xl">
                            <header>
                                <h2 className="text-lg font-medium text-gray-900">
                                    Secure Account
                                </h2>

                                <p className="mt-1 text-sm text-gray-600">
                                    Sign out all other devices, require a
                                    password change, and email yourself a
                                    secure password-reset link.
                                </p>
                            </header>

                            <div className="mt-6">
                                <DangerButton onClick={handleSecureAccount}>
                                    Secure Account
                                </DangerButton>
                            </div>
                        </section>
                    </div>

                    <div className="bg-white p-4 shadow sm:rounded-lg sm:p-8">
                        <DeleteUserForm className="max-w-xl" />
                    </div>
                </div>
            </div>
        </AuthenticatedLayout>
    );
}
