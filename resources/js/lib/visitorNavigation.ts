/**
 * "Navigate from my location" — the pure geometry half.
 *
 * Everything here is `[lat, lng]` (see pathNetwork.ts). The boundary arrives from
 * `GET /api/pathfinding/boundary` already converted from GeoJSON by the server.
 * The visitor's position never leaves the browser: this module decides inside /
 * outside and which walkway to join locally, and the server is only ever asked
 * for routes between saved node ids and the destination lot.
 */
import type { PathStep } from '@/types';
import { haversineMeters, projectOntoSegment, type LatLng } from '@/lib/pathNetwork';

/**
 * Named thresholds. Phone GPS is typically 5-15 m outdoors under open sky, so:
 *   - maxAccuracyM 25: worse than this the dot can sit on the wrong walkway, so
 *     the live route is still drawn but labelled an approximate start.
 *   - maxReadingAgeMs 15 s: an older fix (cached or delayed) is not "where you
 *     are now".
 *   - maxConnectM 30: farther than this from any mapped walkway we do not draw
 *     a connector at all.
 *   - onWalkwayM 3: within GPS noise of the walkway line, the visitor is treated
 *     as standing on it (no connector obstacle test).
 *   - rerouteDistanceM 8: movement smaller than this is drift, not walking.
 *   - boundaryMinMarginM 3 / boundaryConfirmReadings 2: a reported coordinate
 *     within 3 m of the boundary is "uncertain", and a confirmed
 *     inside/outside state only flips after 2 agreeing readings.
 */
export const LOCATION_THRESHOLDS = {
    maxAccuracyM: 25,
    maxReadingAgeMs: 15_000,
    maxConnectM: 30,
    onWalkwayM: 3,
    rerouteDistanceM: 8,
    boundaryMinMarginM: 3,
    boundaryConfirmReadings: 2,
    maxCandidateSegments: 3,
} as const;

export type Thresholds = { [K in keyof typeof LOCATION_THRESHOLDS]: number };

/** One polygon: outer ring first, then holes. Rings are open (no repeated closing point). */
export type BoundaryPolygon = LatLng[][];

/** Drop anything that is not a finite ring of 3+ points; null when nothing usable remains. */
export function sanitizeBoundary(raw: unknown): BoundaryPolygon[] | null {
    if (!Array.isArray(raw)) return null;
    const polygons: BoundaryPolygon[] = [];
    for (const poly of raw) {
        if (!Array.isArray(poly) || poly.length === 0) return null;
        const rings: LatLng[][] = [];
        for (const ring of poly) {
            if (!Array.isArray(ring) || ring.length < 3) return null;
            const pts: LatLng[] = [];
            for (const p of ring) {
                if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
                pts.push([Number(p[0]), Number(p[1])]);
            }
            rings.push(pts);
        }
        polygons.push(rings);
    }
    return polygons.length > 0 ? polygons : null;
}

/** Even-odd ray cast, same formula as CemeteryBoundaryService::pointInRing. */
export function pointInRing([lat, lng]: LatLng, ring: LatLng[]): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [latI, lngI] = ring[i];
        const [latJ, lngJ] = ring[j];
        if (latI > lat !== latJ > lat && lng < ((lngJ - lngI) * (lat - latI)) / (latJ - latI) + lngI) {
            inside = !inside;
        }
    }
    return inside;
}

/** Inside some polygon's outer ring and none of that polygon's holes. */
export function pointInBoundary(point: LatLng, polygons: BoundaryPolygon[]): boolean {
    return polygons.some(([outer, ...holes]) => pointInRing(point, outer) && !holes.some((h) => pointInRing(point, h)));
}

function ringEdges(ring: LatLng[]): Array<[LatLng, LatLng]> {
    return ring.map((p, i) => [p, ring[(i + 1) % ring.length]]);
}

function allEdges(polygons: BoundaryPolygon[]): Array<[LatLng, LatLng]> {
    return polygons.flatMap((poly) => poly.flatMap(ringEdges));
}

/** Meters from `point` to the nearest boundary edge (outer rings and holes). */
export function distanceToBoundaryMeters(point: LatLng, polygons: BoundaryPolygon[]): number {
    let best = Infinity;
    for (const [a, b] of allEdges(polygons)) {
        best = Math.min(best, haversineMeters(point, projectOntoSegment(point, a, b)));
    }
    return best;
}

export type BoundaryReading = 'inside' | 'outside' | 'uncertain';

/**
 * Where a fix is, honestly. Closer to an edge than the fix's own accuracy means
 * the true position could be on either side, so it is 'uncertain' — the polygon
 * is never widened to let a borderline fix count as inside.
 */
export function classifyBoundary(
    point: LatLng,
    accuracyM: number,
    polygons: BoundaryPolygon[],
    t: Thresholds = LOCATION_THRESHOLDS,
): BoundaryReading {
    const margin = Math.max(accuracyM, t.boundaryMinMarginM);
    if (distanceToBoundaryMeters(point, polygons) < margin) return 'uncertain';
    return pointInBoundary(point, polygons) ? 'inside' : 'outside';
}

/** Do segments AB and CD properly cross (not merely touch at an endpoint)? */
export function segmentsCross(a: LatLng, b: LatLng, c: LatLng, d: LatLng): boolean {
    const o = (p: LatLng, q: LatLng, r: LatLng) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const d1 = o(c, d, a);
    const d2 = o(c, d, b);
    const d3 = o(a, b, c);
    const d4 = o(a, b, d);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

export interface WalkwayNode {
    id: string;
    lat: number;
    lng: number;
    isAccessible: boolean;
}

export interface WalkwayEdge {
    fromId: string;
    toId: string;
}

/** A place the visitor can join the walkway: a temporary virtual node on edge A–B. */
export interface WalkwayAttachment {
    fromId: string;
    toId: string;
    from: LatLng;
    to: LatLng;
    /** The virtual start node, on the segment. */
    snap: LatLng;
    /** Visitor → snap, meters. */
    connectorM: number;
    onWalkway: boolean;
}

export type AttachmentResult =
    | { kind: 'ok'; candidates: WalkwayAttachment[] }
    | { kind: 'no_walkway' | 'too_far' | 'unsafe' };

/**
 * Is the straight connector from the visitor to the walkway something we may
 * draw? Uses the only obstacle data the map has: the cemetery boundary (with
 * holes) and block polygons (grave areas). Grave lots are points with no
 * footprint, so they cannot be tested individually.
 */
export function connectorIsSafe(
    from: LatLng,
    to: LatLng,
    boundary: BoundaryPolygon[],
    obstacles: LatLng[][],
): boolean {
    if (!pointInBoundary(from, boundary) || !pointInBoundary(to, boundary)) return false;
    if (allEdges(boundary).some(([a, b]) => segmentsCross(from, to, a, b))) return false;
    const mid: LatLng = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    return !obstacles.some(
        (poly) =>
            pointInRing(from, poly) ||
            pointInRing(mid, poly) ||
            ringEdges(poly).some(([a, b]) => segmentsCross(from, to, a, b)),
    );
}

/**
 * Candidate walkway segments to join, nearest first, each with its virtual
 * start node. Only edges whose both endpoints are accessible are considered —
 * the same rule PathfindingService::graph() applies. Nothing is written back.
 */
export function attachToWalkway(
    point: LatLng,
    nodes: WalkwayNode[],
    edges: WalkwayEdge[],
    boundary: BoundaryPolygon[],
    obstacles: LatLng[][],
    t: Thresholds = LOCATION_THRESHOLDS,
): AttachmentResult {
    const byId = new Map(nodes.filter((n) => n.isAccessible).map((n) => [n.id, n]));
    const near: WalkwayAttachment[] = [];
    let anyEdge = false;
    for (const e of edges) {
        const a = byId.get(e.fromId);
        const b = byId.get(e.toId);
        if (!a || !b || a.id === b.id) continue;
        anyEdge = true;
        const from: LatLng = [a.lat, a.lng];
        const to: LatLng = [b.lat, b.lng];
        const snap = projectOntoSegment(point, from, to);
        const connectorM = haversineMeters(point, snap);
        if (connectorM > t.maxConnectM) continue;
        near.push({ fromId: a.id, toId: b.id, from, to, snap, connectorM, onWalkway: connectorM <= t.onWalkwayM });
    }
    if (!anyEdge) return { kind: 'no_walkway' };
    if (near.length === 0) return { kind: 'too_far' };
    near.sort((x, y) => x.connectorM - y.connectorM);
    const safe = near.filter((c) => c.onWalkway || connectorIsSafe(point, c.snap, boundary, obstacles));
    if (safe.length === 0) return { kind: 'unsafe' };
    return { kind: 'ok', candidates: safe.slice(0, t.maxCandidateSegments) };
}

export interface NodeRoute {
    steps: PathStep[];
    totalDistance: number;
    reachable: boolean;
}

export interface LiveRoute {
    attachment: WalkwayAttachment;
    steps: PathStep[];
    totalDistance: number;
}

/**
 * A* with a virtual start node on edge A–B is exactly min(|snap→A| + route(A),
 * |snap→B| + route(B)), so the server's A* is reused from both real endpoints and
 * the virtual node only ever exists in this calculation.
 */
export function composeLiveRoute(
    attachment: WalkwayAttachment,
    fromA: NodeRoute | null,
    fromB: NodeRoute | null,
): LiveRoute | null {
    const options = [
        { route: fromA, leg: haversineMeters(attachment.snap, attachment.from) },
        { route: fromB, leg: haversineMeters(attachment.snap, attachment.to) },
    ].filter((o): o is { route: NodeRoute; leg: number } => !!o.route && o.route.reachable && o.route.steps.length > 0);
    if (options.length === 0) return null;
    const best = options.reduce((x, y) => (y.leg + y.route.totalDistance < x.leg + x.route.totalDistance ? y : x));
    const [first, ...rest] = best.route.steps;
    const steps: PathStep[] = [
        { nodeId: 'visitor-start', lat: attachment.snap[0], lng: attachment.snap[1], label: null, distanceFromPrevious: 0 },
        { ...first, distanceFromPrevious: Math.round(best.leg) },
        ...rest,
    ];
    return { attachment, steps, totalDistance: Math.round(best.leg + best.route.totalDistance) };
}
