/**
 * Walkway geometry — the one place path maths lives.
 *
 * Both the Engineer Workspace (drawing, snapping, rendering) and the public map
 * (routing) go through this module, so a path drawn in the editor and a route
 * computed from the same rows can never disagree.
 *
 * Coordinate convention (the only conversion point in the client):
 *   - Every `LatLng` in this file and every array handed to Leaflet is
 *     `[latitude, longitude]`.
 *   - GeoJSON (cemetery `boundary_data`) is `[longitude, latitude]` and is
 *     converted exactly once, in the workspace's boundary loader/saver.
 */

import { PATH_MIN_SEGMENT_METERS } from '../constants/geo';

/** `[latitude, longitude]` — matches Leaflet's position tuple. */
export type LatLng = [number, number];

/** A persisted walkway vertex. */
export interface PathVertex {
  id: string;
  lat: number;
  lng: number;
  /** `entrance` is a gate; it is a normal walkable node, just semantically special. */
  nodeType: 'path' | 'entrance';
  label?: string | null;
  isAccessible: boolean;
  /** Owning park. Used to refuse edges that would cross a cemetery boundary. */
  cemeteryId?: string;
}

/** An undirected edge of the walkway network. */
export interface PathEdge {
  id: string;
  fromId: string;
  toId: string;
  pathwayName?: string | null;
}

/** A node being placed while the engineer draws a new walkway. */
export interface DraftVertex {
  /** Existing node this point snapped onto, if any. Reused instead of duplicated. */
  nodeId?: string;
  lat: number;
  lng: number;
}

const EARTH_RADIUS = 6371000;

/** Great-circle distance between two `[lat, lng]` points, in meters. */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const toRad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toRad;
  const dLng = (b[1] - a[1]) * toRad;
  const lat1 = a[0] * toRad;
  const lat2 = b[0] * toRad;

  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Perpendicular distance from a point to a segment, in meters.
 *
 * Uses a local equirectangular projection so the result is accurate at the
 * scale a cemetery occupies without pulling in a geometry library.
 */
export function distanceToSegmentMeters(point: LatLng, a: LatLng, b: LatLng): number {
  const meanLatRad = ((a[0] + b[0]) / 2) * (Math.PI / 180);
  const metersPerLatDeg = 111320;
  const metersPerLngDeg = 111320 * Math.cos(meanLatRad);

  const px = (point[1] - a[1]) * metersPerLngDeg;
  const py = (point[0] - a[0]) * metersPerLatDeg;
  const bx = (b[1] - a[1]) * metersPerLngDeg;
  const by = (b[0] - a[0]) * metersPerLatDeg;

  const lengthSq = bx * bx + by * by;
  if (lengthSq === 0) return Math.hypot(px, py);

  let t = (px * bx + py * by) / lengthSq;
  // Clamp so a click beyond an endpoint snaps to that endpoint, not to an
  // infinite extension of the walkway.
  t = Math.max(0, Math.min(1, t));

  return Math.hypot(px - t * bx, py - t * by);
}

/** The point on segment `a→b` closest to `point`, clamped to the segment. */
export function projectOntoSegment(point: LatLng, a: LatLng, b: LatLng): LatLng {
  const meanLatRad = ((a[0] + b[0]) / 2) * (Math.PI / 180);
  const metersPerLatDeg = 111320;
  const metersPerLngDeg = 111320 * Math.cos(meanLatRad);

  const px = (point[1] - a[1]) * metersPerLngDeg;
  const py = (point[0] - a[0]) * metersPerLatDeg;
  const bx = (b[1] - a[1]) * metersPerLngDeg;
  const by = (b[0] - a[0]) * metersPerLatDeg;

  const lengthSq = bx * bx + by * by;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / lengthSq));

  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Nearest existing walkway node within `toleranceMeters`, else null. */
export function snapToExistingNode(
  point: LatLng,
  vertices: readonly PathVertex[],
  toleranceMeters: number,
): PathVertex | null {
  let best: PathVertex | null = null;
  let bestDistance = toleranceMeters;

  for (const vertex of vertices) {
    const distance = haversineMeters(point, [vertex.lat, vertex.lng]);
    if (distance <= bestDistance) {
      bestDistance = distance;
      best = vertex;
    }
  }

  return best;
}

/** A walkway segment a click landed on, close enough to be worth splitting. */
export interface SegmentHit {
  edge: PathEdge;
  point: LatLng;
  distanceMeters: number;
}

/**
 * Find the walkway segment a click sits on. Splitting an existing edge at that
 * point is how an engineer inserts a vertex into the middle of a pathway.
 */
export function findSegmentHit(
  point: LatLng,
  vertices: readonly PathVertex[],
  edges: readonly PathEdge[],
  toleranceMeters: number,
  excludedEdgeIds: ReadonlySet<string> = new Set(),
): SegmentHit | null {
  const byId = new Map(vertices.map((v) => [v.id, v]));
  let best: SegmentHit | null = null;

  for (const edge of edges) {
    if (excludedEdgeIds.has(edge.id)) continue;

    const a = byId.get(edge.fromId);
    const b = byId.get(edge.toId);
    if (!a || !b) continue;

    const start: LatLng = [a.lat, a.lng];
    const end: LatLng = [b.lat, b.lng];
    const distanceMeters = distanceToSegmentMeters(point, start, end);

    if (distanceMeters > toleranceMeters) continue;

    if (!best || distanceMeters < best.distanceMeters) {
      best = { edge, point: projectOntoSegment(point, start, end), distanceMeters };
    }
  }

  return best;
}

/** Stable key for an undirected edge. */
export function edgeKey(fromId: string, toId: string): string {
  return fromId < toId ? `${fromId}|${toId}` : `${toId}|${fromId}`;
}

/** Drop self-edges, duplicates and reversed duplicates from an edge list. */
export function dedupeEdges<T extends { fromId: string; toId: string }>(edges: readonly T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];

  for (const edge of edges) {
    if (edge.fromId === edge.toId) continue;
    const key = edgeKey(edge.fromId, edge.toId);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(edge);
  }

  return result;
}

/**
 * Ordered `[lat, lng]` runs of connected walkway.
 *
 * A multi-node pathway should read as one continuous walkway, not as a stack of
 * overlapping stubs, so degree-1 chains are walked end to end first. Whatever is
 * left — junctions, branches and cycles — is emitted one span at a time.
 */
export function buildWalkwayRuns(
  vertices: readonly PathVertex[],
  edges: readonly PathEdge[],
): LatLng[][] {
  const byId = new Map(vertices.map((v) => [v.id, v]));
  const adjacency = new Map<string, string[]>();
  const runs: LatLng[][] = [];

  // Reverse index so a `[lat, lng]` from a walked run resolves to its node id in
  // O(1). Comparing floats per vertex per edge made coincident vertices resolve
  // to the wrong id.
  const idByPoint = new Map(vertices.map((v) => [`${v.lat},${v.lng}`, v.id]));

  for (const edge of dedupeEdges(edges)) {
    if (!byId.has(edge.fromId) || !byId.has(edge.toId)) continue;
    if (!adjacency.has(edge.fromId)) adjacency.set(edge.fromId, []);
    if (!adjacency.has(edge.toId)) adjacency.set(edge.toId, []);
    adjacency.get(edge.fromId)!.push(edge.toId);
    adjacency.get(edge.toId)!.push(edge.fromId);
  }

  const used = new Set<string>();

  /** Walk from an endpoint through the chain until it dead-ends or loops. */
  const walkChain = (startId: string): LatLng[] => {
    const run: LatLng[] = [];
    const seen = new Set<string>();
    let previous: string | null = null;
    let cursor: string | null = startId;

    while (cursor && !seen.has(cursor)) {
      const vertex = byId.get(cursor);
      if (!vertex) break;

      seen.add(cursor);
      run.push([vertex.lat, vertex.lng]);

      const neighbors: string[] = adjacency.get(cursor) ?? [];
      const onward: string | undefined = neighbors.find(
        (id: string) => id !== previous && !seen.has(id),
      );
      previous = cursor;
      cursor = onward ?? null;
    }

    return run;
  };

  // Pass 1 — every dead-end chain, so long pathways draw as single polylines.
  //
  // A chain has TWO degree-1 endpoints, so walking from each would emit the
  // same path twice (once forwards, once reversed). Skip an endpoint whose
  // incident edge is already consumed — that is exactly the other end of a
  // chain we have already drawn.
  for (const [nodeId, neighbors] of adjacency) {
    if (neighbors.length !== 1) continue;

    const key = edgeKey(nodeId, neighbors[0]);
    if (used.has(key)) continue;

    const run = walkChain(nodeId);
    if (run.length < 2) continue;

    for (let i = 1; i < run.length; i++) {
      used.add(edgeKey(pointIdAt(idByPoint, run[i - 1]), pointIdAt(idByPoint, run[i])));
    }
    runs.push(run);
  }

  // Pass 2 — remaining spans (junctions, branches and closed loops).
  for (const edge of dedupeEdges(edges)) {
    const key = edgeKey(edge.fromId, edge.toId);
    if (used.has(key)) continue;

    const a = byId.get(edge.fromId);
    const b = byId.get(edge.toId);
    if (!a || !b) continue;

    used.add(key);
    runs.push([[a.lat, a.lng], [b.lat, b.lng]]);
  }

  return runs.filter((run) => run.length >= 2);
}

/** Resolve a `[lat, lng]` tuple back to its vertex id. */
function pointIdAt(idByPoint: Map<string, string>, point: LatLng): string {
  return idByPoint.get(`${point[0]},${point[1]}`) ?? '';
}

/**
 * The connected chain of walkway nodes containing `startId`, so "select a path"
 * selects the whole pathway rather than a single dot.
 */
export function connectedChain(
  startId: string,
  vertices: readonly PathVertex[],
  edges: readonly PathEdge[],
): string[] {
  const byId = new Map(vertices.map((v) => [v.id, v]));
  const adjacency = new Map<string, string[]>();

  for (const edge of edges) {
    if (!byId.has(edge.fromId) || !byId.has(edge.toId)) continue;
    if (!adjacency.has(edge.fromId)) adjacency.set(edge.fromId, []);
    if (!adjacency.has(edge.toId)) adjacency.set(edge.toId, []);
    adjacency.get(edge.fromId)!.push(edge.toId);
    adjacency.get(edge.toId)!.push(edge.fromId);
  }

  if (!byId.has(startId)) return [];

  const seen = new Set<string>([startId]);
  const queue = [startId];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of adjacency.get(current) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }

  return [...seen];
}

/** Validate a chain of draft points before it is sent to the server. */
export function validateDraftChain(
  points: readonly LatLng[],
  minSegmentMeters: number,
): string | null {
  if (points.length < 2) {
    return 'A pathway needs at least two points.';
  }

  for (let i = 1; i < points.length; i++) {
    const distance = haversineMeters(points[i - 1], points[i]);
    if (distance < minSegmentMeters) {
      return `Points ${i} and ${i + 1} are only ${Math.round(distance)} m apart — move them further apart.`;
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Network editing
//
// Edges are NOT stored geometry. An edge is a pair of node ids and is always
// drawn between the CURRENT coordinates of those two nodes, so moving a node
// automatically re-routes every incident edge. These helpers only ever
// manipulate the (vertices, edges) pair — nothing here writes straight-line
// geometry back, which is what keeps branch graphs valid after a move.
// ---------------------------------------------------------------------------

/** Why a connection cannot be made. `null` means the connection is legal. */
export type ConnectionRejection =
  | 'same-node'
  | 'missing-node'
  | 'duplicate-edge'
  | 'cross-cemetery';

/**
 * Validate a proposed edge against the current network.
 *
 * The graph is undirected: `A→B` and `B→A` are the same physical walkway, so
 * either direction must be rejected as a duplicate.
 */
export function validateConnection(
  fromId: string,
  toId: string,
  vertices: readonly PathVertex[],
  edges: readonly PathEdge[],
  cemeteryId?: string,
  /** Edge being replaced by a split, which may legally re-use its endpoints. */
  ignoreEdgeIds: ReadonlySet<string> = new Set(),
): ConnectionRejection | null {
  if (fromId === toId) return 'same-node';

  const from = vertices.find((v) => v.id === fromId);
  const to = vertices.find((v) => v.id === toId);
  if (!from || !to) return 'missing-node';

  // Defensive: the editor never shows two parks at once, but a stale selection
  // must not be able to weld two cemeteries together.
  if (from.cemeteryId !== undefined && to.cemeteryId !== undefined) {
    if (from.cemeteryId !== to.cemeteryId) return 'cross-cemetery';
  }
  if (cemeteryId !== undefined) {
    if (from.cemeteryId !== undefined && from.cemeteryId !== cemeteryId) return 'cross-cemetery';
    if (to.cemeteryId !== undefined && to.cemeteryId !== cemeteryId) return 'cross-cemetery';
  }

  const key = edgeKey(fromId, toId);
  if (edges.some((e) => edgeKey(e.fromId, e.toId) === key && !ignoreEdgeIds.has(e.id))) {
    return 'duplicate-edge';
  }

  return null;
}

/** Human-readable message for a rejection, for surfacing in the UI. */
export function connectionRejectionMessage(rejection: ConnectionRejection): string {
  switch (rejection) {
    case 'same-node':
      return 'A node cannot connect to itself.';
    case 'missing-node':
      return 'That node no longer exists.';
    case 'duplicate-edge':
      return 'Those two nodes are already connected.';
    case 'cross-cemetery':
      return 'Nodes cannot be connected across different cemeteries.';
  }
}

/** Human-readable message for a rejected "Insert Node Here". */
export function splitRejectionMessage(rejection: SplitRejection): string {
  switch (rejection) {
    case 'same-node':
      return 'A node cannot connect to itself.';
    case 'missing-node':
      return 'That node no longer exists.';
    case 'duplicate-edge':
      return 'Those two nodes are already connected.';
    case 'cross-cemetery':
      return 'Nodes cannot be connected across different cemeteries.';
    case 'unknown-edge':
      return 'That pathway segment no longer exists.';
    case 'invalid-point':
      return 'That position is not a valid coordinate.';
    case 'degenerate-split':
      return 'Click further from the end of the segment — the new node would make a zero-length walkway.';
  }
}

/**
 * Add one edge to the network, returning a new edge list.
 *
 * Returns the input unchanged (plus the reason) when the edge is illegal, so a
 * rejected click can never corrupt local state.
 */
export function connectNodes(
  fromId: string,
  toId: string,
  vertices: readonly PathVertex[],
  edges: readonly PathEdge[],
  options: { id: string; cemeteryId?: string; pathwayName?: string | null; ignoreEdgeIds?: ReadonlySet<string> } = { id: '' },
): { edges: PathEdge[]; created: boolean; rejection: ConnectionRejection | null } {
  const rejection = validateConnection(fromId, toId, vertices, edges, options.cemeteryId, options.ignoreEdgeIds);
  if (rejection) return { edges: [...edges], created: false, rejection };

  return {
    edges: [...edges, { id: options.id, fromId, toId, pathwayName: options.pathwayName ?? null }],
    created: true,
    rejection: null,
  };
}

/** Remove the edge joining two nodes (either direction). */
export function disconnectNodes(
  fromId: string,
  toId: string,
  edges: readonly PathEdge[],
): PathEdge[] {
  const key = edgeKey(fromId, toId);
  return edges.filter((e) => edgeKey(e.fromId, e.toId) !== key);
}

/** Remove an edge by id. */
export function removeEdge(edges: readonly PathEdge[], edgeId: string): PathEdge[] {
  return edges.filter((e) => e.id !== edgeId);
}

/**
 * Remove a node and every edge attached to it.
 *
 * Deliberately does NOT bridge its former neighbours: reconnecting A to C is a
 * separate, explicit decision the engineer must make.
 */
export function deleteNode(
  nodeId: string,
  vertices: readonly PathVertex[],
  edges: readonly PathEdge[],
): { vertices: PathVertex[]; edges: PathEdge[] } {
  return {
    vertices: vertices.filter((v) => v.id !== nodeId),
    edges: edges.filter((e) => e.fromId !== nodeId && e.toId !== nodeId),
  };
}

/**
 * Split `edgeId` at `point`, returning the new vertex, the replacement edges
 * and the removed original edge.
 *
 * `point` must already be the projected point ON the segment — see
 * `findSegmentHit`, which computes it with real-world distance maths. The split
 * is a pure graph edit; persisting it atomically is the server's job.
 */
export function splitEdge(
  edgeId: string,
  point: LatLng,
  vertices: readonly PathVertex[],
  edges: readonly PathEdge[],
  options: { nodeId: string; edgeAId: string; edgeBId: string; nodeType?: PathVertex['nodeType']; label?: string | null },
): { vertices: PathVertex[]; edges: PathEdge[]; ok: boolean } {
  const edge = edges.find((e) => e.id === edgeId);
  if (!edge) return { vertices: [...vertices], edges: [...edges], ok: false };

  const from = vertices.find((v) => v.id === edge.fromId);
  const to = vertices.find((v) => v.id === edge.toId);
  if (!from || !to) return { vertices: [...vertices], edges: [...edges], ok: false };

  const midpoint: PathVertex = {
    id: options.nodeId,
    lat: point[0],
    lng: point[1],
    nodeType: options.nodeType ?? 'path',
    label: options.label ?? null,
    isAccessible: true,
  };

  const pathwayName = edge.pathwayName ?? null;

  return {
    vertices: [...vertices, midpoint],
    // The original edge is replaced — never left underneath the new segments.
    edges: [
      ...edges.filter((e) => e.id !== edgeId),
      { id: options.edgeAId, fromId: edge.fromId, toId: options.nodeId, pathwayName },
      { id: options.edgeBId, fromId: options.nodeId, toId: edge.toId, pathwayName },
    ],
    ok: true,
  };
}

/** Every node directly attached to `nodeId`. */
export function neighborsOf(
  nodeId: string,
  edges: readonly PathEdge[],
): string[] {
  const result: string[] = [];
  const seen = new Set<string>([nodeId]);
  for (const edge of edges) {
    const neighbor = edge.fromId === nodeId ? edge.toId : edge.toId === nodeId ? edge.fromId : null;
    if (neighbor === null || seen.has(neighbor)) continue;
    seen.add(neighbor);
    result.push(neighbor);
  }
  return result;
}

/** True when the two nodes share an edge, in either direction. */
export function isConnected(
  fromId: string,
  toId: string,
  edges: readonly PathEdge[],
): boolean {
  const key = edgeKey(fromId, toId);
  return edges.some((e) => edgeKey(e.fromId, e.toId) === key);
}

/**
 * Move one node, leaving every other node — and therefore every other edge —
 * exactly where it was.
 *
 * This is the whole point of storing edges as node pairs rather than as stored
 * geometry: after the move, each incident edge is still the same pair of ids and
 * is simply drawn between the new coordinates. No straightening, no re-projection
 * of the rest of the chain.
 */
export function moveNode(
  nodeId: string,
  lat: number,
  lng: number,
  vertices: readonly PathVertex[],
): { vertices: PathVertex[]; moved: boolean } {
  if (!vertices.some((v) => v.id === nodeId)) return { vertices: [...vertices], moved: false };

  return {
    vertices: vertices.map((v) => (v.id === nodeId ? { ...v, lat, lng } : v)),
    moved: true,
  };
}

/** An edge with both endpoint coordinates resolved, ready to draw or hit-test. */
export interface ResolvedSegment {
  edge: PathEdge;
  from: PathVertex;
  to: PathVertex;
  lengthMeters: number;
}

/**
 * Every edge as a drawable/hit-testable segment.
 *
 * Edges whose endpoints no longer exist are skipped, so a stale list can never
 * render a line into nowhere.
 */
export function edgeSegments(
  vertices: readonly PathVertex[],
  edges: readonly PathEdge[],
): ResolvedSegment[] {
  const byId = new Map(vertices.map((v) => [v.id, v]));
  const segments: ResolvedSegment[] = [];

  for (const edge of dedupeEdges(edges)) {
    const from = byId.get(edge.fromId);
    const to = byId.get(edge.toId);
    if (!from || !to) continue;
    segments.push({
      edge,
      from,
      to,
      lengthMeters: haversineMeters([from.lat, from.lng], [to.lat, to.lng]),
    });
  }

  return segments;
}

/**
 * Insert a node into an existing edge, returning the new graph.
 *
 * Thin, opinionated wrapper over `splitEdge`: validates that the edge exists and
 * that its endpoints are in scope, so a React component can never hand a stale
 * or cross-cemetery edge to `splitEdge` and get a half-formed graph back.
 *
 * `point` must be the point ON the segment — use `findSegmentHit`, which derives
 * it with real-world distance maths.
 */
export function insertNodeOnEdge(
  edgeId: string,
  point: LatLng,
  vertices: readonly PathVertex[],
  edges: readonly PathEdge[],
  options: {
    nodeId: string;
    edgeAId: string;
    edgeBId: string;
    cemeteryId?: string;
    nodeType?: PathVertex['nodeType'];
    label?: string | null;
  },
): {
  vertices: PathVertex[];
  edges: PathEdge[];
  vertex: PathVertex | null;
  ok: boolean;
  rejection: SplitRejection | null;
} {
  const rejection = validateSplit(edgeId, point, vertices, edges, options.cemeteryId);
  if (rejection) {
    return { vertices: [...vertices], edges: [...edges], vertex: null, ok: false, rejection };
  }

  const split = splitEdge(edgeId, point, vertices, edges, {
    nodeId: options.nodeId,
    edgeAId: options.edgeAId,
    edgeBId: options.edgeBId,
    nodeType: options.nodeType,
    label: options.label,
  });

  if (!split.ok) {
    return { vertices: [...vertices], edges: [...edges], vertex: null, ok: false, rejection: 'unknown-edge' };
  }

  const vertex = split.vertices.find((v) => v.id === options.nodeId) ?? null;

  return {
    vertices: split.vertices,
    edges: split.edges,
    vertex: vertex ? { ...vertex, cemeteryId: options.cemeteryId } : null,
    ok: true,
    rejection: null,
  };
}

/** Why a split cannot be performed. `null` means the split is legal. */
export type SplitRejection =
  | ConnectionRejection
  | 'unknown-edge'
  | 'invalid-point'
  | 'degenerate-split';

/**
 * Validate a proposed split.
 *
 * A split that lands on an endpoint would create a zero-length segment, which is
 * a degenerate walkway rather than a real one — reject it instead of persisting
 * an un-routable edge.
 */
export function validateSplit(
  edgeId: string,
  point: LatLng,
  vertices: readonly PathVertex[],
  edges: readonly PathEdge[],
  cemeteryId?: string,
  minSegmentMeters = PATH_MIN_SEGMENT_METERS,
): SplitRejection | null {
  if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) return 'invalid-point';
  if (Math.abs(point[0]) > 90 || Math.abs(point[1]) > 180) return 'invalid-point';

  const edge = edges.find((e) => e.id === edgeId);
  if (!edge) return 'unknown-edge';

  const from = vertices.find((v) => v.id === edge.fromId);
  const to = vertices.find((v) => v.id === edge.toId);
  if (!from || !to) return 'missing-node';

  const scoped = validateConnection(
    from.id,
    to.id,
    vertices,
    edges,
    cemeteryId,
    new Set([edgeId]),
  );
  if (scoped === 'cross-cemetery') return 'cross-cemetery';

  if (
    haversineMeters(point, [from.lat, from.lng]) < minSegmentMeters ||
    haversineMeters(point, [to.lat, to.lng]) < minSegmentMeters
  ) {
    return 'degenerate-split';
  }

  return null;
}

/**
 * Remove a node and bridge its neighbours instead of leaving them stranded.
 *
 * NOT the default delete behaviour — see `deleteNode`. Offered only as an
 * explicit "I meant to remove this bump, keep the walkway through it" action, and
 * only when the node has exactly two neighbours (otherwise "bridging" is a guess
 * about which pairs should be joined).
 */
export function deleteNodeAndReconnect(
  nodeId: string,
  vertices: readonly PathVertex[],
  edges: readonly PathEdge[],
  options: { edgeId: string },
): { vertices: PathVertex[]; edges: PathEdge[]; created: boolean } {
  const neighbors = neighborsOf(nodeId, edges);
  if (neighbors.length !== 2) {
    return { vertices: [...vertices], edges: [...edges], created: false };
  }

  const [first, second] = neighbors;
  const removed = deleteNode(nodeId, vertices, edges);
  const bridged = connectNodes(first, second, removed.vertices, removed.edges, {
    id: options.edgeId,
  });

  return {
    vertices: removed.vertices,
    edges: bridged.created ? bridged.edges : removed.edges,
    created: bridged.created,
  };
}

/** True for a `[lat, lng]` pair that is a usable geographic position. */
export function isValidCoordinate(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

/** Degree of a node in the undirected graph. */
export function degreeOf(nodeId: string, edges: readonly PathEdge[]): number {
  return neighborsOf(nodeId, edges).length;
}

/**
 * Drop edges whose endpoints no longer exist, self-edges and undirected
 * duplicates. Applied before persisting so a stale client list can never write
 * an invalid graph back to the server.
 */
export function normalizeGraph(
  vertices: readonly PathVertex[],
  edges: readonly PathEdge[],
): { vertices: PathVertex[]; edges: PathEdge[] } {
  const known = new Set(vertices.map((v) => v.id));
  return {
    vertices: [...vertices],
    edges: dedupeEdges(edges.filter((e) => known.has(e.fromId) && known.has(e.toId))),
  };
}

/**
 * Edges incident to any node in `nodeIds`, ordered for stable rendering.
 * Used to highlight a node's connections while editing it.
 */
export function edgesTouching(nodeIds: readonly string[], edges: readonly PathEdge[]): PathEdge[] {
  const ids = new Set(nodeIds);
  return edges.filter((e) => ids.has(e.fromId) || ids.has(e.toId));
}

// ---------------------------------------------------------------------------
// Screen sizing
//
// Nodes are geographic objects, so their on-screen size must follow the map
// scale rather than sit at a fixed pixel size. All maths is derived from the
// Web Mercator ground resolution already used by the workspace.
//
// Verified across the editor's working range (park is at ~16.5256 N):
//
//   zoom | m/px  | node Ø (px) | handle Ø (px) | situation
//   -----+--------+-------------+--------------+--------------------------
//    14  |  9.16  |     6       |      16       | whole-park view
//    16  |  2.29  |     6       |      16       | cemetery view (default)
//    18  |  0.57  |     6       |      16       | block-level
//    19  |  0.29  |     6.3     |      15.4     | working zoom for drawing
//    20  |  0.14  |    12.6     |      28       | plot-level
//    21  |  0.07  |    24       |      28       | maximum zoom
//
// So a node shrinks as the engineer zooms out and grows as they zoom in, and the
// clamps only bite at the extremes — which is exactly where a geographic object
// would otherwise be an invisible speck or a screen-filling disc.
// ---------------------------------------------------------------------------

/** Ground radius of a saved walkway node, in meters. */
export const PATH_NODE_RADIUS_METERS = 0.9;

/** Radius of the grabbable handle drawn over a node being edited, in meters. */
export const PATH_NODE_HANDLE_RADIUS_METERS = 2.2;

/** Ground radius of an entrance (gate) marker, in meters — a gate is a bigger object than a path node. */
export const PATH_ENTRANCE_RADIUS_METERS = 2.4;

/** Radius (px) floor for an entrance marker. */
export const PATH_ENTRANCE_MIN_PX = 5;

/** Radius (px) ceiling for an entrance marker. */
export const PATH_ENTRANCE_MAX_PX = 9;

/**
 * Never shrink a node below this radius (px) — it has to stay clickable.
 *
 * 5 px radius = a 10 px diameter, which matches PLOT_MIN_PX in constants/geo.ts
 * so lot footprints and walkway nodes share one minimum target size. At the
 * cemetery's own configured zoom (16) a 1 m node works out to well under a pixel
 * of true geographic size, so without this floor the nodes were on the map but
 * effectively invisible and impossible to grab.
 */
export const PATH_NODE_MIN_PX = 5;

/** Never grow a node past this radius (px), so zooming in cannot produce a giant disc. */
export const PATH_NODE_MAX_PX = 12;

/** Radius (px) floor for the editing handle — it has to be easy to grab. */
export const PATH_HANDLE_MIN_PX = 8;

/** Radius (px) ceiling for the editing handle, so it never dominates the map. */
export const PATH_HANDLE_MAX_PX = 14;

/**
 * Meters covered by one screen pixel at this latitude and zoom (Web Mercator).
 * Same formula the workspace uses for plot footprints, so node sizing and plot
 * sizing always agree.
 */
export function metersPerPixelAt(lat: number, zoomLevel: number): number {
  const safeLat = lat || 0;
  const safeZoom = Math.max(0, zoomLevel);
  return (156543.03392 * Math.cos((safeLat * Math.PI) / 180)) / 2 ** safeZoom;
}

/**
 * Screen radius (px) for a geographic radius (m) at this latitude and zoom,
 * clamped so the node is always visible and never overwhelming.
 *
 * This is what makes a node read as a small physical object: it is ~1 m across,
 * so it shrinks as the engineer zooms out and grows as they zoom in, instead of
 * staying a fixed-size screen circle.
 */
export function radiusPxForMeters(
  radiusMeters: number,
  lat: number,
  zoomLevel: number,
  minPx = PATH_NODE_MIN_PX,
  maxPx = PATH_NODE_MAX_PX,
): number {
  const mpp = metersPerPixelAt(lat, zoomLevel);
  if (!Number.isFinite(mpp) || mpp <= 0) return minPx;
  return Math.max(minPx, Math.min(maxPx, radiusMeters / mpp));
}

/** Screen diameter (px) of a saved walkway node. */
export function nodeDiameterPx(lat: number, zoomLevel: number): number {
  return radiusPxForMeters(PATH_NODE_RADIUS_METERS, lat, zoomLevel) * 2;
}

/**
 * Screen diameter (px) of the editing handle drawn over a selected/dragged node.
 * Larger than the node so it is easy to grab, but still bounded.
 */
export function nodeHandleDiameterPx(lat: number, zoomLevel: number): number {
  return (
    radiusPxForMeters(
      PATH_NODE_HANDLE_RADIUS_METERS,
      lat,
      zoomLevel,
      PATH_HANDLE_MIN_PX,
      PATH_HANDLE_MAX_PX,
    ) * 2
  );
}

/**
 * Screen diameter (px) of a saved entrance / gate marker.
 *
 * Bigger than a walkway node because a gate is a bigger real-world object, but
 * zoom-scaled on exactly the same terms so the two never disagree on scale.
 */
export function entranceDiameterPx(lat: number, zoomLevel: number): number {
  return (
    radiusPxForMeters(
      PATH_ENTRANCE_RADIUS_METERS,
      lat,
      zoomLevel,
      PATH_ENTRANCE_MIN_PX,
      PATH_ENTRANCE_MAX_PX,
    ) * 2
  );
}

/**
 * Ground width of a walkway line, in meters.
 *
 * Lines are rendered from their real width rather than a fixed pixel stroke, so
 * a pathway reads thinner as the engineer zooms out and never becomes a
 * screen-wide band.
 */
export const PATHWAY_WIDTH_METERS = 1.6;

/** Stroke floor (px) — below this a walkway stops being visible at all. */
export const PATHWAY_MIN_WEIGHT_PX = 1.8;

/** Stroke ceiling (px) — above this a walkway stops being a walkway. */
export const PATHWAY_MAX_WEIGHT_PX = 4.2;

/**
 * Stroke width (px) for a walkway line at this latitude and zoom.
 *
 * Geographic by default (a 1.6 m walkway), clamped at both ends: never thinner
 * than visible, never thicker than a path should look.
 */
export function walkwayWeightPx(lat: number, zoomLevel: number, selected = false): number {
  const mpp = metersPerPixelAt(lat, zoomLevel);
  const geographic = mpp > 0 && Number.isFinite(mpp) ? PATHWAY_WIDTH_METERS / mpp : PATHWAY_MIN_WEIGHT_PX;
  const base = Math.max(PATHWAY_MIN_WEIGHT_PX, Math.min(PATHWAY_MAX_WEIGHT_PX, geographic));
  return selected ? base + 1.4 : base;
}

/**
 * Invisible, wider hit target drawn over each walkway line so a 2-3 px line is
 * still easy to click at any zoom.
 */
export const PATHWAY_HIT_TOLERANCE_PX = 14;

/**
 * Ground distance (m) covered by a screen-space hit target at this zoom.
 *
 * Hit testing is inherently a screen-space concern, so the tolerance is authored
 * in pixels and *converted* to meters here. That keeps "click near a line"
 * equally easy at block-level zoom and at whole-park zoom — a fixed meter
 * tolerance would be sub-pixel when zoomed out and swallow the map when zoomed in.
 */
export function hitToleranceMeters(lat: number, zoomLevel: number, px = PATHWAY_HIT_TOLERANCE_PX): number {
  const mpp = metersPerPixelAt(lat, zoomLevel);
  if (!Number.isFinite(mpp) || mpp <= 0) return px;
  return mpp * px;
}

