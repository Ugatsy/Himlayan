import React, { useState, useEffect, useMemo, useRef } from 'react';
import { router, usePage } from '@inertiajs/react';
import { motion, AnimatePresence } from 'motion/react';
import {
    Search,
    ArrowRight,
    Shield,
    MapPin,
    FileCheck,
    Compass,
    CheckCircle,
    FileText,
    Camera,
    ZoomIn,
    Eye,
    X,
    Trees,
    Send,
    ChevronDown,
    ClipboardList,
} from 'lucide-react';
import { BlurText } from '@/Components/Public/BlurText';
import { Navbar } from '@/Components/Public/Navbar';
import { getMapUsageCount } from '@/utils/mapUsageTracker';

// Cemetery Pictures
import cemeteryLawnImg from '@/assets/images/cemetery_lawn_gardens_1784913858158.jpg';
import mausoleumImg from '@/assets/images/mausoleum_architecture_1784913872418.jpg';
import pathwayImg from '@/assets/images/memorial_pathway_1784913885130.jpg';
import terracesImg from '@/assets/images/garden_terraces_1784913898287.jpg';
import chapelImg from '@/assets/images/cemetery_chapel_gardens_1784913911911.jpg';
import flowerGardenImg from '@/assets/images/peaceful_flower_garden_1784913922607.jpg';
import himlayanBackdropImg from '@/assets/images/himlayan_hero_bg_top_text_1785132444974.jpg';
import cemeteryMemorialBgImg from '@/assets/images/cemetery_memorial_bg_1784966447707.jpg';

interface GalleryItem {
    id: string;
    title: string;
    category: string;
    badge: string;
    image: string;
    description: string;
    specs: string;
}

/**
 * Gallery entries describe the lot types the system actually records on
 * `plots.lot_type` / `plots.lot_view` — individual, family (ground) and
 * apartment (multi-levelled tomb). Every figure quoted here comes from the
 * live ordinance schedule or from the lot model itself; nothing is invented.
 */
const GALLERY_CATEGORIES = [
    'Individual Lot',
    'Family Lot',
    'Multi-Levelled Tomb',
] as const;

const GALLERY_ITEMS: GalleryItem[] = [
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

const FAQItem: React.FC<{ question: string; answer: string }> = ({ question, answer }) => {
    const [isOpen, setIsOpen] = useState(false);
    return (
        <div className="border border-slate-200 rounded-2xl bg-white overflow-hidden mb-4 transition-all duration-300">
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="w-full px-6 py-4 flex items-center justify-between text-left focus:outline-none"
            >
                <span className="font-bold font-heading text-slate-900">{question}</span>
                <ChevronDown
                    className={`w-5 h-5 text-blue-600 transition-transform duration-300 ${
                        isOpen ? 'rotate-180' : ''
                    }`}
                />
            </button>
            <div
                className={`px-6 overflow-hidden transition-all duration-300 ease-in-out ${
                    isOpen ? 'max-h-48 pb-4 opacity-100' : 'max-h-0 opacity-0'
                }`}
            >
                <p className="text-sm text-slate-600 leading-relaxed">{answer}</p>
            </div>
        </div>
    );
};

export const LandingPage: React.FC = () => {
    const { props } = usePage();
    const features = props.features;
    const mapEnabled = features?.tools?.map?.enabled ?? true;
    const inquiryEnabled = features?.tools?.inquiry?.enabled ?? true;
    const inquirerFormEnabled = features?.tools?.inquirer_form?.enabled ?? true;
    const galleryEnabled = features?.tools?.gallery?.enabled ?? true;
    const [searchQuery, setSearchQuery] = useState('');
    const [activeCategory, setActiveCategory] = useState<string>('ALL');
    const [selectedGalleryItem, setSelectedGalleryItem] = useState<GalleryItem | null>(null);
    const [mapUsageCount, setMapUsageCount] = useState<number>(0);
    const [availablePlotsCount, setAvailablePlotsCount] = useState<number>(0);

    // Cemeteries published on the interactive map. Rendered as-is — no
    // hand-written names, addresses or office hours.
    const [cemeteries, setCemeteries] = useState<{ id: string; name: string; location: string | null }[]>([]);

    // Search dropdown auto-suggest state
    const [allPlots, setAllPlots] = useState<any[]>([]);
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    React.useEffect(() => {
        const loadUsage = async () => {
            const count = await getMapUsageCount();
            setMapUsageCount(count);
        };
        loadUsage();

        const fetchPlots = async () => {
            try {
                const plotsRes = await window.axios.get('/api/plots', { params: { limit: 1000 } });
                if (plotsRes.data?.success) {
                    setAllPlots(plotsRes.data.data);
                    const avail = plotsRes.data.data.filter((p: any) => p.computed_status === 'available').length;
                    setAvailablePlotsCount(avail);
                }
            } catch (err) {
                console.warn('Failed to fetch plots:', err);
            }
        };
        fetchPlots();

        const fetchCemeteries = async () => {
            try {
                const res = await window.axios.get('/api/cemetery-map');
                if (res.data?.success && Array.isArray(res.data.data)) {
                    setCemeteries(
                        res.data.data.map((c: any) => ({
                            id: c.cemetery_id ?? c.id,
                            name: c.name,
                            location: c.location ?? null,
                        })),
                    );
                }
            } catch {
                // The map tool can be disabled — the directory section simply
                // stays hidden rather than showing invented entries.
            }
        };
        fetchCemeteries();

        const handleUpdate = (e: Event) => {
            const detail = (e as CustomEvent).detail;
            if (detail && typeof detail === 'number') {
                setMapUsageCount(detail);
            }
        };
        window.addEventListener('himlayan_map_usage_updated', handleUpdate);
        window.addEventListener('himlayan_plots_updated', fetchPlots);
        window.addEventListener('storage', fetchPlots);
        return () => {
            window.removeEventListener('himlayan_map_usage_updated', handleUpdate);
            window.removeEventListener('himlayan_plots_updated', fetchPlots);
            window.removeEventListener('storage', fetchPlots);
        };
    }, []);

    // Close search dropdown on click outside
    React.useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Search suggestions list
    const searchSuggestions = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return [];

        const results: Array<{
            id: string;
            name: string;
            plotNumber: string;
            section: string;
            type: 'deceased';
        }> = [];
        const seenPlots = new Set<string>();

        // Search deceased_records via contracts → plots
        allPlots.forEach((p: any) => {
            const contracts = p.occupying_contracts ?? [];
            for (const contract of contracts) {
                const fullName = contract.deceased?.full_name;
                if (!fullName || !fullName.toLowerCase().includes(q)) continue;
                if (seenPlots.has(p.id)) continue;
                seenPlots.add(p.id);
                results.push({
                    id: `plot-deceased-${p.id}-${contract.id}`,
                    name: fullName,
                    plotNumber: p.plot_number,
                    section: p.section,
                    type: 'deceased',
                });
                break;
            }
        });

        return results.slice(0, 8);
    }, [searchQuery, allPlots]);

    const handleSelectSuggestion = async (name: string) => {
        setSearchQuery(name);
        setIsDropdownOpen(false);
        router.visit(`/map?search=${encodeURIComponent(name)}`);
    };

    const handleNavigateToMap = async () => {
        router.visit('/map');
    };

    const handleSearchSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (searchQuery.trim()) {
            router.visit(`/map?search=${encodeURIComponent(searchQuery.trim())}`);
        } else {
            router.visit('/map');
        }
    };

    const filteredGallery =
        activeCategory === 'ALL'
            ? GALLERY_ITEMS
            : GALLERY_ITEMS.filter((item) => item.category === activeCategory);

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900 font-body selection:bg-blue-700 selection:text-white">
            {/* Top Floating Navbar */}
            <Navbar />

            {/* FLOATING "FIND A LOVED ONE" — pinned directly beneath the header so
                it stays reachable through every section of this page. `top-14
                sm:top-16` matches the Navbar's fixed h-14 / h-16 exactly, so the two
                never overlap. Translucent with a backdrop blur, the same treatment
                the header itself uses, so sections scrolling underneath stay legible.
                Home-only: the map page renders its own bottom-anchored copy. */}
            <div className="fixed inset-x-0 top-14 sm:top-16 z-40 px-4 pointer-events-none">
                <div className="w-full max-w-xl mx-auto relative pointer-events-auto" ref={dropdownRef}>
                    <motion.form
                        onSubmit={handleSearchSubmit}
                        initial={{ filter: 'blur(10px)', opacity: 0, y: -10 }}
                        animate={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                        transition={{ duration: 0.8, delay: 0.7 }}
                        className="w-full bg-white/95 backdrop-blur-md rounded-full px-2 py-2 flex items-center gap-2 shadow-xl border border-slate-200/90"
                    >
                        <Search className="w-5 h-5 text-blue-800 ml-3 shrink-0" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setIsDropdownOpen(true);
                            }}
                            onFocus={() => setIsDropdownOpen(true)}
                            placeholder="Find a loved one (e.g. Maria, Santos)..."
                            aria-label="Find a loved one"
                            className="w-full bg-transparent text-slate-900 placeholder-slate-500 text-sm font-body focus:outline-none px-2 font-medium appearance-none border-none"
                        />
                        <button
                            type="submit"
                            aria-label="Search"
                            className="bg-blue-700 hover:bg-blue-800 text-white rounded-full p-3 font-semibold shadow-md transition-transform hover:scale-105 shrink-0 cursor-pointer"
                        >
                            <ArrowRight className="w-4 h-4" />
                        </button>
                    </motion.form>

                    {/* Auto-suggest Dropdown Filter */}
                    {isDropdownOpen && searchQuery.trim() !== '' && (
                        <div className="absolute left-0 right-0 top-full mt-2 bg-white border border-slate-200/90 rounded-2xl shadow-2xl z-50 overflow-y-auto max-h-64 divide-y divide-slate-100 text-left animate-fadeIn">
                            {searchSuggestions.length > 0 ? (
                                searchSuggestions.map((item) => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => handleSelectSuggestion(item.name)}
                                        className="w-full px-4 py-3 hover:bg-blue-50/70 flex items-center justify-between transition-colors group cursor-pointer"
                                    >
                                        <div>
                                            <div className="text-xs font-bold text-slate-900 group-hover:text-blue-800 flex items-center gap-2">
                                                <span>{item.name}</span>
                                                {item.type === 'deceased' && (
                                                    <span className="text-[9px] bg-blue-100 text-blue-800 border border-blue-300 px-1.5 py-0.2 rounded font-semibold uppercase">
                                                        Deceased
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-[11px] text-slate-500 mt-0.5 font-medium flex items-center gap-1">
                                                <MapPin className="w-3 h-3 text-blue-600 inline shrink-0" />
                                                <span>Lot {item.plotNumber}{item.section ? ` • Section ${item.section}` : ''}</span>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1 text-xs font-semibold text-blue-700 group-hover:text-blue-800">
                                            <span>Locate on Map</span>
                                            <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                                        </div>
                                    </button>
                                ))
                            ) : (
                                <div className="p-4 text-center text-xs text-slate-500 italic">
                                    No matching records found for "{searchQuery}". Try a first or last name like "Maria" or "Santos".
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* SECTION 1: HERO */}
            <section className="relative min-h-[90vh] sm:min-h-[100vh] w-full overflow-hidden bg-blue-950 flex flex-col items-center justify-start pt-56 sm:pt-64 md:pt-76 pb-16">
                {/* Backdrop Image Layer */}
                <div
                    className="absolute inset-0 bg-cover bg-top bg-no-repeat"
                    style={{
                        backgroundImage: `url(${himlayanBackdropImg})`,
                    }}
                />
                <div className="absolute inset-0 bg-black/35 sm:bg-transparent" />
                <div className="absolute inset-0 bg-gradient-to-b from-transparent via-blue-950/20 to-slate-950/90" />

                {/* Hero Content */}
                <div className="relative z-10 max-w-4xl mx-auto px-4 text-center flex flex-col items-center justify-center mt-2 sm:mt-4 md:mt-6">
                    <BlurText
                        text="Honoring Lives, Preserving Memories"
                        className="mt-16 sm:mt-24 md:mt-32 text-3xl sm:text-5xl md:text-6xl font-heading italic font-bold text-white leading-[1.1] tracking-tight mb-4 drop-shadow-2xl"
                        delay={0.2}
                    />

                    <motion.p
                        initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                        animate={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                        transition={{ duration: 0.8, delay: 0.5 }}
                        className="text-blue-100/90 text-sm sm:text-base max-w-2xl mx-auto font-medium leading-relaxed mb-8 drop-shadow"
                    >
                        Browse available memorial lots, explore interactive turn-by-turn pathfinding
                        directions, locate a loved one on the map, submit burial inquiries, and access
                        administrative records with dignity.
                    </motion.p>

                    {/* Quick Nav Pills */}
                    <motion.div
                        initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                        animate={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                        transition={{ duration: 0.8, delay: 0.9 }}
                        className="flex flex-wrap justify-center gap-3 mb-10"
                    >
                        <button
                            onClick={handleNavigateToMap}
                            className="bg-blue-800/90 hover:bg-blue-700 text-white rounded-full px-5 py-2.5 text-xs font-semibold border border-blue-600/80 flex items-center gap-2 transition-all cursor-pointer shadow-lg backdrop-blur-md hover:scale-105"
                        >
                            <MapPin className="w-3.5 h-3.5 text-blue-300" />
                            <span>View Interactive Map</span>
                        </button>
                        {inquirerFormEnabled && (
                            <button
                                onClick={() => router.visit('/inquirer-form')}
                                className="bg-blue-800/90 hover:bg-blue-700 text-white rounded-full px-5 py-2.5 text-xs font-semibold border border-blue-600/80 flex items-center gap-2 transition-all cursor-pointer shadow-lg backdrop-blur-md hover:scale-105"
                            >
                                <ClipboardList className="w-3.5 h-3.5 text-blue-300" />
                                <span>Start an Inquirer Form</span>
                            </button>
                        )}
                    </motion.div>

                    {/* Bottom Trust Bar */}
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 1, delay: 1.1 }}
                    >
                        <span className="bg-slate-900/80 backdrop-blur-md rounded-full px-6 py-2.5 text-[11px] text-blue-300 font-bold tracking-widest uppercase border border-slate-700/80 shadow-xl">
                            Serving Families with Integrity & Dignity
                        </span>
                    </motion.div>
                </div>
            </section>

            {/* SECTION 2: MISSION */}
            <section className="py-20 bg-white text-slate-900 border-y border-slate-200 relative">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="text-center max-w-3xl mx-auto mb-14">
                        <span className="bg-blue-100 text-blue-800 rounded-full px-4 py-1.5 text-xs font-bold border border-blue-200 uppercase tracking-widest">
                            Our Mission
                        </span>
                        <BlurText
                            text="Modernizing Memorial Services with Clarity"
                            className="text-3xl sm:text-5xl font-heading italic font-bold text-slate-900 mt-4 mb-4"
                        />
                        <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
                            Himlayan Memorial Park combines sacred tradition with modern digital
                            mapping, contract workflows, and public transparency.
                        </p>
                    </div>

                    {/* 3 Stat Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                        {[
                            {
                                number: mapUsageCount.toLocaleString(),
                                label: 'Total Map Users Worldwide',
                                desc: "Visitors and families worldwide who have accessed and navigated the interactive digital map.",
                                isLiveCounter: true,
                            },
                            {
                                number: `${availablePlotsCount}`,
                                label: 'Currently Available Lots',
                                desc: 'Memorial lots with no active contract against them — derived from live contract records, not a typed status.',
                            },
                            {
                                number: '24/7',
                                label: 'Public Accessibility',
                                desc: 'Instant search, live lot status, and digital inquiry submission — any time of day.',
                            },
                        ].map((stat, idx) => (
                            <motion.div
                                key={idx}
                                initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                                whileInView={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                                viewport={{ once: true, amount: 0.2 }}
                                transition={{ duration: 0.8, delay: idx * 0.15 }}
                                className="bg-slate-50 rounded-2xl p-8 min-h-[180px] hover:shadow-lg transition-all duration-300 border border-slate-200"
                            >
                                <div className="text-4xl sm:text-5xl font-heading italic font-bold text-blue-700 mb-2 overflow-hidden">
                                    {stat.isLiveCounter ? (
                                        <motion.span
                                            key={mapUsageCount}
                                            initial={{ scale: 1.35, y: -6, color: '#3b82f6' }}
                                            animate={{ scale: 1, y: 0, color: '#1d4ed8' }}
                                            transition={{
                                                duration: 0.5,
                                                type: 'spring',
                                                stiffness: 350,
                                                damping: 20,
                                            }}
                                            className="inline-block"
                                        >
                                            {mapUsageCount.toLocaleString()}
                                        </motion.span>
                                    ) : (
                                        stat.number
                                    )}
                                </div>
                                <div className="text-xs font-bold font-body uppercase tracking-wider text-slate-800 mb-2">
                                    {stat.label}
                                </div>
                                <div className="text-xs text-slate-600 leading-relaxed font-normal">
                                    {stat.desc}
                                </div>
                            </motion.div>
                        ))}
                    </div>
                </div>
            </section>

            {/* GALLERY SECTION */}
            {galleryEnabled && (
            <section className="py-20 bg-slate-900 text-white relative overflow-hidden">
                <div className="absolute top-0 left-1/4 w-96 h-96 bg-blue-900/20 rounded-full blur-3xl pointer-events-none" />
                <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-slate-800/40 rounded-full blur-3xl pointer-events-none" />

                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                    <div className="text-center max-w-3xl mx-auto mb-12">
                        <span className="bg-blue-950 text-blue-400 rounded-full px-4 py-1.5 text-xs font-bold border border-blue-800 uppercase tracking-widest inline-flex items-center gap-2">
                            <Camera className="w-3.5 h-3.5 text-blue-400" />
                            <span>Lot Type Gallery</span>
                        </span>
                        <BlurText
                            text="The Lot Types We Record"
                            className="text-3xl sm:text-5xl font-heading italic font-bold text-white mt-4 mb-4"
                        />
                        <p className="text-slate-300 text-sm sm:text-base leading-relaxed">
                            Every burial space in the system is one of three lot types. Hover or click
                            any picture for the size basis, how the fee is computed, and how
                            availability is tracked.
                        </p>

                        {/* Filter Category Tabs */}
                        <div className="flex flex-wrap items-center justify-center gap-2 mt-8">
                            {[
                                { label: 'All Lot Types', value: 'ALL' },
                                ...GALLERY_CATEGORIES.map((c) => ({ label: c, value: c })),
                            ].map((cat) => (
                                <button
                                    key={cat.value}
                                    onClick={() => setActiveCategory(cat.value)}
                                    className={`px-4 py-2 rounded-full text-xs font-semibold transition-all duration-200 cursor-pointer ${
                                        activeCategory === cat.value
                                            ? 'bg-blue-600 text-white shadow-md'
                                            : 'bg-slate-800/80 hover:bg-slate-800 text-slate-300 border border-slate-700/60'
                                    }`}
                                >
                                    {cat.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Hoverable Pictures Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                        {filteredGallery.map((item) => (
                            <motion.div
                                key={item.id}
                                layout
                                initial={{ opacity: 0, scale: 0.95 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.95 }}
                                transition={{ duration: 0.4 }}
                                onClick={() => setSelectedGalleryItem(item)}
                                className="group relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 shadow-xl cursor-pointer hover:border-blue-500/60 transition-all duration-300"
                            >
                                <div className="relative aspect-[16/10] overflow-hidden bg-slate-900">
                                    <img
                                        src={item.image}
                                        alt={item.title}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover object-center group-hover:scale-110 transition-transform duration-700 ease-out"
                                    />

                                    <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
                                        <span className="bg-slate-950/80 backdrop-blur-md text-blue-400 text-[11px] font-bold px-3 py-1 rounded-full border border-blue-500/30 flex items-center gap-1.5 shadow-md">
                                            <Trees className="w-3 h-3" />
                                            <span>{item.category}</span>
                                        </span>
                                    </div>

                                    <div className="absolute top-3 right-3 z-10">
                                        <span className="bg-blue-900/90 backdrop-blur-md text-white text-[10px] font-bold px-2.5 py-1 rounded-full border border-blue-600/40">
                                            {item.badge}
                                        </span>
                                    </div>

                                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-transparent opacity-0 group-hover:opacity-95 transition-opacity duration-300 flex flex-col justify-end p-5 z-20">
                                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                            <div className="w-12 h-12 rounded-full bg-blue-600/90 text-white flex items-center justify-center shadow-lg transform scale-75 opacity-0 group-hover:scale-100 group-hover:opacity-100 transition-all duration-300">
                                                <ZoomIn className="w-6 h-6" />
                                            </div>
                                        </div>

                                        <div className="transform translate-y-4 group-hover:translate-y-0 transition-transform duration-300">
                                            <span className="text-[10px] uppercase font-bold text-blue-400 tracking-wider block mb-1">
                                                {item.specs}
                                            </span>
                                            <h3 className="text-lg font-heading italic font-bold text-white mb-1">
                                                {item.title}
                                            </h3>
                                            <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed mb-3">
                                                {item.description}
                                            </p>
                                            <div className="flex items-center gap-2 text-xs font-semibold text-blue-400">
                                                <span>Click to read the full details</span>
                                                <ArrowRight className="w-3.5 h-3.5" />
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="p-4 bg-slate-900/90 flex items-center justify-between border-t border-slate-800/80">
                                    <div>
                                        <h4 className="text-sm font-bold text-slate-100 group-hover:text-blue-400 transition-colors">
                                            {item.title}
                                        </h4>
                                        <p className="text-[11px] text-slate-400 font-medium">
                                            {item.specs}
                                        </p>
                                    </div>
                                    <div className="w-8 h-8 rounded-full bg-slate-800 text-slate-400 group-hover:bg-blue-600 group-hover:text-white flex items-center justify-center transition-colors shrink-0 ml-2">
                                        <Eye className="w-4 h-4" />
                                    </div>
                                </div>
                            </motion.div>
                        ))}
                    </div>
                </div>
            </section>
            )}

            {/* SECTION 3: FEATURES */}
            <section className="py-20 bg-slate-50 text-slate-900 relative">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="text-center max-w-3xl mx-auto mb-14">
                        <span className="bg-blue-100 text-blue-800 rounded-full px-4 py-1.5 text-xs font-bold border border-blue-200 uppercase tracking-widest">
                            Core Capabilities
                        </span>
                        <BlurText
                            text="Comprehensive Tools for Families & Staff"
                            className="text-3xl sm:text-5xl font-heading italic font-bold text-slate-900 mt-4 mb-4"
                        />
                        <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
                            Designed to satisfy the highest administrative standards while offering
                            seamless access to the general public.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        {[
                            {
                                icon: MapPin,
                                title: 'Interactive Plot Map',
                                desc: 'Every lot drawn with its live availability — available, occupied or full — straight from the contracts held against it.',
                            },
                            {
                                icon: Compass,
                                title: 'Pathfinding Directions',
                                desc: 'Calculates the shortest walking route along the pathway network from the nearest node to a specific memorial lot.',
                            },
                            {
                                icon: FileText,
                                title: 'Digital Public Inquiry',
                                desc: 'Submit an inquiry for a specific lot, or a general request, directly to the RCC Memorial Clerks.',
                            },
                            {
                                icon: CheckCircle,
                                title: 'Deceased Records Directory',
                                desc: 'Find an interred person by name and go straight to their lot, section and grave box.',
                            },
                            {
                                icon: FileCheck,
                                title: 'Contracts & Payments',
                                desc: 'Role-based workflows for RCC Clerks to raise contracts, record payments against them, and issue receipts.',
                            },
                            {
                                icon: Shield,
                                title: 'Role-Based Access Control',
                                desc: 'Strict authorization levels for Super Admins, RCC Clerks, and Engineers — enforced on the server, not just in the interface.',
                            },
                        ].map((feature, idx) => {
                            const Icon = feature.icon;
                            return (
                                <motion.div
                                    key={idx}
                                    initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                                    whileInView={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                                    viewport={{ once: true, amount: 0.2 }}
                                    transition={{ duration: 0.8, delay: idx * 0.1 }}
                                    className="bg-white rounded-2xl p-6 hover:shadow-md transition-all duration-300 border border-slate-200/80"
                                >
                                    <div className="w-12 h-12 rounded-xl bg-blue-100 border border-blue-200 flex items-center justify-center text-blue-800 mb-4">
                                        <Icon className="w-6 h-6" />
                                    </div>
                                    <h3 className="text-lg font-bold font-heading text-slate-900 mb-2">
                                        {feature.title}
                                    </h3>
                                    <p className="text-xs text-slate-600 leading-relaxed font-normal">
                                        {feature.desc}
                                    </p>
                                </motion.div>
                            );
                        })}
                    </div>
                </div>
            </section>

            {/* SECTION 4: HOW IT WORKS */}
            <section className="py-20 bg-white text-slate-900 border-t border-slate-200 relative">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="text-center max-w-3xl mx-auto mb-14">
                        <span className="bg-blue-100 text-blue-800 rounded-full px-4 py-1.5 text-xs font-bold border border-blue-200 uppercase tracking-widest">
                            Simple Step-by-Step
                        </span>
                        <BlurText
                            text="How Himlayan Service Works"
                            className="text-3xl sm:text-5xl font-heading italic font-bold text-slate-900 mt-4 mb-4"
                        />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                        {[
                            {
                                step: '01',
                                title: 'Browse & Select a Memorial Lot',
                                desc: 'Open the interactive map to search individual, family, and multi-levelled tomb lots across the published cemeteries. Each lot shows its live availability.',
                                image: cemeteryLawnImg,
                            },
                            {
                                step: '02',
                                title: 'Submit the Inquirer Form',
                                desc: 'Choose your lot type and cemetery, and the form computes the ordinance fee live. Submit it, then bring the Death Certificate and payment to the office for the clerk to review.',
                                image: mausoleumImg,
                            },
                            {
                                step: '03',
                                title: 'Locate & Walk to the Grave',
                                desc: 'Search the person by name on the memorial map to zoom to their grave box and calculate the shortest walking route from the nearest pathway node.',
                                image: pathwayImg,
                            },
                        ].map((item, idx) => (
                            <motion.div
                                key={idx}
                                initial={{ filter: 'blur(10px)', opacity: 0, y: 20 }}
                                whileInView={{ filter: 'blur(0px)', opacity: 1, y: 0 }}
                                viewport={{ once: true, amount: 0.2 }}
                                transition={{ duration: 0.8, delay: idx * 0.15 }}
                                className="bg-slate-50 rounded-2xl border border-slate-200 hover:border-blue-500/50 transition-all duration-300 overflow-hidden flex flex-col group"
                            >
                                <div className="h-48 overflow-hidden relative">
                                    <img
                                        src={item.image}
                                        alt={item.title}
                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                    />
                                    <div className="absolute inset-0 bg-gradient-to-t from-slate-900/50 to-transparent"></div>
                                    <div className="absolute bottom-4 left-4 w-12 h-12 rounded-xl bg-blue-600 text-white flex items-center justify-center text-lg font-black font-heading shadow-md">
                                        {item.step}
                                    </div>
                                </div>
                                <div className="p-8 flex-1 flex flex-col justify-center">
                                    <h3 className="text-xl font-bold font-heading text-slate-900 mb-3">
                                        {item.title}
                                    </h3>
                                    <p className="text-sm text-slate-600 leading-relaxed">
                                        {item.desc}
                                    </p>
                                </div>
                            </motion.div>
                        ))}
                    </div>
                </div>
            </section>

            {/* SECTION 4.5: CEMETERY DIRECTORY — live records, no hand-written copy */}
            {cemeteries.length > 0 && (
            <section className="py-20 bg-slate-50 text-slate-900 border-t border-slate-200 relative">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="text-center max-w-3xl mx-auto mb-14">
                        <span className="bg-blue-100 text-blue-800 rounded-full px-4 py-1.5 text-xs font-bold border border-blue-200 uppercase tracking-widest">
                            Published Cemeteries
                        </span>
                        <BlurText
                            text="Cemeteries on the Interactive Map"
                            className="text-3xl sm:text-5xl font-heading italic font-bold text-slate-900 mt-4 mb-4"
                        />
                        <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
                            These are the cemeteries currently published on the interactive map. Each
                            one is drawn with its saved boundary, its lots, and its walkway network.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                        {cemeteries.map((cemetery, idx) => (
                            <motion.div
                                key={cemetery.id}
                                initial={{ opacity: 0, y: 20 }}
                                whileInView={{ opacity: 1, y: 0 }}
                                viewport={{ once: true, amount: 0.2 }}
                                transition={{ duration: 0.8, delay: idx * 0.1 }}
                                className="bg-white rounded-2xl border border-slate-200 hover:border-blue-500/50 hover:shadow-lg transition-all duration-300 overflow-hidden group flex flex-col"
                            >
                                <div className="h-40 overflow-hidden relative">
                                    <img
                                        src={cemeteryMemorialBgImg}
                                        alt={cemetery.name}
                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                    />
                                    <div className="absolute inset-0 bg-blue-950/35 group-hover:bg-blue-950/25 transition-colors"></div>
                                    <div className="absolute top-4 left-4 w-10 h-10 rounded-full bg-white/90 backdrop-blur-sm flex items-center justify-center text-blue-700 shadow-sm">
                                        <MapPin className="w-5 h-5" />
                                    </div>
                                </div>
                                <div className="p-6 text-center flex-1 flex flex-col">
                                    <h3 className="text-lg font-bold font-heading text-slate-900 mb-2">
                                        {cemetery.name}
                                    </h3>
                                    <p className="text-xs text-slate-600 leading-relaxed flex-1">
                                        {cemetery.location ?? 'Location not recorded.'}
                                    </p>
                                    {mapEnabled && (
                                        <button
                                            onClick={() => router.visit('/map')}
                                            className="mt-4 text-xs font-bold text-blue-800 hover:text-blue-900 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                        >
                                            <span>Open on the map</span>
                                            <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                                        </button>
                                    )}
                                </div>
                            </motion.div>
                        ))}
                    </div>
                </div>
            </section>
            )}

            {/* SECTION 4.7: FAQ */}
            <section className="py-20 bg-slate-50 text-slate-900 border-t border-slate-200 relative">
                <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="text-center mb-14">
                        <span className="bg-blue-100 text-blue-800 rounded-full px-4 py-1.5 text-xs font-bold border border-blue-200 uppercase tracking-widest">
                            Got Questions?
                        </span>
                        <BlurText
                            text="Frequently Asked Questions"
                            className="text-3xl sm:text-5xl font-heading italic font-bold text-slate-900 mt-4 mb-4"
                        />
                    </div>

                    <div className="space-y-4">
                        <FAQItem
                            question="How do I find a loved one who is buried here?"
                            answer="Use the Find a loved one search box at the top of this page, or the search bar on the memorial map. Type any part of the person's name and pick them from the results — the map zooms to their grave box, shows the lot and section, and calculates the shortest walking route from the nearest pathway node."
                        />
                        <FAQItem
                            question="How do I request a memorial lot?"
                            answer="Open the Inquirer Form, choose an individual or family lot and the cemetery, and submit it. You will be given a reference ID. Then bring the Death Certificate and payment for your chosen lot to the office, where the RCC Memorial Clerk reviews your submission and assigns the next available lot."
                        />
                        <FAQItem
                            question="Where do the prices come from?"
                            answer="From the active municipal ordinance. Individual lots carry the fixed new-lot fee. Family lots are charged on their total area (2 sq m per lot) over the ordinance term, at the ordinance rate per square metre per year. The Inquirer Form shows the current figure, and the same schedule is what the office works from."
                        />
                        <FAQItem
                            question="What do the lot types mean?"
                            answer="An individual lot is a single 1 m × 2 m (2 sq m) ground lot. A family lot is a group of up to five 2 sq m ground lots rented over the ordinance term. A multi-levelled tomb is an apartment-type structure whose burial spaces are recorded and assigned per levelled stack, with up to eight spaces per stack."
                        />
                        <FAQItem
                            question="How do I know if a lot is still available?"
                            answer="Availability is not typed in by hand. A lot shows as available when no active contract is held against it, occupied while contracts are open, and full once the active contracts reach its capacity. Draft and cancelled contracts are excluded, so what you see on the map matches what the office holds."
                        />
                    </div>
                </div>
            </section>

            {/* SECTION 5: WHY HIMLAYAN (CTA) */}
            <section className="relative py-24 bg-blue-950 text-white text-center overflow-hidden">
                <div className="absolute inset-0 z-0 overflow-hidden">
                    <img
                        src={cemeteryMemorialBgImg}
                        alt="Himlayan Memorial Park Cemetery Background"
                        className="w-full h-full object-cover filter blur-md scale-105 opacity-45"
                    />
                    <div className="absolute inset-0 bg-gradient-to-b from-blue-950/80 via-blue-900/65 to-blue-950/85" />
                </div>

                <div className="relative z-10 max-w-4xl mx-auto px-4">
                    <span className="bg-blue-800 text-blue-100 rounded-full px-4 py-1.5 text-xs font-bold border border-blue-700 uppercase tracking-widest mb-4 inline-block">
                        Why Himlayan
                    </span>
                    <BlurText
                        text="Built to Serve Families & Community"
                        className="text-3xl sm:text-6xl font-heading italic font-bold text-white mb-6"
                    />
                    <p className="text-blue-100 text-sm sm:text-base max-w-2xl mx-auto mb-10 font-normal">
                        One record per lot and per contract, so the availability you read on the map
                        is the availability the office holds.
                    </p>

                    <div className="flex flex-wrap justify-center gap-4">
                        {mapEnabled && (
                            <button
                                onClick={handleNavigateToMap}
                                className="bg-white text-blue-950 hover:bg-slate-100 rounded-full px-8 py-4 font-bold shadow-lg transition-transform hover:scale-105 cursor-pointer"
                            >
                                Browse the Memorial Map
                            </button>
                        )}
                        {inquirerFormEnabled && (
                            <button
                                onClick={() => router.visit('/inquirer-form')}
                                className="bg-blue-800 hover:bg-blue-700 text-white rounded-full px-8 py-4 font-bold border border-blue-600 transition-all cursor-pointer"
                            >
                                Start an Inquirer Form
                            </button>
                        )}
                        {inquiryEnabled && (
                            <button
                                onClick={() => router.visit('/inquiry')}
                                className="bg-white/10 hover:bg-white/20 text-white rounded-full px-8 py-4 font-bold border border-blue-400/60 backdrop-blur-md transition-all cursor-pointer"
                            >
                                Submit an Inquiry
                            </button>
                        )}
                    </div>
                </div>
            </section>

            {/* SECTION 6: NEXT STEPS */}
            {(inquirerFormEnabled || inquiryEnabled) && (
            <section className="py-20 bg-white border-t border-slate-200">
                <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="bg-slate-900 rounded-3xl p-8 sm:p-12 relative overflow-hidden shadow-2xl">
                        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 bg-blue-600/20 rounded-full blur-3xl pointer-events-none" />
                        <div className="absolute bottom-0 left-0 -ml-16 -mb-16 w-48 h-48 bg-blue-800/30 rounded-full blur-2xl pointer-events-none" />

                        <div className="relative z-10 text-center">
                            <h2 className="text-2xl sm:text-4xl font-heading italic font-bold text-white mb-4">
                                Ready to Take the Next Step?
                            </h2>
                            <p className="text-blue-100/80 text-sm sm:text-base max-w-2xl mx-auto mb-8 font-normal">
                                Start with the Inquirer Form for a burial request — it computes the
                                current ordinance fee and assigns you a reference ID. Use the inquiry
                                form if you only want to ask about a specific lot.
                            </p>

                            <div className="flex flex-col sm:flex-row gap-3 max-w-lg mx-auto">
                                {inquirerFormEnabled && (
                                    <button
                                        type="button"
                                        onClick={() => router.visit('/inquirer-form')}
                                        className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold px-6 py-3 sm:py-4 rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
                                    >
                                        <span>Start an Inquirer Form</span>
                                        <Send className="w-4 h-4" />
                                    </button>
                                )}
                                {inquiryEnabled && (
                                    <button
                                        type="button"
                                        onClick={() => router.visit('/inquiry')}
                                        className={`px-6 py-3 sm:py-4 rounded-xl font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                                            inquirerFormEnabled
                                                ? 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
                                                : 'bg-blue-600 hover:bg-blue-500 text-white flex-1'
                                        }`}
                                    >
                                        <span>Ask an Inquiry</span>
                                        <Send className="w-4 h-4" />
                                    </button>
                                )}
                            </div>
                            <p className="text-slate-400 text-[10px] mt-4">
                                Both forms go straight to the RCC Memorial Clerks. No account needed.
                            </p>
                        </div>
                    </div>
                </div>
            </section>
            )}

            {/* DETAILED BLACK FOOTER */}
            {/* DETAILED BLACK FOOTER */}
            <footer className="bg-slate-950 text-slate-300 py-16 sm:py-20 border-t border-slate-900 font-body relative overflow-hidden">
                <div className="absolute inset-0 pointer-events-none">
                    <div className="absolute top-0 right-1/4 w-96 h-96 bg-blue-900/10 rounded-full blur-3xl"></div>
                    <div className="absolute bottom-0 left-1/4 w-64 h-64 bg-blue-800/10 rounded-full blur-3xl"></div>
                </div>
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-12 lg:gap-8 mb-16">
                        {/* Brand Column */}
                        <div className="space-y-6">
                            <div className="flex items-center gap-3 text-white">
                                <div className="w-10 h-10 rounded-xl bg-blue-500/20 flex items-center justify-center border border-blue-500/30">
                                    <Trees className="w-6 h-6 text-blue-400" />
                                </div>
                                <span className="font-heading italic font-bold text-xl tracking-wide">
                                    Himlayan
                                </span>
                            </div>
                            <p className="text-sm text-slate-400 leading-relaxed max-w-xs">
                                The public memorial map and cemetery records system for Himlayan
                                Memorial Park — lot availability, deceased records, and burial
                                requests, all read from the same live records the office uses.
                            </p>
                        </div>

                        {/* Quick Links */}
                        <div>
                            <h3 className="text-white font-heading font-bold mb-6 tracking-wide uppercase text-sm">
                                Quick Links
                            </h3>
                            <ul className="space-y-4">
                                <li>
                                    <a
                                        href="/"
                                        className="text-sm text-slate-400 hover:text-blue-400 transition-colors"
                                    >
                                        Home
                                    </a>
                                </li>
                                {mapEnabled && (
                                    <li>
                                        <a
                                            href="/map"
                                            className="text-sm text-slate-400 hover:text-blue-400 transition-colors"
                                        >
                                            Interactive Map
                                        </a>
                                    </li>
                                )}
                                {inquirerFormEnabled && (
                                    <li>
                                        <a
                                            href="/inquirer-form"
                                            className="text-sm text-slate-400 hover:text-blue-400 transition-colors"
                                        >
                                            Inquirer Form
                                        </a>
                                    </li>
                                )}
                                {inquiryEnabled && (
                                    <li>
                                        <a
                                            href="/inquiry"
                                            className="text-sm text-slate-400 hover:text-blue-400 transition-colors"
                                        >
                                            Inquiry Form
                                        </a>
                                    </li>
                                )}
                                <li>
                                    <a
                                        href="/login"
                                        className="text-sm text-slate-400 hover:text-blue-400 transition-colors"
                                    >
                                        Staff Login
                                    </a>
                                </li>
                            </ul>
                        </div>

                        {/* Cemeteries — straight from the published map records */}
                        <div>
                            <h3 className="text-white font-heading font-bold mb-6 tracking-wide uppercase text-sm">
                                Published Cemeteries
                            </h3>
                            {cemeteries.length > 0 ? (
                                <ul className="space-y-4">
                                    {cemeteries.map((cemetery) => (
                                        <li
                                            key={cemetery.id}
                                            className="flex items-start gap-3 text-sm text-slate-400"
                                        >
                                            <MapPin className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
                                            <span>
                                                <span className="block font-semibold text-slate-300">
                                                    {cemetery.name}
                                                </span>
                                                {cemetery.location && (
                                                    <span className="block text-xs text-slate-500">
                                                        {cemetery.location}
                                                    </span>
                                                )}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="text-sm text-slate-500">
                                    No cemeteries are published on the map yet.
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="pt-8 border-t border-slate-900 flex flex-col md:flex-row items-center justify-between gap-4">
                        <p className="text-xs text-slate-500">
                            © 2026 Himlayan Cemetery Management System. All Rights Reserved.
                        </p>
                        <p className="text-xs text-slate-500">
                            Lot availability, pricing and cemetery records are read live from the
                            system.
                        </p>
                    </div>
                </div>
            </footer>

            {/* LIGHTBOX MODAL PREVIEW */}
            <AnimatePresence>
                {selectedGalleryItem && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/80 backdrop-blur-md">
                        <motion.div
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.95 }}
                            className="bg-slate-900 border border-slate-700 rounded-3xl max-w-3xl w-full overflow-hidden shadow-2xl relative text-white"
                        >
                            <button
                                onClick={() => setSelectedGalleryItem(null)}
                                className="absolute top-4 right-4 z-30 w-10 h-10 rounded-full bg-slate-950/80 hover:bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer border border-slate-700"
                            >
                                <X className="w-5 h-5" />
                            </button>

                            <div className="relative aspect-[16/9] w-full bg-slate-950">
                                <img
                                    src={selectedGalleryItem.image}
                                    alt={selectedGalleryItem.title}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                />
                                <div className="absolute top-4 left-4 flex items-center gap-2">
                                    <span className="bg-blue-700 text-white text-xs font-bold px-3 py-1 rounded-full shadow-md">
                                        {selectedGalleryItem.badge}
                                    </span>
                                    <span className="bg-slate-900/90 text-blue-300 text-xs font-bold px-3 py-1 rounded-full border border-blue-500/40">
                                        {selectedGalleryItem.category}
                                    </span>
                                </div>
                            </div>

                            <div className="p-6 sm:p-8 space-y-4 bg-slate-900">
                                <div>
                                    <h3 className="text-2xl font-heading italic font-bold text-white mb-1">
                                        {selectedGalleryItem.title}
                                    </h3>
                                    <p className="text-xs font-semibold text-blue-400 uppercase tracking-wider">
                                        {selectedGalleryItem.specs}
                                    </p>
                                </div>

                                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                                    {selectedGalleryItem.description}
                                </p>

                                <div className="pt-4 border-t border-slate-800 flex flex-wrap items-center justify-end gap-3">
                                    <button
                                        onClick={() => {
                                            setSelectedGalleryItem(null);
                                            router.visit('/map');
                                        }}
                                        className="bg-blue-600 hover:bg-blue-500 text-white font-bold px-6 py-3 rounded-xl text-xs flex items-center gap-2 shadow-lg transition-all cursor-pointer"
                                    >
                                        <MapPin className="w-4 h-4 text-blue-300" />
                                        <span>View these lots on the Map</span>
                                    </button>
                                </div>
                            </div>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>
        </div>
    );
};

export default LandingPage;
