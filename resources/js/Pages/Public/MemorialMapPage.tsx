import React, { useCallback, useEffect, useState, useMemo, useRef } from 'react';
import { usePage } from '@inertiajs/react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, Polygon, useMap, ZoomControl } from 'react-leaflet';
import L from 'leaflet';
import { Navbar } from '@/Components/Public/Navbar';
import EmbedMapToolbar, { type MapBlockRow } from '@/Components/Map/EmbedMapToolbar';
import CemeteriesNavigator from '@/Components/Map/CemeteriesNavigator';
import PlotRecordsPanel from '@/Components/Map/PlotRecordsPanel';
import { Plot, PathStep, PathNode, Burial, PlotConnection, ReferenceImage, CemeteryMap } from '@/types';
import { incrementMapUsageCount } from '@/utils/mapUsageTracker';
import { buildWalkwayRuns } from '@/lib/pathNetwork';
import {
    DEFAULT_CEMETERY_ID,
    DEFAULT_MAP_CENTER,
    FALLBACK_PLOT_LAT,
    FALLBACK_PLOT_LNG,
    DEFAULT_MAP_ZOOM,
    FOCUS_ZOOM_LEVEL,
    pixelsPerMeter,
} from '@/constants/geo';
import {
    MapPin,
    Navigation,
    ArrowRight,
    Search,
    Download,
    X,
    Calendar,
    ChevronUp,
    ChevronDown,
    ChevronRight,
    ChevronLeft,
} from 'lucide-react';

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

/** Read-only reference image overlay for the public map. */
const RefImageOverlay = ({ image }: { image: ReferenceImage }) => {
    const map = useMap();
    useEffect(() => {
        if (!image.visible) return;
        const lat = image.center_lat;
        const lng = image.center_lng;
        const halfW = (image.width_m || 100) / 2;
        const halfH = (image.height_m || 100) / 2;
        const metersPerDegLat = 111320;
        const metersPerDegLng = 111320 * Math.cos((lat * Math.PI) / 180);
        const dLat = halfH / metersPerDegLat;
        const dLng = halfW / metersPerDegLng;
        const bounds = L.latLngBounds([lat - dLat, lng - dLng], [lat + dLat, lng + dLng]);
        const url = image.image_path.startsWith('http')
            ? image.image_path
            : `/storage/${image.image_path}`;
        const overlay = L.imageOverlay(url, bounds, {
            opacity: (image.opacity ?? 50) / 100,
            interactive: false,
        });
        overlay.addTo(map);
        return () => { overlay.remove(); };
    }, [map, image]);
    return null;
};

// Default real-world footprint (meters) per lot type, mirroring the engineer workspace.
const defaultMeterSize = (lotType: Plot['lot_type']): { w: number; h: number } => {
    if (lotType === 'path' || lotType === 'border' || lotType === 'entrance') return { w: 2, h: 2 };
    if (lotType === 'block') return { w: 30, h: 20 };
    return { w: 2.5, h: 3 };
};

// Custom Colored Markers / DivIcons for plots matching legend box
const createPlotIcon = (plot: Plot, zoomLevel: number = 16, showAvailable: boolean = true, showOccupied: boolean = true) => {
    const { computed_status, lot_type: lotType, lot_view: lotView, width, height, rotation, capacity } = plot;
    const status = computed_status;
    let color = showAvailable ? '#00c853' : '#94a3b8'; // Green (available) or neutral gray
    if (status === 'occupied' && showOccupied) color = '#ff1744'; // Red
    else if (status === 'full' && showOccupied) color = '#f59e0b'; // Amber

    // Width/height are real-world meters; scale to screen px at the plot's
    // latitude so the footprint stays geographically accurate when zooming.
    const scale = pixelsPerMeter(plot.lat ?? FALLBACK_PLOT_LAT, zoomLevel);

    const baseW = width || defaultMeterSize(lotType).w;
    const baseH = height || defaultMeterSize(lotType).h;
    const r = rotation || 0;

    let w = baseW * scale;
    let h = baseH * scale;

    // Keep path, border, and entrance nodes tappable on small screens.
    if (lotType === 'path' || lotType === 'border' || lotType === 'entrance') {
        w = Math.max(w, 10);
        h = Math.max(h, 10);
    }

    const styleStr = `width: ${w}px; height: ${h}px; transform: rotate(${r}deg);`;

    // lot_view is the single source of truth for burial lot visuals.
    // lot_type is only used for infrastructure markers (path/border/entrance)
    // which have no lot_view.
    const view = lotView ?? lotType;

    if (lotType === 'entrance') {
        const entW = Math.max(w, 24);
        const entH = Math.max(h, 24);
        const entStyle = `width: ${entW}px; height: ${entH}px; transform: rotate(${r}deg);`;
        return L.divIcon({
            className: 'custom-plot-marker',
            html: `<div style="background-color: #0d9488; border-radius: 50%; border: 2.5px solid #f59e0b; box-shadow: 0 0 10px #f59e0b, 0 0 5px #0d9488; cursor: pointer; display: flex; align-items: center; justify-content: center; ${entStyle}" title="${(plot.name || 'Main Entrance Node').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M18 20V6a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v14"/>
          <path d="M2 20h20"/>
          <path d="M14 12v.01"/>
        </svg>
      </div>`,
            iconSize: [entW, entH],
            iconAnchor: [entW / 2, entH / 2],
        });
    } else if (lotType === 'path') {
        return L.divIcon({
            className: 'custom-plot-marker',
            html: `<div style="background-color: #14b8a6; border-radius: 50%; border: 2.5px solid #0f766e; box-shadow: 0 0 8px #14b8a6; cursor: pointer; ${styleStr}"></div>`,
            iconSize: [w, h],
            iconAnchor: [w / 2, h / 2],
        });
    } else if (lotType === 'border') {
        return L.divIcon({
            className: 'custom-plot-marker',
            html: `<div style="background-color: #10b981; border-radius: 50%; border: 2.5px solid #047857; box-shadow: 0 0 8px #10b981; cursor: pointer; ${styleStr}"></div>`,
            iconSize: [w, h],
            iconAnchor: [w / 2, h / 2],
        });
    } else if (view === 'apartment') {
        // Show the number of stack positions, not deceased capacity.
        const stackLabel = plot.stacks_count != null ? String(plot.stacks_count) : '';
        return L.divIcon({
            className: 'custom-plot-marker',
            html: `<div style="background-color: ${color}; border: 2px solid white; border-radius: 3px; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 10px; color: white; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}">${stackLabel}</div>`,
            iconSize: [w, h],
            iconAnchor: [w / 2, h / 2],
        });
    } else if (view === 'ground') {
        return L.divIcon({
            className: 'custom-plot-marker',
            html: `<div style="background-color: ${color}; border: 2px solid white; border-radius: 3px; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}"><div style="width: 6px; height: 6px; border: 1.5px solid white; transform: rotate(45deg);"></div></div>`,
            iconSize: [w, h],
            iconAnchor: [w / 2, h / 2],
        });
    } else {
        // single / default — standard rectangle
        return L.divIcon({
            className: 'custom-plot-marker',
            html: `<div style="background-color: ${color}; border: 2px solid white; border-radius: 2px; box-shadow: 0 0 8px ${color}; cursor: pointer; ${styleStr}"></div>`,
            iconSize: [w, h],
            iconAnchor: [w / 2, h / 2],
        });
    }
};

const gateIcon = L.divIcon({
    className: 'custom-gate-marker',
    html: `<div style="background-color: #3b82f6; width: 18px; height: 18px; border-radius: 4px; border: 2px solid white; display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: 10px; shadow: 0 0 10px #3b82f6;">G</div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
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
        const res = await window.axios.get('/api/pathfinding/find-path', {
            params: {
                cemetery_id: cemeteryId,
                from: start.id,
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

    const steps: PathStep[] = route.steps.map((step, index) => ({
        ...step,
        label:
            index === 0
                ? `Start at ${gateLabel || step.label || 'the gate'}`
                : `Continue along the pathway to ${step.label || 'the next node'}`,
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
    /** Staff embed (/rcc/map): no public Navbar, fill layout content area. */
    const isEmbedded = url.startsWith('/rcc');

    const mapVisibility = props.mapVisibility;
    const showPrices = mapVisibility?.prices?.enabled ?? true;
    const showDeceasedNames = mapVisibility?.deceased_names?.enabled ?? true;
    const showDates = mapVisibility?.dates?.enabled ?? true;
    const showAvailable = mapVisibility?.available?.enabled ?? true;
    const showBurialSchedule = mapVisibility?.burial_schedule?.enabled ?? true;
    const showOccupied = mapVisibility?.occupied?.enabled ?? true;

    const [plots, setPlots] = useState<Plot[]>([]);
    const [pathNodes, setPathNodes] = useState<PathNode[]>([]);
    const [pathConnections, setPathConnections] = useState<PathConnectionRow[]>([]);
    const [burials, setBurials] = useState<Burial[]>([]);
    const [connections, setConnections] = useState<PlotConnection[]>([]);
    const [referenceImages, setReferenceImages] = useState<ReferenceImage[]>([]);
    const [selectedPlot, setSelectedPlot] = useState<Plot | null>(null);
    const [zoomLevel, setZoomLevel] = useState(19);
    const [isLegendOpen, setIsLegendOpen] = useState(true);
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

    // Map Pan / Zoom FlyTo
    const [flyToCenter, setFlyToCenter] = useState<[number, number] | null>(null);
    const [flyToZoom, setFlyToZoom] = useState<number>(19);
    const [flyToBounds, setFlyToBounds] = useState<[[number, number], [number, number]] | null>(null);

    // Search Loved One state (public map only)
    const [mapSearchQuery, setMapSearchQuery] = useState('');
    const [selectedDeceasedName, setSelectedDeceasedName] = useState<string | null>(null);
    const [searchFeedback, setSearchFeedback] = useState<string | null>(null);
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    // RCC embed: plot search + cemetery/block navigation state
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
     */
    const selectPlotInCemetery = useCallback(
        (plot: Plot | null) => {
            setSelectedPlot(plot);
            setSelectedCemeteryKey(resolveActiveCemetery(plot));
        },
        [resolveActiveCemetery],
    );

    // The cemetery currently in view. Derived from the selected plot, so the
    // public flow never asks the visitor to pick a cemetery: search a name, pick
    // the person, and the record's own cemetery_id decides what is drawn.
    //
    // The explicit `selectedCemeteryKey` is only a fallback for when no plot is
    // selected — that is the RCC embed's own cemetery navigation. Either way it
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

    const cemeteryPath = useMemo(() => {
        if (!selectedPlot) return { steps: [], totalDistance: 0 };
        return buildCemeteryPathSteps(selectedPlot, walkwayRoute, routeGateLabel);
    }, [selectedPlot, walkwayRoute, routeGateLabel]);

    const pathSteps = cemeteryPath.steps;
    const totalDistance = cemeteryPath.totalDistance;

    // Walking path steps already include routing to the target plot via the
    // cemetery's saved walkway network.
    const extendedPathSteps = pathSteps;
    const extendedTotalDistance = totalDistance;

    // Close dropdown on click outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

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
     * Every deceased whose name contains `query`, across all cemeteries.
     *
     * Shared by the suggestion dropdown and the search submit so both see the
     * same candidate set — previously the submit path stopped at the first hit,
     * which silently picked an arbitrary cemetery when a name exists in two
     * parks. A name is matched per plot, so two people with the same name in
     * different cemeteries produce two separate, individually selectable results.
     */
    const findDeceasedMatches = useCallback((queryText: string, plotList: Plot[]): DeceasedMatch[] => {
        const query = queryText.trim().toLowerCase();
        if (!query) return [];

        const results: DeceasedMatch[] = [];
        const seenPlotIds = new Set<string>();

        plotList.forEach((p) => {
            if (seenPlotIds.has(p.id)) return;

            for (const contract of p.occupying_contracts ?? []) {
                const fullName = contract.deceased?.full_name;
                if (!fullName || !fullName.toLowerCase().includes(query)) continue;

                seenPlotIds.add(p.id);
                results.push({
                    id: `plot-deceased-${p.id}-${contract.id}`,
                    name: fullName,
                    plotNumber: p.plot_number,
                    section: p.section,
                    type: 'deceased',
                    plot: p,
                    dateStr: undefined,
                });
                break;
            }
        });

        return results;
    }, []);

    // The suggestion dropdown reads the shared matcher.
    const searchSuggestions = useMemo(
        () => findDeceasedMatches(mapSearchQuery, plots).slice(0, 8),
        [findDeceasedMatches, mapSearchQuery, plots],
    );

const handleSelectSuggestion = (suggestion: {
        name: string;
        plot: Plot;
        section: string;
        plotNumber: string;
        type?: 'deceased' | 'plot';
    }) => {
        setMapSearchQuery(suggestion.name);
        setIsDropdownOpen(false);

        // Selecting a person also activates that person's cemetery, which is
        // what scopes the walkway network and the boundary highlight.
        selectPlotInCemetery(suggestion.plot);
        if (suggestion.type === 'deceased') {
            setSelectedDeceasedName(suggestion.name);
        } else {
            setSelectedDeceasedName(null);
        }
        const pLat = suggestion.plot.lat || FALLBACK_PLOT_LAT;
        const pLng = suggestion.plot.lng || FALLBACK_PLOT_LNG;
        setFlyToBounds(null);
        setFlyToCenter([pLat, pLng]);
        setFlyToZoom(24);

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

    /** Plots after optional block filter (RCC Blocks tab). */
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
                return (p.occupying_contracts ?? []).some((c) => {
                    const name = c.deceased?.full_name?.toLowerCase() ?? '';
                    const contractNo = c.contract_number?.toLowerCase() ?? '';
                    const status = c.status?.toLowerCase() ?? '';
                    return name.includes(q) || contractNo.includes(q) || status.includes(q);
                });
            })
            .slice(0, 8);
    }, [plotSearchQuery, plots, blocks]);

    /** Sync the cemetery/block navigation to a plot's hierarchy without moving the map. */
    const syncNavToPlot = (plot: Plot) => {
        selectPlotInCemetery(plot);
        setSelectedBlockId(plot.block_id ?? null);
    };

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

    const handleOpenPlotOnMap = (plot: Plot) => {
        syncNavToPlot(plot);
        setSelectedDeceasedName(null);
        setIsSidebarCollapsed(false);
    };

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
        return null;
    }, [selectedPlotContracts]);

    /** First DOB from contracts → deceased_records. */
    const contractDob = useMemo(() => {
        for (const c of selectedPlotContracts) {
            if (c.deceased?.date_of_birth) return c.deceased.date_of_birth;
        }
        return null;
    }, [selectedPlotContracts]);

    /** First DOD from contracts → deceased_records. */
    const contractDod = useMemo(() => {
        for (const c of selectedPlotContracts) {
            if (c.deceased?.date_of_death) return c.deceased.date_of_death;
        }
        return null;
    }, [selectedPlotContracts]);

    const showSidebar = Boolean(selectedPlot);

    const handleClearSelection = () => {
        // Clearing the selection releases the active cemetery, which makes the
        // scoped walkway list empty again rather than reverting to every park.
        selectPlotInCemetery(null);
        setSelectedDeceasedName(null);
        setSearchFeedback(null);
        setMapSearchQuery('');
    };

    const handleDownloadOfflineMap = () => {
        if (!selectedPlot) return;

        const deceasedName =
            selectedDeceasedName ||
            selectedBurial?.deceased_name ||
            selectedPlot?.occupants?.find(o => o.label !== 'Available')?.label ||
            `Lot #${selectedPlot.plot_number}`;

        // Border polygon (placement-order chain)
        const borderPlots = cemeteryPlots.filter((p) => p.lot_type === 'border');
        const borderCoords = orderPlotsByConnectionChain(borderPlots, cemeteryConnections).map((p) => [
            p.lat || selectedPlot.lat || FALLBACK_PLOT_LAT,
            p.lng || selectedPlot.lng || FALLBACK_PLOT_LNG,
        ]);

        // Entrance node
        const entrance = findEntrancePlot(cemeteryPlots);

        // Walking path to the deceased box (from the computed route)
        const pathCoords = extendedPathSteps
            .map((s) => [s.lat, s.lng] as [number, number]);

        const targetCoords: [number, number] = [
            selectedPlot.lat || FALLBACK_PLOT_LAT,
            selectedPlot.lng || FALLBACK_PLOT_LNG,
        ];

        const safeName = (name: string) =>
            name.replace(/[<>&"']/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[ch] as string));

        const escJs = (val: unknown) =>
            JSON.stringify(val).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

        const borderJson = escJs(borderCoords);
        const pathJson = escJs(pathCoords);
        const targetJson = escJs([targetCoords[0], targetCoords[1]]);
        const entranceJson = entrance
            ? escJs([entrance.lat || targetCoords[0], entrance.lng || targetCoords[1]])
            : 'null';
        const nameJson = escJs(deceasedName);
        const targetNumberJson = escJs(`Lot #${selectedPlot.plot_number}`);
        const sectionJson = escJs(`Section ${selectedPlot.section}`);
        const targetStatus = selectedPlot.computed_status;
        const targetColor =
            targetStatus === 'available'
                ? showAvailable ? '#00c853' : '#94a3b8'
                : targetStatus === 'full'
                    ? showOccupied ? '#f59e0b' : (showAvailable ? '#00c853' : '#94a3b8')
                    : showOccupied ? '#ff1744' : (showAvailable ? '#00c853' : '#94a3b8');
        const colorJson = escJs(targetColor);

        const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Himlayan Memorial Park - Offline Map</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"><\/script>
  <style>
    html, body, #map { height: 100%; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
    #map { z-index: 1; }
    .header { position: absolute; top: 12px; left: 12px; right: 12px; z-index: 1000; background: rgba(6,78,59,0.95); color: #fff; border-radius: 14px; padding: 12px 16px; box-shadow: 0 6px 18px rgba(0,0,0,0.25); pointer-events: none; }
    .header h1 { margin: 0; font-size: 15px; letter-spacing: 0.3px; }
    .header p { margin: 3px 0 0; font-size: 11px; color: #a7f3d0; }
    .legend { position: absolute; bottom: 18px; left: 12px; z-index: 1000; background: rgba(255,255,255,0.95); border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 14px; font-size: 11px; color: #0f172a; box-shadow: 0 4px 14px rgba(0,0,0,0.12); }
    .legend div { display: flex; align-items: center; gap: 8px; margin: 4px 0; }
    .dot { width: 12px; height: 12px; border-radius: 50%; display: inline-block; }
    .swatch { width: 12px; height: 12px; border-radius: 2px; display: inline-block; }
  </style>
</head>
<body>
  <div class="header">
    <h1>🏛️ Himlayan Memorial Park — Offline Map</h1>
    <p>${safeName(deceasedName)} • ${safeName(selectedPlot.section ? `Section ${selectedPlot.section}` : '')} • ${safeName(`Lot #${selectedPlot.plot_number}`)}</p>
  </div>
  <div id="map"></div>
  <div class="legend">
    <div><span class="swatch" style="background:${safeName(targetColor)}; border:1px solid #fff;"></span> <strong>${safeName(deceasedName)}</strong> Grave Box</div>
    ${entrance ? '<div><span class="dot" style="background:#0d9488; border:2px solid #f59e0b;"></span> Entrance</div>' : ''}
    ${borderCoords.length >= 3 ? '<div><span class="swatch" style="background:#14b8a6;"></span> Cemetery Border</div>' : ''}
    ${pathCoords.length >= 2 ? '<div><span style="width:16px; height:4px; background:#059669; border-radius:2px; display:inline-block;"></span> Walking Path</div>' : ''}
  </div>
  <script>
    (function () {
      var border = ${borderJson};
      var path = ${pathJson};
      var target = ${targetJson};
      var entrance = ${entranceJson};
      var name = ${nameJson};
      var lotNumber = ${targetNumberJson};
      var section = ${sectionJson};
      var color = ${colorJson};

      var points = [];
      if (target) points.push(L.latLng(target[0], target[1]));
      if (entrance) points.push(L.latLng(entrance[0], entrance[1]));
      if (border.length >= 3) border.forEach(function (c) { points.push(L.latLng(c[0], c[1])); });
      if (path.length >= 2) path.forEach(function (c) { points.push(L.latLng(c[0], c[1])); });

      var map = L.map('map');
      if (points.length > 0) {
        map.fitBounds(L.latLngBounds(points).pad(0.15));
      } else {
        map.setView(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM);
      }

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 24,
        maxNativeZoom: 19
      }).addTo(map);

      if (border.length >= 3) {
        L.polygon(border, { color: '#0d9488', weight: 3, fillColor: '#14b8a6', fillOpacity: 0.12, dashArray: '6, 6' }).addTo(map);
      }

      if (entrance) {
        var entranceIcon = L.divIcon({
          className: '',
          html: '<div style="background-color:#0d9488; border-radius:50%; border:2.5px solid #f59e0b; box-shadow:0 0 10px #f59e0b, 0 0 5px #0d9488; width:22px; height:22px; display:flex; align-items:center; justify-content:center;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 20V6a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v14"/><path d="M2 20h20"/><path d="M14 12v.01"/></svg></div>',
          iconSize: [22, 22],
          iconAnchor: [11, 11]
        });
        L.marker(entrance, { icon: entranceIcon }).addTo(map).bindPopup('<strong>Entrance</strong><br/>Start your walk here.');
      }

      if (path.length >= 2) {
        L.polyline(path, { color: '#059669', weight: 6, opacity: 0.95, dashArray: '8, 8' }).addTo(map);
      }

      if (target) {
        var boxIcon = L.divIcon({
          className: '',
          html: '<div style="background-color:' + color + '; border:2px solid #ffffff; border-radius:3px; width:26px; height:34px; box-shadow:0 0 12px ' + color + ';"></div>',
          iconSize: [26, 34],
          iconAnchor: [13, 17]
        });
        var m = L.marker(target, { icon: boxIcon, zIndexOffset: 1000 }).addTo(map);
        m.bindPopup('<strong>' + name + '</strong><br/>' + section + '<br/>' + lotNumber);
        m.openPopup();
      }
    })();
  <\/script>
</body>
</html>`;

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
                    window.axios.get('/api/reference-images').catch(() => ({ data: { success: false, data: [] } })),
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

                // RCC embed: pin the initial view to the cemetery border
                // (default cemetery first, else the first saved boundary).
                if (isEmbedded && !didInitialPinRef.current) {
                    didInitialPinRef.current = true;
                    const target =
                        loadedCemeteries.find((c) => (c.cemetery_id || c.id) === DEFAULT_CEMETERY_ID) ??
                        loadedCemeteries[0];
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
                        // No cemetery map records — frame every border node instead.
                        const allBorders = loadedPlots
                            .filter((p) => p.lot_type === 'border' && p.lat != null && p.lng != null)
                            .map((p) => [p.lat as number, p.lng as number] as [number, number]);
                        if (allBorders.length >= 2) {
                            setFlyToBounds(boundsFromPoints(allBorders));
                            setFlyToCenter(null);
                        }
                    }
                }

                // Check if query params specify search (public loved-one deep links)
                const searchQueryParam =
                    searchParams.get('search') || searchParams.get('q') || searchParams.get('query');

                if (searchQueryParam && !isEmbedded) {
                    setMapSearchQuery(searchQueryParam);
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
            setFlyToZoom(25);
        },
        [selectPlotInCemetery],
    );

    const executeDeceasedSearch = async (queryText: string, plotList: Plot[] = plots) => {
        if (!queryText || !queryText.trim()) return;
        if (!isEmbedded) {
            await incrementMapUsageCount();
        }

        const matches = findDeceasedMatches(queryText, plotList);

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
            setMapSearchQuery(queryText);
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

    const polylinePositions: [number, number][] = extendedPathSteps.map((step) => [step.lat, step.lng]);

    // Deep link from a lot's "Get Directions" button: /map?toLat=&toLng=
    // Selects the nearest lot so the walkway route above is computed for it.
    const deepLinkLat = searchParams.get('toLat');
    const deepLinkLng = searchParams.get('toLng');
    const deepLinkHandledRef = useRef(false);

    useEffect(() => {
        if (deepLinkHandledRef.current || plots.length === 0) return;

        const lat = Number(deepLinkLat);
        const lng = Number(deepLinkLng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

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
        setFlyToCenter([nearest.lat as number, nearest.lng as number]);
        setFlyToZoom(FOCUS_ZOOM_LEVEL);
    }, [deepLinkLat, deepLinkLng, plots, searchParams, selectPlotInCemetery]);

    const defaultCenter: [number, number] = DEFAULT_MAP_CENTER;

    return (
        <div
            className={`bg-slate-50 text-slate-900 font-body flex flex-col overflow-hidden ${
                isEmbedded ? 'h-full' : 'min-h-screen pt-20 h-screen'
            }`}
        >
            {!isEmbedded && <Navbar />}

            {isEmbedded && (
                <div className="flex flex-col gap-2 px-4 py-2.5 border-b border-slate-200 bg-white shrink-0">
                    <div className="flex items-center justify-between gap-3">
                        <div>
                            <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">View only</span>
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
                        <div className="text-[11px] font-medium text-emerald-900 bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-200">
                            {searchFeedback}
                        </div>
                    )}
                </div>
            )}

            <div className="flex-1 flex flex-col-reverse lg:flex-row relative overflow-hidden">
                {/* Map Container (Main View Area) */}
                <div className="flex-1 h-full relative">
                    {/* Bottom Center Search Bar Overlay — public "Find a loved one" only */}
                    {!isEmbedded && (
                    <div
                        className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 w-full max-w-xl px-4 pointer-events-auto"
                        ref={dropdownRef}
                    >
                        <form
                            onSubmit={handleLovedOneSearch}
                            className="w-full bg-white/95 backdrop-blur-md rounded-full px-2 py-2 flex items-center gap-2 shadow-2xl border border-slate-200/90"
                        >
                            <Search className="w-5 h-5 text-emerald-800 ml-3 shrink-0" />
                            <input
                                type="text"
                                value={mapSearchQuery}
                                onChange={(e) => {
                                    setMapSearchQuery(e.target.value);
                                    setIsDropdownOpen(true);
                                }}
                                onFocus={() => setIsDropdownOpen(true)}
                                placeholder="Find a loved one (e.g. Maria, Santos)..."
                                className="w-full bg-transparent text-slate-900 placeholder-slate-500 text-sm font-body focus:outline-none px-2 font-medium appearance-none border-none"
                            />
                            <button
                                type="submit"
                                className="bg-emerald-700 hover:bg-emerald-800 text-white rounded-full p-3 font-semibold shadow-md transition-transform hover:scale-105 shrink-0 cursor-pointer"
                            >
                                <ArrowRight className="w-4 h-4" />
                            </button>
                        </form>

                        {/* Auto-suggest Dropdown Filter (Opens upwards above bottom search bar) */}
                        {isDropdownOpen && mapSearchQuery.trim() !== '' && (
                            <div className="absolute left-4 right-4 bottom-full mb-2 bg-white border border-slate-200/90 rounded-2xl shadow-2xl z-50 overflow-y-auto max-h-64 divide-y divide-slate-100 text-left animate-fadeIn">
                                {searchSuggestions.length > 0 ? (
                                    searchSuggestions.map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() => handleSelectSuggestion(item)}
                                            className="w-full px-4 py-3 hover:bg-emerald-50/70 flex items-center justify-between transition-colors group cursor-pointer"
                                        >
                                            <div>
                                                <div className="text-xs font-bold text-slate-900 group-hover:text-emerald-800 flex items-center gap-2">
                                                    <span>{item.name}</span>
                                                    {item.type === 'deceased' && (
                                                        <span className="text-[9px] bg-emerald-100 text-emerald-800 border border-emerald-300 px-1.5 py-0.2 rounded font-semibold uppercase">
                                                            Deceased
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-[11px] text-slate-500 mt-0.5 font-medium flex items-center gap-1">
                                                    <MapPin className="w-3 h-3 text-emerald-600 inline shrink-0" />
                                                    <span>Himlayan Memorial Park • Section {item.section}</span>
                                                    {item.dateStr && ` (${item.dateStr})`}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-1 text-xs font-semibold text-emerald-700 group-hover:text-emerald-800">
                                                <span>Locate on Map</span>
                                                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                                            </div>
                                        </button>
                                    ))
                                ) : (
                                    <div className="p-4 text-center text-xs text-slate-500 italic">
                                        No matching records found for "{mapSearchQuery}". Try a first or last name like "Maria" or "Santos".
                                    </div>
                                )}
                            </div>
                        )}

                        {searchFeedback && (
                            <div className="text-xs font-medium text-emerald-900 bg-white/95 backdrop-blur-md px-4 py-2 rounded-xl border border-emerald-200 shadow-lg mt-2 text-center animate-fadeIn">
                                {searchFeedback}
                            </div>
                        )}
                    </div>
                    )}

                    <MapContainer
                        center={defaultCenter}
                        zoom={19}
                        maxZoom={28}
                        scrollWheelZoom={true}
                        zoomControl={false}
                        className="h-full w-full z-10"
                    >
                        <ZoomControl position="bottomright" />
                        <ZoomListener onZoom={setZoomLevel} />
                        <MapFlyToController center={flyToCenter} zoom={flyToZoom} bounds={flyToBounds} />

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

                        {/* Block polygons (RCC embed — cemetery + blocks views) */}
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

{/* Walkway network — drawn from the same path_nodes / path_connections rows
                            the Engineer Workspace edits, via the same helper,
                            scoped to the cemetery in view. */}
                        {walkwayRuns.map((run, index) => (
                            <Polyline
                                key={`walkway-${index}`}
                                positions={run}
                                pathOptions={{
                                    color: '#14b8a6',
                                    weight: 3.5,
                                    opacity: 0.9,
                                    lineCap: 'round',
                                    lineJoin: 'round',
                                }}
                            />
                        ))}
{/* Lot adjacency — connects lots to the walkway; drawn
                            faint and dashed so it is never mistaken for a route. */}
                        {(() => {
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

                        {/* Plot Markers (keep all cemetery assets visible; the searched plot is highlighted separately) */}
                        {(isEmbedded && selectedBlockId ? blockFilteredPlots : plots)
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
                            .map((plot) => {
                                const pLat = plot.lat || FALLBACK_PLOT_LAT;
                                const pLng = plot.lng || FALLBACK_PLOT_LNG;

                                return (
                                    <Marker
                                        key={plot.id}
                                        position={[pLat, pLng]}
                                        icon={createPlotIcon(plot, zoomLevel, showAvailable, showOccupied)}
                                        interactive={isEmbedded}
                                        eventHandlers={
                                            isEmbedded
                                                ? {
                                                      click: () => handleOpenPlotOnMap(plot),
                                                      contextmenu: (e: L.LeafletMouseEvent) => {
                                                          L.DomEvent.stopPropagation(e.originalEvent);
                                                          handleOpenPlotOnMap(plot);
                                                      },
                                                  }
                                                : undefined
                                        }
                                    />
                                );
                            })}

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
                                                <div className="bg-emerald-950 text-white rounded-md p-2 shadow-sm border border-emerald-800">
                                                    <span className="text-[10px] uppercase font-bold text-emerald-400 block tracking-wider">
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
                                                    {isSelHasScheduledBurial && showBurialSchedule && (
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
                                                            <div className="font-bold text-emerald-700 text-xs mt-1">
                                                                Price: ₱
                                                                {selectedPlot.price?.toLocaleString() || '35,000'}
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
                                                        className="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-1.5 px-2 rounded text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-all shadow-sm"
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

                        {/* Calculated A* Polyline Path */}
                        {polylinePositions.length > 0 && (
                            <Polyline
                                positions={polylinePositions}
                                pathOptions={{ color: '#059669', weight: 6, opacity: 0.95, dashArray: '8, 8' }}
                            />
                        )}
                    </MapContainer>

                    {/* Floating Top Left Legend Box (Copied from Engineer Workspace) */}
                    <div
                        onMouseDown={(e) => e.stopPropagation()}
                        onMouseUp={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        className="absolute top-4 left-4 sm:top-6 sm:left-6 z-30 flex flex-col items-start gap-3 pointer-events-auto"
                    >
                        {isEmbedded && (
                            <CemeteriesNavigator
                                cemeteries={cemeteries}
                                plots={plots}
                                blocks={blocks}
                                selectedCemeteryKey={selectedCemeteryKey}
                                selectedBlockId={selectedBlockId}
                                onSelectCemetery={handleSelectCemetery}
                                onSelectBlock={handleSelectBlock}
                            />
                        )}

                        <div className="bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-xl w-56 sm:w-60 overflow-hidden text-slate-900 transition-all">
                            {/* Header */}
                            <div
                                onClick={() => setIsLegendOpen(!isLegendOpen)}
                                className="px-4 py-3 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-colors border-b border-slate-200/80 select-none"
                            >
                                <span className="font-heading text-base font-semibold text-slate-900 tracking-tight">
                                    Legend:
                                </span>
                                {isLegendOpen ? (
                                    <ChevronUp className="w-5 h-5 text-slate-800 stroke-[2.2]" />
                                ) : (
                                    <ChevronDown className="w-5 h-5 text-slate-800 stroke-[2.2]" />
                                )}
                            </div>

                            {/* Legend Content */}
                            {isLegendOpen && (
                                <div className="divide-y divide-slate-100 text-xs sm:text-sm font-body max-h-64 overflow-y-auto">
                                    {/* Available */}
                                    <div className="px-4 py-2.5 flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <span className="text-slate-900 font-bold">•</span>
                                            <span className="text-slate-800 font-medium">Available</span>
                                        </div>
                                        <div className={`w-4 h-5 rounded-[2px] shadow-2xs ${showAvailable ? 'bg-[#00c853]' : 'bg-[#94a3b8]'}`} />
                                    </div>

                                    {/* Occupied */}
                                    {showOccupied && (
                                        <div className="px-4 py-2.5 flex items-center justify-between">
                                            <div className="flex items-center gap-2">
                                                <span className="text-slate-900 font-bold">•</span>
                                                <span className="text-slate-800 font-medium">Occupied</span>
                                            </div>
                                            <div className="w-4 h-5 bg-[#ff1744] rounded-[2px] shadow-2xs" />
                                        </div>
                                    )}

                                    {/* Apartment Type */}
                                    <div className="px-4 py-2.5 flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <span className="text-slate-900 font-bold">•</span>
                                            <span className="text-slate-800 font-medium">Apartment Type</span>
                                        </div>
                                        <div className="w-5 h-6 border-2 border-slate-900 rounded-[3px] bg-white flex items-center justify-center font-bold text-xs text-slate-900">
                                            2
                                        </div>
                                    </div>

                                    {/* Ground Type */}
                                    <div className="px-4 py-2.5 flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <span className="text-slate-900 font-bold">•</span>
                                            <span className="text-slate-800 font-medium">Ground Type</span>
                                        </div>
                                        <div className="w-5 h-6 border-2 border-slate-900 rounded-[3px] bg-white flex items-center justify-center">
                                            <div className="w-2.5 h-2.5 border-[1.5px] border-slate-900 rotate-45" />
                                        </div>
                                    </div>

                                    {/* Entrance Node */}
                                    <div className="px-4 py-2.5 flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <span className="text-slate-900 font-bold">•</span>
                                            <span className="text-slate-800 font-medium">Entrance Node</span>
                                        </div>
                                        <div className="w-5 h-5 rounded-full border-2 border-amber-500 bg-teal-600 shadow-2xs flex items-center justify-center shrink-0">
                                            <svg
                                                width="10"
                                                height="10"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="#ffffff"
                                                strokeWidth="2.5"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                            >
                                                <path d="M18 20V6a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v14" />
                                                <path d="M2 20h20" />
                                            </svg>
                                        </div>
                                    </div>

                                    {/* Path */}
                                    <div className="px-4 py-2.5 flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <span className="text-slate-900 font-bold">•</span>
                                            <span className="text-slate-800 font-medium">Path</span>
                                        </div>
                                        <div className="w-5 h-5 rounded-full border-2 border-teal-700 bg-teal-500 shadow-2xs" />
                                    </div>

                                    {/* Border */}
                                    <div className="px-4 py-2.5 flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <span className="text-slate-900 font-bold">•</span>
                                            <span className="text-slate-800 font-medium">Border</span>
                                        </div>
                                        <div className="w-5 h-5 rounded-full border-2 border-emerald-700 bg-emerald-500 shadow-2xs" />
                                    </div>

                                    {/* Block (RCC embed) */}
                                    {isEmbedded && blocks.length > 0 && (
                                        <div className="px-4 py-2.5 flex items-center justify-between">
                                            <div className="flex items-center gap-2">
                                                <span className="text-slate-900 font-bold">•</span>
                                                <span className="text-slate-800 font-medium">Block</span>
                                            </div>
                                            <div className="w-5 h-4 border-2 border-dashed border-amber-500 bg-amber-200/40 rounded-[2px] shadow-2xs" />
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Floating Expand Toggle Button when collapsed */}
                    {showSidebar && isSidebarCollapsed && (
                        <button
                            onClick={() => setIsSidebarCollapsed(false)}
                            className="absolute top-4 right-4 sm:top-6 sm:right-6 z-30 bg-emerald-800 hover:bg-emerald-900 text-white font-bold px-4 py-2.5 rounded-xl shadow-2xl border border-emerald-600 flex items-center gap-2 text-xs transition-all cursor-pointer hover:scale-105 active:scale-95 animate-fadeIn"
                            title="Open Pathfinding Navigator"
                        >
                            <Navigation className="w-4 h-4 text-emerald-300" />
                            <span>Pathfinding Navigator</span>
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                    )}
                </div>

                {/* Right Side Repurposed Control Panel (Only appears when a plot or deceased name is searched / selected) */}
                {showSidebar && !isSidebarCollapsed && (
                    <div className="w-full lg:w-96 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 p-6 flex flex-col justify-between z-20 overflow-y-auto max-h-[50vh] lg:max-h-none shadow-xl animate-fadeIn">
                        <div className="space-y-5">
                            {/* Header + Collapse & Close buttons */}
                            <div className="flex items-start justify-between">
                                <div>
                                    <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded border border-emerald-300">
                                        {isEmbedded ? 'PLOT RECORDS' : 'OFFLINE MEMORIAL PASS'}
                                    </span>
                                    <h2 className="text-xl font-heading italic font-bold text-slate-900 mt-1">
                                        {isEmbedded
                                            ? `Plot #${selectedPlot?.plot_number ?? ''}`
                                            : 'Pathfinding Navigator'}
                                    </h2>
                                </div>
                                <div className="flex items-center gap-1">
                                    <button
                                        onClick={() => setIsSidebarCollapsed(true)}
                                        className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                                        title="Collapse panel"
                                    >
                                        <ChevronRight className="w-5 h-5" />
                                        <span className="hidden sm:inline text-xs font-semibold">Collapse</span>
                                    </button>
                                    <button
                                        onClick={handleClearSelection}
                                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                        title="Close panel"
                                    >
                                        <X className="w-5 h-5" />
                                    </button>
                                </div>
                            </div>

                            {/* Deceased Profile Card */}
                            <div className="bg-gradient-to-br from-emerald-950 to-slate-900 text-white rounded-2xl p-4 shadow-md border border-emerald-800 space-y-2">
                                <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
                                    <span>🌹 Deceased Memorial Record</span>
                                </div>
                                <div>
                                    <h3 className="text-lg font-bold font-heading text-white">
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
                                            <div className="text-xs text-emerald-200/90 font-medium flex items-center gap-2 mt-1">
                                                <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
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
                                                <div className="mt-2 pt-2 border-t border-emerald-800/50">
                                                    <span className="text-[10px] uppercase tracking-wider text-emerald-400 font-bold block mb-1">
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
                                                                        ? 'bg-emerald-800/80 text-white font-bold border-emerald-500 shadow-sm'
                                                                        : 'bg-emerald-950/40 border-transparent hover:bg-emerald-950/80 text-emerald-200 hover:text-white'
                                                                }`}
                                                            >
                                                                <span className="truncate">🌹 Level {idx + 1}: {name}</span>
                                                                {selectedDeceasedName === name && (
                                                                    <span className="text-[9px] bg-emerald-600 border border-emerald-400 px-1.5 py-0.2 rounded font-bold uppercase shrink-0">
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

                                <div className="pt-2 border-t border-emerald-800/80 flex items-center justify-between text-xs">
                                    <div className="flex items-center gap-1.5 text-slate-300">
                                        <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                        <span>
                                            Himlayan Park • Section {selectedPlot?.section || 'A'} • Lot #
                                            {selectedPlot?.plot_number || 'A-01'}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Plot records (RCC embed): contracts, deceased, burials inside this plot */}
                            {isEmbedded && selectedPlot && (
                                <PlotRecordsPanel plot={selectedPlot} burials={burials} />
                            )}

                            {/* QR Code Card — public visitors only */}
                            {!isEmbedded && (
                            <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-4 flex flex-col items-center text-center space-y-3">
                                <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm">
                                    <img
                                        src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(
                                            window.location.origin +
                                                '/map?search=' +
                                                encodeURIComponent(
                                                        selectedDeceasedName ||
                                                        selectedBurial?.deceased_name ||
                                                        selectedPlot?.occupants?.find(o => o.label !== 'Available')?.label ||
                                                        `Lot #${selectedPlot?.plot_number || 'A-01'}`,
                                                ) +
                                                '&download=1',
                                        )}&color=064e3b`}
                                        alt="Download Offline Map QR Code"
                                        className="w-36 h-36 rounded-lg"
                                    />
                                </div>
                                <div>
                                    <span className="text-xs font-bold text-slate-900 block">Offline Map QR</span>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                        Scan with your camera to download an offline map of this grave location.
                                    </p>
                                </div>
                                <button
                                    onClick={handleDownloadOfflineMap}
                                    className="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md hover:scale-[1.02]"
                                >
                                    <Download className="w-4 h-4" />
                                    <span>Download Offline Map</span>
                                </button>
                            </div>
                            )}

                            {/* Starting Landmark / Gate */}
                            {(() => {
                                const entrance = findEntrancePlot(cemeteryPlots);
                                return (
                                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                                        <label className="block text-xs font-semibold text-slate-700">
                                            Starting Gate / Landmark
                                        </label>
                                        <p className="text-xs text-slate-500">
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
                                <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 flex items-start gap-2.5">
                                    <Navigation className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                                    <div>
                                        <span className="text-xs font-bold text-amber-900 uppercase tracking-wider block">
                                            Walking Directions Unavailable
                                        </span>
                                        <span className="text-xs text-amber-800">{walkwayRoute.reason}</span>
                                    </div>
                                </div>
                            )}

                            {/* Turn-by-Turn Pathfinding Result */}
                            {extendedTotalDistance !== null && extendedPathSteps.length > 0 && (
                                <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-4 space-y-3">
                                    <div className="flex items-center justify-between border-b border-emerald-200 pb-2">
                                        <span className="text-xs font-bold text-emerald-800 uppercase tracking-wider">
                                            Total Distance
                                        </span>
                                        <span className="text-sm font-bold font-heading text-slate-900">
                                            {extendedTotalDistance} meters
                                        </span>
                                    </div>

                                    <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                                        <span className="text-[11px] font-semibold text-slate-600 block">
                                            Turn-by-Turn Steps:
                                        </span>
                                        {extendedPathSteps.map((step, idx) => (
                                            <div key={idx} className="flex items-start gap-2 text-xs text-slate-800">
                                                <div className="w-5 h-5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-800 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">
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
