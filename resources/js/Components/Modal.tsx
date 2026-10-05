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

    /**
     * The overlay is its own scroll container and vertically centred with
     * `my-auto` on the panel rather than `items-center` on the overlay.
     *
     * This is the whole reason a modal built on this component scrolls on a
     * phone. `align-items: center` on a flex container whose child is TALLER
     * than the container overflows in BOTH directions: the child's top edge
     * lands above the scroll origin, where it cannot be scrolled to. The
     * symptom is a card whose heading is missing and whose footer is missing,
     * with a scrollbar that appears to do nothing at the top. `items-start`
     * plus `my-auto` on the panel centres the child when it fits and collapses
     * to zero when it does not, so an over-tall child simply extends downwards
     * from a reachable origin and the overlay scrolls it.
     *
     * The panel itself is deliberately NOT height-capped. It has `overflow-hidden`
     * for its own rounded corners, so capping it would CLIP the content instead
     * of scrolling it. A consumer whose content is tall enough to need its own
     * scroll area must put the height cap and `overflow-y-auto` on an inner
     * element, which is what DeceasedRecordsContent does at 85dvh. `dvh` rather
     * than `vh` matters for the same reason: on a mobile browser `100vh` is the
     * viewport with its toolbars hidden, so a `vh`-based cap hides the Close
     * button under the address bar.
     */
    const dialogClass = `fixed inset-0 z-50 flex items-start overflow-y-auto px-4 py-6 sm:px-0 ${
        isStatic ? '' : 'transform transition-all'
    }`;

    const panelClass = `relative z-10 my-auto overflow-hidden rounded-lg shadow-xl sm:mx-auto sm:w-full ${maxWidthClass} ${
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
