import { Dialog, DialogPanel, Transition, TransitionChild } from '@headlessui/react';
import { ReactNode } from 'react';

export default function Modal({
    children,
    show = false,
    maxWidth = '2xl',
    closeable = true,
    onClose = () => {},
    /**
     * 'static' renders the dialog with no fade, slide or scale. Used by the
     * profile/account dialogs, which are deliberately motion-free.
     * 'animated' is the default so existing consumers are unaffected.
     */
    motion = 'animated',
}: {
    children: ReactNode;
    show?: boolean;
    maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
    closeable?: boolean;
    onClose?: () => void;
    motion?: 'animated' | 'static';
}) {
    const close = () => {
        if (closeable) {
            onClose();
        }
    };

    const isStatic = motion === 'static';

    const maxWidthClass = {
        sm: 'sm:max-w-sm',
        md: 'sm:max-w-md',
        lg: 'sm:max-w-lg',
        xl: 'sm:max-w-xl',
        '2xl': 'sm:max-w-2xl',
    }[maxWidth];

    const dialogClass = `fixed inset-0 z-50 flex items-center overflow-y-auto px-4 py-6 sm:px-0 ${
        isStatic ? '' : 'transform transition-all'
    }`;

    const panelClass = `relative z-10 mb-6 overflow-hidden rounded-lg shadow-xl sm:mx-auto sm:w-full ${maxWidthClass} ${
        isStatic ? 'bg-card border border-border' : 'transform bg-white transition-all'
    }`;

    const backdrop = <div className="absolute inset-0 bg-gray-500/75" aria-hidden="true" />;
    const children_ = <DialogPanel className={panelClass}>{children}</DialogPanel>;

    return (
        <Transition show={show} leave={isStatic ? '' : 'duration-200'}>
            <Dialog as="div" id="modal" className={dialogClass} onClose={close}>
                {isStatic ? (
                    <>
                        {backdrop}
                        {children_}
                    </>
                ) : (
                    <>
                        <TransitionChild
                            enter="ease-out duration-300"
                            enterFrom="opacity-0"
                            enterTo="opacity-100"
                            leave="ease-in duration-200"
                            leaveFrom="opacity-100"
                            leaveTo="opacity-0"
                        >
                            {backdrop}
                        </TransitionChild>

                        <TransitionChild
                            enter="ease-out duration-300"
                            enterFrom="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
                            enterTo="opacity-100 translate-y-0 sm:scale-100"
                            leave="ease-in duration-200"
                            leaveFrom="opacity-100 translate-y-0 sm:scale-100"
                            leaveTo="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
                        >
                            {children_}
                        </TransitionChild>
                    </>
                )}
            </Dialog>
        </Transition>
    );
}
