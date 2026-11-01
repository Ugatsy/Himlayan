import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react';
import { ChevronRight, Play, X } from 'lucide-react';
import type { PathStep } from '@/types';
import NavigatorDetailsTab from './NavigatorDetailsTab';
import NavigatorDirectionsTab from './NavigatorDirectionsTab';
import NavigatorOfflineTab from './NavigatorOfflineTab';
import type { NavigatorLotStatus } from './NavigatorDetailsTab';
import { useIsDesktop, useHasBottomTabBar } from '@/hooks/useIsDesktop';
import { bumpCounter } from '@/lib/verifyCounters';
import {
    NAV_SHEET_PEEK_PX,
    NAV_SHEET_HALF_VH,
    NAV_SHEET_FULL_VH,
    NAV_BOTTOM_BAR_PX,
    SHEET_SNAP_DURATION_S,
    SHEET_DRAG_VELOCITY_PX_S,
} from '@/constants/geo';

/** The three resting positions of the sheet, in order. */
type Snap = 'peek' | 'half' | 'full';

const SNAP_ORDER: Snap[] = ['peek', 'half', 'full'];

/** Pixels a press may travel before it is a drag rather than a tap. */
const DRAG_SLOP_PX = 4;

/**
 * How far past a snap point a drag may push before it is damped.
 *
 * Dragging past the ends has to feel like resistance rather than either a hard
 * wall or free movement, so the overshoot is scaled to a third of itself.
 */
const RESISTANCE = 0.35;

/** Milliseconds of pointer history kept for the release velocity. */
const VELOCITY_WINDOW_MS = 100;

/** A tap on the header must not also fire the click a finished drag leaves behind. */
const DRAG_CLICK_GUARD_MS = 400;

/** A press that never became a drag, recorded on pointerdown. */
interface PendingGesture {
    pointerId: number;
    startY: number;
    /** 'surface' = the handle or header; 'body' = the tab content. */
    kind: 'surface' | 'body';
    /** Scroll position of the content at press time, for the body-drag rule. */
    scrollerTop: number;
}

interface PathfindingNavigatorProps {
    title: string;
    subtitle: string;
    /** One line for the sheet's peek state: name + lot, when the page has one. */
    peekLabel?: string | null;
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
     *
     * It is called exactly once per settled snap point — never during a drag —
     * because every call re-renders the page, and the page's route fit listens
     * to that number.
     */
    onHeightChange: (px: number) => void;
    /** Changes whenever a different lot is selected, to reset the sheet. */
    resetKey: string | null;
}

/** Live translateY of the panel, read from the computed style. */
const readTranslateY = (element: HTMLElement): number => {
    const { transform } = window.getComputedStyle(element);
    if (!transform || transform === 'none') return 0;
    const match = /matrix(3d)?\(([^)]+)\)/.exec(transform);
    if (!match) return 0;
    const parts = match[2].split(',').map((part) => Number.parseFloat(part.trim()));
    const y = match[1] ? parts[13] : parts[5];
    return Number.isFinite(y) ? y : 0;
};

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
 * reason, and the peek point is sized to show the lot, its distance and the grab
 * handle together, so the useful part is visible without any interaction.
 *
 * The sheet is positioned above the public bottom tab bar rather than over it.
 * The bar is fixed and always on screen below `md`, so a sheet at `bottom-0`
 * would cover the navigation out of the site and there would be no way back
 * except the browser. Below `md` the bar's height is therefore added to the
 * sheet's own offset, and above it the sheet takes the safe area instead, which
 * is where it has to sit to clear the iOS home indicator.
 *
 * The panel itself is always exactly `80dvh` tall and anchored at its bottom
 * edge; the snap points move it with `transform: translateY()` alone. Animating
 * height instead meant a layout reflow on every frame of the drag, and it made
 * the reported height a moving target that the page's route fit kept chasing.
 */
const PathfindingNavigator: React.FC<PathfindingNavigatorProps> = ({
    title,
    subtitle,
    peekLabel = null,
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

    // One increment per render. The verification scripts read this to prove a
    // drag does not re-render anything: it must not move between pointerdown
    // and the settle that follows the release.
    bumpCounter('navigatorRender');

    const panelRef = useRef<HTMLElement | null>(null);
    const scrollerRef = useRef<HTMLDivElement | null>(null);

    // Gesture bookkeeping. All of it is refs on purpose: nothing here is
    // rendered, so a drag writes straight to the DOM and React stays out of it.
    const pendingRef = useRef<PendingGesture | null>(null);
    const draggingRef = useRef(false);
    const activePointerRef = useRef<number | null>(null);
    const dragStartYRef = useRef(0);
    const dragStartTranslateRef = useRef(0);
    const samplesRef = useRef<Array<{ t: number; y: number }>>([]);
    const lastDragEndRef = useRef(Number.NEGATIVE_INFINITY);

    // Settle reporting.
    const settleCleanupRef = useRef<(() => void) | null>(null);
    const settleTokenRef = useRef(0);
    const lastReportedRef = useRef<number | null>(null);
    const firstReportRef = useRef(true);
    const initializedPanelRef = useRef<HTMLElement | null>(null);

    // Mirrors of the render's values, so timers and pointer handlers started in
    // one commit still read the geometry and the snap of the commit that
    // started them rather than a stale closure.
    const snapRef = useRef<Snap>(snap);
    snapRef.current = snap;
    const geometryRef = useRef({ full: 0, half: 0, peek: NAV_SHEET_PEEK_PX });

    const onHeightChangeRef = useRef(onHeightChange);
    onHeightChangeRef.current = onHeightChange;

    // Snap geometry is derived from the live viewport rather than from CSS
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

    const fullPx = Math.round((NAV_SHEET_FULL_VH / 100) * viewportHeight);
    const halfPx = Math.round((NAV_SHEET_HALF_VH / 100) * viewportHeight);
    const peekPx = NAV_SHEET_PEEK_PX;
    geometryRef.current = { full: fullPx, half: halfPx, peek: peekPx };

    const isPeek = snap === 'peek';

    /** How much of the panel a snap point leaves on screen. */
    const visibleFor = (target: Snap): number => {
        const { full, half, peek } = geometryRef.current;
        return target === 'full' ? full : target === 'half' ? half : peek;
    };

    /** How far down a snap point pushes the panel. */
    const translateFor = (target: Snap): number => {
        const { full } = geometryRef.current;
        return full - visibleFor(target);
    };

    /**
     * Tell the page how much map the sheet covers.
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
     * Report the height once the sheet has actually come to rest.
     *
     * `transitionend` is the honest signal; the timeout is the fallback for the
     * cases where no transition runs at all — reduced motion, a release that
     * lands back on the snap it started from, or a report armed before the
     * element exists. Whichever fires first wins and the other is discarded.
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
            reportNow(visibleFor(snapRef.current));
        };

        const onTransitionEnd = (event: TransitionEvent): void => {
            if (event.target !== panel || event.propertyName !== 'transform') return;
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

    /** Move the panel. The only animation on the sheet is this transform. */
    const applyTransform = (translate: number, animate: boolean): void => {
        const panel = panelRef.current;
        if (!panel) return;
        panel.style.transition =
            animate && !prefersReducedMotion
                ? `transform ${SHEET_SNAP_DURATION_S}s cubic-bezier(0.32, 0.72, 0, 1)`
                : 'none';
        panel.style.transform = `translateY(${translate}px)`;
    };

    // Position the panel for the current snap. Runs before paint, so the very
    // first frame is already at its snap point and cannot flash full-height,
    // and it is the single place a non-drag snap change is applied.
    useLayoutEffect(() => {
        if (isDesktop) return;
        const panel = panelRef.current;
        if (!panel || draggingRef.current) return;

        const target = translateFor(snap);
        if (initializedPanelRef.current !== panel) {
            panel.style.transition = 'none';
            panel.style.transform = `translateY(${target}px)`;
            initializedPanelRef.current = panel;
            return;
        }
        applyTransform(target, true);
    }, [isDesktop, snap, fullPx, halfPx, peekPx, prefersReducedMotion]);

    // Report the height once the snap has settled. On desktop the panel is a
    // sibling of the map rather than an overlay, so it covers nothing and the
    // report is zero.
    useEffect(() => {
        if (isDesktop) {
            reportNow(0);
            return;
        }
        const isFirstReport = firstReportRef.current;
        firstReportRef.current = false;
        armSettleReport(isFirstReport || prefersReducedMotion ? 0 : SHEET_SNAP_DURATION_S * 1000 + 100);
        // A sheet that is closed mid-settle must not report a height for a
        // panel that is no longer on screen.
        return () => cancelSettleReport();
    }, [isDesktop, snap, prefersReducedMotion, fullPx, halfPx, peekPx]);

    // Zero on unmount so the map is not left reserving space for a sheet that
    // no longer exists.
    useEffect(
        () => () => {
            reportNow(0);
        },
        [],
    );

    /**
     * A new lot is a new walk. The sheet reopens at peek and the pager resets to
     * Details, because arriving mid-scroll on the Directions tab of the previous
     * grave would be disorienting and could show the wrong step.
     */
    useEffect(() => {
        setSnap('peek');
        setSelectedTab(0);
    }, [resetKey]);

    /**
     * The sheet must not drag the map, scroll the page or trigger a
     * pull-to-refresh, and the tab content must still scroll normally.
     *
     * React listens for `touchmove` passively, so it cannot cancel the browser's
     * scroll; this one non-passive listener does, but only while a sheet gesture
     * is genuinely in play: content scrolled away from its top always scrolls,
     * and at the full snap an upward pull scrolls the list rather than growing a
     * sheet that is already as tall as it gets.
     */
    useEffect(() => {
        const panel = panelRef.current;
        if (!panel) return;

        const onTouchMove = (event: TouchEvent): void => {
            if (draggingRef.current) {
                event.preventDefault();
                return;
            }
            const pending = pendingRef.current;
            if (!pending || pending.kind !== 'body' || pending.scrollerTop !== 0) return;

            // Exactly the gestures the sheet is about to take: pulling down from
            // the top, or pulling up anywhere short of full. The opposite case —
            // pulling up while already full — belongs to the content beneath the
            // finger, so the browser must be left free to scroll it.
            const touch = event.touches[0];
            const pullingDown = touch ? touch.clientY - pending.startY > 0 : false;
            if (pullingDown || snapRef.current !== 'full') {
                event.preventDefault();
            }
        };

        panel.addEventListener('touchmove', onTouchMove, { passive: false });
        return () => {
            panel.removeEventListener('touchmove', onTouchMove);
        };
    }, [isDesktop]);

    const cycleSnap = (): void => {
        setSnap((current) => {
            const index = SNAP_ORDER.indexOf(current);
            return SNAP_ORDER[Math.min(SNAP_ORDER.length - 1, index + 1)];
        });
    };

    /** Start walking: reveal the pager, open the sheet enough to read it, and frame step one. */
    const handleStart = (): void => {
        setSelectedTab(1);
        setSnap('half');
        onStepFocus(displaySteps[0] ?? null);
    };

    const beginDrag = (event: React.PointerEvent<HTMLElement>, gesture: PendingGesture): void => {
        const panel = panelRef.current;
        if (!panel) return;

        // Freeze first: read the value an in-flight transition is currently at,
        // kill the transition, then write that value back so the panel does not
        // jump to its snap target under the finger.
        const frozen = readTranslateY(panel);
        panel.style.transition = 'none';
        panel.style.transform = `translateY(${frozen}px)`;
        panel.style.willChange = 'transform';
        panel.style.userSelect = 'none';

        try {
            panel.setPointerCapture(event.pointerId);
        } catch {
            // The pointer can disappear between press and first movement.
        }

        dragStartYRef.current = gesture.startY;
        dragStartTranslateRef.current = frozen;
        samplesRef.current = [{ t: performance.now(), y: event.clientY }];
        pendingRef.current = null;
        activePointerRef.current = gesture.pointerId;
        draggingRef.current = true;
        cancelSettleReport();
    };

    /** Write the drag position straight to the element. No state, no render. */
    const applyDragDelta = (clientY: number): void => {
        const panel = panelRef.current;
        if (!panel) return;

        samplesRef.current.push({ t: performance.now(), y: clientY });

        const { full, peek } = geometryRef.current;
        const limit = full - peek;
        let next = dragStartTranslateRef.current + (clientY - dragStartYRef.current);
        if (next < 0) next *= RESISTANCE;
        else if (next > limit) next = limit + (next - limit) * RESISTANCE;

        panel.style.transform = `translateY(${next}px)`;
    };

    /** Average velocity over the last fraction of a second, in px/s. */
    const currentVelocity = (): number => {
        const now = performance.now();
        const samples = samplesRef.current;
        const recent = samples.filter((sample) => now - sample.t <= VELOCITY_WINDOW_MS);
        const window_ = recent.length >= 2 ? recent : samples.slice(-2);
        if (window_.length < 2) return 0;
        const first = window_[0];
        const last = window_[window_.length - 1];
        const elapsed = last.t - first.t;
        if (elapsed <= 0) return 0;
        return ((last.y - first.y) / elapsed) * 1000;
    };

    const nearestSnap = (translate: number): Snap =>
        SNAP_ORDER.reduce((best, candidate) =>
            Math.abs(translateFor(candidate) - translate) < Math.abs(translateFor(best) - translate)
                ? candidate
                : best,
        'peek');

    /** Choose where the released sheet comes to rest, and animate it there. */
    const settleAt = (translate: number, velocity: number): void => {
        const flickUp = velocity < -SHEET_DRAG_VELOCITY_PX_S;
        const flickDown = velocity > SHEET_DRAG_VELOCITY_PX_S;

        let next: Snap;
        if (flickUp) {
            next = SNAP_ORDER[Math.min(SNAP_ORDER.length - 1, SNAP_ORDER.indexOf(snapRef.current) + 1)];
        } else if (flickDown) {
            next = SNAP_ORDER[Math.max(0, SNAP_ORDER.indexOf(snapRef.current) - 1)];
        } else {
            next = nearestSnap(translate);
        }

        // Applied here as well as by the layout effect, so a release that lands
        // on the snap it started from still returns to it even though the state
        // — and therefore the effect — does not change.
        applyTransform(translateFor(next), true);
        setSnap(next);
    };

    const handlePointerDown = (event: React.PointerEvent<HTMLElement>): void => {
        if (isDesktop || event.button !== 0) return;
        if (pendingRef.current || activePointerRef.current !== null) return;

        const target = event.target as HTMLElement | null;
        if (!target || typeof target.closest !== 'function') return;

        // Capture is deliberately deferred to the first real movement: a press
        // that stays a tap never captures, so the button under the finger still
        // receives its click.
        let kind: PendingGesture['kind'];
        if (target.closest('[data-sheet-drag="resize"]')) kind = 'surface';
        else if (target.closest('button, a')) return;
        else if (target.closest('[data-sheet-drag]')) kind = 'surface';
        else kind = 'body';

        pendingRef.current = {
            pointerId: event.pointerId,
            startY: event.clientY,
            kind,
            scrollerTop: scrollerRef.current?.scrollTop ?? 0,
        };
    };

    const handlePointerMove = (event: React.PointerEvent<HTMLElement>): void => {
        if (draggingRef.current) {
            if (event.pointerId !== activePointerRef.current) return;
            applyDragDelta(event.clientY);
            return;
        }

        const pending = pendingRef.current;
        if (!pending || event.pointerId !== pending.pointerId) return;

        const delta = event.clientY - pending.startY;
        if (Math.abs(delta) <= DRAG_SLOP_PX) return;

        if (pending.kind === 'body') {
            // The sheet takes the gesture only where the content cannot: at the
            // top of the list, pulling down (or pulling up while the sheet still
            // has room to grow). Anything else belongs to the scroll.
            if (pending.scrollerTop > 0) {
                pendingRef.current = null;
                return;
            }
            if (delta < 0 && snapRef.current === 'full') {
                pendingRef.current = null;
                return;
            }
        }

        beginDrag(event, pending);
        applyDragDelta(event.clientY);
    };

    const handlePointerEnd = (event: React.PointerEvent<HTMLElement>): void => {
        const wasPending = pendingRef.current?.pointerId === event.pointerId;
        const wasDragging = draggingRef.current && activePointerRef.current === event.pointerId;

        if (wasPending) pendingRef.current = null;
        if (!wasDragging) return;

        const panel = panelRef.current;
        const velocity = currentVelocity();
        const translate = panel ? readTranslateY(panel) : 0;

        draggingRef.current = false;
        activePointerRef.current = null;
        samplesRef.current = [];
        lastDragEndRef.current = performance.now();
        if (panel) {
            panel.style.willChange = '';
            panel.style.userSelect = '';
        }

        settleAt(translate, velocity);
    };

    /** Snap heights for the summary line. */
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
        /*
         * The wrapper exists only to clip. The panel is a full 80dvh tall and is
         * slid down to its peek point with translateY, so everything below the
         * peek line hangs off the bottom of the wrapper — which stops it from
         * covering the fixed tab bar underneath. It is pointer-transparent, so
         * the map behind it stays draggable right up to the sheet's edge.
         */
        <div
            className="absolute inset-x-0 top-0 z-30 overflow-hidden pointer-events-none"
            style={{ bottom: bottomOffset }}
        >
            <section
                ref={panelRef}
                role="region"
                aria-label="Pathfinding Navigator"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                style={{
                    height: fullPx,
                    paddingBottom: hasBottomBar ? undefined : 'env(safe-area-inset-bottom, 0px)',
                }}
                className="absolute inset-x-0 bottom-0 pointer-events-auto rounded-t-3xl bg-slate-50 shadow-[0_-8px_24px_rgba(11,21,53,0.18)] flex flex-col overflow-hidden"
            >
                {/* Header. The grab handle strip and the summary line are both
                    drag surfaces, with `touch-action: none` so the browser hands
                    the gesture to the sheet instead of trying to scroll it; every
                    button inside keeps its own click. */}
                <div className="relative shrink-0 px-3 pb-1 touch-none" data-sheet-drag="handle">
                    <button
                        type="button"
                        data-sheet-drag="resize"
                        aria-label="Resize panel"
                        onClick={() => {
                            // A finished drag can leave a click behind; a
                            // keyboard activation cannot.
                            if (performance.now() - lastDragEndRef.current < DRAG_CLICK_GUARD_MS) {
                                return;
                            }
                            cycleSnap();
                        }}
                        className="absolute inset-x-0 top-0 h-10 flex items-center justify-center rounded-t-3xl cursor-grab active:cursor-grabbing focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                        title="Resize panel"
                    >
                        <span
                            className="w-10 h-1 rounded-full bg-slate-300"
                            aria-hidden="true"
                        />
                    </button>

                    <div className="flex items-start gap-2 pt-9">
                        {!isPeek && (
                            <span className="text-[9px] font-bold uppercase tracking-widest text-blue-800 bg-blue-100/80 px-1.5 py-0.5 rounded border border-blue-300 shrink-0 mt-0.5">
                                {status.toUpperCase()}
                            </span>
                        )}
                        {/* `line-clamp-2` rather than `truncate`: a long name reads
                            as two lines instead of being cut to a fragment, and a
                            short one looks identical to a single truncated line. */}
                        <span className="min-w-0 flex-1 text-base leading-5 font-heading italic font-bold text-slate-900 line-clamp-2">
                            {peekLabel ?? title}
                        </span>
                        <div className="shrink-0 flex items-center gap-1">
                            <span className="text-xs font-semibold text-slate-600">
                                {distanceSummary}
                            </span>
                            <button
                                type="button"
                                onClick={onClose}
                                aria-label="Close navigator"
                                className="p-1.5 -mr-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                title="Close panel"
                            >
                                <X className="w-4 h-4" aria-hidden="true" />
                            </button>
                        </div>
                    </div>

                    {/* Cemetery / section / lot — shown at every snap, peek
                        included, so the compact state identifies the grave
                        without the visitor opening anything. */}
                    <p className="text-xs text-slate-500 truncate mt-0.5">{subtitle}</p>

                    {/* The compact action for the peek state. Expanded, the same
                        job belongs to the Directions tab below — a second,
                        full-width "Start walking" button above the tabs used to
                        float there on every tab (Details and Offline included),
                        repeating this exact action. */}
                    {isPeek && (
                        <button
                            type="button"
                            onClick={handleStart}
                            disabled={displaySteps.length === 0}
                            className="mt-2 w-full min-h-[36px] px-3 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:hover:bg-slate-300 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed transition-colors"
                        >
                            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                            <span>Directions</span>
                        </button>
                    )}
                </div>

                {/* The tabs are unmounted at peek rather than hidden with a class.
                    `inert` would take them out of the tab order and the a11y tree,
                    but the sheet shows one line at that snap, so a scroller there
                    is worse than nothing: it would swallow taps meant for the
                    sheet's own drag. */}
                {!isPeek && tabs}
            </section>
        </div>
    );
};

export default PathfindingNavigator;
export type { Snap };
export { SNAP_ORDER };
