import React, { useEffect, useMemo, useState } from 'react';
import { router, usePage } from '@inertiajs/react';
import { Navbar } from '@/Components/Public/Navbar';
import { Footer } from '@/Components/Public/Footer';
import { Seo } from '@/Components/Public/Seo';
import { getMapUsageCount } from '@/utils/mapUsageTracker';

import { Hero } from '@/Components/Public/landing/Hero';
import { Stats } from '@/Components/Public/landing/Stats';
import { Features } from '@/Components/Public/landing/Features';
import { HowItWorks } from '@/Components/Public/landing/HowItWorks';
import { Directory, type DirectoryCemetery } from '@/Components/Public/landing/Directory';
import { Faq } from '@/Components/Public/landing/Faq';
import { NextSteps } from '@/Components/Public/landing/NextSteps';
import { FAQ_ENTRIES } from '@/Components/Public/landing/content';
import type { LovedOneSuggestion } from '@/Components/Public/landing/HeroSearch';
import { breadcrumbNode, faqPageNode, resolveSiteName, SITE_LGU, SITE_REGION } from '@/lib/seo';

/**
 * The public landing page.
 *
 * This component owns only the live data and the search state; every section
 * itself lives under `Components/Public/landing/` so the copy can be edited
 * without touching the data plumbing.
 *
 * Nothing here is a hard-coded figure. The map visit counter, the available-lot
 * count, the cemetery list and the name suggestions are all read from the same
 * endpoints the rest of the app uses, and each section hides itself when its
 * feature flag is off rather than linking to a page that would 404.
 */
export const LandingPage: React.FC = () => {
    const { props } = usePage();
    const features = props.features;
    const identity = props.site;

    const mapEnabled = features?.tools?.map?.enabled ?? true;
    const inquiryEnabled = features?.tools?.inquiry?.enabled ?? true;
    const inquirerFormEnabled = features?.tools?.inquirer_form?.enabled ?? true;

    const [searchQuery, setSearchQuery] = useState('');
    const [isSuggestionOpen, setIsSuggestionOpen] = useState(false);
    const [mapUsageCount, setMapUsageCount] = useState(0);
    const [availablePlotsCount, setAvailablePlotsCount] = useState(0);
    const [cemeteries, setCemeteries] = useState<DirectoryCemetery[]>([]);
    const [allPlots, setAllPlots] = useState<DeceasedBearingPlot[]>([]);

    useEffect(() => {
        let cancelled = false;

        const loadUsage = async () => {
            const count = await getMapUsageCount();
            if (!cancelled) setMapUsageCount(count);
        };
        loadUsage();

        const fetchPlots = async () => {
            try {
                const response = await window.axios.get('/api/plots', { params: { limit: 1000 } });
                if (cancelled || !response.data?.success) return;
                const plots: DeceasedBearingPlot[] = response.data.data;
                setAllPlots(plots);
                setAvailablePlotsCount(
                    plots.filter((plot) => plot.computed_status === 'available').length,
                );
            } catch {
                // The public plots endpoint is ungated, so a failure here means
                // the counter simply stays at zero rather than inventing a number.
            }
        };
        fetchPlots();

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
                        }) => ({
                            id: String(item.cemetery_id ?? item.id),
                            name: item.name,
                            location: item.location ?? null,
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
        window.addEventListener('himlayan_plots_updated', fetchPlots);
        window.addEventListener('storage', fetchPlots);

        return () => {
            cancelled = true;
            window.removeEventListener('himlayan_map_usage_updated', handleUsageUpdate);
            window.removeEventListener('himlayan_plots_updated', fetchPlots);
            window.removeEventListener('storage', fetchPlots);
        };
    }, [mapEnabled]);

    /**
     * Name suggestions come from the deceased records already attached to each
     * plot, so a suggestion always resolves to a real interred person and a real
     * lot. One entry per plot — a family lot with several contracts shows the
     * first match rather than the same grave repeated.
     */
    const suggestions = useMemo<LovedOneSuggestion[]>(() => {
        const query = searchQuery.trim().toLowerCase();
        if (!query) return [];

        const results: LovedOneSuggestion[] = [];
        const seenPlots = new Set<string>();

        allPlots.forEach((plot) => {
            if (seenPlots.has(String(plot.id))) return;
            for (const contract of plot.occupying_contracts ?? []) {
                const fullName = contract.deceased?.full_name;
                if (!fullName || !fullName.toLowerCase().includes(query)) continue;
                seenPlots.add(String(plot.id));
                results.push({
                    id: `plot-deceased-${plot.id}-${contract.id}`,
                    name: fullName,
                    plotNumber: plot.plot_number,
                    section: plot.section,
                });
                break;
            }
        });

        return results.slice(0, 8);
    }, [searchQuery, allPlots]);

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

    const siteName = resolveSiteName(identity);
    const seoDescription =
        `${siteName} is the public cemetery of ${SITE_LGU}, ${SITE_REGION}. ` +
        'Check memorial lot availability on the interactive map, find an interred loved one and ' +
        'get walking directions to their grave, and submit a burial request to the RCC Memorial ' +
        'Clerks.';

    return (
        <div className="min-h-screen bg-parchment text-ink font-body selection:bg-navy selection:text-parchment-card">
            <Seo
                // "Cemetery in Solano, Nueva Vizcaya" is the query this page
                // should answer; the suffix carries the brand and keeps the
                // rendered title inside Google's ~60-character truncation.
                title="Cemetery in Solano, Nueva Vizcaya"
                description={seoDescription}
                path="/"
                identity={identity}
                jsonLd={[
                    // Built from the same FAQ_ENTRIES the accordion below renders —
                    // a second hand-written copy here would drift and Google's
                    // structured-data policy requires the Q&A to be visible.
                    faqPageNode(FAQ_ENTRIES),
                    breadcrumbNode([{ name: siteName, path: '/' }]),
                ]}
            />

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
                />

                <Stats mapUsageCount={mapUsageCount} availablePlotsCount={availablePlotsCount} />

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

            <Footer />
        </div>
    );
};

/** The slice of the `/api/plots` payload the name search needs. */
interface DeceasedBearingPlot {
    id: string | number;
    plot_number: string;
    section: string;
    computed_status: string;
    occupying_contracts?: Array<{
        id: string | number;
        deceased?: { full_name?: string } | null;
    }>;
}

export default LandingPage;