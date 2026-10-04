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
import terracesImg from '@/assets/images/garden_terraces_1784913898287.jpg';
import chapelImg from '@/assets/images/cemetery_chapel_gardens_1784913911911.jpg';
import flowerGardenImg from '@/assets/images/peaceful_flower_garden_1784913922607.jpg';

/**
 * Every figure and description on the landing page is copied from the live
 * model or the active ordinance schedule — lot types mirror `plots.lot_type` /
 * `plots.lot_view`, sizes mirror the ordinance. Nothing here is decorative
 * invention, so this file is data only and carries no JSX.
 */

export interface GalleryItem {
    id: string;
    title: string;
    category: GalleryCategory;
    badge: string;
    image: string;
    description: string;
    specs: string;
}

export const GALLERY_CATEGORIES = [
    'Individual Lot',
    'Family Lot',
    'Multi-Levelled Tomb',
] as const;

export type GalleryCategory = (typeof GALLERY_CATEGORIES)[number];

export const GALLERY_ITEMS: GalleryItem[] = [
    {
        id: 'individual-lot',
        title: 'Individual Burial Lot',
        category: 'Individual Lot',
        badge: '2 sq m',
        image: cemeteryLawnImg,
        description:
            'The standard ground lot: 1 m × 2 m (2 sq m) of measured burial space. Its fee is the fixed new-lot charge published in the active municipal ordinance, and the next available lot is assigned by the RCC Memorial Clerk.',
        specs: '1 m × 2 m • Fixed new-lot fee',
    },
    {
        id: 'individual-lot-map',
        title: 'Every Lot, Plotted and Searchable',
        category: 'Individual Lot',
        badge: '2 sq m',
        image: pathwayImg,
        description:
            'Each lot is drawn on the interactive memorial map with its section and live availability, and the map calculates a walking route along the pathway network from the nearest node to the grave itself.',
        specs: 'Section-mapped • Live availability • Walking route',
    },
    {
        id: 'family-lot',
        title: 'Family Lot, Rented as a Group',
        category: 'Family Lot',
        badge: '2–10 sq m',
        image: mausoleumImg,
        description:
            'Family lots are rented one to five lots at a time. The ordinance fee is the total area (2 sq m per lot) multiplied by the term in years and the ordinance rate per square metre per year.',
        specs: '1–5 lots • 2 sq m per lot • 10-year term',
    },
    {
        id: 'family-lot-quote',
        title: 'A Quote That Matches the Ordinance',
        category: 'Family Lot',
        badge: '2–10 sq m',
        image: terracesImg,
        description:
            'The figure on the Inquirer Form is computed live from the active ordinance schedule — lots × 2 sq m × years × rate per sq m per year — so the amount shown is the amount the office works from.',
        specs: 'Live ordinance computation',
    },
    {
        id: 'mlt-apartment',
        title: 'Multi-Levelled Tomb (Apartment Type)',
        category: 'Multi-Levelled Tomb',
        badge: 'Apartment',
        image: chapelImg,
        description:
            'An apartment-type tomb holds several burial spaces in one structure. Each levelled stack is recorded as its own assignable space, so occupancy and remaining capacity are tracked per stack instead of for the whole building.',
        specs: 'Per-stack spaces • Capacity tracked per stack',
    },
    {
        id: 'mlt-capacity',
        title: 'Apartment Stack Capacity',
        category: 'Multi-Levelled Tomb',
        badge: 'Apartment',
        image: flowerGardenImg,
        description:
            'A stack carries up to eight burial spaces. The map reports a structure as available, occupied or full from the contracts actually held against it — never from a manually typed status.',
        specs: 'Up to 8 spaces per stack • Live status',
    },
];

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
            'Submit an inquiry for a specific lot, or a general request, directly to the RCC Memorial Clerks.',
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
        title: 'Browse & Select a Memorial Lot',
        description:
            'Open the interactive map to search individual, family, and multi-levelled tomb lots across the published cemeteries. Each lot shows its live availability.',
        image: cemeteryLawnImg,
    },
    {
        step: '02',
        title: 'Submit the Inquirer Form',
        description:
            'Choose your lot type and cemetery, and the form computes the ordinance fee live. Submit it, then bring the Death Certificate and payment to the office for the clerk to review.',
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
            'Open the Inquirer Form, choose an individual or family lot and the cemetery, and submit it. You will be given a reference ID. Then bring the Death Certificate and payment for your chosen lot to the office, where the RCC Memorial Clerk reviews your submission and assigns the next available lot.',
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