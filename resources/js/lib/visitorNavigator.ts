/**
 * "Navigate from my location" — the stateful half: geolocation watch, reading
 * filtering, boundary hysteresis and route requests. No React, so it is tested
 * with a mocked `Geolocation` (visitorNavigator.test.ts); `useVisitorNavigation`
 * only subscribes to it.
 *
 * Privacy: positions live in this object only. `fetchRoute` is called with a
 * saved walkway node id and the destination lot's coordinates — never with the
 * visitor's position.
 */
import { haversineMeters, type LatLng } from '@/lib/pathNetwork';
import {
    LOCATION_THRESHOLDS,
    attachToWalkway,
    classifyBoundary,
    composeLiveRoute,
    type BoundaryPolygon,
    type BoundaryReading,
    type LiveRoute,
    type NodeRoute,
    type Thresholds,
    type WalkwayEdge,
    type WalkwayNode,
} from '@/lib/visitorNavigation';

export type NavStatus =
    | 'idle'
    | 'requesting'
    | 'checking'
    | 'ready'
    | 'navigating'
    | 'outside'
    | 'uncertain'
    | 'low_accuracy'
    | 'denied'
    | 'unavailable'
    | 'no_boundary'
    | 'no_route';

export const OUTSIDE_MESSAGE =
    'Outside cemetery — showing directions from the entrance. You must be inside this cemetery to navigate from your location.';

export interface NavContext {
    cemeteryId: string;
    destination: LatLng;
    /** 'loading' while the boundary request is pending; null = none saved / invalid. */
    boundary: BoundaryPolygon[] | null | 'loading';
    nodes: WalkwayNode[];
    edges: WalkwayEdge[];
    /** Block polygons of this cemetery — areas a connector must not cut through. */
    obstacles: LatLng[][];
}

export interface NavSnapshot {
    status: NavStatus;
    message: string;
    position: LatLng | null;
    accuracy: number | null;
    /** Where the shown route was computed from (the connector's validated start). */
    routeOrigin: LatLng | null;
    route: LiveRoute | null;
    /** Permission was refused; the action stays disabled for this page. */
    denied: boolean;
    watching: boolean;
}

export interface NavDeps {
    geolocation: Geolocation | undefined;
    isSecureContext: boolean;
    /** Server A* from a saved node to the destination. Rejects on transport failure. */
    fetchRoute: (cemeteryId: string, fromNodeId: string, destination: LatLng) => Promise<NodeRoute>;
    now?: () => number;
    thresholds?: Thresholds;
}

const IDLE: NavSnapshot = {
    status: 'idle',
    message: 'Use your location to get directions from where you are standing.',
    position: null,
    accuracy: null,
    routeOrigin: null,
    route: null,
    denied: false,
    watching: false,
};

const STALE_CHECK_MS = 5_000;

export class VisitorNavigator {
    private snap: NavSnapshot = IDLE;
    private listeners = new Set<() => void>();
    private ctx: NavContext | null = null;
    private watchId: number | null = null;
    private watchdog: ReturnType<typeof setInterval> | null = null;
    private fix: { point: LatLng; accuracy: number; timestamp: number } | null = null;
    private confirmed: 'inside' | 'outside' | null = null;
    private streak: { reading: BoundaryReading | null; count: number } = { reading: null, count: 0 };
    private routedAt: LatLng | null = null;
    private routeCache = new Map<string, Promise<NodeRoute>>();
    private seq = 0;
    private inFlight = false;
    private rerunPending = false;
    private readonly t: Thresholds;
    private readonly now: () => number;

    constructor(private readonly deps: NavDeps) {
        this.t = deps.thresholds ?? LOCATION_THRESHOLDS;
        this.now = deps.now ?? Date.now;
    }

    getSnapshot = (): NavSnapshot => this.snap;

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    /** Permission is known to be refused (Permissions API), without prompting. */
    markDenied(): void {
        this.set({ ...IDLE, status: 'denied', denied: true, message: deniedMessage() });
    }

    start(): void {
        if (this.snap.denied) return;
        if (this.watchId !== null) return;
        if (!this.deps.isSecureContext) {
            this.set({ ...IDLE, status: 'unavailable', message: 'Location needs a secure (https) connection. Showing directions from the entrance.' });
            return;
        }
        const geo = this.deps.geolocation;
        if (!geo) {
            this.set({ ...IDLE, status: 'unavailable', message: 'This browser cannot share your location. Showing directions from the entrance.' });
            return;
        }
        this.set({ ...IDLE, status: 'requesting', watching: true, message: 'Requesting your location…' });
        this.watchId = geo.watchPosition(this.onPosition, this.onError, {
            enableHighAccuracy: true,
            maximumAge: 0,
            timeout: 20_000,
        });
        this.watchdog = setInterval(this.checkStale, STALE_CHECK_MS);
    }

    /** Stop watching and drop every position and temporary route. */
    stop(): void {
        this.teardown();
        this.set(this.snap.denied ? { ...IDLE, status: 'denied', denied: true, message: deniedMessage() } : IDLE);
    }

    /** Stop with an explanation (e.g. the boundary could not be loaded). */
    abort(message: string): void {
        this.teardown();
        this.set({ ...IDLE, status: 'unavailable', message, denied: this.snap.denied });
    }

    /** New destination, cemetery, boundary or network: discard the old route and re-validate. */
    setContext(ctx: NavContext | null): void {
        this.ctx = ctx;
        this.resetRouting();
        this.confirmed = null;
        this.streak = { reading: null, count: 0 };
        if (this.watchId !== null && this.fix) this.evaluate();
        else if (this.watchId !== null) this.set({ ...this.snap, route: null, routeOrigin: null });
    }

    private teardown(): void {
        if (this.watchId !== null) this.deps.geolocation?.clearWatch(this.watchId);
        if (this.watchdog !== null) clearInterval(this.watchdog);
        this.watchId = null;
        this.watchdog = null;
        this.fix = null;
        this.confirmed = null;
        this.streak = { reading: null, count: 0 };
        this.resetRouting();
    }

    private resetRouting(): void {
        this.seq++;
        this.inFlight = false;
        this.rerunPending = false;
        this.routedAt = null;
        this.routeCache.clear();
    }

    private set(next: NavSnapshot): void {
        this.snap = next;
        this.listeners.forEach((l) => l());
    }

    /** Status change that also drops the shown route. */
    private pause(status: NavStatus, message: string): void {
        this.routedAt = null;
        this.set({ ...this.snap, status, message, route: null, routeOrigin: null });
    }

    private onPosition = (pos: GeolocationPosition): void => {
        if (this.watchId === null) return;
        const { latitude, longitude, accuracy } = pos.coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(accuracy) || accuracy <= 0) return;
        if (this.now() - pos.timestamp > this.t.maxReadingAgeMs) return; // cached / delayed fix
        if (this.fix && pos.timestamp <= this.fix.timestamp) return; // out of order
        this.fix = { point: [latitude, longitude], accuracy, timestamp: pos.timestamp };
        this.set({ ...this.snap, position: this.fix.point, accuracy });
        this.evaluate();
    };

    private onError = (err: GeolocationPositionError): void => {
        if (err.code === 1) {
            this.teardown();
            this.set({ ...IDLE, status: 'denied', denied: true, message: deniedMessage() });
            return;
        }
        // Unavailable / timeout: keep watching — a later fix recovers.
        this.pause(
            'unavailable',
            err.code === 3
                ? 'Your location is taking too long to arrive. Still trying — showing directions from the entrance meanwhile.'
                : 'Your device could not determine a location. Still trying — showing directions from the entrance meanwhile.',
        );
    };

    private checkStale = (): void => {
        if (!this.fix || this.now() - this.fix.timestamp <= this.t.maxReadingAgeMs) return;
        if (this.snap.status === 'low_accuracy') return;
        this.pause('low_accuracy', 'Location signal lost — showing directions from the entrance until a fresh fix arrives.');
    };

    private evaluate(): void {
        const fix = this.fix;
        const ctx = this.ctx;
        if (!fix || !ctx) return;
        if (ctx.boundary === 'loading') {
            this.pause('checking', 'Checking the cemetery boundary…');
            return;
        }
        if (ctx.boundary === null) {
            this.pause('no_boundary', 'This cemetery has no saved boundary yet, so navigation from your location is unavailable. Showing directions from the entrance.');
            return;
        }

        // The reported coordinate decides inside/outside; accuracy only makes the start
        // "approximate". The boundaryMinMarginM floor (3 m) plus the 2-reading hysteresis
        // below absorb jitter right on the edge.
        const raw = classifyBoundary(fix.point, 0, ctx.boundary, this.t);

        this.streak = raw === this.streak.reading ? { reading: raw, count: this.streak.count + 1 } : { reading: raw, count: 1 };
        let effective: BoundaryReading;
        if (raw === this.confirmed) {
            effective = raw;
        } else if (this.confirmed === null || this.streak.count >= this.t.boundaryConfirmReadings) {
            effective = raw;
            this.confirmed = raw === 'uncertain' ? null : raw;
        } else {
            effective = this.confirmed; // one drifting reading does not flip the state
        }

        if (effective === 'outside') {
            this.pause('outside', OUTSIDE_MESSAGE);
            return;
        }
        if (effective === 'uncertain') {
            this.pause(
                'uncertain',
                'Location uncertain — showing directions from the entrance. (You are right on the cemetery edge.)',
            );
            return;
        }
        // Held 'inside' on a drifting reading: keep the route, but never route from that fix.
        if (raw !== 'inside') return;

        if (this.routedAt && haversineMeters(this.routedAt, fix.point) < this.t.rerouteDistanceM) {
            // Same route, but accuracy may have changed: keep the "approximate" note honest.
            if (this.snap.route) this.set({ ...this.snap, message: navigatingMessage(this.snap.route, fix.accuracy, this.t) });
            return;
        }
        void this.computeRoute(fix.point, ctx);
    }

    private nodeRoute(ctx: NavContext, nodeId: string): Promise<NodeRoute> {
        let p = this.routeCache.get(nodeId);
        if (!p) {
            p = this.deps.fetchRoute(ctx.cemeteryId, nodeId, ctx.destination);
            this.routeCache.set(nodeId, p);
            p.catch(() => this.routeCache.delete(nodeId));
        }
        return p;
    }

    private async computeRoute(point: LatLng, ctx: NavContext): Promise<void> {
        if (this.inFlight) {
            this.rerunPending = true;
            return;
        }
        if (ctx.boundary === 'loading' || ctx.boundary === null) return;

        const att = attachToWalkway(point, ctx.nodes, ctx.edges, ctx.boundary, ctx.obstacles, this.t);
        if (att.kind !== 'ok') {
            this.routedAt = point;
            this.set({ ...this.snap, status: 'no_route', message: attachmentMessage(att.kind), route: null, routeOrigin: null });
            return;
        }

        const mySeq = ++this.seq;
        this.inFlight = true;
        if (!this.snap.route) this.set({ ...this.snap, status: 'ready', message: 'You are inside the cemetery. Finding a walkway route…' });

        let live: LiveRoute | null = null;
        let transportFailures = 0;
        try {
            for (const cand of att.candidates) {
                const [a, b] = await Promise.all(
                    [cand.fromId, cand.toId].map((id) =>
                        this.nodeRoute(ctx, id).catch(() => {
                            transportFailures++;
                            return null;
                        }),
                    ),
                );
                if (mySeq !== this.seq) return; // stopped, destination changed, or superseded
                live = composeLiveRoute(cand, a, b);
                if (live) break;
            }
            this.routedAt = point;
            if (live) {
                const accuracy = this.fix?.accuracy ?? 0;
                this.set({ ...this.snap, status: 'navigating', message: navigatingMessage(live, accuracy, this.t), route: live, routeOrigin: point });
            } else {
                this.set({
                    ...this.snap,
                    status: 'no_route',
                    route: null,
                    routeOrigin: null,
                    message: transportFailures > 0
                        ? 'Could not reach the routing service — showing directions from the entrance. Try again shortly.'
                        : 'The walkway near you is not connected to this lot on the map. Showing directions from the entrance; move onto a main walkway to switch.',
                });
            }
        } finally {
            if (mySeq === this.seq) {
                this.inFlight = false;
                if (this.rerunPending) {
                    this.rerunPending = false;
                    this.routedAt = null;
                    this.evaluate();
                }
            }
        }
    }
}

function deniedMessage(): string {
    return 'Location permission was denied — showing directions from the entrance. You can allow location in your browser settings.';
}

function attachmentMessage(kind: 'no_walkway' | 'too_far' | 'unsafe'): string {
    if (kind === 'no_walkway') return 'This cemetery has no mapped walkways yet. Showing directions from the entrance.';
    if (kind === 'too_far') return `No mapped walkway within ${LOCATION_THRESHOLDS.maxConnectM} m of you. Showing directions from the entrance; move onto a mapped walkway to switch.`;
    return 'We cannot confirm a safe way from where you stand to a walkway. Showing directions from the entrance; move onto a mapped walkway to switch.';
}

function navigatingMessage(route: LiveRoute, accuracy: number, t: Thresholds): string {
    const guidance = route.attachment.onWalkway
        ? 'Navigating from your location. Follow the blue route.'
        : `Walk about ${Math.round(route.attachment.connectorM)} m to the walkway (dashed line), then follow the blue route.`;
    if (accuracy <= t.maxAccuracyM) return guidance;
    return `Approximate start — your location is only accurate to about ±${Math.round(accuracy)} m, so the route may begin on a nearby walkway. ${guidance}`;
}
