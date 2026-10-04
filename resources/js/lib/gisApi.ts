import type { BorderNode, PathNode, Plot } from '@/types';

/**
 * Persistence routing for GIS map markers.
 *
 * Burial lots (single / family / apartment) stay in `plots`. Blocks
 * persist in their own `blocks` table. Border markers persist in
 * `border_nodes`, and path / entrance markers persist in `path_nodes`.
 * The map editor keeps a unified Plot-shaped local state; these helpers
 * translate at the API boundary.
 */
export type GisKind = 'plot' | 'border' | 'path' | 'block';

export function gisKindOf(lotType: string | undefined): GisKind {
  if (lotType === 'block') return 'block';
  if (lotType === 'border') return 'border';
  if (lotType === 'path' || lotType === 'entrance') return 'path';
  return 'plot';
}

export function isGisMarker(lotType: string | undefined): boolean {
  return gisKindOf(lotType) !== 'plot';
}

/** border_nodes row -> unified marker shape used by the map editor. */
export function normalizeBorderNode(row: BorderNode): Plot {
  return {
    id: row.id,
    plot_number: row.label ?? row.id,
    section: row.section ?? 'A',
    lat: row.lat,
    lng: row.lng,
    lot_type: 'border',
    capacity: 1,
    status: 'available',
    computed_status: 'available',
    width: row.width ?? undefined,
    height: row.height ?? undefined,
    rotation: row.rotation ?? undefined,
    color: row.color ?? undefined,
    cemetery_id: row.cemetery_id ?? undefined,
  };
}

/** blocks row -> unified marker shape used by the map editor. */
export function normalizeBlock(row: Record<string, unknown>): Plot {
  return {
    id: row.id as string,
    plot_number: (row.label as string) ?? (row.id as string),
    section: (row.section as string) ?? 'A',
    lat: row.lat as number,
    lng: row.lng as number,
    lot_type: 'block',
    capacity: (row.capacity as number) ?? 100,
    status: 'available',
    computed_status: 'available',
    polygon_vertices: (row.polygon_vertices as [number, number][]) ?? undefined,
    color: (row.color as string) ?? undefined,
    notes: (row.notes as string) ?? undefined,
    cemetery_id: (row.cemetery_id as string) ?? undefined,
    block_id: undefined,
    border_id: (row.border_id as string) ?? undefined,
  };
}

/**
 * path_nodes row -> unified marker shape used by the map editor.
 *
 * `node_label` is the only name path_nodes stores, so it backs both the
 * plot_number (the editor's identifier column) and `name` (the human label the
 * context menu edits for a gate). Reading it in both places is what makes the
 * Gate Name field round-trip instead of silently disappearing.
 */
export function normalizePathNode(row: PathNode): Plot {
  return {
    id: row.id,
    plot_number: row.node_label ?? row.id,
    name: row.node_label ?? undefined,
    section: 'A',
    lat: row.lat,
    lng: row.lng,
    lot_type: row.node_type,
    capacity: 1,
    status: 'available',
    computed_status: 'available',
    is_accessible: row.is_accessible ?? true,
    rotation: row.rotation ?? undefined,
    width: row.width ?? undefined,
    height: row.height ?? undefined,
    color: row.color ?? undefined,
    cemetery_id: row.cemetery_id ?? undefined,
  };
}

function blockPayload(plot: Plot): Record<string, unknown> {
  return {
    cemetery_id: plot.cemetery_id ?? null,
    border_id: plot.border_id ?? null,
    label: plot.plot_number,
    section: plot.section || null,
    lat: plot.lat ?? 0,
    lng: plot.lng ?? 0,
    polygon_vertices: plot.polygon_vertices ?? null,
    color: plot.color ?? null,
    capacity: plot.capacity ?? 100,
    notes: plot.notes ?? null,
  };
}

/**
 * `sequence` is what makes the server able to rebuild the boundary loop.
 *
 * Border markers are numbered by placement order (`E-1`, `E-2`, …) and the
 * editor sorts the boundary by exactly that number. Omitting `sequence` here
 * left every stored marker at `0`, so the server fell back to a UUID tiebreak
 * and could assemble a self-intersecting ring — which then read as "outside the
 * cemetery" for almost every point. Send the same number the editor sorts by.
 */
function borderSequence(plot: Plot): number {
  const match = /-(\d+)$/.exec(plot.plot_number || '');
  return match ? parseInt(match[1], 10) : 0;
}

function borderNodePayload(plot: Plot): Record<string, unknown> {
  return {
    cemetery_id: plot.cemetery_id ?? null,
    section: plot.section || null,
    border_type: plot.section && plot.section !== 'A' ? 'section_border' : 'cemetery_boundary',
    label: plot.plot_number,
    sequence: borderSequence(plot),
    lat: plot.lat ?? 0,
    lng: plot.lng ?? 0,
    width: plot.width ?? null,
    height: plot.height ?? null,
    rotation: plot.rotation ?? null,
    color: plot.color ?? null,
  };
}

/**
 * path_nodes has a single text column (`node_label`), so the editor's `name`
 * wins over the generated `plot_number` when both are present.
 */
function pathNodePayload(plot: Plot): Record<string, unknown> {
  return {
    cemetery_id: plot.cemetery_id ?? null,
    node_type: plot.lot_type === 'entrance' ? 'entrance' : 'path',
    node_label: plot.name?.trim() || plot.plot_number,
    lat: plot.lat ?? 0,
    lng: plot.lng ?? 0,
    rotation: plot.rotation ?? null,
    width: plot.width ?? null,
    height: plot.height ?? null,
    color: plot.color ?? null,
    is_accessible: plot.is_accessible ?? true,
  };
}

/** Create a GIS marker in its dedicated table. Returns the normalized marker. */
export async function createGisMarker(plot: Plot): Promise<Plot | null> {
  const kind = gisKindOf(plot.lot_type);
  if (kind === 'plot') return null;

  let url: string;
  let payload: Record<string, unknown>;
  if (kind === 'block') {
    url = '/api/blocks';
    payload = blockPayload(plot);
  } else if (kind === 'border') {
    url = '/api/border-nodes';
    payload = borderNodePayload(plot);
  } else {
    url = '/api/path-nodes';
    payload = pathNodePayload(plot);
  }

  const res = await window.axios.post(url, payload);

  if (!res.data?.success || !res.data.data) return null;

  const row = res.data.data as Record<string, unknown>;
  if (kind === 'block') return normalizeBlock(row);
  if (kind === 'border') return normalizeBorderNode(row as unknown as BorderNode);
  return normalizePathNode(row as unknown as PathNode);
}

/** Update a GIS marker's fields in its dedicated table. */
export async function updateGisMarker(plot: Plot, fields: Partial<Plot>): Promise<void> {
  const kind = gisKindOf(plot.lot_type);
  if (kind === 'plot') return;

  const merged = { ...plot, ...fields };
  if (kind === 'block') {
    await window.axios.put(`/api/blocks/${plot.id}`, blockPayload(merged));
  } else if (kind === 'border') {
    await window.axios.put(`/api/border-nodes/${plot.id}`, borderNodePayload(merged));
  } else {
    await window.axios.put(`/api/path-nodes/${plot.id}`, pathNodePayload(merged));
  }
}

/**
 * Delete a GIS marker from its dedicated table.
 *
 * `cemeteryId` is mandatory for walkway nodes: the API refuses to delete a node
 * without an explicit cemetery scope, so a stale id from another park can never
 * remove a row. Block and border markers live in endpoints that scope themselves.
 */
export async function deleteGisMarker(
  id: string,
  lotType: string | undefined,
  cemeteryId?: string,
): Promise<void> {
  const kind = gisKindOf(lotType);
  if (kind === 'plot') return;

  let url: string;
  if (kind === 'block') {
    url = `/api/blocks/${id}`;
  } else if (kind === 'border') {
    url = `/api/border-nodes/${id}`;
  } else {
    if (!cemeteryId) throw new Error('Deleting a walkway node requires a cemetery scope.');

    url = `/api/path-nodes/${id}?cemetery_id=${encodeURIComponent(cemeteryId)}`;
  }

  try {
    await window.axios.delete(url);
  } catch (err: unknown) {
    if ((err as { response?: { status?: number } })?.response?.status !== 404) {
      throw err;
    }
  }
}

// ---------------------------------------------------------------------------
// Walkway chains
// ---------------------------------------------------------------------------

/** A point submitted as part of a walkway chain. `id` is present when editing. */
export interface ChainPoint {
  id?: string;
  lat: number;
  lng: number;
  node_label?: string | null;
}

export interface ChainNode extends PathNode {
  cemetery_id?: string;
}

export interface ChainEdge {
  id: string;
  cemetery_id?: string | null;
  from_node_id: string;
  to_node_id: string;
  distance_weight?: number;
  pathway_name?: string | null;
}

export interface ChainResult {
  nodes: ChainNode[];
  connections: ChainEdge[];
}

/**
 * Persist a whole walkway in one transaction.
 *
 * `POST /api/path-nodes/bulk` creates the nodes and their edges atomically, so
 * the database never ends up holding half of a pathway (which would show up as
 * an unreachable graph).
 */
export async function createPathway(input: {
  cemeteryId: string;
  nodeType?: 'path' | 'entrance';
  pathwayName?: string;
  nodes: ChainPoint[];
}): Promise<ChainResult> {
  const res = await window.axios.post('/api/path-nodes/bulk', {
    cemetery_id: input.cemeteryId,
    node_type: input.nodeType ?? 'path',
    pathway_name: input.pathwayName ?? null,
    nodes: input.nodes.map((node) => ({
      lat: node.lat,
      lng: node.lng,
      node_label: node.node_label ?? null,
    })),
  });

  return {
    nodes: (res.data?.data?.nodes ?? []) as ChainNode[],
    connections: (res.data?.data?.connections ?? []) as ChainEdge[],
  };
}

/**
 * Persist an edited walkway. Node ids are reused where the editor supplied
 * them, so editing a geometry never forks a second pathway.
 */
export async function updatePathway(input: {
  cemeteryId: string;
  pathwayName?: string;
  nodes: ChainPoint[];
}): Promise<ChainResult> {
  const res = await window.axios.put('/api/path-nodes/bulk', {
    cemetery_id: input.cemeteryId,
    pathway_name: input.pathwayName ?? null,
    nodes: input.nodes.map((node) => ({
      id: node.id ?? null,
      lat: node.lat,
      lng: node.lng,
      node_label: node.node_label ?? null,
    })),
  });

  return {
    nodes: (res.data?.data?.nodes ?? []) as ChainNode[],
    connections: (res.data?.data?.connections ?? []) as ChainEdge[],
  };
}

/** Delete a walkway's nodes, its routing edges and its adjacency rows. */
export async function deletePathway(cemeteryId: string, nodeIds: string[]): Promise<number> {
  if (nodeIds.length === 0) return 0;

  const res = await window.axios.delete('/api/path-nodes/bulk', {
    data: { cemetery_id: cemeteryId, node_ids: nodeIds },
  });

  return Number(res.data?.data?.deleted ?? 0);
}

// ---------------------------------------------------------------------------
// Node / edge operations
//
// These are the path editor's graph mutations. Each one is a single persisted
// operation the server validates on its own, so a rejected click can never
// leave a half-written graph behind. `syncConnections`' replace-all write stays
// the reconciliation pass; these are the authoritative writes for the actions
// that have real atomicity requirements (an edge split in particular).
// ---------------------------------------------------------------------------

/** Join two existing walkway nodes with a real routing edge. */
export async function connectPathNodes(input: {
  cemeteryId: string;
  fromId: string;
  toId: string;
  pathwayName?: string | null;
}): Promise<ChainEdge> {
  const res = await window.axios.post('/api/path-connections', {
    cemetery_id: input.cemeteryId,
    from_node_id: input.fromId,
    to_node_id: input.toId,
    pathway_name: input.pathwayName ?? null,
  });

  return res.data.data as ChainEdge;
}

/** Remove one routing edge, by id or by its endpoint pair. */
export async function disconnectPathEdge(input: {
  cemeteryId: string;
  edgeId?: string;
  fromId?: string;
  toId?: string;
}): Promise<number> {
  const res = await window.axios.delete('/api/path-connections', {
    data: {
      cemetery_id: input.cemeteryId,
      edge_id: input.edgeId ?? null,
      from_node_id: input.fromId ?? null,
      to_node_id: input.toId ?? null,
    },
  });

  return Number(res.data?.data?.deleted ?? 0);
}

/** The result of inserting a node into an existing walkway segment. */
export interface SplitEdgeResult {
  node: ChainNode;
  connections: ChainEdge[];
}

/**
 * Insert a node into an existing segment.
 *
 * The server re-projects the point onto the segment (so the node lands on the
 * line, not on the cursor) and performs the whole split — new vertex, old edge
 * removed, two new edges — inside one transaction.
 *
 * Both locators are sent. The endpoint pair is the stable identity of a
 * walkway; the row id is only an accelerator, and can be stale if the network
 * was rewritten since the editor last read it.
 */
export async function splitPathEdge(input: {
  cemeteryId: string;
  edgeId?: string;
  fromId?: string;
  toId?: string;
  lat: number;
  lng: number;
  nodeLabel?: string | null;
  nodeType?: 'path' | 'entrance';
}): Promise<SplitEdgeResult> {
  const res = await window.axios.post('/api/path-connections/split', {
    cemetery_id: input.cemeteryId,
    edge_id: input.edgeId ?? null,
    from_node_id: input.fromId ?? null,
    to_node_id: input.toId ?? null,
    lat: input.lat,
    lng: input.lng,
    node_label: input.nodeLabel ?? null,
    node_type: input.nodeType ?? 'path',
  });

  return {
    node: res.data.data.node as ChainNode,
    connections: (res.data.data.connections ?? []) as ChainEdge[],
  };
}

/**
 * Create one standalone walkway node.
 *
 * A node is a first-class object here: it does not need a chain, and joining it
 * to other nodes is a separate, later action. Returns the normalized marker so
 * the editor can adopt the server's id immediately.
 */
export async function createPathNode(input: {
  cemeteryId: string;
  lat: number;
  lng: number;
  nodeType?: 'path' | 'entrance';
  nodeLabel?: string | null;
}): Promise<Plot> {
  const res = await window.axios.post('/api/path-nodes', {
    cemetery_id: input.cemeteryId,
    lat: input.lat,
    lng: input.lng,
    node_type: input.nodeType ?? 'path',
    node_label: input.nodeLabel ?? null,
    is_accessible: true,
  });

  return normalizePathNode(res.data.data as PathNode);
}

/**
 * Human-readable message for an API error payload, falling back to `fallback`.
 *
 * Prefers the per-field `errors` map over the generic `error` string: the API
 * answers a validation failure with `error: "Validation failed"` *plus* a
 * specific message such as "Click further from the end of the segment…", and
 * surfacing the generic one leaves the engineer with nothing to act on.
 */
export function apiErrorMessage(err: unknown, fallback: string): string {
  const payload = (err as { response?: { data?: { error?: string; errors?: Record<string, string[]> } } })
    ?.response?.data;

  if (payload?.errors) {
    const first = Object.values(payload.errors).flat().find((msg) => Boolean(msg));
    if (first) return first;
  }

  if (payload?.error) return payload.error;

  return fallback;
}

/**
 * Split the editor's connection list into its two physical tables:
 * plot-to-plot adjacency stays in plot_connections; routing edges between
 * two walkway nodes go to path_connections.
 *
 * Border-to-border ordering is derived client-side from placement sequence and
 * needs no stored edge. Every other edge — including block and plot edges —
 * goes to plot_connections so nothing is silently discarded.
 */
export function splitConnections<T extends { fromId: string; toId: string }>(
  connections: T[],
  kindFor: (id: string) => GisKind,
): { plotConnections: T[]; pathConnections: T[] } {
  const plotConnections: T[] = [];
  const pathConnections: T[] = [];

  connections.forEach((conn) => {
    if (conn.fromId === conn.toId) return;

    const fromKind = kindFor(conn.fromId);
    const toKind = kindFor(conn.toId);

    // Border perimeter edges are re-derived from placement order on every
    // render, so persisting them would only create a second source of truth.
    if (fromKind === 'border' && toKind === 'border') return;

    // A walkable edge (path <-> entrance) joins the routing graph A* traverses.
    // Mixed plot <-> walkway edges express "this lot opens onto the walkway
    // here" and stay in plot_connections, where lot adjacency belongs.
    if (fromKind === 'path' && toKind === 'path') {
      pathConnections.push(conn);
      return;
    }

    plotConnections.push(conn);
  });

  return { plotConnections, pathConnections };
}
