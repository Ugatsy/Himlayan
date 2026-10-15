import React from 'react';
import { Head } from '@inertiajs/react';
import { absoluteUrl } from '@/lib/seo';

interface NoIndexProps {
    /** Page title only — these screens get no meta description on purpose. */
    title: string;
    /** Root-relative path, for the canonical that keeps them out of the index. */
    path: string;
}

/**
 * `<head>` treatment for pages that must never be indexed: the staff sign-in
 * and account-recovery screens, the dashboard, and the admin/RCC/engineer
 * areas.
 *
 * These are thin, duplicate-ish pages with no search value — indexing them
 * spends crawl budget on `/login` and, worse, puts a staff URL in a search
 * result where it can be probed. They still get a title and a canonical so a
 * shared link previews sensibly; only the indexability directives are added.
 *
 * A separate component rather than a `noIndex` flag on `<Seo>`: those pages
 * should not carry the Cemetery/WebSite JSON-LD graph, because nothing on them
 * describes the cemetery.
 */
export const NoIndex: React.FC<NoIndexProps> = ({ title, path }) => (
    <Head title={title}>
        <meta name="robots" content="noindex, nofollow" />
        <link rel="canonical" href={absoluteUrl(path)} />
    </Head>
);

export default NoIndex;
