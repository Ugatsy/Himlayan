import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LatLng } from './pathNetwork';
import {
    attachToWalkway,
    classifyBoundary,
    composeLiveRoute,
    pointInBoundary,
    sanitizeBoundary,
    type BoundaryPolygon,
    type NodeRoute,
    type WalkwayEdge,
    type WalkwayNode,
} from './visitorNavigation';
import { OUTSIDE_MESSAGE, VisitorNavigator, type NavContext } from './visitorNavigator';

// ~220 m square park; 0.0001° lat ≈ 11 m.
const PARK: BoundaryPolygon = [[[16.524, 121.188], [16.524, 121.19], [16.526, 121.19], [16.526, 121.188]]];
const BOUNDARY = [PARK];
const DEST: LatLng = [16.5256, 121.1896];

// Walkway A—B (north-south) and B—C (east). D—E is a short stub NOT connected to anything.
const NODES: WalkwayNode[] = [
    { id: 'A', lat: 16.5245, lng: 121.1885, isAccessible: true },
    { id: 'B', lat: 16.5255, lng: 121.1885, isAccessible: true },
    { id: 'C', lat: 16.5255, lng: 121.1895, isAccessible: true },
    { id: 'D', lat: 16.5249, lng: 121.18865, isAccessible: true },
    { id: 'E', lat: 16.5251, lng: 121.18865, isAccessible: true },
];
const EDGES: WalkwayEdge[] = [
    { fromId: 'A', toId: 'B' },
    { fromId: 'B', toId: 'C' },
];
const MIDWAY_AB: LatLng = [16.525, 121.18855]; // ~5 m east of A—B, halfway along it

const route = (id: string, total: number): NodeRoute => {
    const n = NODES.find((x) => x.id === id);
    return {
        reachable: true,
        totalDistance: total,
        steps: [
            { nodeId: id, lat: n?.lat ?? 0, lng: n?.lng ?? 0, label: null, distanceFromPrevious: 0 },
            { nodeId: 'C', lat: 16.5255, lng: 121.1895, label: 'End', distanceFromPrevious: total },
        ],
    };
};
const UNREACHABLE: NodeRoute = { reachable: false, totalDistance: 0, steps: [] };

describe('boundary geometry', () => {
    it('honours holes and multiple polygons', () => {
        const hole: LatLng[] = [[16.5248, 121.1888], [16.5248, 121.1892], [16.5252, 121.1892], [16.5252, 121.1888]];
        const other: BoundaryPolygon = [[[16.53, 121.19], [16.53, 121.191], [16.531, 121.191], [16.531, 121.19]]];
        const polys = [[PARK[0], hole], other];
        expect(pointInBoundary([16.5245, 121.1885], polys)).toBe(true);
        expect(pointInBoundary([16.525, 121.189], polys)).toBe(false); // in the hole
        expect(pointInBoundary([16.5305, 121.1905], polys)).toBe(true); // second polygon
        expect(pointInBoundary([16.52, 121.18], polys)).toBe(false);
    });

    it('classifies inside, outside and uncertain near the edge', () => {
        expect(classifyBoundary([16.525, 121.189], 10, BOUNDARY)).toBe('inside');
        expect(classifyBoundary([16.53, 121.189], 10, BOUNDARY)).toBe('outside');
        // ~5.5 m inside the south edge with ±10 m accuracy: could be either side.
        expect(classifyBoundary([16.52405, 121.189], 10, BOUNDARY)).toBe('uncertain');
        // Same spot with ±2 m accuracy is outside the 3 m floor margin → inside.
        expect(classifyBoundary([16.52405, 121.189], 2, BOUNDARY)).toBe('inside');
    });

    it('rejects missing or malformed boundaries', () => {
        expect(sanitizeBoundary(null)).toBeNull();
        expect(sanitizeBoundary([])).toBeNull();
        expect(sanitizeBoundary([[[[1, 2], [3, 4]]]])).toBeNull(); // 2-point ring
        expect(sanitizeBoundary([[[[1, 2], [3, 'x'], [5, 6]]]])).toBeNull();
        expect(sanitizeBoundary(BOUNDARY)).toEqual(BOUNDARY);
    });
});

describe('walkway attachment', () => {
    it('joins midway along a segment rather than at the nearest node', () => {
        const res = attachToWalkway(MIDWAY_AB, NODES, EDGES, BOUNDARY, []);
        expect(res.kind).toBe('ok');
        if (res.kind !== 'ok') return;
        // D—E is not in EDGES, so the A—B segment is first.
        const best = res.candidates[0];
        expect([best.fromId, best.toId]).toEqual(['A', 'B']);
        expect(best.snap[0]).toBeCloseTo(16.525, 6);
        expect(best.snap[1]).toBeCloseTo(121.1885, 6);
        expect(best.connectorM).toBeGreaterThan(4);
        expect(best.connectorM).toBeLessThan(7);
    });

    it('skips inaccessible nodes, reports no walkway, and too far', () => {
        const blocked = NODES.map((n) => (n.id === 'A' ? { ...n, isAccessible: false } : n));
        // A—B is the only walkway near the visitor; with A closed it is not walkable.
        expect(attachToWalkway(MIDWAY_AB, blocked, EDGES, BOUNDARY, []).kind).toBe('too_far');
        expect(attachToWalkway(MIDWAY_AB, NODES, [], BOUNDARY, []).kind).toBe('no_walkway');
        expect(attachToWalkway([16.5242, 121.1898], NODES, EDGES, BOUNDARY, []).kind).toBe('too_far');
    });

    it('refuses a connector that cuts through a block of graves', () => {
        // Visitor 15 m east of A—B with a block polygon in between.
        const visitor: LatLng = [16.525, 121.18864];
        const block: LatLng[] = [[16.5248, 121.18852], [16.5248, 121.1886], [16.5252, 121.1886], [16.5252, 121.18852]];
        expect(attachToWalkway(visitor, NODES, EDGES, BOUNDARY, [block]).kind).toBe('unsafe');
        expect(attachToWalkway(visitor, NODES, EDGES, BOUNDARY, []).kind).toBe('ok');
    });

    it('a virtual start node takes the cheaper end of its segment', () => {
        const res = attachToWalkway(MIDWAY_AB, NODES, EDGES, BOUNDARY, []);
        if (res.kind !== 'ok') throw new Error('expected attachment');
        const att = res.candidates[0];
        const live = composeLiveRoute(att, route('A', 300), route('B', 100));
        expect(live?.steps[0].nodeId).toBe('visitor-start');
        expect(live?.steps[1].nodeId).toBe('B');
        expect(live?.steps[1].distanceFromPrevious).toBeGreaterThan(50); // snap → B ≈ 55 m
        expect(composeLiveRoute(att, UNREACHABLE, UNREACHABLE)).toBeNull();
    });
});

// ---------------------------------------------------------------------------
// Navigator with mocked geolocation
// ---------------------------------------------------------------------------

class FakeGeo {
    success: PositionCallback | null = null;
    error: PositionErrorCallback | null = null;
    watchCalls = 0;
    clearWatch = vi.fn();
    watchPosition = (s: PositionCallback, e?: PositionErrorCallback | null): number => {
        this.watchCalls++;
        this.success = s;
        this.error = e ?? null;
        return 7;
    };
    getCurrentPosition = vi.fn();
    emit(p: LatLng, accuracy = 5, timestamp = Date.now()): void {
        this.success?.({ coords: { latitude: p[0], longitude: p[1], accuracy }, timestamp } as GeolocationPosition);
    }
    fail(code: number): void {
        this.error?.({ code } as GeolocationPositionError);
    }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(fetchImpl?: (id: string, dest: LatLng) => Promise<NodeRoute>, ctx: Partial<NavContext> = {}) {
    const geo = new FakeGeo();
    const fetchRoute = vi.fn((_cem: string, id: string, dest: LatLng) =>
        fetchImpl ? fetchImpl(id, dest) : Promise.resolve(id === 'A' ? route('A', 300) : id === 'B' ? route('B', 100) : UNREACHABLE),
    );
    const nav = new VisitorNavigator({ geolocation: geo as unknown as Geolocation, isSecureContext: true, fetchRoute });
    const context: NavContext = { cemeteryId: 'cem', destination: DEST, boundary: BOUNDARY, nodes: NODES, edges: EDGES, obstacles: [], ...ctx };
    nav.setContext(context);
    return { geo, nav, fetchRoute, context };
}

describe('VisitorNavigator', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('does nothing until started, then routes from inside without sending the position', async () => {
        const { geo, nav, fetchRoute } = setup();
        expect(geo.watchCalls).toBe(0);
        nav.start();
        expect(nav.getSnapshot().status).toBe('requesting');
        geo.emit(MIDWAY_AB);
        await flush();
        const s = nav.getSnapshot();
        expect(s.status).toBe('navigating');
        expect(s.route?.steps[1].nodeId).toBe('B');
        for (const [cem, id, dest] of fetchRoute.mock.calls) {
            expect(cem).toBe('cem');
            expect(['A', 'B']).toContain(id);
            expect(dest).toEqual(DEST); // the lot, never the visitor
        }
    });

    it('outside: no route is generated', async () => {
        const { geo, nav, fetchRoute } = setup();
        nav.start();
        geo.emit([16.53, 121.189]);
        await flush();
        expect(nav.getSnapshot().status).toBe('outside');
        expect(nav.getSnapshot().message).toBe(OUTSIDE_MESSAGE);
        expect(nav.getSnapshot().route).toBeNull();
        expect(fetchRoute).not.toHaveBeenCalled();
    });

    it('a coordinate right on the boundary line is uncertain: no route', async () => {
        const { geo, nav, fetchRoute } = setup();
        nav.start();
        geo.emit([16.52402, 121.1885], 15); // ~2 m inside the south edge, under the 3 m floor
        await flush();
        expect(nav.getSnapshot().status).toBe('uncertain');
        expect(fetchRoute).not.toHaveBeenCalled();
    });

    it('leaving the polygon pauses navigation after confirming readings (drift tolerant)', async () => {
        const { geo, nav } = setup();
        nav.start();
        geo.emit(MIDWAY_AB, 5, Date.now());
        await flush();
        expect(nav.getSnapshot().status).toBe('navigating');
        geo.emit([16.53, 121.1885], 5, Date.now() + 1);
        expect(nav.getSnapshot().status).toBe('navigating'); // one drifting fix does not flip
        geo.emit([16.53, 121.1885], 5, Date.now() + 2);
        expect(nav.getSnapshot().status).toBe('outside');
        expect(nav.getSnapshot().route).toBeNull();
    });

    it('permission denied stops watching and never re-prompts', () => {
        const { geo, nav } = setup();
        nav.start();
        geo.fail(1);
        expect(nav.getSnapshot().status).toBe('denied');
        expect(geo.clearWatch).toHaveBeenCalledWith(7);
        nav.start();
        expect(geo.watchCalls).toBe(1);
    });

    it('unavailable / timeout keeps watching and recovers on the next fix', async () => {
        const { geo, nav } = setup();
        nav.start();
        geo.fail(2);
        expect(nav.getSnapshot().status).toBe('unavailable');
        geo.fail(3);
        expect(nav.getSnapshot().message).toMatch(/too long/);
        geo.emit(MIDWAY_AB);
        await flush();
        expect(nav.getSnapshot().status).toBe('navigating');
    });

    it('unsupported browser and insecure context never call geolocation', () => {
        const fetchRoute = vi.fn();
        const noGeo = new VisitorNavigator({ geolocation: undefined, isSecureContext: true, fetchRoute });
        noGeo.start();
        expect(noGeo.getSnapshot().status).toBe('unavailable');
        const geo = new FakeGeo();
        const insecure = new VisitorNavigator({ geolocation: geo as unknown as Geolocation, isSecureContext: false, fetchRoute });
        insecure.start();
        expect(insecure.getSnapshot().message).toMatch(/https/);
        expect(geo.watchCalls).toBe(0);
    });

    it('stale and out-of-order readings are ignored; lost signal pauses', async () => {
        const { geo, nav } = setup();
        nav.start();
        geo.emit(MIDWAY_AB, 5, Date.now() - 60_000); // stale
        expect(nav.getSnapshot().status).toBe('requesting');
        expect(nav.getSnapshot().position).toBeNull();
        const t = Date.now();
        geo.emit(MIDWAY_AB, 5, t + 10);
        await flush();
        expect(nav.getSnapshot().status).toBe('navigating');
        geo.emit([16.53, 121.1885], 5, t + 5); // older than the last accepted fix
        geo.emit([16.53, 121.1885], 5, t + 6);
        expect(nav.getSnapshot().status).toBe('navigating');
        vi.advanceTimersByTime(30_000);
        expect(nav.getSnapshot().status).toBe('low_accuracy');
        expect(nav.getSnapshot().route).toBeNull();
    });

    it('±64 m inside: routes from the reported position, marked approximate', async () => {
        const { geo, nav } = setup();
        nav.start();
        const t = Date.now();
        geo.emit(MIDWAY_AB, 64, t);
        await flush();
        let s = nav.getSnapshot();
        expect(s.status).toBe('navigating');
        expect(s.accuracy).toBe(64); // the layer draws the ±64 m circle from this
        expect(s.message).toMatch(/^Approximate start — .*±64 m/);
        // The displayed route starts at the user: origin = the reported fix, first step =
        // the virtual node on A—B next to it (connector ≤ maxConnectM, never widened).
        expect(s.routeOrigin).toEqual(MIDWAY_AB);
        const start = s.route?.steps[0];
        expect(start?.nodeId).toBe('visitor-start');
        expect(start?.lat).toBeCloseTo(MIDWAY_AB[0], 6);
        expect(start?.lng).toBeCloseTo(121.1885, 6);
        expect(s.route?.attachment.connectorM).toBeLessThan(7);
        expect(s.route?.steps[1].nodeId).toBe('B'); // then along the walkway, not straight to the lot
        // Accuracy improves on the spot: same route, the approximate note goes away.
        geo.emit(MIDWAY_AB, 6, t + 1);
        s = nav.getSnapshot();
        expect(s.status).toBe('navigating');
        expect(s.message).not.toMatch(/Approximate/);
    });

    it('±64 m inside but far from any walkway: entrance fallback, snapping distance not widened', async () => {
        const { geo, nav, fetchRoute } = setup();
        nav.start();
        geo.emit([16.525, 121.189], 64); // park centre, ~53 m from the nearest walkway
        await flush();
        const s = nav.getSnapshot();
        expect(s.status).toBe('no_route');
        expect(s.message).toMatch(/No mapped walkway within 30 m.*directions from the entrance/);
        expect(s.route).toBeNull();
        expect(fetchRoute).not.toHaveBeenCalled();
    });

    it('±64 m outside the polygon: entrance directions', () => {
        const { geo, nav } = setup();
        nav.start();
        geo.emit([16.53, 121.1885], 64);
        expect(nav.getSnapshot().status).toBe('outside');
        expect(nav.getSnapshot().message).toBe(OUTSIDE_MESSAGE);
    });

    it('outside → inside switches to the user origin; inside → outside back to the entrance', async () => {
        const { geo, nav } = setup();
        nav.start();
        const t = Date.now();
        geo.emit([16.53, 121.1885], 5, t);
        expect(nav.getSnapshot().status).toBe('outside');
        expect(nav.getSnapshot().message).toMatch(/^Outside cemetery — showing directions from the entrance\./);
        geo.emit(MIDWAY_AB, 5, t + 1);
        expect(nav.getSnapshot().status).toBe('outside'); // one fix is not enough to flip
        geo.emit(MIDWAY_AB, 5, t + 2);
        await flush();
        expect(nav.getSnapshot().status).toBe('navigating');
        geo.emit([16.53, 121.1885], 5, t + 3);
        geo.emit([16.53, 121.1885], 5, t + 4);
        expect(nav.getSnapshot().status).toBe('outside');
        expect(nav.getSnapshot().route).toBeNull();
    });

    it('accuracy getting worse never drops the route to the entrance', async () => {
        const { geo, nav } = setup();
        nav.start();
        const t = Date.now();
        geo.emit(MIDWAY_AB, 5, t);
        await flush();
        geo.emit(MIDWAY_AB, 80, t + 1);
        const s = nav.getSnapshot();
        expect(s.status).toBe('navigating');
        expect(s.route).not.toBeNull();
        expect(s.message).toMatch(/^Approximate start — .*±80 m/);
    });

    it('missing boundary disables the feature', () => {
        const { geo, nav, fetchRoute } = setup(undefined, { boundary: null });
        nav.start();
        geo.emit(MIDWAY_AB);
        expect(nav.getSnapshot().status).toBe('no_boundary');
        expect(fetchRoute).not.toHaveBeenCalled();
    });

    it('nearby but disconnected path: falls through to the next connected segment', async () => {
        // D—E is nearest and connected only to itself; the server says unreachable.
        const edges = [...EDGES, { fromId: 'D', toId: 'E' }];
        const { geo, nav } = setup(undefined, { edges });
        nav.start();
        geo.emit([16.525, 121.1886]);
        await flush();
        const s = nav.getSnapshot();
        expect(s.status).toBe('navigating');
        expect([s.route?.attachment.fromId, s.route?.attachment.toId]).toEqual(['A', 'B']);
    });

    it('no connected route at all: honest message, no straight line', async () => {
        const { geo, nav } = setup(() => Promise.resolve(UNREACHABLE));
        nav.start();
        geo.emit(MIDWAY_AB);
        await flush();
        expect(nav.getSnapshot().status).toBe('no_route');
        expect(nav.getSnapshot().route).toBeNull();
    });

    it('no safe connection to the walkway', async () => {
        const block: LatLng[] = [[16.5248, 121.18852], [16.5248, 121.1886], [16.5252, 121.1886], [16.5252, 121.18852]];
        const { geo, nav, fetchRoute } = setup(undefined, { obstacles: [block] });
        nav.start();
        geo.emit([16.525, 121.18864]);
        await flush();
        expect(nav.getSnapshot().status).toBe('no_route');
        expect(nav.getSnapshot().message).toMatch(/safe way/);
        expect(fetchRoute).not.toHaveBeenCalled();
    });

    it('small movements do not refetch; routes are cached per node', async () => {
        const { geo, nav, fetchRoute } = setup();
        nav.start();
        const t = Date.now();
        geo.emit(MIDWAY_AB, 5, t);
        await flush();
        geo.emit([16.52502, 121.18855], 5, t + 1); // ~2 m
        geo.emit([16.5251, 121.18855], 5, t + 2); // ~11 m: re-evaluated locally
        await flush();
        expect(fetchRoute).toHaveBeenCalledTimes(2);
        expect(nav.getSnapshot().status).toBe('navigating');
    });

    it('destination change: same cemetery re-routes; another cemetery re-validates its boundary first', async () => {
        const { geo, nav, fetchRoute, context } = setup();
        nav.start();
        geo.emit(MIDWAY_AB);
        await flush();
        nav.setContext({ ...context, destination: [16.5246, 121.1895] });
        await flush();
        expect(nav.getSnapshot().status).toBe('navigating');
        expect(fetchRoute.mock.calls.at(-1)?.[2]).toEqual([16.5246, 121.1895]);

        nav.setContext({ ...context, cemeteryId: 'other', boundary: 'loading' });
        expect(nav.getSnapshot().status).toBe('checking');
        expect(nav.getSnapshot().route).toBeNull();
        nav.setContext({ ...context, cemeteryId: 'other', boundary: [[[[16.6, 121.2], [16.6, 121.21], [16.61, 121.21]]]] });
        expect(nav.getSnapshot().status).toBe('outside');
    });

    it('stop clears the watcher and position, and a late route result is discarded', async () => {
        let resolve: (r: NodeRoute) => void = () => undefined;
        const { geo, nav } = setup(() => new Promise((r) => (resolve = r)));
        nav.start();
        geo.emit(MIDWAY_AB);
        nav.stop();
        resolve(route('B', 100));
        await flush();
        const s = nav.getSnapshot();
        expect(geo.clearWatch).toHaveBeenCalledWith(7);
        expect(s.status).toBe('idle');
        expect(s.position).toBeNull();
        expect(s.route).toBeNull();
        expect(s.watching).toBe(false);
    });
});
