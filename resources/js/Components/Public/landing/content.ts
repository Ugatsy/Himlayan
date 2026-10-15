import type { LucideIcon } from 'lucide-react';
import {
    MapPin,
    Route as RouteIcon,
    FileText,
    Users,
    ClipboardList,
    ShieldCheck,
} from 'lucide-react';

import cemeteryLawnImg from '@/assets/images/cemetery_lawn_gardens_1784913858158.jpg';
import mausoleumImg from '@/assets/images/mausoleum_architecture_1784913872418.jpg';
import pathwayImg from '@/assets/images/memorial_pathway_1784913885130.jpg';
import faqSource from '@content/landing-faq.json';

/**
 * Every figure and description on the landing page is copied from the live
 * model or the active ordinance schedule — the lot figures mirror
 * `plots.lot_type` / `plots.lot_view`, sizes mirror the ordinance. Nothing here
 * is decorative invention, so this file is data only and carries no JSX.
 *
 * On the *workflow*: nothing on this page lets a visitor choose or reserve a
 * specific lot. Clients request a burial and state how many lots they need; the
 * RCC Memorial Clerk reviews the request and assigns an available lot. Copy that
 * read as "pick your lot" was removed when the lot-type gallery was retired —
 * keep it that way when editing the strings below.
 */

export interface FeatureCard {
    icon: LucideIcon;
    title: string;
    description: string;
}

export const FEATURE_CARDS: FeatureCard[] = [
    {
        icon: MapPin,
        title: 'Interactive Plot Map',
        description:
            'Every lot drawn with its live availability — available, occupied or full — straight from the contracts held against it.',
    },
    {
        icon: RouteIcon,
        title: 'Pathfinding Directions',
        description:
            'Calculates the shortest walking route along the pathway network from the nearest node to a specific memorial lot.',
    },
    {
        icon: FileText,
        title: 'Digital Public Inquiry',
        description:
            'Submit an inquiry about a burial request, or a general question, directly to the RCC Memorial Clerks.',
    },
    {
        icon: Users,
        title: 'Deceased Records Directory',
        description:
            'Find an interred person by name and go straight to their lot, section and grave box.',
    },
    {
        icon: ClipboardList,
        title: 'Contracts & Payments',
        description:
            'Role-based workflows for RCC Clerks to raise contracts, record payments against them, and issue receipts.',
    },
    {
        icon: ShieldCheck,
        title: 'Role-Based Access Control',
        description:
            'Strict authorization levels for Super Admins, RCC Clerks, and Engineers — enforced on the server, not just in the interface.',
    },
];

export interface StepCard {
    step: string;
    title: string;
    description: string;
    image: string;
}

export const STEP_CARDS: StepCard[] = [
    {
        step: '01',
        title: 'See What Is Available',
        description:
            'Open the interactive map to browse individual, family and multi-levelled tomb lots across the published cemeteries. Each lot shows its live availability — nothing is reserved from this page.',
        image: cemeteryLawnImg,
    },
    {
        step: '02',
        title: 'Submit the Inquirer Form',
        description:
            'Tell the office how many lots you need and which cemetery you prefer. The form computes the ordinance fee live. Submit it, then bring the Death Certificate and payment to the office, where the RCC Memorial Clerk reviews your request and assigns an available lot.',
        image: mausoleumImg,
    },
    {
        step: '03',
        title: 'Locate & Walk to the Grave',
        description:
            'Search the person by name on the memorial map to zoom to their grave box and calculate the shortest walking route from the nearest pathway node.',
        image: pathwayImg,
    },
];

export interface FaqEntry {
    question: string;
    answer: string;
}

/**
 * The landing FAQ, loaded from `resources/content/landing-faq.json`.
 *
 * That file is shared with `App\Support\Seo\PageMeta`, which builds the
 * `FAQPage` structured data out of the same rows. It cannot live here instead:
 * the server cannot import a TS module, and a second hand-written copy of the
 * questions would let the marked-up Q&A drift from the accordion Google is told
 * is on the page — which is a manual-action risk, not just untidy.
 *
 * `resolveJsonModule` is on by default under `moduleResolution: "bundler"`, so
 * the import is typed as `{ question: string; answer: string }[]` with no
 * cast. `php artisan cache:clear` after editing the JSON — `PageMeta` caches the
 * decoded copy forever, because it is a build-time asset rather than user data.
 */
export const FAQ_ENTRIES: FaqEntry[] = faqSource;
