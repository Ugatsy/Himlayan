import '../css/app.css';
import 'leaflet/dist/leaflet.css';
import './bootstrap';

import React, { useEffect, useState } from 'react';
import { createInertiaApp, router, usePage } from '@inertiajs/react';
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers';
import { createRoot } from 'react-dom/client';
import HelpBotWidget from '@/Components/HelpBot/HelpBotWidget';

const appName = import.meta.env.VITE_APP_NAME || 'Himlayan';

/**
 * Global Help Bot mount. See note in the change: the chatbot must be reachable
 * from any page; answers remain role-dependent on the backend.
 */
function GlobalHelpBot() {
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);

    const { url, props } = usePage();
    const user = (props as { auth?: { user?: { role?: string } | null } })?.auth?.user;
    const isStaff = !!user && ['super_admin', 'cemetery_admin', 'engineer'].includes(user.role ?? '');

    if (!mounted) return null;
    if (!isStaff) return null;

    const path = url.split('?')[0];
    if (path.startsWith('/engineer')) return null;

    return <HelpBotWidget />;
}

createInertiaApp({
    resolve: (name) =>
        resolvePageComponent(
            `./Pages/${name}.tsx`,
            import.meta.glob('./Pages/**/*.tsx', { eager: false }),
        ),
    setup({ el, App, props }) {
        const container = el as HTMLElement;
        let root = (container as HTMLElement & { __himlayanRoot?: ReturnType<typeof createRoot> }).__himlayanRoot;
        if (!root) {
            root = createRoot(container);
            (container as HTMLElement & { __himlayanRoot?: ReturnType<typeof createRoot> }).__himlayanRoot = root;
        }

        root.render(
            <App
                {...props}
                children={({ Component, props: pageProps, key }) => {
                    const page = React.createElement(Component, { key, ...pageProps });

                    let content = page;
                    if (typeof (Component as { layout?: unknown }).layout === 'function') {
                        content = (Component as { layout: (p: React.ReactElement) => React.ReactElement }).layout(page);
                    } else if (Array.isArray((Component as { layout?: unknown }).layout)) {
                        const layouts = (Component as { layout: Array<(p: { children: React.ReactNode } & Record<string, unknown>) => React.ReactElement> }).layout;
                        content = (layouts.concat(page as any).reverse() as any[]).reduce(
                            (children: React.ReactNode, Layout: any) =>
                                React.createElement(Layout, { children, ...pageProps }),
                        ) as React.ReactElement;
                    }

                    return (
                        <>
                            {content}
                            <GlobalHelpBot />
                        </>
                    );
                }}
            />,
        );

        // The <head> is rendered server-side (resources/views/partials/seo.blade.php),
        // which is the only reason a crawler sees it at all — but an Inertia
        // client-side navigation swaps only #app and never re-renders the layout,
        // so the head would keep describing the page we *arrived* on and the
        // browser tab would carry the old title.
        //
        // `document.title =` mutates the one <title> the server already wrote.
        // It must not become a `<Head title>` component: Inertia's Renderer
        // only removes head elements carrying its own `inertia` attribute, so an
        // Inertia-rendered title would be *appended* next to the Blade one and
        // the document would end up with two.
        router.on('navigate', (event) => {
            const title = event.detail.page.props.pageTitle;

            if (typeof title === 'string' && title !== '' && document.title !== title) {
                document.title = title;
            }
        });
    },
    progress: {
        color: '#047857',
    },
});
