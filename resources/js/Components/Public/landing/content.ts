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

export const FAQ_ENTRIES: FaqEntry[] = [
    {
        question: 'How do I find a loved one who is buried here?',
        answer:
            'Use the Find a loved one search box at the top of this page, or the search bar on the memorial map. Type any part of the person’s name and pick them from the results — the map zooms to their grave box, shows the lot and section, and calculates the shortest walking route from the nearest pathway node.',
    },
    {
        question: 'How do I request a memorial lot?',
        answer:
            'Open the Inquirer Form, state how many lots you need and which cemetery you prefer, and submit it. You will be given a reference ID. Then bring the Death Certificate and payment to the office, where the RCC Memorial Clerk reviews your request and assigns an available lot. You do not select the lot yourself — the office assigns it against the live contract records.',
    },
    {
        question: 'Can I choose which lot I get?',
        answer:
            'No. The memorial map shows live availability so you can see what the cemetery has, but a specific lot is assigned by the RCC Memorial Clerk when your request is reviewed. That is what keeps the map honest: availability shown to you is availability the office actually holds.',
    },
    {
        question: 'Where do the prices come from?',
        answer:
            'From the active municipal ordinance. Individual lots carry the fixed new-lot fee. Family lots are charged on their total area (2 sq m per lot) over the ordinance term, at the ordinance rate per square metre per year. The Inquirer Form shows the current figure, and the same schedule is what the office works from.',
    },
    {
        question: 'What do the lot types mean?',
        answer:
            'An individual lot is a single 1 m × 2 m (2 sq m) ground lot. A family lot is a group of up to five 2 sq m ground lots rented over the ordinance term. A multi-levelled tomb is an apartment-type structure whose burial spaces are recorded and assigned per levelled stack, with up to eight spaces per stack.',
    },
    {
        question: 'How do I know if a lot is still available?',
        answer:
            'Availability is not typed in by hand. A lot shows as available when no active contract is held against it, occupied while contracts are open, and full once the active contracts reach its capacity. Draft and cancelled contracts are excluded, so what you see on the map matches what the office holds.',
    },
];
