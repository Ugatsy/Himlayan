import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { LatLng } from '@/lib/pathNetwork';
import { sanitizeBoundary, type BoundaryPolygon, type WalkwayEdge, type WalkwayNode } from '@/lib/visitorNavigation';
import { VisitorNavigator, type NavContext, type NavDeps, type NavSnapshot } from '@/lib/visitorNavigator';

interface Params {
    cemeteryId: string | null;
    destination: LatLng | null;
    nodes: WalkwayNode[];
    edges: WalkwayEdge[];
    obstacles: LatLng[][];
    fetchRoute: NavDeps['fetchRoute'];
}

export interface VisitorNavigation {
    snapshot: NavSnapshot;
    start: () => void;
    stop: () => void;
}

/**
 * Live "navigate from my location" for the public map. Tracking only starts on
 * `start()` (a tap), and stops on `stop()`, on clearing the destination, and on
 * unmount. The boundary is fetched per cemetery once tracking is on.
 */
export function useVisitorNavigation({ cemeteryId, destination, nodes, edges, obstacles, fetchRoute }: Params): VisitorNavigation {
    const [nav] = useState(
        () =>
            new VisitorNavigator({
                geolocation: typeof navigator !== 'undefined' ? navigator.geolocation : undefined,
                isSecureContext: typeof window !== 'undefined' && window.isSecureContext,
                fetchRoute,
            }),
    );
    const snapshot = useSyncExternalStore(nav.subscribe, nav.getSnapshot, nav.getSnapshot);
    const [boundaries, setBoundaries] = useState<Record<string, BoundaryPolygon[] | null>>({});

    // Know about a standing denial without prompting, so we never ask again.
    useEffect(() => {
        navigator.permissions
            ?.query({ name: 'geolocation' })
            .then((status) => {
                if (status.state === 'denied') nav.markDenied();
            })
            .catch(() => undefined);
        return () => nav.stop();
    }, [nav]);

    const watching = snapshot.watching;
    useEffect(() => {
        if (!watching || !cemeteryId || cemeteryId in boundaries) return;
        let cancelled = false;
        window.axios
            .get('/api/pathfinding/boundary', { params: { cemetery_id: cemeteryId } })
            .then((res) => {
                if (!cancelled) setBoundaries((b) => ({ ...b, [cemeteryId]: sanitizeBoundary(res.data?.data?.polygons) }));
            })
            .catch(() => {
                // Not cached: a transient failure must not read as "no boundary" forever.
                if (!cancelled) nav.abort('Could not load the cemetery boundary. Check your connection and try again.');
            });
        return () => {
            cancelled = true;
        };
    }, [watching, cemeteryId, boundaries, nav]);

    const destLat = destination?.[0] ?? null;
    const destLng = destination?.[1] ?? null;
    const boundary: NavContext['boundary'] = cemeteryId && cemeteryId in boundaries ? boundaries[cemeteryId] : 'loading';
    const context = useMemo(
        () =>
            cemeteryId && destLat !== null && destLng !== null
                ? { cemeteryId, destination: [destLat, destLng] as LatLng, boundary, nodes, edges, obstacles }
                : null,
        [cemeteryId, destLat, destLng, boundary, nodes, edges, obstacles],
    );

    useEffect(() => {
        nav.setContext(context);
        if (!context) nav.stop();
    }, [nav, context]);

    return useMemo(() => ({ snapshot, start: () => nav.start(), stop: () => nav.stop() }), [snapshot, nav]);
}
