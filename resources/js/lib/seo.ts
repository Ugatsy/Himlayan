/**
 * SEO helpers: the site's public identity, absolute-URL resolution, and the
 * schema.org node builders used by `<Seo jsonLd={...} />`.
 *
 * Kept out of the landing components so the JSON-LD and the visible copy cannot
 * drift: both read their facts from the same System Configuration values that
 * the footer prints.
 *
 * The public pages are an Inertia SPA with no server-side rendering, so this
 * data lands in `<head>` via `Inertia\Head`. Crawlers and social scrapers read
 * it; the body copy is still hydrated client-side.
 */

/** Falls back to the shipped name when System Configuration is blank. */
export const SITE_NAME = 'Himlayan Memorial Park';
export const SITE_LGU = 'Municipality of Solano';
export const SITE_REGION = 'Solano, Nueva Vizcaya, Philippines';

/**
 * The share image served from the docroot at a stable, unhashed path.
 *
 * It has to live in `public/`: an asset imported from `resources/js/assets` is
 * content-hashed by Vite, so the URL would change on every rebuild and every
 * social crawler and link unfurl would re-fetch it. Declared in og:image so the
 * dimensions travel with the markup — if the file is ever re-cropped, these two
 * constants are the only things to update.
 */
export const SITE_OG_IMAGE = '/images/og-cover.jpg';
export const OG_IMAGE_WIDTH = 1376;
export const OG_IMAGE_HEIGHT = 768;

// The office identity shape lives with the other shared types so
// `types/inertia.d.ts` can declare the shared Inertia prop without importing a
// lib module. Re-exported here because this is the module that consumes it.
import type { SiteIdentity } from '@/types/index';

export type { SiteIdentity };
/** The name to publish in metadata: the configured name, else the shipped one. */
export function resolveSiteName(identity?: SiteIdentity | null): string {
    const configured = identity?.name?.trim();
    return configured ? configured : SITE_NAME;
}

/**
 * Resolve a root-relative path against the current origin.
 *
 * `<meta property="og:url">` and JSON-LD `url` values must be absolute or
 * scrapers drop them, and a relative href in structured data is a validation
 * error. Falls back to the path itself if there is no `window` (tests, any
 * future SSR pass).
 */
export function absoluteUrl(path = '/'): string {
    const target = path.startsWith('/') ? path : `/${path}`;

    if (typeof window === 'undefined' || !window.location?.origin) {
        return target;
    }

    return new URL(target, window.location.origin).toString();
}

/** `application/ld+json` is parsed as raw script text — `<` must not survive. */
export function serializeJsonLd(data: unknown): string {
    return JSON.stringify(data).replace(/</g, '\\u003c');
}

/** One node of a JSON-LD `@graph`. */
export type JsonLdNode = Record<string, unknown>;

/** Assemble a JSON-LD document from its nodes. */
export function jsonLdGraph(nodes: JsonLdNode[]): { '@context': string; '@graph': JsonLdNode[] } {
    return { '@context': 'https://schema.org', '@graph': nodes };
}

/**
 * The cemetery itself: a `Cemetery` (a `CivicStructure`, so it carries an
 * address, hours and a telephone) operated by the municipality.
 *
 * Every optional fact is dropped when it is blank rather than emitted as an
 * empty string — an empty `telephone` is worse than an absent one.
 */
export function cemeteryNode(identity: SiteIdentity, image: string = SITE_OG_IMAGE): JsonLdNode {
    const name = resolveSiteName(identity);

    const node: JsonLdNode = {
        '@type': ['Cemetery', 'CivicStructure'],
        '@id': `${absoluteUrl('/')}#cemetery`,
        name,
        alternateName: SITE_NAME !== name ? SITE_NAME : undefined,
        description: `${name} is the public cemetery of ${SITE_LGU}, ${SITE_REGION}. Browse memorial lot availability, find an interred loved one on the interactive map, and submit a burial request.`,
        url: absoluteUrl('/'),
        image: absoluteUrl(image),
        publicAccess: true,
        isAccessibleForFree: true,
        address: {
            '@type': 'PostalAddress',
            ...(identity.address?.trim() ? { streetAddress: identity.address.trim() } : {}),
            addressLocality: 'Solano',
            addressRegion: 'Nueva Vizcaya',
            addressCountry: 'PH',
        },
        containedInPlace: {
            '@type': 'GovernmentOrganization',
            name: SITE_LGU,
            url: absoluteUrl('/'),
        },
    };

    if (identity.officeContact?.trim()) node.telephone = identity.officeContact.trim();
    if (identity.visitingHours?.trim()) node.openingHours = identity.visitingHours.trim();

    return node;
}

/** The site itself, wired to the memorial map's name search. */
export function webSiteNode(name: string): JsonLdNode {
    return {
        '@type': 'WebSite',
        '@id': `${absoluteUrl('/')}#website`,
        name,
        url: absoluteUrl('/'),
        inLanguage: 'en-PH',
        publisher: { '@id': `${absoluteUrl('/')}#cemetery` },
        potentialAction: {
            '@type': 'SearchAction',
            target: {
                '@type': 'EntryPoint',
                urlTemplate: `${absoluteUrl('/map')}?search={search_term_string}`,
            },
            'query-input': 'required name=search_term_string',
        },
    };
}

/**
 * A page node, so a `BreadcrumbList` has a `WebPage` to point `item` at and so
 * the page itself is described, not just the site.
 */
export function webPageNode({
    name,
    description,
    path,
}: {
    name: string;
    description: string;
    path: string;
}): JsonLdNode {
    const url = absoluteUrl(path);

    return {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name,
        description,
        inLanguage: 'en-PH',
        isPartOf: { '@id': `${absoluteUrl('/')}#website` },
        about: { '@id': `${absoluteUrl('/')}#cemetery` },
    };
}

export interface BreadcrumbItem {
    name: string;
    path: string;
}

export function breadcrumbNode(items: BreadcrumbItem[]): JsonLdNode {
    return {
        '@type': 'BreadcrumbList',
        itemListElement: items.map((item, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: item.name,
            item: absoluteUrl(item.path),
        })),
    };
}

export interface FaqLike {
    question: string;
    answer: string;
}

/**
 * `FAQPage`, built from the same `FAQ_ENTRIES` the accordion renders.
 *
 * Google's structured-data policy requires the marked-up Q&A to be visible on
 * the page, so this must stay tied to `content.ts` — do not hand-write a second
 * copy of the questions here.
 */
export function faqPageNode(entries: FaqLike[]): JsonLdNode | null {
    if (entries.length === 0) return null;

    return {
        '@type': 'FAQPage',
        mainEntity: entries.map((entry) => ({
            '@type': 'Question',
            name: entry.question,
            acceptedAnswer: { '@type': 'Answer', text: entry.answer },
        })),
    };
}
