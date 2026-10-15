import '../css/app.css';
import 'leaflet/dist/leaflet.css';
import './bootstrap';

import { createInertiaApp, router } from '@inertiajs/react';
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers';
import { createRoot } from 'react-dom/client';

const appName = import.meta.env.VITE_APP_NAME || 'Himlayan';

createInertiaApp({
    resolve: (name) =>
        resolvePageComponent(
            `./Pages/${name}.tsx`,
            import.meta.glob('./Pages/**/*.tsx', { eager: false }),
        ),
    setup({ el, App, props }) {
        const root = createRoot(el);

        root.render(<App {...props} />);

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
