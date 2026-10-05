import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useDragControls, useMotionValue, useReducedMotion } from 'motion/react';
import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react';
import { ChevronRight, Navigation, Play, X } from 'lucide-react';
import type { PathStep } from '@/types';
import NavigatorDetailsTab from './NavigatorDetailsTab';
import NavigatorDirectionsTab from './NavigatorDirectionsTab';
import NavigatorOfflineTab from './NavigatorOfflineTab';
import type { NavigatorLotStatus } from './NavigatorDetailsTab';
import { useIsDesktop, useHasBottomTabBar } from '@/hooks/useIsDesktop';
import {
    NAV_SHEET_PEEK_PX,
    NAV_SHEET_HALF_VH,
    NAV_SHEET_FULL_VH,
    NAV_BOTTOM_BAR_PX,
    SHEET_SNAP_DURATION_S,
    SHEET_DRAG_VELOCITY_PX_S,
} from '@/constants/geo';

/** The three resting heights of the sheet, in order. */
type Snap = 'peek' | 'half' | 'full';

const SNAP_ORDER: Snap[] = ['peek', 'half', 'full'];

/** Milliseconds a drag must travel before it is treated as a drag, not a tap. */
const DRAG_SLOP_PX = 4;

interface PathfindingNavigatorProps {
    title: string;
    subtitle: string;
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
     * Pixels of the map the sheet is covering right now, or 0 when it covers
     * nothing. The page uses this to lift the map's attribution clear of the
     * sheet and to keep a framed route out from under it.
     */
    onHeightChange: (px: number) => void;
    /** Changes whenever a different lot is selected, to reset the sheet. */
    resetKey: string | null;
}

/**
 * The pathfinding navigator, in its two forms.
 *
 * Below `lg` it is a bottom sheet with three snap points. Above `lg` it is a
 * docked side panel. These are not two components with a shared body: they are
 * two layouts with genuinely different affordances, and the breakpoint is where
 * a floating surface stops working and a docked one starts.
 *
 * The reason for a sheet rather than a panel on a phone is reachability. The one
 * action a visitor has to take is to start walking, and on a phone that control
 * has to be under the thumb. The sheet is anchored to the bottom edge for that
 * reason, and the peek point is sized to show the title, the distance and the
 * Start button together, so the useful part is visible without any interaction.
 *
 * The sheet is positioned above the public bottom tab bar rather than over it.
 * The bar is fixed and always on screen below `md`, so a sheet at `bottom-0`
 * would cover the navigation out of the site and there would be no way back
 * except the browser. Below `md` the bar's height is therefore added to the
 * sheet's own offset, and above it the sheet takes the safe area instead, which
 * is where it has to sit to clear the iOS home indicator.
 */
const PathfindingNavigator: React.FC<PathfindingNavigatorProps> = ({
    title,
    subtitle,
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

    const [snap, setSnap] = useState<Snap>('peek');
    const [selectedTab, setSelectedTab] = useState<number>(0);
    const [viewportHeight, setViewportHeight] = useState(() =>
        typeof window === 'undefined' ? 800 : window.innerHeight,
    );

    const dragControls = useDragControls();
    const dragOffset = useMotionValue(0);
    const dragStartHeightRef = useRef(0);
    const dragMovedRef = useRef(false);

    // Snap heights are derived from the live viewport rather than from CSS
    // `dvh`, because the drag maths and the map's reserved space both need a
    // pixel number they can act on, and a CSS length cannot be read back.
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

    const snapHeights = useMemo<Record<Snap, number>>(
        () => ({
            peek: NAV_SHEET_PEEK_PX,
            half: Math.round((NAV_SHEET_HALF_VH / 100) * viewportHeight),
            full: Math.round((NAV_SHEET_FULL_VH / 100) * viewportHeight),
        }),
        [viewportHeight],
    );

    const currentHeight = snapHeights[snap];
    const isPeek = snap === 'peek';

    /**
     * A new lot is a new walk. The sheet reopens at peek and the pager resets to
     * Details, because arriving mid-scroll on the Directions tab of the previous
     * grave would be disorienting and could show the wrong step.
     */
    useEffect(() => {
        setSnap('peek');
        setSelectedTab(0);
    }, [resetKey]);

    // Report the covered height. Zero on desktop, where the panel is a sibling of
    // the map rather than an overlay, and zero on unmount so the map is not left
    // reserving space for a sheet that no longer exists.
    useEffect(() => {
        if (isDesktop) {
            onHeightChange(0);
            return;
        }
        onHeightChange(currentHeight);
    }, [isDesktop, currentHeight, onHeightChange]);

    useEffect(() => {
        return () => onHeightChange(0);
    }, [onHeightChange]);

    const cycleSnap = useCallback(() => {
        setSnap((current) => {
            const i = SNAP_ORDER.indexOf(current);
            return SNAP_ORDER[Math.min(SNAP_ORDER.length - 1, i + 1)];
        });
    }, []);

    /** Start walking: reveal the pager, open the sheet enough to read it, and frame step one. */
    const handleStart = useCallback(() => {
        setSelectedTab(1);
        setSnap('half');
        onStepFocus(displaySteps[0] ?? null);
    }, [displaySteps, onStepFocus]);

    const handleDragEnd = useCallback(
        (_event: unknown, info: { offset: { y: number }; velocity: { y: number } }) => {
            const startHeight = dragStartHeightRef.current;
            const projected = startHeight - info.offset.y;
            const flickUp = info.velocity.y < -SHEET_DRAG_VELOCITY_PX_S;
            const flickDown = info.velocity.y > SHEET_DRAG_VELOCITY_PX_S;

            let next: Snap;
            if (flickUp) {
                next = SNAP_ORDER[Math.min(SNAP_ORDER.length - 1, SNAP_ORDER.indexOf(snap) + 1)];
            } else if (flickDown) {
                next = SNAP_ORDER[Math.max(0, SNAP_ORDER.indexOf(snap) - 1)];
            } else {
                // A slow drag releases on whichever snap the sheet is nearest.
                next = (Object.keys(snapHeights) as Snap[]).reduce((best, candidate) =>
                    Math.abs(snapHeights[candidate] - projected) < Math.abs(snapHeights[best] - projected)
                        ? candidate
                        : best,
                'peek');
            }

            setSnap(next);
            dragOffset.set(0);
        },
        [dragOffset, snap, snapHeights],
    );

    const handleDragStart = useCallback(() => {
        dragStartHeightRef.current = currentHeight;
        dragMovedRef.current = false;
    }, [currentHeight]);

    /** Snap heights for the small screen-only summary line. */
    const distanceSummary =
        totalDistance === null ? 'Distance not available' : `${totalDistance} m`;

    const peekRow = (
        <div className="shrink-0">
            <div className="flex items-start justify-between gap-2 px-3 pt-1 pb-2">
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                        <span className="text-[9px] font-bold uppercase tracking-widest text-blue-800 bg-blue-100/80 px-1.5 py-0.5 rounded border border-blue-300 inline-block shrink-0">
                            {status.toUpperCase()}
                        </span>
                        <h2 className="text-base font-heading italic font-bold text-slate-900 truncate">
                            {title}
                        </h2>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">{subtitle}</p>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close navigator"
                    className="p-2 -mr-1 -mt-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                    title="Close panel"
                >
                    <X className="w-4 h-4" aria-hidden="true" />
                </button>
            </div>

            <div className="px-3 pb-3 flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-600 shrink-0 hidden sm:inline">
                    {distanceSummary}
                </span>
                <button
                    type="button"
                    onClick={handleStart}
                    disabled={displaySteps.length === 0}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:hover:bg-slate-300 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer disabled:cursor-not-allowed transition-colors"
                >
                    <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    <span>Start walking</span>
                </button>
            </div>
        </div>
    );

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
                        className="min-h-[44px] px-3 text-xs font-bold cursor-pointer transition-colors focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 data-[selected]:bg-navy data-[selected]:text-gold data-[selected]:rounded-t-lg data-[hover]:bg-slate-100 data-[hover]:rounded-t-lg not-data-[selected]:text-slate-500"
                    >
                        {label}
                    </Tab>
                ))}
            </TabList>

            <TabPanels className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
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

    const snapDuration = prefersReducedMotion ? 0 : SHEET_SNAP_DURATION_S;
    const bottomOffset = hasBottomBar ? NAV_BOTTOM_BAR_PX : 0;

    return (
        <motion.section
            aria-label="Pathfinding Navigator"
            role="region"
            drag="y"
            dragListener={false}
            dragControls={dragControls}
            dragConstraints={{ top: -(snapHeights.full - NAV_SHEET_PEEK_PX), bottom: 0 }}
            dragElastic={0}
            onDragStart={handleDragStart}
            onDrag={(_e, info) => {
                if (Math.abs(info.offset.y) > DRAG_SLOP_PX) dragMovedRef.current = true;
            }}
            onDragEnd={handleDragEnd}
            style={{
                y: dragOffset,
                bottom: bottomOffset,
                paddingBottom: hasBottomBar ? undefined : 'env(safe-area-inset-bottom)',
            }}
            animate={{ height: currentHeight }}
            transition={{ duration: snapDuration, ease: [0.32, 0.72, 0, 1] }}
            className="absolute inset-x-0 z-30 rounded-t-3xl bg-slate-50 shadow-[0_-8px_24px_rgba(11,21,53,0.18)] flex flex-col overflow-hidden"
        >
            {/* Grab handle. The visual bar is small, so the touch target around
                it is 44px tall, which is the minimum a thumb can hit reliably.
                `touch-action: none` is scoped to this element only: setting it on
                the sheet would stop the directions list from scrolling. */}
            <div className="shrink-0 pt-2 pb-1 flex justify-center">
                <button
                    type="button"
                    aria-label="Resize panel"
                    onClick={() => {
                        if (!dragMovedRef.current) cycleSnap();
                    }}
                    onPointerDown={(e) => {
                        dragMovedRef.current = false;
                        dragControls.start(e);
                    }}
                    className="w-10 h-11 flex items-center justify-center cursor-grab active:cursor-grabbing touch-none bg-transparent border-0"
                >
                    <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
                </button>
            </div>

            {peekRow}

            {/* The tabs are unmounted at peek rather than hidden with a class.
                `inert` would take them out of the tab order and the a11y tree,
                but the panel is only about a hundred pixels tall at peek, so a
                scroller there is worse than nothing: it would swallow taps meant
                for the map. */}
            {!isPeek && tabs}
        </motion.section>
    );
};

export default PathfindingNavigator;
export type { Snap };
export { SNAP_ORDER };