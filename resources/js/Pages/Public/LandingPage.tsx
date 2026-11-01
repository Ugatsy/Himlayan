import React, { useEffect, useState } from 'react';
import { router, usePage } from '@inertiajs/react';
import type { PageProps } from '@inertiajs/core';
import { Navbar } from '@/Components/Public/Navbar';
import { Footer } from '@/Components/Public/Footer';
import { SectionHeading } from '@/Components/Public/landing/SectionHeading';

import { Hero } from '@/Components/Public/landing/Hero';
import { Stats } from '@/Components/Public/landing/Stats';
import { Features } from '@/Components/Public/landing/Features';
import { HowItWorks } from '@/Components/Public/landing/HowItWorks';
import { Directory, type DirectoryCemetery } from '@/Components/Public/landing/Directory';
import { Faq } from '@/Components/Public/landing/Faq';
import { NextSteps } from '@/Components/Public/landing/NextSteps';
import type { LovedOneSuggestion } from '@/Components/Public/landing/HeroSearch';

/**
 * The public landing page.
 *
 * This component owns only the live data and the search state; every section
 * itself lives under `Components/Public/landing/` so the copy can be edited
 * without touching the data plumbing.
 *
 * Nothing here is a hard-coded figure. The search counter, the website page views, the available-lot
 * count, the cemetery list and the name suggestions are all read from the same
 * endpoints the rest of the app uses, and each section hides itself when its
 * feature flag is off rather than linking to a page that would 404.
 *
 * There is deliberately no `<Head>` in this file (or in any other page). The
 * title, description, Open Graph tags and JSON-LD are rendered server-side by
 * `resources/views/partials/seo.blade.php`, because a tag injected by React
 * after hydration is invisible to every crawler and link unfurler that does not
 * run JavaScript. See App\Support\Seo\PageMeta.
 */
export const LandingPage: React.FC = () => {
    const { props } = usePage<PageProps & { devTeamAvatars: Record<string, string | null> }>();
    const features = props.features;

    const mapEnabled = features?.tools?.map?.enabled ?? true;
    const inquiryEnabled = features?.tools?.inquiry?.enabled ?? true;
    const inquirerFormEnabled = features?.tools?.inquirer_form?.enabled ?? true;

    const [searchQuery, setSearchQuery] = useState('');
    const [isSuggestionOpen, setIsSuggestionOpen] = useState(false);
    const [mapUsageCount, setMapUsageCount] = useState<number | null>(null);
    const [availablePlotsCount, setAvailablePlotsCount] = useState<number | null>(null);
    const [cemeteries, setCemeteries] = useState<DirectoryCemetery[]>([]);
    const [websiteVisitsCount, setWebsiteVisitsCount] = useState<number | null>(null);

    useEffect(() => {
        let cancelled = false;

        const fetchStats = async () => {
            try {
                const { data } = await window.axios.get('/api/stats/map-usage');
                if (cancelled || !data?.success) return;
                setMapUsageCount(typeof data.count === 'number' ? data.count : null);
                setWebsiteVisitsCount(typeof data.website_visits === 'number' ? data.website_visits : null);
                setAvailablePlotsCount(typeof data.available_plots === 'number' ? data.available_plots : null);
            } catch {
                // An unavailable count is shown as a dash, never an invented zero.
            }
        };
        void fetchStats();

        const fetchCemeteries = async () => {
            try {
                const response = await window.axios.get('/api/cemetery-map');
                if (cancelled || !response.data?.success || !Array.isArray(response.data.data)) return;
                setCemeteries(
                    response.data.data.map(
                        (item: {
                            cemetery_id?: string | number;
                            id?: string | number;
                            name: string;
                            location?: string | null;
                            image?: string | null;
                        }) => ({
                            id: String(item.cemetery_id ?? item.id),
                            name: item.name,
                            location: item.location ?? null,
                            image: item.image ?? null,
                        }),
                    ),
                );
            } catch {
                // The map tool can be disabled — the directory stays hidden
                // rather than showing invented entries.
            }
        };
        if (mapEnabled) fetchCemeteries();

        const handleUsageUpdate = (event: Event) => {
            const detail = (event as CustomEvent).detail;
            if (typeof detail === 'number' && !cancelled) setMapUsageCount(detail);
        };

        window.addEventListener('himlayan_map_usage_updated', handleUsageUpdate);
        window.addEventListener('himlayan_plots_updated', fetchStats);
        window.addEventListener('storage', fetchStats);

        return () => {
            cancelled = true;
            window.removeEventListener('himlayan_map_usage_updated', handleUsageUpdate);
            window.removeEventListener('himlayan_plots_updated', fetchStats);
            window.removeEventListener('storage', fetchStats);
        };
    }, [mapEnabled]);

    /**
     * Name suggestions for the Hero's preview box.
     *
     * Phase 10 (docs/automatic-plot-matching-implementation.md): this used
     * to scan `occupying_contracts` embedded in the `/api/plots` fetch
     * above — the same client-side approach the map page's own search used
     * to take. That fetch's response is now the public map's lightweight
     * marker projection (no contract/deceased relations at all, for any
     * guest-facing caller, this page included), so the scan would always
     * find nothing. This calls the dedicated server-side search endpoint
     * instead — the same one the map page's "Find a loved one" search now
     * uses — debounced locally since, unlike the old in-memory scan, each
     * keystroke would otherwise fire its own request. A suggestion is only
     * ever a preview here: picking one or submitting plainly both hand the
     * typed text to `/map`, which resolves the actual grave itself.
     */
    const [suggestions, setSuggestions] = useState<LovedOneSuggestion[]>([]);
    useEffect(() => {
        const query = searchQuery.trim();
        if (!query) {
            setSuggestions([]);
            return;
        }

        let cancelled = false;
        const timer = setTimeout(() => {
            window.axios
                .get('/api/plots/search-deceased', { params: { q: query } })
                .then((res) => {
                    if (cancelled) return;
                    const rows: Array<{ id: string; name: string; plot_number: string; section: string }> =
                        res.data?.data ?? [];
                    setSuggestions(
                        rows.slice(0, 8).map((row) => ({
                            id: row.id,
                            name: row.name,
                            plotNumber: row.plot_number,
                            section: row.section,
                        })),
                    );
                })
                .catch(() => {
                    if (!cancelled) setSuggestions([]);
                });
        }, 180);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [searchQuery]);

    const goToMapWithSearch = (name: string) => {
        setIsSuggestionOpen(false);
        router.visit(`/map?search=${encodeURIComponent(name)}`);
    };

    const handleSearchSubmit = (event: React.FormEvent) => {
        event.preventDefault();
        const query = searchQuery.trim();
        if (query) {
            goToMapWithSearch(query);
        } else {
            router.visit('/map');
        }
    };

    return (
        <div className="min-h-screen bg-parchment text-ink font-body selection:bg-navy selection:text-parchment-card">
            <Navbar />

            <main>
                <Hero
                    query={searchQuery}
                    onQueryChange={setSearchQuery}
                    suggestions={suggestions}
                    onSelect={goToMapWithSearch}
                    onSubmit={handleSearchSubmit}
                    isSuggestionOpen={isSuggestionOpen}
                    onSuggestionOpenChange={setIsSuggestionOpen}
                >
                    <Stats mapUsageCount={mapUsageCount} websiteVisitsCount={websiteVisitsCount} availablePlotsCount={availablePlotsCount} />
                </Hero>

                <section className="border-y border-parchment-line bg-parchment-card px-5 pt-16">
                    <SectionHeading
                        eyebrow="Our Mission"
                        title="Modernizing Memorial Services with Clarity"
                        blurb="Himlayan combines sacred tradition with modern digital mapping, contract workflows, and public transparency."
                    />
                </section>

                <Features />

                <HowItWorks />

                <Directory cemeteries={cemeteries} mapEnabled={mapEnabled} />

                <Faq />

                <NextSteps
                    mapEnabled={mapEnabled}
                    inquiryEnabled={inquiryEnabled}
                    inquirerFormEnabled={inquirerFormEnabled}
                />
            </main>

            <Footer showDevTeam devTeamAvatars={props.devTeamAvatars} />
        </div>
    );
};

export default LandingPage;
