import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react';
import { ChevronDown, ChevronRight, ChevronUp, X } from 'lucide-react';
import type { PathStep } from '@/types';
import NavigatorDetailsTab from './NavigatorDetailsTab';
import NavigatorDirectionsTab from './NavigatorDirectionsTab';
import NavigatorOfflineTab from './NavigatorOfflineTab';
import type { NavigatorLotStatus } from './NavigatorDetailsTab';
import { useIsDesktop, useHasBottomTabBar } from '@/hooks/useIsDesktop';
import { bumpCounter } from '@/lib/verifyCounters';
import {
    NAV_CARD_MINIMIZED_PX,
    NAV_CARD_MAXIMIZED_VH,
    NAV_BOTTOM_BAR_PX,
    CARD_TRANSITION_DURATION_S,
} from '@/constants/geo';

interface PathfindingNavigatorProps {
    title: string;
    /** The card's minimized name line, when the searched name resolved one. */
    peekLabel?: string | null;
    /** The card's minimized lot line, shown under the name (or alone without one). */
    lotLabel: string;
    status: NavigatorLotStatus;
    totalDistance: number | null;
    /** Condensed by the page before it reaches here. */
    displaySteps: PathStep[];
    details: React.ReactNode;
    onStepFocus: (step: PathStep | null) => void;
    onDownload: () => void;
    /** Null keeps the QR from ever being requested. */
    qrSrc: string | null;
    onClose: () => void;
    /** Desktop-only collapse, which the page owns because it also owns the restore button. */
    onCollapse: () => void;
    /**
     * Pixels of the map the card is covering right now, or 0 when it covers
     * nothing. The page uses this to lift the map's attribution clear of the
     * card and to keep a framed route out from under it.
     *
     * It is called once per settled state change, because every call
     * re-renders the page, and the page's route fit listens to that number.
     */
    onHeightChange: (px: number) => void;
    /** Changes whenever a different lot is selected, to reset the card. */
    resetKey: string | null;
}

/**
 * The pathfinding navigator, in its two forms.
 *
 * Below `lg` it is a minimizable card anchored to the bottom edge. Above `lg`
 * it is a docked side panel. These are not two components with a shared body:
 * they are two layouts with genuinely different affordances, and the
 * breakpoint is where a floating surface stops working and a docked one
 * starts.
 *
 * The reason for a bottom card rather than a panel on a phone is reachability.
 * The one thing a visitor has to find is the lot they searched for, and on a
 * phone that has to be under the thumb. Minimized, the card shows only the
 * name and where it is — a chevron is the only other control. Maximized, it
 * reveals everything else: who else is in that lot, the lot's own details,
 * and the Directions/Offline tabs.
 *
 * The card is positioned above the public bottom tab bar rather than over it.
 * The bar is fixed and always on screen below `md`, so a card at `bottom-0`
 * would cover the navigation out of the site and there would be no way back
 * except the browser. Below `md` the bar's height is therefore added to the
 * card's own offset, and above it the card takes the safe area instead, which
 * is where it has to sit to clear the iOS home indicator.
 *
 * Minimize/maximize is tap-only — there is no drag. A draggable sheet needs
 * its own pointer-capture and velocity math to feel right, and on real mobile
 * hardware it kept catching scroll/tap gestures meant for the map or the tab
 * content underneath it, which read as janky rather than smooth. The chevron
 * is unambiguous and cheap, and animating a plain CSS `height` between two
 * known states is all a tap needs — there is no mid-drag frame to keep smooth.
 */
const PathfindingNavigator: React.FC<PathfindingNavigatorProps> = ({
    title,
    peekLabel = null,
    lotLabel,
    status,
    totalDistance,
    displaySteps,
    details,
    onStepFocus,
    onDownload,
    qrSrc,
    onClose,
    onCollapse,
    onHeightChange,
    resetKey,
}) => {
    const isDesktop = useIsDesktop();
    const hasBottomBar = useHasBottomTabBar();
    const prefersReducedMotion = useReducedMotion();

    const [isMaximized, setIsMaximized] = useState(false);
    const [selectedTab, setSelectedTab] = useState<number>(0);
    const [viewportHeight, setViewportHeight] = useState(() =>
        typeof window === 'undefined' ? 800 : window.innerHeight,
    );

    // One increment per render. The verification scripts read this to confirm
    // toggling the card does not cause runaway re-renders.
    bumpCounter('navigatorRender');

    const panelRef = useRef<HTMLElement | null>(null);
    const scrollerRef = useRef<HTMLDivElement | null>(null);

    // Settle reporting.
    const settleCleanupRef = useRef<(() => void) | null>(null);
    const settleTokenRef = useRef(0);
    const lastReportedRef = useRef<number | null>(null);
    const firstReportRef = useRef(true);

    const onHeightChangeRef = useRef(onHeightChange);
    onHeightChangeRef.current = onHeightChange;

    // The maximized height is a share of the live viewport rather than CSS
    // `dvh`, because the map's reserved space needs a pixel number it can act
    // on, and a CSS length cannot be read back.
    useEffect(() => {
        const read = () => setViewportHeight(window.innerHeight);
        read();
        window.addEventListener('resize', read);
        window.addEventListener('orientationchange', read);
        return () => {
            window.removeEventListener('resize', read);
            window.removeEventListener('orientationchange', read);
        };
    }, []);

    const maximizedPx = Math.round((NAV_CARD_MAXIMIZED_VH / 100) * viewportHeight);
    const minimizedPx = NAV_CARD_MINIMIZED_PX;
    const currentPx = isMaximized ? maximizedPx : minimizedPx;

    /**
     * Tell the page how much map the card covers.
     *
     * Deduplicated, because the page turns this number into React state and the
     * route fit watches that state: reporting the same height twice would move
     * the map for no reason.
     */
    const reportNow = (px: number): void => {
        if (lastReportedRef.current === px) return;
        lastReportedRef.current = px;
        bumpCounter('sheetHeightReport');
        onHeightChangeRef.current(px);
    };

    const cancelSettleReport = (): void => {
        settleTokenRef.current += 1;
        if (settleCleanupRef.current) {
            settleCleanupRef.current();
            settleCleanupRef.current = null;
        }
    };

    /**
     * Report the height once the card has actually come to rest.
     *
     * `transitionend` is the honest signal; the timeout is the fallback for the
     * cases where no transition runs at all — reduced motion, or a report
     * armed before the element exists. Whichever fires first wins and the
     * other is discarded.
     */
    const armSettleReport = (delayMs: number): void => {
        cancelSettleReport();
        const panel = panelRef.current;
        const token = settleTokenRef.current;
        let finished = false;

        const finish = (): void => {
            cleanup();
            if (finished || token !== settleTokenRef.current) return;
            finished = true;
            reportNow(currentPx);
        };

        const onTransitionEnd = (event: TransitionEvent): void => {
            if (event.target !== panel || event.propertyName !== 'height') return;
            finish();
        };

        const timer = setTimeout(finish, delayMs);
        const cleanup = (): void => {
            panel?.removeEventListener('transitionend', onTransitionEnd);
            clearTimeout(timer);
            if (settleCleanupRef.current === cleanup) settleCleanupRef.current = null;
        };

        settleCleanupRef.current = cleanup;
        panel?.addEventListener('transitionend', onTransitionEnd);
    };

    // Report the height once the card has settled on its new size. On desktop
    // the panel is a sibling of the map rather than an overlay, so it covers
    // nothing and the report is zero.
    useEffect(() => {
        if (isDesktop) {
            reportNow(0);
            return;
        }
        const isFirstReport = firstReportRef.current;
        firstReportRef.current = false;
        armSettleReport(isFirstReport || prefersReducedMotion ? 0 : CARD_TRANSITION_DURATION_S * 1000 + 100);
        // A card closed mid-settle must not report a height for a panel that
        // is no longer on screen.
        return () => cancelSettleReport();
    }, [isDesktop, isMaximized, prefersReducedMotion, maximizedPx, minimizedPx]);

    // Zero on unmount so the map is not left reserving space for a card that
    // no longer exists.
    useEffect(
        () => () => {
            reportNow(0);
        },
        [],
    );

    /**
     * A new lot is a new walk. The card reopens minimized and the pager resets
     * to Details, because arriving mid-scroll on the Directions tab of the
     * previous grave would be disorienting and could show the wrong step.
     */
    useEffect(() => {
        setIsMaximized(false);
        setSelectedTab(0);
    }, [resetKey]);

    const toggleMaximized = (): void => {
        setIsMaximized((current) => !current);
    };

    const distanceSummary = totalDistance === null ? 'Distance not available' : `${totalDistance} m`;

    const tabs = (
        <TabGroup
            selectedIndex={selectedTab}
            onChange={setSelectedTab}
            className="flex flex-col min-h-0 flex-1"
        >
            <TabList className="flex items-center gap-1 px-3 border-b border-slate-200 shrink-0">
                {['Details', 'Directions', 'Offline'].map((label) => (
                    <Tab
                        key={label}
                        className="min-h-[40px] lg:min-h-[44px] px-3 text-sm lg:text-xs font-bold cursor-pointer transition-colors focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 data-[selected]:bg-navy data-[selected]:text-gold data-[selected]:rounded-t-lg data-[hover]:bg-slate-100 data-[hover]:rounded-t-lg not-data-[selected]:text-slate-500"
                    >
                        {label}
                    </Tab>
                ))}
            </TabList>

            <TabPanels
                ref={scrollerRef}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
                <TabPanel className="p-3 focus:outline-none">{details}</TabPanel>
                <TabPanel className="p-3 focus:outline-none">
                    <NavigatorDirectionsTab
                        displaySteps={displaySteps}
                        onStepFocus={onStepFocus}
                    />
                </TabPanel>
                <TabPanel className="p-3 focus:outline-none">
                    <NavigatorOfflineTab
                        qrSrc={qrSrc}
                        onDownload={onDownload}
                        showQr={isDesktop}
                    />
                </TabPanel>
            </TabPanels>
        </TabGroup>
    );

    if (isDesktop) {
        return (
            <aside className="w-96 shrink-0 bg-white border-l border-slate-200 flex flex-col z-20 h-full animate-fadeIn">
                <div className="shrink-0 px-4 pt-4 pb-2 border-b border-slate-200">
                    <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                            <span className="text-[9px] lg:text-[10px] font-bold uppercase tracking-widest text-blue-800 bg-blue-100/80 px-2 py-0.5 rounded border border-blue-300 inline-block">
                                OFFLINE MEMORIAL PASS
                            </span>
                            <h2 className="text-base lg:text-xl font-heading italic font-bold text-slate-900 mt-1 truncate">
                                Pathfinding Navigator
                            </h2>
                            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                                {title} • {distanceSummary}
                            </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                            <button
                                type="button"
                                onClick={onCollapse}
                                className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                                title="Collapse panel"
                            >
                                <ChevronRight className="w-4 h-4 lg:w-5 lg:h-5" />
                                <span className="hidden lg:inline text-xs font-semibold">Collapse</span>
                            </button>
                            <button
                                type="button"
                                onClick={onClose}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                title="Close panel"
                            >
                                <X className="w-4 h-4 lg:w-5 lg:h-5" />
                            </button>
                        </div>
                    </div>
                </div>

                {tabs}
            </aside>
        );
    }

    const bottomOffset = hasBottomBar ? NAV_BOTTOM_BAR_PX : 0;

    return (
        <section
            ref={panelRef}
            role="region"
            aria-label="Pathfinding Navigator"
            style={{
                height: currentPx,
                bottom: bottomOffset,
                transition: prefersReducedMotion ? 'none' : `height ${CARD_TRANSITION_DURATION_S}s ease`,
                paddingBottom: hasBottomBar ? undefined : 'env(safe-area-inset-bottom, 0px)',
            }}
            className="absolute inset-x-3 z-30 pointer-events-auto rounded-3xl bg-slate-50 shadow-[0_8px_24px_rgba(11,21,53,0.25)] flex flex-col overflow-hidden"
        >
            {/* Minimized: just the searched name and where it is, plus the
                chevron that is the card's only other control. Everything
                else — other occupants of the lot, its full details,
                Directions, Offline — is one tap away behind it. */}
            <div className="shrink-0 px-3 py-2.5 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                        <span className="text-[9px] font-bold uppercase tracking-widest text-blue-800 bg-blue-100/80 px-1.5 py-0.5 rounded border border-blue-300 shrink-0">
                            {status.toUpperCase()}
                        </span>
                        <span className="text-xs font-semibold text-slate-600 shrink-0">
                            {distanceSummary}
                        </span>
                    </div>
                    {/* Name above, lot below — the lot number is always
                        shown, so it never doubles up with the name line when
                        the search did not resolve to a specific person.
                        `line-clamp-2` rather than `truncate`: a long name
                        reads as two lines instead of being cut to a
                        fragment, and a short one looks identical to a
                        single truncated line. */}
                    {peekLabel && (
                        <p className="min-w-0 text-base leading-5 font-heading italic font-bold text-slate-900 line-clamp-2 mt-1">
                            {peekLabel}
                        </p>
                    )}
                    <p
                        className={
                            peekLabel
                                ? 'text-xs text-slate-500 truncate mt-0.5'
                                : 'min-w-0 text-base leading-5 font-heading italic font-bold text-slate-900 truncate mt-1'
                        }
                    >
                        {lotLabel}
                    </p>
                </div>

                <div className="shrink-0 flex items-center gap-1">
                    <button
                        type="button"
                        aria-label={isMaximized ? 'Minimize card' : 'Maximize card'}
                        aria-expanded={isMaximized}
                        onClick={toggleMaximized}
                        className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                        title={isMaximized ? 'Minimize' : 'Maximize'}
                    >
                        {isMaximized ? (
                            <ChevronDown className="w-4 h-4" aria-hidden="true" />
                        ) : (
                            <ChevronUp className="w-4 h-4" aria-hidden="true" />
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close navigator"
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="Close"
                    >
                        <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                </div>
            </div>

            {/* Maximized: who else is in this lot, the lot's own details, and
                the Directions/Offline tabs. Unmounted rather than hidden with
                a class while minimized, so a scroller there cannot swallow a
                tap meant for the card above it. */}
            {isMaximized && tabs}
        </section>
    );
};

export default PathfindingNavigator;
