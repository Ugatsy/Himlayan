import React, { useCallback, useEffect, useState, useMemo, useRef } from 'react';
import { usePage } from '@inertiajs/react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, Polygon, useMap } from 'react-leaflet';
import L from 'leaflet';
import RefImageOverlay from '@/Components/Map/ReferenceImageOverlay';
import { Navbar } from '@/Components/Public/Navbar';
import EmbedMapToolbar, { type MapBlockRow } from '@/Components/Map/EmbedMapToolbar';
import CemeteriesNavigator from '@/Components/Map/CemeteriesNavigator';
import PlotRecordsPanel from '@/Components/Map/PlotRecordsPanel';
import MapResizer from '@/Components/Map/MapResizer';
import RouteFitController from '@/Components/Map/RouteFitController';
import FocusPointController from '@/Components/Map/FocusPointController';
import MapRouteOverlay from '@/Components/Map/MapRouteOverlay';
import PathfindingNavigator from '@/Components/Map/PathfindingNavigator';
import NavigatorDetailsTab from '@/Components/Map/NavigatorDetailsTab';
import type { NavigatorLotStatus } from '@/Components/Map/NavigatorDetailsTab';
import LegendChip from '@/Components/Map/LegendChip';
import LovedOneSearch from '@/Components/Map/LovedOneSearch';
import PlotMarker from '@/Components/Map/PlotMarker';
import VisitorLocationLayer from '@/Components/Map/VisitorLocationLayer';
import LocateMeControl from '@/Components/Map/LocateMeControl';
import { useVisitorNavigation } from '@/hooks/useVisitorNavigation';
import { requestCompassPermission } from '@/lib/deviceHeading';
import { Plot, PathStep, PathNode, Burial, PlotConnection, ReferenceImage, CemeteryMap } from '@/types';
import { incrementMapUsageCount } from '@/utils/mapUsageTracker';
import { buildWalkwayRuns, type LatLng } from '@/lib/pathNetwork';
import { formatPeso } from '@/lib/money';
import { condenseSteps, describeStep } from '@/lib/directionsCopy';
import { buildOfflineMapHtml } from '@/lib/offlineMapHtml';
import { createGateIcon, GateSwatch } from '@/lib/gateIcon';
import { bumpCounter } from '@/lib/verifyCounters';
import { useIsDesktop, useHasBottomTabBar } from '@/hooks/useIsDesktop';
import {
    DEFAULT_CEMETERY_ID,
    DEFAULT_MAP_CENTER,
    FALLBACK_PLOT_LAT,
    FALLBACK_PLOT_LNG,
    DEFAULT_MAP_ZOOM,
    FOCUS_ZOOM_LEVEL,
    SEARCH_FOCUS_ZOOM_LEVEL,
    MAP_TOP_OVERLAY_PX,
    NAV_BOTTOM_BAR_PX,
    WALKWAY_COLOR,
    ROUTE_COLOR,
    MAX_ABS_LATITUDE,
    MAX_ABS_LONGITUDE,
    DEEP_LINK_CENTER_TOLERANCE_DEG,
} from '@/constants/geo';
import {
    MapPin,
    Navigation,
    Calendar,
    ChevronRight,
    ChevronLeft,
    X,
} from 'lucide-react';

/**
 * How long the "Find a loved one" box waits before running the matcher.
 *
 * Long enough that a name typed at human speed costs one scan rather than one
 * per character, short enough that the suggestion list still feels attached to
 * the input. Programmatic sets bypass it entirely — see `setSearchQueryNow`.
 */
const SEARCH_DEBOUNCE_MS = 180;

/** Stable empty route for the route fit while live navigation owns the camera. */
const NO_POSITIONS: LatLng[] = [];

// Custom Map FlyTo Controller
const MapFlyToController = ({
    center,
    zoom,
    bounds,
}: {
    center: [number, number] | null;
    zoom: number;
    bounds?: [[number, number], [number, number]] | null;
}) => {
    const map = useMap();

    // A fly is a one-shot answer to an explicit selection, and it takes 1.8s.
    // Leaflet keeps writing the center on every frame of it, so a visitor who
    // grabs the map mid-flight would watch the map snap back to where the
    // animation wanted it. Grabbing the map cancels the flight instead: the
    // selection has been answered, and after that the camera is theirs.
    useEffect(() => {
        const cancel = () => map.stop();
        map.on('dragstart', cancel);
        return () => {
            map.off('dragstart', cancel);
        };
    }, [map]);

    useEffect(() => {
        if (bounds) {
            // Tight fit: frame exactly the given extent (border / block),
            // zooming as far in as the map allows while keeping it all visible.
            map.fitBounds(bounds, { padding: [16, 16], maxZoom: 24, animate: true, duration: 1.8 });
            return;
        }
        if (center) {
            map.flyTo(center, zoom, {
                duration: 1.8,
                easeLinearity: 0.25,
            });
        }
    }, [center, zoom, bounds, map]);
    return null;
};

// The plot icon factory lives in `@/lib/plotIcon` alongside its DivIcon cache;
// markers go through `Components/Map/PlotMarker`, never through a bare
// `createPlotIcon` call in a render loop.

/**
 * Gate marker used by the public map.
 *
 * Same factory, colours and door glyph as the legend's swatch and the engineer
 * workspace's entrance node (lib/gateIcon), so the three cannot drift apart.
 * The disc stays 24px while the tap target grows to 44px — a phone-sized
 * target that still leaves the marker's own visual size alone.
 */
const gateIcon = createGateIcon({
    className: 'custom-gate-marker',
    size: 24,
    hitSize: 44,
});

const ZoomListener = ({ onZoom }: { onZoom: (zoom: number) => void }) => {
    const map = useMap();
    useEffect(() => {
        onZoom(map.getZoom());
        const onZoomEnd = () => onZoom(map.getZoom());
        map.on('zoomend', onZoomEnd);
        return () => {
            map.off('zoomend', onZoomEnd);
        };
    }, [map, onZoom]);
    return null;
};

/** A routing edge row as returned by `/api/path-connections`. */
interface PathConnectionRow {
    id: string;
    cemetery_id?: string | null;
    from_node_id: string;
    to_node_id: string;
}

/**
 * Walkway route from the nearest gate to a destination, computed by the server's
 * A* over the SAME `path_nodes` / `path_connections` rows the Engineer Workspace
 * draws and edits.
 *
 * The previous implementation ran a client-side BFS over `plot_connections`
 * only, so the "route" ignored every pathway the engineer had drawn and fell
 * back to a straight line through the cemetery. Routing now has exactly one
 * implementation and one source of truth; when the walkway network cannot reach
 * the destination we say so instead of drawing a line nobody can walk.
 */
export interface WalkwayRoute {
    steps: PathStep[];
    totalDistance: number;
    reachable: boolean;
    reason: string | null;
}

const EMPTY_ROUTE: WalkwayRoute = {
    steps: [],
    totalDistance: 0,
    reachable: false,
    reason: null,
};

/** Nearest walkway node to a point, preferring a node of `nodeType` when given. */
const nearestWalkwayNode = (
    point: [number, number],
    nodes: PathNode[],
    nodeType?: 'path' | 'entrance',
): PathNode | null => {
    let best: PathNode | null = null;
    let bestDistance = Infinity;
    nodes.forEach((node) => {
        if (nodeType && node.node_type !== nodeType) return;
        const distance = calculateHaversineDistance(point[0], point[1], node.lat, node.lng);
        if (distance < bestDistance) {
            bestDistance = distance;
            best = node;
        }
    });
    return best;
};

/**
 * Server A* from one saved walkway node to a lot. Throws on transport failure.
 * Also used by "navigate from my location", which asks from the two ends of the
 * walkway segment the visitor joins — only node ids and the lot's coordinates
 * are sent, never the visitor's position.
 */
const fetchRouteFromNode = async (
    cemeteryId: string,
    fromNodeId: string,
    destination: [number, number],
): Promise<WalkwayRoute> => {
    const res = await window.axios.get('/api/pathfinding/find-path', {
        params: {
            cemetery_id: cemeteryId,
            from: fromNodeId,
            // The lot is a plot row, not a graph vertex: the server snaps
            // this coordinate onto the nearest walkway node.
            to: `:${destination[0]},${destination[1]}`,
        },
    });

    const data = res.data?.data as
        | { path: PathStep[]; totalDistance: number; reachable: boolean; reason: string | null }
        | undefined;

    if (!data) {
        return { ...EMPTY_ROUTE, reason: 'The routing service did not respond.' };
    }

    if (!data.reachable || !Array.isArray(data.path) || data.path.length === 0) {
        return {
            ...EMPTY_ROUTE,
            reason: data.reason ?? 'No walkway route reaches this lot.',
        };
    }

    return {
        steps: data.path,
        totalDistance: data.totalDistance,
        reachable: true,
        reason: null,
    };
};

/**
 * Ask the server for a walkway route. Endpoints are given as coordinates so the
 * server snaps them onto the network itself — the visitor's lot is a plot row,
 * not a graph vertex.
 */
const fetchWalkwayRoute = async (
    cemeteryId: string,
    destination: [number, number],
    pathNodes: PathNode[],
): Promise<WalkwayRoute> => {
    if (pathNodes.length === 0) {
        return { ...EMPTY_ROUTE, reason: 'This cemetery has no pathways mapped yet.' };
    }

// Start at the cemetery's gate. `pathNodes` arrives scoped to this
        // cemetery by the server, so the gate can never come from another park.
        const gate = nearestWalkwayNode(destination, pathNodes, 'entrance');
    const start = gate ?? nearestWalkwayNode(destination, pathNodes);

    if (!start) {
        return { ...EMPTY_ROUTE, reason: 'No pathway node is available.' };
    }

    try {
        return await fetchRouteFromNode(cemeteryId, start.id, destination);
    } catch (err) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        return {
            ...EMPTY_ROUTE,
            reason: status === 404 ? 'Pathfinding is unavailable right now.' : 'Could not compute a walking route.',
        };
    }
};

// The starting landmark for a cemetery = its entrance plot, else the first path plot, else null.
const findEntrancePlot = (plots: Plot[]): Plot | null => {
    const entrance = plots.find((p) => p.lot_type === 'entrance');
    if (entrance) return entrance;
    const path = plots.find((p) => p.lot_type === 'path');
    return path || null;
};

/**
 * Decorate a server-computed walkway route with turn-by-turn copy and the short
 * final leg from the walkway onto the destination lot.
 *
 * This used to fabricate the whole route client-side from `plot_connections`
 * with a straight-line fallback; the geometry is now authoritative from the
 * server's A* over the saved pathway network.
 */
const buildCemeteryPathSteps = (
    target: Plot,
    route: WalkwayRoute,
    gateLabel: string | null,
): { steps: PathStep[]; totalDistance: number } => {
    const lat = target.lat || FALLBACK_PLOT_LAT;
    const lng = target.lng || FALLBACK_PLOT_LNG;

    if (!route.reachable || route.steps.length === 0) {
        return { steps: [], totalDistance: 0 };
    }

    // Each step keeps the server's own label in `nodeLabel` and gets a sentence
    // in `label`. Both are needed: the sentence is what a visitor reads, and the
    // untouched label is how `condenseSteps` later recognises an unnamed node
    // and merges the stretches between named ones.
    const steps: PathStep[] = route.steps.map((step, index) => ({
        ...step,
        nodeLabel: step.label ?? null,
        label: describeStep(step, index, gateLabel),
    }));

    let distance = route.totalDistance;

    // Close the last gap: the visitor steps off the walkway onto their lot.
    const last = steps[steps.length - 1];
    if (last && (last.lat !== lat || last.lng !== lng)) {
        const approach = calculateHaversineDistance(last.lat, last.lng, lat, lng);
        if (approach > 1) {
            distance += approach;
            steps.push({
                nodeId: `approach-${target.id}`,
                lat,
                lng,
                // The approach step names the lot, not a walkway node, so it is
                // its own human label rather than a copy of one.
                nodeLabel: `Walk onto Lot #${target.plot_number}`,
                label: `Walk onto Lot #${target.plot_number}`,
                distanceFromPrevious: approach,
            });
        }
    }

    return { steps, totalDistance: distance };
};

// Helper: order plots by their persisted connection chain (placement order), falling back to plot_number ordering
const orderPlotsByConnectionChain = (plots: Plot[], connections: PlotConnection[]): Plot[] => {
    const plotById = new Map(plots.map((p) => [p.id, p]));
    const connSet = new Set<string>();
    connections.forEach((c) => {
        connSet.add(`${c.from_plot_id}__${c.to_plot_id}`);
        connSet.add(`${c.to_plot_id}__${c.from_plot_id}`);
    });

    if (plots.length <= 2) return plots;

    const ordered: Plot[] = [];
    const visited = new Set<string>();
    let start = plots[0];
    ordered.push(start);
    visited.add(start.id);

    for (let guard = 0; guard < plots.length * 2 && ordered.length < plots.length; guard++) {
        const curr = ordered[ordered.length - 1];
        const next = plots.find(
            (p) => !visited.has(p.id) && connSet.has(`${curr.id}__${p.id}`),
        );
        if (next) {
            ordered.push(next);
            visited.add(next.id);
            continue;
        }
        // Dead-end: pick the next unvisited plot by sequential plot number
        const fallback = plots
            .filter((p) => !visited.has(p.id))
            .sort((a, b) => {
                const na = parseInt(a.plot_number.split('-')[1] || '0', 10);
                const nb = parseInt(b.plot_number.split('-')[1] || '0', 10);
                return na - nb;
            })[0];
        if (fallback) {
            ordered.push(fallback);
            visited.add(fallback.id);
        } else {
            break;
        }
    }

    // Append any remaining (should not happen)
    plots.forEach((p) => {
        if (!visited.has(p.id)) ordered.push(p);
    });

    return ordered;
};

const calculateHaversineDistance = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const R = 6371000; // Earth radius in meters
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((lat1 * Math.PI) / 180) *
            Math.cos((lat2 * Math.PI) / 180) *
            Math.sin(dLon / 2) *
            Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c);
};

const formatDate = (dateStr: string | null | undefined): string | null => {
    if (!dateStr) return null;
    try {
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return null;
        return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
        return null;
    }
};

type MapBounds = [[number, number], [number, number]];

/**
 * Legend entries for the compact horizontal strip, declared once so the swatches
 * stay in sync with the plot icon set in createPlotIcon(). Entries whose layer is
 * switched off — or that are staff-only — are filtered out here rather than with
 * inline conditionals in the JSX.
 */
const legendItems = ({ showAvailable, showOccupied, isEmbedded, hasBlocks }: {
    showAvailable: boolean;
    showOccupied: boolean;
    isEmbedded: boolean;
    hasBlocks: boolean;
}): { label: string; swatch: React.ReactNode }[] =>
    [
        {
            label: 'Available',
            show: true,
            swatch: (
                <span className={`w-2.5 h-2.5 rounded-[2px] shrink-0 ${showAvailable ? 'bg-[#00c853]' : 'bg-[#94a3b8]'}`} />
            ),
        },
        {
            label: 'Occupied',
            show: showOccupied,
            swatch: <span className="w-2.5 h-2.5 rounded-[2px] bg-[#ff1744] shrink-0" />,
        },
        {
            label: 'Apartment',
            show: true,
            swatch: (
                <span className="w-3 h-3 border border-slate-700 rounded-[2px] bg-white flex items-center justify-center text-[8px] font-bold text-slate-700 shrink-0">
                    2
                </span>
            ),
        },
        {
            label: 'Ground',
            show: true,
            swatch: (
                <span className="w-3 h-3 border border-slate-700 rounded-[2px] bg-white flex items-center justify-center shrink-0">
                    <span className="w-1.5 h-1.5 border border-slate-700 rotate-45" />
                </span>
            ),
        },
        {
            label: 'Gate',
            show: true,
            // Same source as the marker the map draws (lib/gateIcon), so the
            // legend cannot describe a gate the public map is not showing.
            swatch: <GateSwatch />,
        },
        {
            // Reads the same constant the walkway polyline does, so the legend
            // cannot describe a colour the map is not drawing.
            label: 'Path',
            show: true,
            swatch: (
                <span
                    className="w-2.5 h-2.5 rounded-full border-2 shrink-0"
                    style={{ backgroundColor: WALKWAY_COLOR, borderColor: WALKWAY_COLOR }}
                />
            ),
        },
        {
            // The route is the same network recoloured, so the legend names both
            // states rather than implying the blue line is a different feature.
            label: 'Route',
            show: true,
            swatch: (
                <span
                    className="w-2.5 h-2.5 rounded-full border-2 shrink-0"
                    style={{ backgroundColor: ROUTE_COLOR, borderColor: ROUTE_COLOR }}
                />
            ),
        },
        {
            label: 'Border',
            show: true,
            swatch: <span className="w-2.5 h-2.5 rounded-full border-2 border-blue-700 bg-blue-500 shrink-0" />,
        },
        {
            label: 'Block',
            show: isEmbedded && hasBlocks,
            swatch: <span className="w-3 h-2.5 border border-dashed border-amber-500 bg-amber-200/40 rounded-[2px] shrink-0" />,
        },
    ].filter((item) => item.show);

/** GeoJSON Polygon ring from a cemetery map record ([lng, lat] → [lat, lng]) or null. */
const extractCemeteryRing = (cem: CemeteryMap): Array<[number, number]> | null => {
    interface GeoFeature {
        geometry?: { type?: string; coordinates?: unknown };
    }
    const data = cem.boundary_data as { features?: GeoFeature[] } | null | undefined;
    const features = data?.features;
    if (!Array.isArray(features)) return null;
    const feature = features.find((f) => f?.geometry?.type === 'Polygon');
    const coords = feature?.geometry?.coordinates;
    if (!Array.isArray(coords) || !Array.isArray(coords[0])) return null;
    const ring = coords[0] as Array<[number, number]>;
    if (ring.length < 3) return null;
    return ring.map(([lng, lat]) => [lat, lng]);
};

const boundsFromPoints = (pts: Array<[number, number]>): MapBounds => {
    const lats = pts.map((p) => p[0]);
    const lngs = pts.map((p) => p[1]);
    return [
        [Math.min(...lats), Math.min(...lngs)],
        [Math.max(...lats), Math.max(...lngs)],
    ];
};

/**
 * Bounds framing a cemetery's border: border-node plots first,
 * then the saved GeoJSON boundary polygon, else null.
 */
const computeCemeteryBounds = (
    key: string,
    plotList: Plot[],
    cemList: CemeteryMap[],
): MapBounds | null => {
    const borderPts = plotList
        .filter(
            (p) =>
                p.lot_type === 'border' &&
                (p.cemetery_id || DEFAULT_CEMETERY_ID) === key &&
                p.lat != null &&
                p.lng != null,
        )
        .map((p) => [p.lat as number, p.lng as number] as [number, number]);
    if (borderPts.length >= 2) return boundsFromPoints(borderPts);
    const cem = cemList.find((c) => (c.cemetery_id || c.id) === key);
    const ring = cem ? extractCemeteryRing(cem) : null;
    if (ring && ring.length >= 3) return boundsFromPoints(ring);
    return null;
};

export const MemorialMapPage: React.FC = () => {
    const { url, props } = usePage();
    const searchParams = useMemo(() => new URL(url, window.location.origin).searchParams, [url]);
    /** Staff embed (/cemetery-admin/map): no public Navbar, fill layout content area. */
    const isEmbedded = url.startsWith('/cemetery-admin');

    /**
     * Which navigator layout is in play, and whether the fixed public bottom tab
     * bar is on screen underneath it.
     *
     * Both are needed here rather than only inside the navigator, because the
     * page owns the map and the map has to reserve room for whatever the
     * navigator is covering.
     */
    const isDesktop = useIsDesktop();
    const hasBottomTabBar = useHasBottomTabBar();

    // Counted for the map verification scripts: a sheet drag must leave this
    // untouched, which is how "0 re-renders during a drag" is measured.
    bumpCounter('memorialMapRender');

    const mapVisibility = props.mapVisibility;
    const showPrices = mapVisibility?.prices?.enabled ?? true;
    const showDeceasedNames = mapVisibility?.deceased_names?.enabled ?? true;
    const showDates = mapVisibility?.dates?.enabled ?? true;
    const showAvailable = mapVisibility?.available?.enabled ?? true;
    const showOccupied = mapVisibility?.occupied?.enabled ?? true;

    const [plots, setPlots] = useState<Plot[]>([]);
    const [pathNodes, setPathNodes] = useState<PathNode[]>([]);
    const [pathConnections, setPathConnections] = useState<PathConnectionRow[]>([]);
    const [burials, setBurials] = useState<Burial[]>([]);
    const [connections, setConnections] = useState<PlotConnection[]>([]);
    const [referenceImages, setReferenceImages] = useState<ReferenceImage[]>([]);
    const [selectedPlot, setSelectedPlot] = useState<Plot | null>(null);
    /**
     * Phase 10 (docs/automatic-plot-matching-implementation.md): a guest's
     * `selectedPlot` starts life as the lightweight marker shape (no
     * `occupying_contracts`/`direct_deceased_records` at all — the guest
     * list endpoint never sends those keys, not even as empty arrays) and
     * gets enriched in place once `fetchPlotDetail` resolves. True only
     * while that enrichment fetch for the *currently selected* plot is in
     * flight.
     */
    const [isSelectedPlotDetailLoading, setIsSelectedPlotDetailLoading] = useState(false);
    /** Set when the detail fetch for the current selection fails (network error or the grave no longer exists) — shown instead of a blank/stuck sidebar. */
    const [selectedPlotDetailError, setSelectedPlotDetailError] = useState<string | null>(null);
    /** Cache of full plot detail by id — a search match and a sidebar open for the same grave must not both pay for the fetch. */
    const plotDetailCacheRef = useRef<Map<string, Plot>>(new Map());
    /** De-dupes a detail fetch already in flight for the same plot id (e.g. the dropdown resolving a cross-cemetery match while the sidebar is also enriching the same selection). */
    const plotDetailInFlightRef = useRef<Map<string, Promise<Plot | null>>>(new Map());
    /** Bumped on every selection — guards the enrichment fetch against a newer selection's response landing after this one's. */
    const selectedPlotDetailTokenRef = useRef(0);

    /**
     * Fetch one plot's full public-safe detail by id (`GET /api/plots/{id}`
     * — `presentPublicDetail()` for a guest, the untouched authenticated
     * shape for the Cemetery Admin embed), cached by id and de-duped against an
     * in-flight request for the same id. Returns `null` on any failure
     * (network error or a 404 — the grave was deleted/reassigned since
     * whatever pointed here was built), never throws, so every caller can
     * treat "no detail" as one plain case instead of a try/catch.
     */
    const fetchPlotDetail = useCallback(async (plotId: string): Promise<Plot | null> => {
        const cached = plotDetailCacheRef.current.get(plotId);
        if (cached) return cached;

        const inFlight = plotDetailInFlightRef.current.get(plotId);
        if (inFlight) return inFlight;

        const request = window.axios
            .get(`/api/plots/${plotId}`)
            .then((res) => {
                if (!res.data?.success || !res.data.data) return null;
                const detail = res.data.data as Plot;
                plotDetailCacheRef.current.set(plotId, detail);
                return detail;
            })
            .catch(() => null)
            .finally(() => {
                plotDetailInFlightRef.current.delete(plotId);
            });

        plotDetailInFlightRef.current.set(plotId, request);
        return request;
    }, []);

    // Enrich a guest's selection with full detail once it lands. Skipped
    // entirely for the Cemetery Admin embed — an authenticated list response already
    // carries occupying_contracts/direct_deceased_records on every row
    // (untouched by Phase 10), so there is nothing to fetch. The presence
    // of `occupying_contracts` (even as `[]`) is itself the "already have
    // full detail" signal — the lightweight list never sends that key at
    // all, so `undefined` unambiguously means "not fetched yet".
    useEffect(() => {
        const token = ++selectedPlotDetailTokenRef.current;
        if (isEmbedded) return;
        if (!selectedPlot) {
            setSelectedPlotDetailError(null);
            setIsSelectedPlotDetailLoading(false);
            return;
        }
        if (selectedPlot.occupying_contracts !== undefined) {
            setSelectedPlotDetailError(null);
            setIsSelectedPlotDetailLoading(false);
            return;
        }

        const plotId = selectedPlot.id;
        setSelectedPlotDetailError(null);
        setIsSelectedPlotDetailLoading(true);

        fetchPlotDetail(plotId).then((detail) => {
            if (selectedPlotDetailTokenRef.current !== token) return;
            setIsSelectedPlotDetailLoading(false);
            if (!detail) {
                setSelectedPlotDetailError(
                    'This grave record could not be loaded. It may have been removed or reassigned since you found it — please search again.',
                );
                return;
            }
            setSelectedPlot((prev) => (prev && prev.id === plotId ? { ...prev, ...detail } : prev));
        });
        return () => {
            ++selectedPlotDetailTokenRef.current;
        };
    }, [selectedPlot, isEmbedded, fetchPlotDetail]);

    const [zoomLevel, setZoomLevel] = useState(19);
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

    /**
     * Pixels of the map currently covered from below by an overlay, and the point
     * the Directions pager has asked the map to show.
     *
     * `mapBottomInsetPx` is reported by the navigator. It is written into a CSS
     * variable on the map wrapper so Leaflet's own bottom corner (the OSM
     * attribution) can be lifted clear of the sheet, and read here so the route
     * fit can reserve the same space. Two consumers, one number, so the
     * attribution and the framed route can never disagree about how much of the
     * map is hidden.
     */
    const [mapBottomInsetPx, setMapBottomInsetPx] = useState(0);
    const [focusPoint, setFocusPoint] = useState<LatLng | null>(null);

    // Map Pan / Zoom FlyTo
    const [flyToCenter, setFlyToCenter] = useState<[number, number] | null>(null);
    const [flyToZoom, setFlyToZoom] = useState<number>(19);
    const [flyToBounds, setFlyToBounds] = useState<[[number, number], [number, number]] | null>(null);

    // Search Loved One state (public map only)
    const [mapSearchQuery, setMapSearchQuery] = useState('');
    /**
     * The query the suggestion matcher is allowed to run against.
     *
     * `mapSearchQuery` has to update on every keystroke — it is the input's
     * controlled value — but the suggestion lookup now fires a server
     * request (Phase 10's `resolveDeceasedMatches()`, falling back to a full
     * client-side `findDeceasedMatches()` corpus scan only if that request
     * fails), so tying either one to the raw value would mean a request (or
     * a full scan) per character. Settling first means fast typing re-renders
     * only the field: the matcher and the marker list both read this value
     * instead.
     *
     * The debounce is cancelled by `setSearchQueryNow`, which every
     * programmatic set (submit, select, deep link, clear) uses so a search the
     * visitor actually asked for shows its results immediately rather than
     * after a timer they never asked to wait on.
     */
    const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
    const [selectedDeceasedName, setSelectedDeceasedName] = useState<string | null>(null);
    const [searchFeedback, setSearchFeedback] = useState<string | null>(null);
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    /**
     * Bumped on every dropdown-suggestion lookup (Phase 10,
     * docs/automatic-plot-matching-implementation.md: server-side search).
     * A response whose token no longer matches belongs to a keystroke the
     * visitor has since typed past — applying it would flash a stale
     * suggestion list over the current query's real results.
     */
    const searchSuggestionsTokenRef = useRef(0);

    useEffect(() => {
        if (mapSearchQuery === debouncedSearchQuery) return;
        const timer = setTimeout(() => setDebouncedSearchQuery(mapSearchQuery), SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [mapSearchQuery, debouncedSearchQuery]);

    /** Set the query and let the matcher catch up at once — no debounce wait. */
    const setSearchQueryNow = useCallback((value: string) => {
        setMapSearchQuery(value);
        setDebouncedSearchQuery(value);
    }, []);

    // Cemetery Admin embed: plot search + cemetery/block navigation state
    const [blocks, setBlocks] = useState<MapBlockRow[]>([]);
    const [cemeteries, setCemeteries] = useState<CemeteryMap[]>([]);
    const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
    const [selectedCemeteryKey, setSelectedCemeteryKey] = useState<string | null>(null);
    const [plotSearchQuery, setPlotSearchQuery] = useState('');
    /** One-shot guard: pin the embed view to the cemetery border on first load. */
    const didInitialPinRef = useRef(false);

    /**
     * The cemetery a plot belongs to — the single source of truth for "which
     * park is on screen".
     *
     * A plot carries its own `cemetery_id`, and that is the record the public
     * user actually selects (a grave found by searching a loved one's name), so
     * the plot — not a manual cemetery choice — decides the active cemetery. The
     * containing block is consulted only as a fallback for a plot that has no
     * cemetery of its own, which older imported rows can look like.
     */
    const resolveActiveCemetery = useCallback(
        (plot: Plot | null | undefined): string | null => {
            if (!plot) return null;
            if (plot.cemetery_id) return plot.cemetery_id;

            const block = plot.block_id ? blocks.find((b) => b.id === plot.block_id) : undefined;
            return block?.cemetery_id || DEFAULT_CEMETERY_ID;
        },
        [blocks],
    );

    /**
     * Select a plot and make its cemetery the active one.
     *
     * Every path that changes `selectedPlot` goes through here, which is what
     * guarantees the active cemetery always corresponds to the selected record
     * — previously the public search set the plot but left the active cemetery
     * stale, so the boundary highlight belonged to whichever park happened to be
     * selected before.
     *
     * Clearing (a null plot) does NOT release the scope on the public map.
     * Clearing is what the visitor does to dismiss a record: the blue route,
     * the popup and the navigator go away, but the park they were looking at —
     * its green walkway, its lot-adjacency dashes, gates, plots and border —
     * has to stay on screen, and holding the scope is also what keeps the
     * walkway network loaded, so the next search does not refetch and flash.
     * The Cemetery Admin embed keeps releasing it, because there the key is the embed's own
     * navigation state rather than a side effect of the last search.
     */
    const selectPlotInCemetery = useCallback(
        (plot: Plot | null) => {
            setSelectedPlot(plot);
            if (plot) {
                setSelectedCemeteryKey(resolveActiveCemetery(plot));
                return;
            }
            if (isEmbedded) setSelectedCemeteryKey(null);
        },
        [resolveActiveCemetery, isEmbedded],
    );

    // The cemetery currently in view. Derived from the selected plot, so the
    // public flow never asks the visitor to pick a cemetery: search a name, pick
    // the person, and the record's own cemetery_id decides what is drawn.
    //
    // The explicit `selectedCemeteryKey` is only a fallback for when no plot is
    // selected — that is the Cemetery Admin embed's own cemetery navigation. Either way it
    // resolves to one cemetery or null; it never widens to "every cemetery".
    const activeCemeteryId = useMemo(
        () => resolveActiveCemetery(selectedPlot) ?? selectedCemeteryKey,
        [resolveActiveCemetery, selectedPlot, selectedCemeteryKey],
    );

    // Plots of the active cemetery only. With no active cemetery this is empty
    // rather than every plot — an unresolved scope must never widen to "all".
    const cemeteryPlots = useMemo(
        () => (activeCemeteryId ? plots.filter((p) => p.cemetery_id === activeCemeteryId) : []),
        [plots, activeCemeteryId],
    );

    // Lot adjacency for the active cemetery only, same rule.
    const cemeteryConnections = useMemo(
        () => (activeCemeteryId ? connections.filter((c) => c.cemetery_id === activeCemeteryId) : []),
        [connections, activeCemeteryId],
    );

    // Walkway nodes for the active cemetery. These arrive already scoped from
    // the server (see the cemetery-scoped loader below); the filter is a
    // rendering guard, not the isolation boundary.
    const scopedPathNodes = useMemo(
        () => (activeCemeteryId ? pathNodes.filter((node) => node.cemetery_id === activeCemeteryId) : []),
        [pathNodes, activeCemeteryId],
    );

    const scopedPathNodeIds = useMemo(
        () => new Set(scopedPathNodes.map((node) => node.id)),
        [scopedPathNodes],
    );

    // An edge counts only when it is stamped with the active cemetery *and*
    // both of its endpoints belong to it — belt and braces, since either check
    // alone would trust one denormalised field.
    const scopedPathConnections = useMemo(
        () =>
            activeCemeteryId
                ? pathConnections.filter(
                      (edge) =>
                          edge.cemetery_id === activeCemeteryId &&
                          scopedPathNodeIds.has(edge.from_node_id) &&
                          scopedPathNodeIds.has(edge.to_node_id),
                  )
                : [],
        [pathConnections, scopedPathNodeIds, activeCemeteryId],
    );

    const walkwayRuns = useMemo(
        () =>
            buildWalkwayRuns(
                scopedPathNodes.map((node) => ({
                    id: node.id,
                    lat: node.lat,
                    lng: node.lng,
                    nodeType: node.node_type,
                    label: node.node_label ?? null,
                    isAccessible: node.is_accessible ?? true,
                })),
                scopedPathConnections.map((edge) => ({
                    id: edge.id,
                    fromId: edge.from_node_id,
                    toId: edge.to_node_id,
                })),
            ),
        [scopedPathNodes, scopedPathConnections],
    );

    // The gate label shown as the first turn-by-turn instruction.
    const routeGateLabel = useMemo(() => {
        const gate = findEntrancePlot(cemeteryPlots);
        return gate ? gate.name || `Gate ${gate.plot_number}` : null;
    }, [cemeteryPlots]);

    // Walking route from the gate to the selected lot, computed by the server's
    // A* over the saved pathway network (the same rows the engineer edits).
    // The scope is the resolved active cemetery, which is what the server
    // requires — an unscoped request would be refused rather than widened.
    const [walkwayRoute, setWalkwayRoute] = useState<WalkwayRoute>(EMPTY_ROUTE);
    const routeCemeteryId = activeCemeteryId;
    const targetLat = selectedPlot?.lat ?? null;
    const targetLng = selectedPlot?.lng ?? null;

    useEffect(() => {
        if (!routeCemeteryId || targetLat == null || targetLng == null) {
            setWalkwayRoute(EMPTY_ROUTE);
            return;
        }

        let cancelled = false;
        setWalkwayRoute(EMPTY_ROUTE);

        fetchWalkwayRoute(routeCemeteryId, [targetLat, targetLng], scopedPathNodes).then((route) => {
            if (cancelled) return;
            setWalkwayRoute(route);
        });

        return () => {
            cancelled = true;
        };
    }, [routeCemeteryId, targetLat, targetLng, scopedPathNodes]);

    const gatePath = useMemo(() => {
        if (!selectedPlot) return { steps: [], totalDistance: 0 };
        return buildCemeteryPathSteps(selectedPlot, walkwayRoute, routeGateLabel);
    }, [selectedPlot, walkwayRoute, routeGateLabel]);

    // "Navigate from my location": public map only, started by a tap. While a
    // live route exists it replaces the gate route on screen; stopping (or
    // leaving the cemetery) brings the gate route straight back.
    const visitorNavNodes = useMemo(
        () => scopedPathNodes.map((n) => ({ id: n.id, lat: n.lat, lng: n.lng, isAccessible: n.is_accessible ?? true })),
        [scopedPathNodes],
    );
    const visitorNavEdges = useMemo(
        () => scopedPathConnections.map((e) => ({ fromId: e.from_node_id, toId: e.to_node_id })),
        [scopedPathConnections],
    );
    const visitorNavObstacles = useMemo(
        () =>
            blocks
                .filter((b) => b.cemetery_id === activeCemeteryId && (b.polygon_vertices?.length ?? 0) >= 3)
                .map((b) => b.polygon_vertices as LatLng[]),
        [blocks, activeCemeteryId],
    );
    const visitorNavDestination = useMemo<LatLng | null>(
        () => (!isEmbedded && targetLat != null && targetLng != null ? [targetLat, targetLng] : null),
        [isEmbedded, targetLat, targetLng],
    );
    const visitorNav = useVisitorNavigation({
        cemeteryId: routeCemeteryId,
        destination: visitorNavDestination,
        nodes: visitorNavNodes,
        edges: visitorNavEdges,
        obstacles: visitorNavObstacles,
        fetchRoute: fetchRouteFromNode,
    });
    const liveRoute = visitorNav.snapshot.status === 'navigating' ? visitorNav.snapshot.route : null;
    const isLiveNavigating = liveRoute !== null;
    const isLiveNavigatingRef = useRef(false);
    isLiveNavigatingRef.current = isLiveNavigating;
    const [followVisitor, setFollowVisitor] = useState(true);
    const [recenterNonce, setRecenterNonce] = useState(0);
    const handleStartVisitorNav = useCallback(() => {
        setFollowVisitor(true);
        requestCompassPermission(); // iOS: must run inside the tap, before any await
        visitorNav.start();
    }, [visitorNav]);
    const handleRecenterVisitor = useCallback(() => {
        setFollowVisitor(true);
        setRecenterNonce((n) => n + 1);
    }, []);

    const cemeteryPath = useMemo(() => {
        if (!selectedPlot || !liveRoute) return gatePath;
        return buildCemeteryPathSteps(
            selectedPlot,
            { steps: liveRoute.steps, totalDistance: liveRoute.totalDistance, reachable: true, reason: null },
            'the walkway point nearest you',
        );
    }, [selectedPlot, liveRoute, gatePath]);

    const pathSteps = cemeteryPath.steps;
    const totalDistance = cemeteryPath.totalDistance;

    // Walking path steps already include routing to the target plot via the
    // cemetery's saved walkway network.
    //
    // `extendedPathSteps` is the FULL route, one entry per walkway vertex, and
    // is what the drawn route line and the downloaded offline map consume. The
    // drawn line has to follow every vertex or it would cut corners the visitor
    // is not actually walking.
    const extendedPathSteps = pathSteps;
    const extendedTotalDistance = totalDistance;

    /**
     * Whether this cemetery has a mapped walkway at all.
     *
     * Read from the scoped nodes rather than from `showSidebar`. The network is
     * now always drawn, so the question is no longer "has anyone been searched
     * for" but "is there anything to draw", which is what a cemetery with no
     * pathways yet actually needs to know so it can skip the work rather than
     * rendering nothing and looking broken.
     */
    const hasWalkwayNetwork = scopedPathNodes.length > 0;

    /**
     * `extendedPathSteps` condensed for DISPLAY.
     *
     * A cross-cemetery walk crosses dozens of unlabelled junctions, and thirty
     * identical "Continue along the walkway" rows tell the visitor nothing, so
     * each run of them collapses into one row carrying the distance walked.
     * Distances still total the same walk. Never use this for geometry.
     */
    const displaySteps = useMemo(() => condenseSteps(extendedPathSteps), [extendedPathSteps]);

    /**
     * One deceased match for the "Find a loved one" search.
     *
     * Carries the whole `plot`, which is what preserves the cemetery: the
     * deceased record itself has no `cemetery_id`, so the plot it is buried in is
     * the only thing that knows which park this person belongs to.
     */
    interface DeceasedMatch {
        id: string;
        name: string;
        plotNumber: string;
        section: string;
        type: 'deceased';
        plot: Plot;
        dateStr?: string;
    }

    /**
     * Server-side "Find a loved one" lookup (Phase 10,
     * docs/automatic-plot-matching-implementation.md): calls
     * `GET /api/plots/search-deceased`, then resolves each result's
     * `plot_id` back to a full `Plot` object the rest of the page needs
     * (lat/lng, occupying_contracts, direct_deceased_records, etc. for the
     * detail sidebar, legend and pathfinding) — preferring the
     * already-loaded `plots` array, and falling back to `fetchPlotDetail()`
     * (a direct by-id lookup, not a client-side scan) for a match whose
     * plot is not in this client's snapshot, so a genuinely valid match is
     * never silently dropped just because the initial load does not carry
     * it.
     *
     * There used to be a client-side scanning fallback here
     * (`findDeceasedMatches()`) for when this request failed — it read
     * `occupying_contracts`/`direct_deceased_records` straight off every
     * plot in `plots`. Once the guest list payload went lightweight (this
     * same phase), those keys are never present on a guest's `plots` at
     * all, so that fallback would have silently "succeeded" with zero
     * matches on every single failure — exactly the "silently return
     * incomplete results" the brief warns against. It was removed rather
     * than left in place producing a false negative: a failed request now
     * surfaces as an honest, retryable error (`ok: false`) instead.
     */
    const resolveDeceasedMatches = useCallback(
        async (queryText: string, plotList: Plot[]): Promise<{ ok: true; matches: DeceasedMatch[] } | { ok: false }> => {
            const query = queryText.trim();
            if (!query) return { ok: true, matches: [] };

            try {
                const res = await window.axios.get('/api/plots/search-deceased', { params: { q: query } });
                const rows: Array<{
                    id: string;
                    name: string;
                    plot_id: string;
                    plot_number: string;
                    section: string;
                    date_of_death?: string | null;
                }> = res.data?.data ?? [];

                const plotById = new Map(plotList.map((p) => [p.id, p]));
                const resolved: DeceasedMatch[] = [];
                for (const row of rows) {
                    let plot = plotById.get(row.plot_id);
                    if (!plot) {
                        // Not in this client's own snapshot (e.g. the list
                        // endpoint's cap) — look it up directly rather than
                        // dropping a match the server just found.
                        plot = (await fetchPlotDetail(row.plot_id)) ?? undefined;
                    }
                    // A detail failure can also be a network error. Do not
                    // silently turn a server match into an empty result.
                    if (!plot) return { ok: false };
                    resolved.push({
                        id: row.id,
                        name: row.name,
                        plotNumber: row.plot_number,
                        section: row.section,
                        type: 'deceased',
                        plot,
                        dateStr: row.date_of_death ?? undefined,
                    });
                }
                return { ok: true, matches: resolved };
            } catch {
                return { ok: false };
            }
        },
        [fetchPlotDetail],
    );

    const [searchSuggestions, setSearchSuggestions] = useState<DeceasedMatch[]>([]);
    /** Set when the dropdown's own lookup fails — shown with a retry action instead of a false "no matching records" state. */
    const [searchSuggestionsError, setSearchSuggestionsError] = useState(false);

    // The suggestion dropdown's own lookup — settled query only, so a burst
    // of keystrokes triggers one request, not one per character. Guarded by
    // searchSuggestionsTokenRef against a stale response landing after a
    // newer query has already started.
    const runSearchSuggestionsLookup = useCallback(() => {
        const token = ++searchSuggestionsTokenRef.current;
        const query = debouncedSearchQuery.trim();
        if (!query) {
            setSearchSuggestions([]);
            setSearchSuggestionsError(false);
            return;
        }

        resolveDeceasedMatches(query, plots).then((result) => {
            if (searchSuggestionsTokenRef.current !== token) return;
            if (!result.ok) {
                setSearchSuggestionsError(true);
                setSearchSuggestions([]);
                return;
            }
            setSearchSuggestionsError(false);
            setSearchSuggestions(result.matches.slice(0, 8));
        });
    }, [debouncedSearchQuery, plots, resolveDeceasedMatches]);

    useEffect(() => {
        runSearchSuggestionsLookup();
        return () => {
            ++searchSuggestionsTokenRef.current;
        };
    }, [runSearchSuggestionsLookup]);

const handleSelectSuggestion = (suggestion: {
        name: string;
        plot: Plot;
        section: string;
        plotNumber: string;
        type?: 'deceased' | 'plot';
    }) => {
        setSearchQueryNow(suggestion.name);
        setIsDropdownOpen(false);

        // Selecting a person also activates that person's cemetery, which is
        // what scopes the walkway network and the boundary highlight.
        selectPlotInCemetery(suggestion.plot);
        if (suggestion.type === 'deceased') {
            if (!isEmbedded) void incrementMapUsageCount(suggestion.name);
            setSelectedDeceasedName(suggestion.name);
        } else {
            setSelectedDeceasedName(null);
        }
        const pLat = suggestion.plot.lat || FALLBACK_PLOT_LAT;
        const pLng = suggestion.plot.lng || FALLBACK_PLOT_LNG;
        setFlyToBounds(null);
        setFlyToCenter([pLat, pLng]);
        setFlyToZoom(SEARCH_FOCUS_ZOOM_LEVEL);

        setSearchFeedback(
            `📍 Selected ${suggestion.name} at Lot #${suggestion.plot.plot_number} (Section ${suggestion.plot.section})! Map zoomed to grave box & walking path calculated.`,
        );
        setTimeout(() => setSearchFeedback(null), 10000);
    };

    // Filter State
    const [filterType, setFilterType] = useState<string>('all');
    const [filterStatus, setFilterStatus] = useState<string>('all');

    const selectedBlock = useMemo(
        () => blocks.find((b) => b.id === selectedBlockId) ?? null,
        [blocks, selectedBlockId],
    );

    /** Plots after optional block filter (Cemetery Admin Blocks tab). */
    const blockFilteredPlots = useMemo(() => {
        if (!selectedBlockId || !selectedBlock) return plots;
        const label = (selectedBlock.label || selectedBlock.section || '').trim().toLowerCase();
        return plots.filter(
            (p) =>
                p.block_id === selectedBlockId ||
                (label && (p.section || '').trim().toLowerCase() === label),
        );
    }, [plots, selectedBlockId, selectedBlock]);

    /** Embed plot search: plot number, section/block label, deceased names, contract data. */
    const plotSearchResults = useMemo(() => {
        const q = plotSearchQuery.trim().toLowerCase();
        if (!q) return [];
        const blockLabels = new Map(blocks.map((b) => [b.id, (b.label || b.section || '').toLowerCase()]));
        return plots
            .filter((p) => {
                if (p.lot_type === 'path' || p.lot_type === 'border' || p.lot_type === 'entrance') {
                    return false;
                }
                const section = (p.section || '').toLowerCase();
                const blockLabel = p.block_id ? (blockLabels.get(p.block_id) ?? '') : '';
                if (
                    p.plot_number.toLowerCase().includes(q) ||
                    section.includes(q) ||
                    (blockLabel && blockLabel.includes(q))
                ) {
                    return true;
                }
                const contractMatch = (p.occupying_contracts ?? []).some((c) => {
                    const name = c.deceased?.full_name?.toLowerCase() ?? '';
                    const contractNo = c.contract_number?.toLowerCase() ?? '';
                    const status = c.status?.toLowerCase() ?? '';
                    return name.includes(q) || contractNo.includes(q) || status.includes(q);
                });
                if (contractMatch) return true;
                return (p.direct_deceased_records ?? []).some((r) => {
                    const name = (
                        r.full_name ||
                        [r.last_name, r.first_name].filter(Boolean).join(', ')
                    ).toLowerCase();
                    return name.includes(q);
                });
            })
            .slice(0, 8);
    }, [plotSearchQuery, plots, blocks]);

    /** Sync the cemetery/block navigation to a plot's hierarchy without moving the map. */
    const syncNavToPlot = useCallback(
        (plot: Plot) => {
            selectPlotInCemetery(plot);
            setSelectedBlockId(plot.block_id ?? null);
        },
        [selectPlotInCemetery],
    );

    const handleSelectPlotFromSearch = (plot: Plot) => {
        syncNavToPlot(plot);
        setSelectedDeceasedName(null);
        setIsSidebarCollapsed(false);
        setFlyToBounds(null);
        setFlyToCenter([plot.lat || FALLBACK_PLOT_LAT, plot.lng || FALLBACK_PLOT_LNG]);
        setFlyToZoom(24);
        setSearchFeedback(`📍 Opened Plot #${plot.plot_number} (Section ${plot.section}).`);
        setTimeout(() => setSearchFeedback(null), 8000);
    };

    /**
     * Open a plot from an embedded marker.
     *
     * Stable on purpose: it is a prop of every `PlotMarker`, and a fresh
     * function here would break the memo on all of them at once.
     */
    const handleOpenPlotOnMap = useCallback(
        (plot: Plot) => {
            syncNavToPlot(plot);
            setSelectedDeceasedName(null);
            setIsSidebarCollapsed(false);
        },
        [syncNavToPlot],
    );

    /**
     * The plot marker elements — built once, reused across renders.
     *
     * This is the expensive part of the map, in both directions: it filters the
     * whole plot set and then allocates one element per survivor, up to 10 000
     * of them. Returning the *same array* is what buys the page its mobile
     * typing back: an identical child element is never reconciled, so a
     * keystroke, a feedback message, a dropdown toggle or a sheet height report
     * all leave the entire marker tree untouched instead of rebuilding every
     * marker's DOM.
     *
     * Every dependency is deliberately something a search keystroke does not
     * touch. Adding one that is not (a message string, an inline arrow) quietly
     * reintroduces the original cost, so treat this list as load-bearing.
     */
    const plotMarkers = useMemo(() => {
        const source = isEmbedded && selectedBlockId ? blockFilteredPlots : plots;
        return source
            .filter((plot) => {
                // Entrances render as gate markers below; path & border nodes
                // are drawn as lines only (no node dots) on the public map.
                if (plot.lot_type === 'entrance') return false;
                if (plot.lot_type === 'path' || plot.lot_type === 'border') return false;
                if (plot.lot_type === 'block') return false;
                if (filterType !== 'all' && plot.lot_type !== filterType) return false;
                if (filterStatus !== 'all' && plot.computed_status !== filterStatus) return false;
                return true;
            })
            .map((plot) => (
                <PlotMarker
                    key={plot.id}
                    plot={plot}
                    zoomLevel={zoomLevel}
                    showAvailable={showAvailable}
                    showOccupied={showOccupied}
                    interactive={isEmbedded}
                    onOpen={isEmbedded ? handleOpenPlotOnMap : undefined}
                />
            ));
    }, [
        plots,
        blockFilteredPlots,
        isEmbedded,
        selectedBlockId,
        filterType,
        filterStatus,
        zoomLevel,
        showAvailable,
        showOccupied,
        handleOpenPlotOnMap,
    ]);

    /** Fly to a cemetery border: border-plot bounds → GeoJSON ring → lat/lng/zoom. */
    const handleSelectCemetery = (cemeteryKey: string | null) => {
        setSelectedCemeteryKey(cemeteryKey);
        setSelectedBlockId(null);
        if (!cemeteryKey) {
            setFlyToBounds(null);
            return;
        }

        const bounds = computeCemeteryBounds(cemeteryKey, plots, cemeteries);
        if (bounds) {
            setFlyToBounds(bounds);
            setFlyToCenter(null);
            setSearchFeedback('🏛️ Focused cemetery border.');
            setTimeout(() => setSearchFeedback(null), 6000);
            return;
        }

        const cem = cemeteries.find((c) => (c.cemetery_id || c.id) === cemeteryKey);
        if (cem?.lat != null && cem?.lng != null) {
            setFlyToBounds(null);
            setFlyToCenter([cem.lat, cem.lng]);
            setFlyToZoom(cem.zoom ?? DEFAULT_MAP_ZOOM);
            setSearchFeedback(`🏛️ Focused ${cem.name || 'cemetery'}.`);
            setTimeout(() => setSearchFeedback(null), 6000);
            return;
        }

        setFlyToBounds(null);
        setSearchFeedback('No boundary coordinates available for this cemetery yet.');
        setTimeout(() => setSearchFeedback(null), 6000);
    };

    const handleSelectBlock = (blockId: string | null) => {
        setSelectedBlockId(blockId);
        if (!blockId) return;
        const block = blocks.find((b) => b.id === blockId);
        if (!block) return;
        // Keep the parent cemetery selected so the nested list stays in sync.
        setSelectedCemeteryKey(block.cemetery_id || DEFAULT_CEMETERY_ID);
        const verts = block.polygon_vertices;
        if (verts && verts.length >= 3) {
            // Fit exactly to the block polygon extent.
            setFlyToBounds(boundsFromPoints(verts));
            setFlyToCenter(null);
        } else if (block.lat != null && block.lng != null) {
            setFlyToBounds(null);
            setFlyToCenter([block.lat, block.lng]);
            setFlyToZoom(FOCUS_ZOOM_LEVEL);
        }
        setSearchFeedback(`📦 Focused block ${block.label || block.section || blockId}.`);
        setTimeout(() => setSearchFeedback(null), 6000);
    };

    // Derived state for selected burial record and sidebar visibility
    const selectedBurial = useMemo(() => {
        if (!selectedPlot) return null;
        return burials.find((b) => b.plot_id === selectedPlot.id);
    }, [selectedPlot, burials]);

    /** Contracts + deceased records for the selected plot (authoritative source). */
    const selectedPlotContracts = useMemo(() => {
        return selectedPlot?.occupying_contracts ?? [];
    }, [selectedPlot]);

    /** First deceased name from contracts → deceased_records, used as primary display name. */
    const contractDeceasedName = useMemo(() => {
        for (const c of selectedPlotContracts) {
            if (c.deceased?.full_name) return c.deceased.full_name;
        }
        const direct = selectedPlot?.direct_deceased_records?.[0];
        return (
            direct?.full_name ||
            [direct?.last_name, direct?.first_name].filter(Boolean).join(', ') ||
            null
        );
    }, [selectedPlotContracts, selectedPlot]);

    /** First DOB from contracts → deceased_records, falling back to a direct plot record. */
    const contractDob = useMemo(() => {
        for (const c of selectedPlotContracts) {
            if (c.deceased?.date_of_birth) return c.deceased.date_of_birth;
        }
        return selectedPlot?.direct_deceased_records?.[0]?.date_of_birth ?? null;
    }, [selectedPlotContracts, selectedPlot]);

    /** First DOD from contracts → deceased_records, falling back to a direct plot record. */
    const contractDod = useMemo(() => {
        for (const c of selectedPlotContracts) {
            if (c.deceased?.date_of_death) return c.deceased.date_of_death;
        }
        return selectedPlot?.direct_deceased_records?.[0]?.date_of_death ?? null;
    }, [selectedPlotContracts, selectedPlot]);

    const showSidebar = Boolean(selectedPlot);

    const handleClearSelection = () => {
        // Clearing the selection releases the active cemetery, which makes the
        // scoped walkway list empty again rather than reverting to every park.
        selectPlotInCemetery(null);
        setSelectedDeceasedName(null);
        setSearchFeedback(null);
        setSearchQueryNow('');
        // Stops the Directions pager from holding the map on the last point of
        // a route that no longer exists.
        setFocusPoint(null);
    };

    /**
     * Pixels of map covered from below, for the route fit and the attribution.
     *
     * The sheet reports its own height, and below `md` the fixed bottom tab bar
     * sits underneath it, so the two add up. On desktop the sheet is a sibling
     * of the map rather than an overlay and reports 0, and the tab bar does not
     * exist at all, so both terms drop out and nothing is reserved.
     */
    const mapBottomInset = useMemo(
        () => mapBottomInsetPx + (hasBottomTabBar && !isDesktop ? NAV_BOTTOM_BAR_PX : 0),
        [mapBottomInsetPx, hasBottomTabBar, isDesktop],
    );

    // Cemetery Admin embed: the shell's bottom nav is `lg:hidden`, so on mobile it covers
    // the bottom of the map. Lift Leaflet's bottom controls above it even
    // though the records panel itself is not a bottom sheet.
    const cemeteryAdminBottomInset = isEmbedded && !isDesktop ? NAV_BOTTOM_BAR_PX : 0;

    /** Reserved space above the route, under the search bar and legend chip. */
    const routeFitInset = useMemo(
        () => ({ top: MAP_TOP_OVERLAY_PX, bottom: mapBottomInset }),
        [mapBottomInset],
    );

    const handleStepFocus = useCallback((step: PathStep | null) => {
        // Live navigation owns the camera (follow / recenter); a reroute resets
        // the pager, and panning to its first step would fight that.
        if (isLiveNavigatingRef.current) return;
        setFocusPoint(step ? [step.lat, step.lng] : null);
    }, []);

    /** Plot availability, narrowed to the badge the navigator renders. */
    const navigatorStatus: NavigatorLotStatus | null = useMemo(() => {
        if (!selectedPlot) return null;
        const status = selectedPlot.computed_status;
        if (status === 'occupied') return 'Occupied';
        if (status === 'full') return 'Full';
        return 'Available';
    }, [selectedPlot]);

    /**
     * The mobile sheet's peek line: who, and which lot.
     *
     * Composed here because both the name chain and the deceased-names
     * visibility flag live on the page; the navigator only ever sees a finished
     * string. The distance sits beside it in the header, so between them the
     * peek point carries name, lot and distance on the one line it shows.
     * Null without a selection, which falls back to the lot title.
     */
    /** The card's minimized name line — null when the search did not resolve a person. */
    const navigatorPeekLabel = useMemo(() => {
        if (!selectedPlot || !showDeceasedNames) return null;
        return (
            selectedDeceasedName ||
            contractDeceasedName ||
            selectedBurial?.deceased_name ||
            selectedPlot.occupants?.find((o) => o.label !== 'Available')?.label ||
            null
        );
    }, [
        selectedPlot,
        showDeceasedNames,
        selectedDeceasedName,
        contractDeceasedName,
        selectedBurial,
    ]);

    /** The card's minimized lot line — always shown, with or without a resolved name. */
    const navigatorLotLabel = useMemo(() => {
        if (!selectedPlot) return '';
        return `Lot ${selectedPlot.plot_number || 'A-01'}`;
    }, [selectedPlot]);

    /** The gate the walk starts from, for the Details tab and the overlay badge. */
    const gateSummaryLabel = useMemo(() => {
        const entrance = findEntrancePlot(cemeteryPlots);
        if (!entrance) return null;
        return `${entrance.name || `Gate ${entrance.plot_number}`} • Section ${entrance.section}`;
    }, [cemeteryPlots]);

    /**
     * The offline-map QR image URL, or null when it must not be loaded.
     *
     * Null on a phone is deliberate and is enforced by not computing the URL at
     * all rather than by hiding an already-loaded image: the QR is served by a
     * third party, and a visitor on mobile is the one most likely to be tracked
     * by having their grave search sent off-site. The Download button is
     * unaffected and remains on every device.
     */
    const qrSrc = useMemo(() => {
        if (isEmbedded || !isDesktop || !selectedPlot) return null;
        const target =
            selectedDeceasedName ||
            selectedBurial?.deceased_name ||
            selectedPlot.occupants?.find((o) => o.label !== 'Available')?.label ||
            `Lot #${selectedPlot.plot_number || 'A-01'}`;
        return (
            'https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=' +
            encodeURIComponent(
                window.location.origin +
                    '/map?search=' +
                    encodeURIComponent(target) +
                    '&download=1',
            ) +
            '&color=064e3b'
        );
    }, [isEmbedded, isDesktop, selectedPlot, selectedDeceasedName, selectedBurial]);

    /**
     * Download a standalone offline map of the selected grave.
     *
     * Assembles the data the generated file needs, hands it to
     * `buildOfflineMapHtml()` (lib/offlineMapHtml.ts, which owns the template and
     * all of the escaping), then hands the resulting string to the browser as a
     * Blob download.
     *
     * Geometry is taken from the FULL route, not the condensed display list, so
     * the drawn path in the downloaded file follows the same walkway the live map
     * does.
     */
    const handleDownloadOfflineMap = () => {
        if (!selectedPlot) return;

        const deceasedName =
            selectedDeceasedName ||
            selectedBurial?.deceased_name ||
            selectedPlot?.occupants?.find(o => o.label !== 'Available')?.label ||
            `Lot #${selectedPlot.plot_number}`;

        // Border polygon (placement-order chain)
        const borderPlots = cemeteryPlots.filter((p) => p.lot_type === 'border');
        const borderCoords: LatLng[] = orderPlotsByConnectionChain(
            borderPlots,
            cemeteryConnections,
        ).map((p) => [
            p.lat || selectedPlot.lat || FALLBACK_PLOT_LAT,
            p.lng || selectedPlot.lng || FALLBACK_PLOT_LNG,
        ]);

        // Entrance node
        const entrance = findEntrancePlot(cemeteryPlots);

        // Walking path to the deceased box (from the computed route)
        // Always the gate route: a GPS start from one moment is useless offline.
        const routeCoords: LatLng[] = gatePath.steps.map((s) => [s.lat, s.lng]);

        const targetCoords: LatLng = [
            selectedPlot.lat || FALLBACK_PLOT_LAT,
            selectedPlot.lng || FALLBACK_PLOT_LNG,
        ];

        // Marker colour for the destination lot, honouring the same plot
        // visibility flags the on-map icons use.
        const targetStatus = selectedPlot.computed_status;
        const targetColor =
            targetStatus === 'available'
                ? showAvailable ? '#00c853' : '#94a3b8'
                : targetStatus === 'full'
                    ? showOccupied ? '#f59e0b' : (showAvailable ? '#00c853' : '#94a3b8')
                    : showOccupied ? '#ff1744' : (showAvailable ? '#00c853' : '#94a3b8');

        const htmlContent = buildOfflineMapHtml({
            deceasedName,
            borderCoords,
            entranceCoords: entrance
                ? [entrance.lat || targetCoords[0], entrance.lng || targetCoords[1]]
                : null,
            routeCoords,
            targetCoords,
            targetNumberLabel: `Lot #${selectedPlot.plot_number}`,
            sectionLabel: selectedPlot.section ? `Section ${selectedPlot.section}` : '',
            gateLabel: routeGateLabel,
            targetColor,
            defaultCenter: DEFAULT_MAP_CENTER,
            defaultZoom: DEFAULT_MAP_ZOOM,
            routeSteps: gatePath.steps,
        });

        const blob = new Blob([htmlContent], { type: 'text/html' });
        const fileUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = fileUrl;
        a.download = `Himlayan_Offline_Map_${deceasedName.replace(/[^a-zA-Z0-9]/g, '_')}.html`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(fileUrl);
    };

    useEffect(() => {
        const fetchData = async () => {
            try {
                // The general map is loaded once, unscoped: plots, boundaries and
                // reference material are intentionally cross-cemetery here.
                // The walkway network is NOT in this batch — it is fetched per
                // cemetery in the scoped effect below, once a cemetery is known.
                const [plotsRes, burialsRes, connRes, refImgRes, blocksRes, cemRes] = await Promise.all([
                    window.axios.get('/api/plots', { params: { limit: 10000 } }),
                    window.axios.get('/api/burials').catch(() => ({ data: { success: false, data: [] } })),
                    window.axios.get('/api/plot-connections').catch(() => ({ data: { success: false, data: [] } })),
                    window.axios.get('/api/reference-images', { params: { public_map: true } }).catch(() => ({ data: { success: false, data: [] } })),
                    window.axios.get('/api/blocks').catch(() => ({ data: { success: false, data: [] } })),
                    window.axios.get('/api/cemetery-map').catch(() => ({ data: { success: false, data: [] } })),
                ]);

                const loadedPlots: Plot[] = plotsRes.data?.success ? plotsRes.data.data : [];
                const loadedBurials: Burial[] = burialsRes.data?.success ? burialsRes.data.data : [];
                const loadedConnections: PlotConnection[] = connRes.data?.success ? connRes.data.data : [];
                const loadedRefImages: ReferenceImage[] = refImgRes.data?.success ? refImgRes.data.data : [];
                const loadedBlocks: MapBlockRow[] = blocksRes.data?.success ? blocksRes.data.data : [];
                const loadedCemeteries: CemeteryMap[] = cemRes.data?.success ? cemRes.data.data : [];

                setPlots(loadedPlots);
                setBurials(loadedBurials);
                setConnections(loadedConnections);
                setReferenceImages(loadedRefImages);
                setBlocks(loadedBlocks);
                setCemeteries(loadedCemeteries);
                // Cleared so a previously viewed park's network is never left on
                // screen while the next one loads.
                setPathNodes([]);
                setPathConnections([]);

/**
                     * Open on the cemetery, not on the raw coordinate default.
                     *
                     * The public map used to start at DEFAULT_MAP_CENTER, a fixed
                     * literal pair, and only the Cemetery Admin embed framed the actual
                     * premises. On the public map that meant the view could open
                     * on empty ground while the cemetery sat off-screen, and the
                     * visitor had to search before seeing where they were. This
                     * runs the embed's framing on both surfaces, so the map opens
                     * on the saved border, falling back to the boundary polygon,
                     * then to the entrance, then to the default coordinate.
                     *
                     * Only ever once. `fetchData` also re-runs on a cross-tab
                     * update, and re-framing then would yank the map out from
                     * under someone who had panned away.
                     */
                    if (!didInitialPinRef.current) {
                        didInitialPinRef.current = true;

                        const target =
                            loadedCemeteries.find((c) => (c.cemetery_id || c.id) === searchParams.get('cemeteryId')) ??
                            loadedCemeteries.find((c) => (c.cemetery_id || c.id) === DEFAULT_CEMETERY_ID) ??
                            loadedCemeteries[0];

                        // Seed the cemetery scope here on BOTH surfaces, not
                        // just the embed. The green walkway network is scoped to
                        // the active cemetery, and on the public map nothing
                        // seeded that scope before a search — so `activeCemeteryId`
                        // was null, the scoped walkway loader bailed out, and the
                        // network rendered as zero polylines on first paint. The
                        // map opened showing lots with no paths at all, which
                        // read as "this cemetery is not walkable" rather than
                        // "no one has searched yet".
                        //
                        // This is safe to do publicly because it only sets the
                        // *initial* value, inside the once-only initial pin:
                        //   - selecting a plot re-derives it from that plot
                        //     (selectPlotInCemetery -> resolveActiveCemetery),
                        //     so searching someone in another park still wins;
                        //   - the blue route still requires a selected plot, so
                        //     seeding a cemetery cannot fabricate a walk;
                        //   - every visual consumer of selectedCemeteryKey is
                        //     behind an `isEmbedded` guard, so no public
                        //     highlight can drift out of step with the seed.
                        if (target) {
                            const key = target.cemetery_id || target.id;
                            setSelectedCemeteryKey(key);

                            const bounds = computeCemeteryBounds(key, loadedPlots, loadedCemeteries);
                            if (bounds) {
                                setFlyToBounds(bounds);
                                setFlyToCenter(null);
                            } else if (target.lat != null && target.lng != null) {
                                setFlyToCenter([target.lat, target.lng]);
                                setFlyToZoom(target.zoom ?? DEFAULT_MAP_ZOOM);
                            }
                        } else {
                            // No cemetery map records: frame the border nodes, and
                            // failing that the entrance, which is the one point a
                            // visitor can be oriented from.
                            const allBorders = loadedPlots
                                .filter((p) => p.lot_type === 'border' && p.lat != null && p.lng != null)
                                .map((p) => [p.lat as number, p.lng as number] as [number, number]);
                            if (allBorders.length >= 2) {
                                setFlyToBounds(boundsFromPoints(allBorders));
                                setFlyToCenter(null);
                            } else {
                                const entrance = findEntrancePlot(loadedPlots);
                                if (entrance && entrance.lat != null && entrance.lng != null) {
                                    setFlyToCenter([entrance.lat, entrance.lng]);
                                    setFlyToZoom(DEFAULT_MAP_ZOOM);
                                }
                            }
                        }
                    }

                // Check if query params specify search (public loved-one deep links)
                const searchQueryParam =
                    searchParams.get('search') || searchParams.get('q') || searchParams.get('query');

                if (searchQueryParam && !isEmbedded) {
                    setSearchQueryNow(searchQueryParam);
                    executeDeceasedSearch(searchQueryParam, loadedPlots);
                }
            } catch (err) {
                console.error('Error loading map data:', err);
            }
        };
        fetchData();

        const handleRemoteUpdate = () => {
            fetchData();
        };
        window.addEventListener('himlayan_plots_updated', handleRemoteUpdate);
        window.addEventListener('storage', handleRemoteUpdate);
        return () => {
            window.removeEventListener('himlayan_plots_updated', handleRemoteUpdate);
            window.removeEventListener('storage', handleRemoteUpdate);
        };
    }, [searchParams]);

    /**
     * Walkway network for the active cemetery — and only for that cemetery.
     *
     * Previously this ran once on mount without a scope, which downloaded every
     * park's nodes and edges and left the browser filtering them. The server now
     * requires the scope, which is both the isolation boundary and a smaller
     * payload.
     *
     * The trigger is the resolved active cemetery, so the visitor never chooses
     * a cemetery: searching a name selects a plot, the plot's `cemetery_id`
     * resolves, and this fetch follows. Switching parks — by picking a
     * different person, or via the embed's cemetery navigation — swaps the
     * network automatically.
     */
    useEffect(() => {
        if (!activeCemeteryId) {
            setPathNodes([]);
            setPathConnections([]);
            return;
        }

        let cancelled = false;

        const loadScopedWalkways = async () => {
            try {
                const [nodesRes, connsRes] = await Promise.all([
                    window.axios.get('/api/path-nodes', { params: { cemetery_id: activeCemeteryId } }),
                    window.axios.get('/api/path-connections', { params: { cemetery_id: activeCemeteryId } }),
                ]);

                if (cancelled) return;

                setPathNodes(nodesRes.data?.success ? (nodesRes.data.data as PathNode[]) : []);
                setPathConnections(
                    connsRes.data?.success ? (connsRes.data.data as PathConnectionRow[]) : [],
                );
            } catch (err) {
                if (cancelled) return;
                console.error('Error loading cemetery walkway network:', err);
                setPathNodes([]);
                setPathConnections([]);
            }
        };

        loadScopedWalkways();

        return () => {
            cancelled = true;
        };
    }, [activeCemeteryId]);

    /**
     * Reveal one matched person: their cemetery becomes active, the map flies to
     * the grave, and the scoped walkway network loads for their cemetery.
     */
    const revealDeceasedMatch = useCallback(
        (match: DeceasedMatch) => {
            selectPlotInCemetery(match.plot);
            setSelectedDeceasedName(match.name);
            setIsSidebarCollapsed(false);
            setFlyToBounds(null);
            setFlyToCenter([match.plot.lat || FALLBACK_PLOT_LAT, match.plot.lng || FALLBACK_PLOT_LNG]);
            setFlyToZoom(SEARCH_FOCUS_ZOOM_LEVEL);
        },
        [selectPlotInCemetery],
    );

    const executeDeceasedSearch = async (queryText: string, plotList: Plot[] = plots) => {
        if (!queryText || !queryText.trim()) return;
        const result = await resolveDeceasedMatches(queryText, plotList);

        if (!result.ok) {
            // Honest failure, never "no results" — an empty match list here
            // would otherwise be indistinguishable from a genuine zero-match
            // search, which is exactly the silently-incomplete result the
            // brief warns against. Resubmitting the same form is the retry.
            setSearchFeedback('Search is temporarily unavailable. Please check your connection and try again.');
            setTimeout(() => setSearchFeedback(null), 10000);
            return;
        }

        const matches = result.matches;
        // One counter write per submit, same as before this only-logs-on-
        // locate audit fix — just with the name attached when this submit
        // is itself the locate (an auto-resolved single match), so the
        // audit write and the usage count stay a single round trip.
        if (!isEmbedded) void incrementMapUsageCount(matches.length === 1 ? matches[0].name : undefined);

        if (matches.length === 0) {
            setSearchFeedback(
                `No grave or lot record found matching "${queryText}". Try searching for a first or last name.`,
            );
            setTimeout(() => setSearchFeedback(null), 10000);
            return;
        }

        if (matches.length > 1) {
            // The same name exists more than once — possibly in different
            // cemeteries. Choosing arbitrarily would send the visitor to the
            // wrong park, so surface the list and let them pick the person.
            // The query stays in the box, which is what drives the dropdown.
            setSearchQueryNow(queryText);
            setIsDropdownOpen(true);

            const cemeteryCount = new Set(matches.map((m) => m.plot.cemetery_id || 'unassigned')).size;
            setSearchFeedback(
                cemeteryCount > 1
                    ? `${matches.length} people match "${queryText}" across ${cemeteryCount} cemeteries. Please choose the person you are looking for.`
                    : `${matches.length} people match "${queryText}". Please choose the person you are looking for.`,
            );
            setTimeout(() => setSearchFeedback(null), 10000);
            return;
        }

        const only = matches[0];
        revealDeceasedMatch(only);
        setSearchFeedback(
            `📍 Found ${only.name} at Lot #${only.plotNumber} (Section ${only.section})! Map zoomed to grave box & walking path calculated.`,
        );
        setTimeout(() => setSearchFeedback(null), 10000);
    };

    const handleLovedOneSearch = (e: React.FormEvent) => {
        e.preventDefault();
        executeDeceasedSearch(mapSearchQuery);
    };

    // Auto-download the offline map when the page is opened via the QR code (?download=1)
    const autoDownloadedRef = useRef(false);
    useEffect(() => {
        if (searchParams.get('download') !== '1') return;
        if (!selectedPlot) return;
        if (autoDownloadedRef.current) return;
        autoDownloadedRef.current = true;
        const t = setTimeout(() => handleDownloadOfflineMap(), 600);
        return () => clearTimeout(t);
    }, [searchParams, selectedPlot]);

    // Built from the FULL route, never from `displaySteps`: condensing drops
    // intermediate vertices, and a route line drawn through the condensed list
    // would no longer follow the walkway the visitor is told to walk.
    const polylinePositions: LatLng[] = extendedPathSteps.map((step) => [step.lat, step.lng]);

    /** Where the route starts, for the overlay's gate badge. Null with no route. */
    const routeGateEndpoint = useMemo(() => {
        if (isLiveNavigating || polylinePositions.length < 2) return null;
        const first = polylinePositions[0];
        const entrance = findEntrancePlot(cemeteryPlots);
        return {
            lat: first[0],
            lng: first[1],
            label: routeGateLabel || entrance?.name || null,
        };
    }, [polylinePositions, cemeteryPlots, routeGateLabel, isLiveNavigating]);

    /**
     * Deep link from a lot's "Get Directions" button: /map?toLat=&toLng=
     * Selects the nearest lot so the walkway route above is computed for it.
     *
     * BOTH parameters must be present and must parse as real coordinates before
     * anything is selected.
     *
     * This guard checks for `null` explicitly rather than leaning on
     * `Number.isFinite(Number(x))`. `URLSearchParams.get()` returns `null` for a
     * missing key, and `Number(null)` is `0`, which IS finite. So the numeric
     * check alone passed on a bare `/map` load and this effect then selected the
     * grave nearest to lat 0, lng 0, which is somewhere in the Atlantic: the
     * southernmost, westernmost lot in the cemetery, i.e. an apparently random
     * grave, plus a fly-to and a route for a search nobody made.
     *
     * `undefined` does coerce to `NaN`, so this would only ever have been caught
     * for a param that was present but unparseable.
     */
    const deepLinkLat = searchParams.get('toLat');
    const deepLinkLng = searchParams.get('toLng');
    const deepLinkHandledRef = useRef(false);

    useEffect(() => {
        if (deepLinkHandledRef.current || plots.length === 0) return;

        // No deep link at all: leave the map untouched and unselected.
        //
        // `== null` catches both `null` and `undefined`. A blank param is
        // rejected too, because `Number('')` is `0` just as `Number(null)` is,
        // so `?toLat=&toLng=` would otherwise reach the same bad path as a bare
        // `/map`.
        if (deepLinkLat == null || deepLinkLng == null) return;
        if (deepLinkLat.trim() === '' || deepLinkLng.trim() === '') return;

        const lat = Number(deepLinkLat);
        const lng = Number(deepLinkLng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        // A pair that is not a real coordinate pair.
        if (Math.abs(lat) > MAX_ABS_LATITUDE || Math.abs(lng) > MAX_ABS_LONGITUDE) return;

        // A real coordinate that is nowhere near this cemetery. This is the check
        // that catches `0, 0`, which passes the range test above because 0 is a
        // legal latitude and longitude. Without it the effect still selects the
        // grave nearest the point of origin in the Atlantic.
        if (
            Math.abs(lat - DEFAULT_MAP_CENTER[0]) > DEEP_LINK_CENTER_TOLERANCE_DEG ||
            Math.abs(lng - DEFAULT_MAP_CENTER[1]) > DEEP_LINK_CENTER_TOLERANCE_DEG
        ) {
            return;
        }

        deepLinkHandledRef.current = true;

        const wantedCemetery = searchParams.get('cemeteryId');
        const candidates = plots.filter(
            (p) => p.lat != null && p.lng != null && (!wantedCemetery || p.cemetery_id === wantedCemetery),
        );
        if (candidates.length === 0) return;

        let nearest = candidates[0];
        let best = Infinity;
        candidates.forEach((candidate) => {
            const d = calculateHaversineDistance(lat, lng, candidate.lat as number, candidate.lng as number);
            if (d < best) {
                best = d;
                nearest = candidate;
            }
        });

        selectPlotInCemetery(nearest);

        // Clears the bounds set by the initial cemetery framing. `MapFlyToController`
        // prefers bounds over center, so without this the deep link would frame the
        // whole cemetery instead of arriving at the grave. Every other fly-to site
        // in this file already clears both; this one predates the bounds ever being
        // set on the public map.
        setFlyToBounds(null);
        setFlyToCenter([nearest.lat as number, nearest.lng as number]);
        setFlyToZoom(SEARCH_FOCUS_ZOOM_LEVEL);
    }, [deepLinkLat, deepLinkLng, plots, searchParams, selectPlotInCemetery]);

    const defaultCenter: [number, number] = DEFAULT_MAP_CENTER;

    return (
        <div
            className={`bg-parchment text-ink font-body flex flex-col overflow-hidden ${
                // Public: exactly the dynamic viewport, padded by the fixed
                // header's own height. `h-screen` is 100vh, which on a mobile
                // browser is the viewport with the toolbar hidden, so the map
                // was taller than what the visitor could see and the sheet's
                // full snap point rendered under the browser chrome.
                // Embedded: the Cemetery Admin layout already owns the height.
                isEmbedded ? 'h-full' : 'h-[100dvh] pt-16'
            }`}
        >
            {!isEmbedded && <Navbar />}

            {isEmbedded && (
                <div className="flex flex-col gap-2 px-4 py-2.5 border-b border-slate-200 bg-white shrink-0">
                    <div className="flex items-center justify-between gap-3">
                        <div>
                            <span className="text-[10px] font-bold uppercase tracking-widest text-blue-700">View only</span>
                            <h1 className="text-sm font-heading italic font-bold text-slate-900">Memorial Map</h1>
                        </div>
                        <span className="text-[10px] font-semibold text-slate-400 hidden sm:inline">
                            Browse plots, open records, jump by cemetery/block — right-click a plot for records
                        </span>
                    </div>
                    <EmbedMapToolbar
                        searchQuery={plotSearchQuery}
                        onSearchQueryChange={setPlotSearchQuery}
                        searchResults={plotSearchResults}
                        onSelectPlot={handleSelectPlotFromSearch}
                    />
                    {searchFeedback && (
                        <div className="text-[11px] font-medium text-blue-900 bg-blue-50 px-3 py-1.5 rounded-lg border border-blue-200">
                            {searchFeedback}
                        </div>
                    )}
                </div>
            )}

            <div className="flex-1 flex flex-col-reverse lg:flex-row relative overflow-hidden">
                {/* Map Container (Main View Area).
                    `map-with-sheet` is what lets app.css lift Leaflet's bottom
                    corner above the navigator, and the inset it reads is the
                    same number the route fit reserves, so the attribution and
                    the framed route can never disagree. */}
                <div
                    className={`flex-1 h-full relative ${
                        isEmbedded ? 'map-with-sheet' : 'map-with-sheet'
                    }`}
                    style={
                        ({ '--map-bottom-inset': `${isEmbedded ? cemeteryAdminBottomInset : mapBottomInset}px` } as React.CSSProperties)
                    }
                >
                    {/* Public "Find a loved one" search, pinned to the top of the map.
                        Full width with 12px margins on a phone; from `sm` up it is a
                        centred 528px pill, which keeps it inside the 480–560px band a
                        wide screen wants — any wider and a long suggestion row reads
                        as a page rather than as an attached dropdown. `sm:top-5` lands
                        the pill 84px from the top of the viewport once the fixed
                        64px header is counted, i.e. clear of the header without
                        floating away from it. */}
                    {!isEmbedded && (
                        <LovedOneSearch
                            className="absolute top-3 left-3 right-3 z-30 sm:top-5 sm:left-1/2 sm:right-auto sm:w-full sm:max-w-[33rem] sm:-translate-x-1/2"
                            query={mapSearchQuery}
                            onQueryChange={setMapSearchQuery}
                            onSubmit={handleLovedOneSearch}
                            suggestions={searchSuggestions}
                            isOpen={isDropdownOpen}
                            onOpen={() => setIsDropdownOpen(true)}
                            onSelectSuggestion={handleSelectSuggestion}
                            feedback={searchFeedback}
                            onPointerOutside={() => setIsDropdownOpen(false)}
                            error={searchSuggestionsError}
                            onRetry={runSearchSuggestionsLookup}
                        />
                    )}


                    <MapContainer
                        center={defaultCenter}
                        zoom={19}
                        maxZoom={28}
                        scrollWheelZoom={true}
                        zoomControl={false}
                        className="h-full w-full z-10"
                    >
                        {/* No Leaflet zoomControl: the +/- buttons are replaced by the
                            navigator's own affordances and a native control sits on
                            top of the overlays. Pinch and scroll zoom stay. */}
                        <MapResizer />
                        <ZoomListener onZoom={setZoomLevel} />
                        <MapFlyToController center={flyToCenter} zoom={flyToZoom} bounds={flyToBounds} />

                        {/* Framing the route is deliberately last in priority: the
                            fly-to above answers an explicit selection and runs before
                            any route exists, and this runs once the route arrives. */}
                        <RouteFitController positions={isLiveNavigating ? NO_POSITIONS : polylinePositions} inset={routeFitInset} />

                        {/* Pans for the Directions step pager. No zoom change, so
                            paging a step does not fight the route fit's framing. */}
                        <FocusPointController point={focusPoint} />

                        <TileLayer
                            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                            maxZoom={28}
                            maxNativeZoom={19}
                        />

                        {/* Reference image overlays (read-only) */}
                        {referenceImages.filter((img) => img.visible).map((img) => (
                            <RefImageOverlay key={img.id} image={img} />
                        ))}

                        {/* Block polygons (Cemetery Admin embed — cemetery + blocks views) */}
                        {isEmbedded &&
                            blocks
                                .filter((b) => {
                                    if (!b.polygon_vertices || b.polygon_vertices.length < 3) return false;
                                    if (
                                        selectedCemeteryKey &&
                                        (b.cemetery_id || DEFAULT_CEMETERY_ID) !== selectedCemeteryKey
                                    ) {
                                        return false;
                                    }
                                    return true;
                                })
                                .map((b) => {
                                    const isSel = b.id === selectedBlockId;
                                    const emphasize = isSel || Boolean(selectedCemeteryKey);
                                    return (
                                        <Polygon
                                            key={`block-${b.id}`}
                                            positions={b.polygon_vertices as Array<[number, number]>}
                                            pathOptions={{
                                                color: b.color || '#f59e0b',
                                                weight: isSel ? 3.5 : 2,
                                                fillColor: b.color || '#f59e0b',
                                                fillOpacity: isSel ? 0.22 : emphasize ? 0.12 : 0.05,
                                                dashArray: isSel ? undefined : '6, 6',
                                            }}
                                            eventHandlers={{
                                                click: () => handleSelectBlock(isSel ? null : b.id),
                                            }}
                                        />
                                    );
                                })}

                        {/* Block labels (embed) */}
                        {isEmbedded &&
                            blocks
                                .filter((b) => {
                                    if (b.lat == null || b.lng == null) return false;
                                    if (
                                        selectedCemeteryKey &&
                                        (b.cemetery_id || DEFAULT_CEMETERY_ID) !== selectedCemeteryKey
                                    ) {
                                        return false;
                                    }
                                    return true;
                                })
                                .map((b) => (
                                    <Marker
                                        key={`block-label-${b.id}`}
                                        position={[b.lat as number, b.lng as number]}
                                        icon={L.divIcon({
                                            className: 'block-label-icon',
                                            html: `<div style="transform: translate(-50%, -50%); background: rgba(15,23,42,0.85); color: #fff; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; border: 1px solid ${b.color || '#f59e0b'}; white-space: nowrap; pointer-events: none;">${b.label || b.section || 'Block'}</div>`,
                                            iconSize: [0, 0],
                                        })}
                                        interactive={false}
                                    />
                                ))}

                        {/* Master Perimeter Polygon Overlay (grouped by cemetery_id to avoid crossover lines) */}
                        {(() => {
                            const borderPlots = plots.filter((p) => p.lot_type === 'border');
                            const groupedBorders: { [key: string]: Plot[] } = {};
                            borderPlots.forEach((p) => {
                                const cid = p.cemetery_id || DEFAULT_CEMETERY_ID;
                                if (!groupedBorders[cid]) {
                                    groupedBorders[cid] = [];
                                }
                                groupedBorders[cid].push(p);
                            });

                            return Object.entries(groupedBorders).map(([cid, group]) => {
                                if (group.length >= 3) {
                                    const sorted = orderPlotsByConnectionChain(group, connections);
                                    const coords = sorted.map(
                                        (p) => [p.lat || FALLBACK_PLOT_LAT, p.lng || FALLBACK_PLOT_LNG] as [number, number],
                                    );
                                    const isSelectedBorder =
                                        isEmbedded && selectedCemeteryKey === cid;
                                    return (
                                        <Polygon
                                            key={`border-poly-${cid}`}
                                            positions={coords}
                                            pathOptions={{
                                                color: isSelectedBorder ? '#047857' : '#0d9488',
                                                weight: isSelectedBorder ? 5 : 3,
                                                fillColor: isSelectedBorder ? '#10b981' : '#14b8a6',
                                                fillOpacity: isSelectedBorder ? 0.2 : 0.12,
                                                dashArray: '6, 6',
                                            }}
                                        />
                                    );
                                }
                                return null;
                            });
                        })()}

{/*
                            Walkway network. Drawn from the same
                            path_nodes / path_connections rows the Engineer
                            Workspace edits, via the same helper, scoped to the
                            cemetery in view.

                            ALWAYS drawn. It used to be gated on `showSidebar`, so
                            the network only appeared once a lot was selected,
                            which meant the map opened showing lots with no
                            walkways at all: a visitor could not see that the
                            cemetery was walkable, or where the paths ran, until
                            they had already found someone. The network is now
                            the map's base layer and is there on first paint.

                            Green by default; the segments on a searched route
                            are re-drawn blue by MapRouteOverlay below.
                        */}
                        {walkwayRuns.map((run, index) => (
                            <Polyline
                                key={`walkway-${index}`}
                                positions={run}
                                pathOptions={{
                                    color: WALKWAY_COLOR,
                                    weight: 3.5,
                                    opacity: 0.9,
                                    lineCap: 'round',
                                    lineJoin: 'round',
                                }}
                            />
                        ))}
{/* Lot adjacency — connects lots to the walkway; drawn
                            faint and dashed so it is never mistaken for a route.
                            Gated with the network it belongs to, so a connector
                            never points at a walkway that is not on screen. */}
                        {(isEmbedded || hasWalkwayNetwork) &&
                            (() => {
                                const walkwayIds = scopedPathNodeIds;

                                return connections
                                    .map((conn) => {
                                        const fromPlot = plots.find((p) => p.id === conn.from_plot_id);
                                        const toPlot = plots.find((p) => p.id === conn.to_plot_id);
                                        if (!fromPlot || !toPlot) return null;
                                        if (fromPlot.lot_type === 'border' && toPlot.lot_type === 'border') return null;
                                        // Walkway-to-walkway edges are drawn above.
                                        if (walkwayIds.has(fromPlot.id) && walkwayIds.has(toPlot.id)) return null;

                                        return (
                                            <Polyline
                                                key={`conn-line-${conn.id}`}
                                                positions={[
                                                    [fromPlot.lat || FALLBACK_PLOT_LAT, fromPlot.lng || FALLBACK_PLOT_LNG] as [number, number],
                                                    [toPlot.lat || FALLBACK_PLOT_LAT, toPlot.lng || FALLBACK_PLOT_LNG] as [number, number],
                                                ]}
                                                pathOptions={{
                                                    color: '#94a3b8',
                                                    weight: 1.5,
                                                    dashArray: '3, 6',
                                                    opacity: 0.55,
                                                }}
                                            />
                                        );
                                    })
                                    .filter(Boolean);
                            })()}


                        {/* Gate Markers From Cemetery Entrance Plots */}
                        {plots
                            .filter((p) => p.lot_type === 'entrance')
                            .map((plot) => (
                                <Marker
                                    key={`gate-${plot.id}`}
                                    position={[plot.lat || FALLBACK_PLOT_LAT, plot.lng || FALLBACK_PLOT_LNG]}
                                    icon={gateIcon}
                                >
                                    <Popup>
                                        <div className="text-slate-900 text-xs space-y-0.5">
                                            <div className="font-bold">
                                                {plot.name || 'Main Entrance'}
                                            </div>
                                            <div className="text-slate-500">
                                                {plot.plot_number} • Section {plot.section}
                                            </div>
                                        </div>
                                    </Popup>
                                </Marker>
                            ))}

                        {/* Plot Markers (keep all cemetery assets visible; the searched plot is highlighted separately).
                            Built once by `plotMarkers` above — the filter, the
                            element allocation and the icon cache all sit behind
                            that memo so a keystroke cannot reach them. */}
                        {plotMarkers}

                        {/* Selected / Searched Plot Special Pulsing Highlight Marker */}
                        {selectedPlot &&
                            (() => {
                                const selectedBurialRecord = burials.find((b) => b.plot_id === selectedPlot.id);
                                const selContracts = selectedPlot.occupying_contracts ?? [];
                                const selCDob = selContracts.find(c => c.deceased?.date_of_birth)?.deceased?.date_of_birth;
                                const selCDod = selContracts.find(c => c.deceased?.date_of_death)?.deceased?.date_of_death;

                                const selDobStr = formatDate(selCDob)
                                    || formatDate(selectedBurialRecord?.date_of_birth)
                                    || '—';

                                const selDodStr = formatDate(selCDod)
                                    || formatDate(selectedBurialRecord?.date_of_death)
                                    || '—';

                                const selBurialDateStr = selectedBurialRecord?.burial_date
                                    ? new Date(selectedBurialRecord.burial_date).toLocaleString('en-US', {
                                          dateStyle: 'medium',
                                          timeStyle: 'short',
                                      })
                                    : 'To Be Scheduled';

                                const isSelOccupied =
                                    selectedPlot.computed_status === 'occupied' ||
                                    selectedPlot.computed_status === 'full' ||
                                    Boolean(selectedPlot.occupants?.some(o => o.label !== 'Available') || selectedBurialRecord?.deceased_name);
                                const isSelHasScheduledBurial = !isSelOccupied && Boolean(selectedBurialRecord?.burial_date);

                                return (
                                    <Marker
                                        position={[selectedPlot.lat || FALLBACK_PLOT_LAT, selectedPlot.lng || FALLBACK_PLOT_LNG]}
                                        icon={L.divIcon({
                                            className: 'custom-selected-plot-highlight',
                                            html: `
                      <div style="position: relative; display: flex; align-items: center; justify-content: center;">
                        <div style="position: absolute; width: 48px; height: 48px; border-radius: 50%; background-color: rgba(16, 185, 129, 0.4); animation: ping 1.5s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
                        <div style="position: absolute; width: 36px; height: 36px; border-radius: 50%; border: 3px solid #10b981; background-color: rgba(16, 185, 129, 0.25);"></div>
                        <div style="position: relative; width: 26px; height: 26px; border-radius: 50%; background-color: #047857; border: 2.5px solid white; box-shadow: 0 4px 12px rgba(0,0,0,0.4); display: flex; align-items: center; justify-content: center; color: white; font-size: 12px; font-weight: bold;">📍</div>
                      </div>
                    `,
                                            iconSize: [48, 48],
                                            iconAnchor: [24, 24],
                                        })}
                                    >
                                        <Popup autoPan={false}>
                                            <div className="text-slate-900 font-body text-xs p-1 space-y-1.5 max-w-xs">
                                                <div className="bg-blue-950 text-white rounded-md p-2 shadow-sm border border-blue-800">
                                                    <span className="text-[10px] uppercase font-bold text-blue-400 block tracking-wider">
                                                        {selectedPlot.occupants?.some(o => o.label !== 'Available') && showDeceasedNames
                                                            ? 'Resting Place / Grave'
                                                            : 'Target Lot Location'}
                                                    </span>
                                                    <span className="font-heading italic font-bold text-sm block text-white mt-0.5">
                                                        {showDeceasedNames
                                                            ? (selectedPlot.occupants?.find(o => o.label !== 'Available')?.label) ||
                                                              `Lot #${selectedPlot.plot_number}`
                                                            : `Lot #${selectedPlot.plot_number}`}
                                                    </span>
                                                </div>
                                                <div className="text-slate-700 text-[11px] space-y-1">
                                                    <div>
                                                        <strong className="text-slate-900">Grave Box #:</strong> Lot #
                                                        {selectedPlot.plot_number}
                                                    </div>
                                                    <div>
                                                        <strong className="text-slate-900">Section:</strong> Section{' '}
                                                        {selectedPlot.section}
                                                    </div>
                                                    <div>
                                                        <strong className="text-slate-900">Lot Category:</strong>{' '}
                                                        {selectedPlot.lot_type}
                                                    </div>

                                                    {/* 1. OCCUPIED / FULL (RED): Date of Birth & Death */}
                                                    {isSelOccupied && showOccupied && showDates && (
                                                        <div className="bg-rose-50 border border-rose-200 text-rose-950 p-1.5 rounded text-[11px] mt-1 space-y-0.5">
                                                            <div>
                                                                <strong className="text-rose-900">Born:</strong>{' '}
                                                                {selDobStr}
                                                            </div>
                                                            <div>
                                                                <strong className="text-rose-900">Died:</strong>{' '}
                                                                {selDodStr}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* 2. SCHEDULED BURIAL: Burial Date */}
                                                    {isSelHasScheduledBurial && (
                                                        <div className="bg-amber-50 border border-amber-300 text-amber-950 p-1.5 rounded text-[11px] mt-1 space-y-0.5">
                                                            <strong className="text-amber-900 block font-bold">
                                                                📅 Scheduled Burial:
                                                            </strong>
                                                            <div className="font-semibold text-amber-900">
                                                                {selBurialDateStr}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* 3. AVAILABLE (GREEN): Price */}
                                                    {selectedPlot.computed_status === 'available' &&
                                                        !isSelOccupied &&
                                                        !isSelHasScheduledBurial &&
                                                        showPrices && (
                                                            <div className="font-bold text-blue-700 text-xs mt-1">
                                                                Price: {formatPeso(selectedPlot.price ?? 35000)}
                                                            </div>
                                                        )}
                                                </div>
                                                <div className="pt-1">
                                                    <button
                                                        onClick={() => {
                                                            setFlyToBounds(null);
                                                            setFlyToCenter([
                                                                selectedPlot.lat || FALLBACK_PLOT_LAT,
                                                                selectedPlot.lng || FALLBACK_PLOT_LNG,
                                                            ]);
                                                            setFlyToZoom(28);
                                                        }}
                                                        className="w-full bg-blue-700 hover:bg-blue-800 text-white font-bold py-1.5 px-2 rounded text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-all shadow-sm"
                                                    >
                                                        <Navigation className="w-3 h-3" />
                                                        <span>Re-Calculate Walking Path</span>
                                                    </button>
                                                </div>
                                            </div>
                                        </Popup>
                                    </Marker>
                                );
                            })()}

                        {/* The calculated route: its line plus its starting gate. Lives in
                            named panes so the line sits above ordinary overlays but
                            below the gate marker. The destination end is the
                            pulsing selected-plot highlight above, not a second
                            marker here — one grave gets one pin. */}
                        <MapRouteOverlay
                            positions={polylinePositions}
                            gate={routeGateEndpoint}
                        />

                        {visitorNav.snapshot.watching && (
                            <VisitorLocationLayer
                                snapshot={visitorNav.snapshot}
                                follow={followVisitor}
                                recenterNonce={recenterNonce}
                                onFollowChange={setFollowVisitor}
                            />
                        )}
                    </MapContainer>

                    {/* Top-left dock — Cemetery Admin embed only. The embed is a records
                        browser, so its cemetery/block navigator and its
                        label-only legend stay in the corner they have always
                        used. The public map has no navigator, and its legend
                        moved to the bottom-left corner below: the top of the
                        public map belongs to the search. */}
                    {isEmbedded && (
                        <div
                            onMouseDown={(e) => e.stopPropagation()}
                            onMouseUp={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            className="absolute top-4 left-4 sm:top-6 sm:left-6 z-30 flex flex-col items-start gap-3 pointer-events-auto"
                        >
                            <CemeteriesNavigator
                                cemeteries={cemeteries}
                                plots={plots}
                                blocks={blocks}
                                selectedCemeteryKey={selectedCemeteryKey}
                                selectedBlockId={selectedBlockId}
                                onSelectCemetery={handleSelectCemetery}
                                onSelectBlock={handleSelectBlock}
                            />

                            <LegendChip
                                items={legendItems({
                                    showAvailable,
                                    showOccupied,
                                    isEmbedded,
                                    hasBlocks: blocks.length > 0,
                                })}
                                className="w-56 sm:w-60"
                            />
                        </div>
                    )}

                    {/* LEGEND (public): a horizontal swatch strip in the
                        bottom-left corner, opening upward so the popover stays
                        on screen. It clears the fixed bottom tab bar below `md`
                        by sitting 92px up (the bar's own 84px reservation plus a
                        gap); from `md` the bar is gone and 24px is enough. When
                        the navigator sheet is open it covers this corner — by
                        design: the sheet is the information surface then, and it
                        renders after this chip in the DOM, so it wins. */}
                    {!isEmbedded && (
                        <LegendChip
                            items={legendItems({
                                showAvailable,
                                showOccupied,
                                isEmbedded,
                                hasBlocks: blocks.length > 0,
                            })}
                            popoverAnchor="above"
                            showSwatchStrip
                            className="absolute left-3 bottom-[92px] md:left-6 md:bottom-6 z-30"
                        />
                    )}

                    {!isEmbedded && selectedPlot && (
                        <LocateMeControl
                            snapshot={visitorNav.snapshot}
                            follow={followVisitor}
                            onStart={handleStartVisitorNav}
                            onStop={visitorNav.stop}
                            onRecenter={handleRecenterVisitor}
                            bottomPx={(isDesktop ? 0 : mapBottomInset) + 12}
                            origin={isLiveNavigating ? 'user' : gatePath.steps.length > 0 ? 'entrance' : null}
                        />
                    )}

                    {/* Floating Expand Toggle Button when collapsed. Desktop only:
                    the sheet has its own handle, so this would be a second way of
                    opening the same thing on a phone. */}
                    {!isEmbedded && isDesktop && showSidebar && isSidebarCollapsed && (
                        <button
                            onClick={() => setIsSidebarCollapsed(false)}
                            className="absolute top-4 right-4 sm:top-6 sm:right-6 z-30 bg-blue-800 hover:bg-blue-900 text-white font-bold px-4 py-2.5 rounded-xl shadow-2xl border border-blue-600 flex items-center gap-2 text-xs transition-all cursor-pointer hover:scale-105 active:scale-95 animate-fadeIn"
                            title="Open Pathfinding Navigator"
                        >
                            <Navigation className="w-4 h-4 text-blue-300" />
                            <span>Pathfinding Navigator</span>
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                    )}

                </div>

                {/* The navigator itself. A bottom sheet below lg and a docked
                    panel at lg and above, from one component.

                    It deliberately sits *beside* the map wrapper rather than
                    inside it. As a flex sibling at lg it takes the right-hand
                    `w-96` of the row and the map reflows into what is left —
                    roughly a quarter of a wide screen — instead of being
                    covered, which matters on a map of small, tightly packed
                    plots: a panel over the middle of it hides the very lots the
                    visitor is trying to locate. Inside the wrapper it was a
                    normal-flow child after a full-height map, so on desktop it
                    was laid out below the visible area and clipped away.

                    Below lg it is `absolute inset-x-0`, and the row's own
                    `relative` box is the same rectangle the map fills, so the
                    sheet's anchoring is unchanged by the move. It reports its
                    own height so the attribution above and the route fit below
                    both reserve exactly the right amount. */}
                {!isEmbedded && showSidebar && !isSidebarCollapsed && selectedPlot && navigatorStatus && (
                    <PathfindingNavigator
                        resetKey={selectedPlot.id}
                        title={`Grave Lot #${selectedPlot.plot_number}`}
                        peekLabel={navigatorPeekLabel}
                        lotLabel={navigatorLotLabel}
                        status={navigatorStatus}
                        totalDistance={extendedTotalDistance}
                        displaySteps={displaySteps}
                        details={
                            <NavigatorDetailsTab
                                plot={selectedPlot}
                                burials={burials}
                                selectedDeceasedName={selectedDeceasedName}
                                contractDeceasedName={contractDeceasedName}
                                contractDob={contractDob}
                                contractDod={contractDod}
                                status={navigatorStatus}
                                totalDistance={extendedTotalDistance}
                                showDeceasedNames={showDeceasedNames}
                                showDates={showDates}
                                onSelectOccupant={setSelectedDeceasedName}
                                gateSummary={
                                    isLiveNavigating
                                        ? 'From your location — join the walkway at the amber point'
                                        : gateSummaryLabel
                                          ? `From entrance: ${gateSummaryLabel}`
                                          : null
                                }
                                isLoadingDetail={isSelectedPlotDetailLoading}
                                detailError={selectedPlotDetailError}
                            />
                        }
                        onStepFocus={handleStepFocus}
                        onDownload={handleDownloadOfflineMap}
                        qrSrc={qrSrc}
                        onClose={handleClearSelection}
                        onCollapse={() => setIsSidebarCollapsed(true)}
                        onHeightChange={setMapBottomInsetPx}
                    />
                )}

                {/* The Cemetery Admin embed's own panel. Deliberately unchanged: staff use this map as a
                    records browser, not a wayfinding tool, and the public
                    navigator above replaces it only for visitors. */}
                {isEmbedded && showSidebar && !isSidebarCollapsed && (
                    <div className="w-full lg:w-96 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 p-3 sm:p-4 lg:p-5 flex flex-col justify-between z-20 overflow-y-auto max-h-[40vh] lg:max-h-none shadow-xl animate-fadeIn">
                        <div className="space-y-3 lg:space-y-4">
                            {/* Header + Collapse & Close buttons */}
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <span className="text-[9px] lg:text-[10px] font-bold uppercase tracking-widest text-blue-800 bg-blue-100/80 px-2 py-0.5 rounded border border-blue-300 inline-block">
                                        {isEmbedded ? 'PLOT RECORDS' : 'OFFLINE MEMORIAL PASS'}
                                    </span>
                                    <h2 className="text-base lg:text-xl font-heading italic font-bold text-slate-900 mt-1 truncate">
                                        {isEmbedded
                                            ? `Plot #${selectedPlot?.plot_number ?? ''}`
                                            : 'Pathfinding Navigator'}
                                    </h2>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                    <button
                                        onClick={() => setIsSidebarCollapsed(true)}
                                        className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                                        title="Collapse panel"
                                    >
                                        <ChevronRight className="w-4 h-4 lg:w-5 lg:h-5" />
                                        <span className="hidden lg:inline text-xs font-semibold">Collapse</span>
                                    </button>
                                    <button
                                        onClick={handleClearSelection}
                                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                        title="Close panel"
                                    >
                                        <X className="w-4 h-4 lg:w-5 lg:h-5" />
                                    </button>
                                </div>
                            </div>

                            {/* Deceased Profile Card */}
                            <div className="bg-gradient-to-br from-blue-950 to-slate-900 text-white rounded-2xl p-3 lg:p-4 shadow-md border border-blue-800 space-y-1.5 lg:space-y-2">
                                <div className="flex items-center gap-2 text-blue-400 text-[11px] lg:text-xs font-semibold">
                                    <span>🌹 Deceased Memorial Record</span>
                                </div>
                                <div>
                                    <h3 className="text-base lg:text-lg font-bold font-heading text-white truncate">
                                        {showDeceasedNames
                                            ? selectedDeceasedName ||
                                              contractDeceasedName ||
                                              selectedBurial?.deceased_name ||
                                              selectedPlot?.occupants?.find(o => o.label !== 'Available')?.label ||
                                              (selectedPlot ? `Grave Lot #${selectedPlot.plot_number}` : 'Selected Record')
                                            : selectedPlot
                                              ? `Grave Lot #${selectedPlot.plot_number}`
                                              : 'Selected Record'}
                                    </h3>
                                    {showDates && (() => {
                                        const dob = formatDate(contractDob) || formatDate(selectedBurial?.date_of_birth);
                                        const dod = formatDate(contractDod) || formatDate(selectedBurial?.date_of_death);
                                        if (!dob && !dod) return null;
                                        return (
                                            <div className="text-xs text-blue-200/90 font-medium flex items-center gap-2 mt-1">
                                                <Calendar className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                                                {dob && <span>Born: {dob}</span>}
                                                {dob && dod && <span>•</span>}
                                                {dod && <span>Died: {dod}</span>}
                                            </div>
                                        );
                                    })()}
                                </div>

                                {selectedPlot &&
                                    showDeceasedNames &&
                                    (() => {
                                        const occupantNames = (selectedPlot.occupants?.filter(o => o.label !== 'Available').map(o => o.label) ?? []).filter(
                                            (n) => n && n.trim().length > 0,
                                        );
                                        if (occupantNames.length > 1) {
                                            return (
                                                <div className="mt-2 pt-2 border-t border-blue-800/50">
                                                    <span className="text-[10px] uppercase tracking-wider text-blue-400 font-bold block mb-1">
                                                        Stacked Lot Occupants ({occupantNames.length}):
                                                    </span>
                                                    <div className="space-y-1">
                                                        {occupantNames.map((name, idx) => (
                                                            <button
                                                                key={idx}
                                                                type="button"
                                                                onClick={() => setSelectedDeceasedName(name)}
                                                                className={`w-full text-left text-xs px-2.5 py-1.5 rounded-lg cursor-pointer transition-all flex items-center justify-between border ${
                                                                    selectedDeceasedName === name
                                                                        ? 'bg-blue-800/80 text-white font-bold border-blue-500 shadow-sm'
                                                                        : 'bg-blue-950/40 border-transparent hover:bg-blue-950/80 text-blue-200 hover:text-white'
                                                                }`}
                                                            >
                                                                <span className="truncate">🌹 Level {idx + 1}: {name}</span>
                                                                {selectedDeceasedName === name && (
                                                                    <span className="text-[9px] bg-blue-600 border border-blue-400 px-1.5 py-0.2 rounded font-bold uppercase shrink-0">
                                                                        Active
                                                                    </span>
                                                                )}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            );
                                        }
                                        return null;
                                    })()}

                                <div className="pt-2 border-t border-blue-800/80 flex items-center text-xs">
                                    <div className="flex items-center gap-1.5 text-slate-300 min-w-0">
                                        <MapPin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                                        <span className="truncate">
                                            Himlayan Park • Section {selectedPlot?.section || 'A'} • Lot #
                                            {selectedPlot?.plot_number || 'A-01'}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Plot records (Cemetery Admin embed): contracts, deceased, burials inside this plot */}
                            {isEmbedded && selectedPlot && (
                                <PlotRecordsPanel
                                    plot={selectedPlot}
                                    burials={burials}
                                    onRefresh={async () => {
                                        try {
                                            const res = await window.axios.get('/api/burials');
                                            if (res.data?.success) setBurials(res.data.data ?? []);
                                        } catch {
                                            /* ignore */
                                        }
                                    }}
                                />
                            )}


                            {/* Starting Landmark / Gate */}
                            {(() => {
                                const entrance = findEntrancePlot(cemeteryPlots);
                                return (
                                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 lg:p-3 space-y-0.5">
                                        <label className="block text-[11px] lg:text-xs font-semibold text-slate-700">
                                            Starting Gate / Landmark
                                        </label>
                                        <p className="text-[11px] lg:text-xs text-slate-500">
                                            {entrance
                                                ? `${entrance.name || `Gate ${entrance.plot_number}`} • Section ${entrance.section}`
                                                : 'Walk through the cemetery main walkway'}
                                        </p>
                                    </div>
                                );
                            })()}

                            {/* No walkway route: say so instead of silently
                                rendering nothing and implying "no distance". */}
                            {extendedPathSteps.length === 0 && walkwayRoute.reason && (
                                <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-3 lg:p-4 flex items-start gap-2">
                                    <Navigation className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-amber-700 shrink-0 mt-0.5" />
                                    <div className="min-w-0">
                                        <span className="text-[11px] lg:text-xs font-bold text-amber-900 uppercase tracking-wider block">
                                            Walking Directions Unavailable
                                        </span>
                                        <span className="text-[11px] lg:text-xs text-amber-800">{walkwayRoute.reason}</span>
                                    </div>
                                </div>
                            )}

                            {/* Turn-by-Turn Pathfinding Result */}
                            {extendedTotalDistance !== null && extendedPathSteps.length > 0 && (
                                <div className="bg-blue-50/80 border border-blue-200 rounded-2xl p-3 lg:p-4 space-y-2 lg:space-y-3">
                                    <div className="flex items-center justify-between border-b border-blue-200 pb-2">
                                        <span className="text-[11px] lg:text-xs font-bold text-blue-800 uppercase tracking-wider">
                                            Total Distance
                                        </span>
                                        <span className="text-[13px] lg:text-sm font-bold font-heading text-slate-900">
                                            {extendedTotalDistance} meters
                                        </span>
                                    </div>

                                    <div className="space-y-1.5 lg:space-y-2 max-h-32 lg:max-h-40 overflow-y-auto pr-1">
                                        <span className="text-[11px] font-semibold text-slate-600 block">
                                            Turn-by-Turn Steps:
                                        </span>
                                        {/* Reads `displaySteps`, the condensed route, so the
                                        list is not dozens of identical rows. The `kind`
                                        class lets a later pass style the gate and the
                                        final approach differently without re-deriving
                                        either from the node id. */}
                                        {displaySteps.map((step, idx) => (
                                            <div key={step.nodeId} className="flex items-start gap-2 text-xs text-slate-800">
                                                <div className="w-5 h-5 rounded-full bg-blue-100 border border-blue-300 text-blue-800 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">
                                                    {idx + 1}
                                                </div>
                                                <div>
                                                    <span className="font-semibold">{step.label}</span>
                                                    {step.distanceFromPrevious > 0 && (
                                                        <span className="text-[10px] text-slate-500 block">
                                                            Walk {step.distanceFromPrevious} meters
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default MemorialMapPage;
