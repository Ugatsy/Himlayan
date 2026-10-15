import React from 'react';
import { Head } from '@inertiajs/react';
import {
    absoluteUrl,
    cemeteryNode,
    jsonLdGraph,
    resolveSiteName,
    serializeJsonLd,
    webPageNode,
    webSiteNode,
    SITE_LGU,
    SITE_OG_IMAGE,
    SITE_REGION,
    OG_IMAGE_HEIGHT,
    OG_IMAGE_WIDTH,
    type JsonLdNode,
    type SiteIdentity,
} from '@/lib/seo';

interface SeoProps {
    /** Page title. Rendered as `<page title> | <site name>`; empty = site name alone. */
    title?: string;
    description: string;
    /** Root-relative path this page lives at — drives `link[rel=canonical]` and `og:url`. */
    path?: string;
    /** Share image. Root-relative or absolute; defaults to the site cover. */
    image?: string;
    /** System Configuration values, so the JSON-LD describes the real office. */
    identity?: SiteIdentity | null;
    /**
     * Page-specific nodes appended to the JSON-LD `@graph` (FAQPage, breadcrumbs).
     * A `null` entry — what `faqPageNode()` returns for an empty question list —
     * is dropped rather than serialised.
     */
    jsonLd?: Array<JsonLdNode | null>;
    children?: React.ReactNode;
}

/**
 * Per-page `<head>` metadata for the visitor-facing pages.
 *
 * Every tag it emits is also something Inertia can *replace* on the next visit,
 * so nothing here is static — `resources/views/app.blade.php` deliberately ships
 * no `<meta name="description">` or `og:*` fallback that could end up duplicated
 * alongside these. Inertia only de-duplicates the tags it manages itself, so a
 * blade-authored twin would survive as a second, conflicting value.
 *
 * The `Cemetery` and `WebSite` nodes ride on every page rather than just the
 * landing page: the office details they describe are printed in the footer,
 * which every public page renders, and the `@id` targets they declare give the
 * per-page nodes (`WebPage.about`, `BreadcrumbList`) something to reference on
 * each one.
 *
 * `canonical` and `og:url` are built from `window.location.origin` rather than a
 * shared prop, so a tunnel or a preview host advertises the host the visitor is
 * actually on. That is the right trade for a public site and the wrong one for
 * `sitemap.xml`, which is generated server-side from `APP_URL` instead.
 */
export const Seo: React.FC<SeoProps> = ({
    title = '',
    description,
    path = '/',
    image = SITE_OG_IMAGE,
    identity,
    jsonLd,
    children,
}) => {
    const siteName = resolveSiteName(identity);
    const documentTitle = title.trim() ? `${title.trim()} | ${siteName}` : siteName;
    const canonical = absoluteUrl(path);
    const shareImage = absoluteUrl(image);

    // The declared pixel size only describes the shipped cover; a caller that
    // passes its own image would be publishing someone else's dimensions.
    const declaresDimensions = image === SITE_OG_IMAGE;

    const nodes: JsonLdNode[] = [
        cemeteryNode(identity ?? {}, image),
        webSiteNode(siteName),
        webPageNode({ name: documentTitle, description, path }),
        ...(jsonLd ?? []).filter((node): node is JsonLdNode => node !== null),
    ];

    return (
        <Head title={documentTitle}>
            <meta name="description" content={description} />
            {/* Stated explicitly rather than left to the default, so the
                directive is on the page and a later `<NoIndex>` sibling cannot
                leave a public URL's indexability unstated. */}
            <meta name="robots" content="index, follow, max-image-preview:large" />
            <link rel="canonical" href={canonical} />

            <meta property="og:type" content="website" />
            <meta property="og:site_name" content={siteName} />
            <meta property="og:title" content={documentTitle} />
            <meta property="og:description" content={description} />
            <meta property="og:url" content={canonical} />
            <meta property="og:locale" content="en_PH" />
            <meta property="og:image" content={shareImage} />
            <meta property="og:image:alt" content={`${siteName}, ${SITE_REGION}`} />
            {declaresDimensions && (
                <>
                    <meta property="og:image:width" content={String(OG_IMAGE_WIDTH)} />
                    <meta property="og:image:height" content={String(OG_IMAGE_HEIGHT)} />
                </>
            )}

            <meta name="twitter:card" content="summary_large_image" />
            <meta name="twitter:title" content={documentTitle} />
            <meta name="twitter:description" content={description} />
            <meta name="twitter:image" content={shareImage} />
            <meta name="twitter:image:alt" content={`${siteName}, ${SITE_REGION}`} />

            <meta name="geo.placename" content={SITE_LGU} />

            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLdGraph(nodes)) }}
            />

            {children}
        </Head>
    );
};

export default Seo;
