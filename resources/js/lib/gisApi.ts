import type { BorderNode, PathNode, Plot } from '@/types';

/**
 * Persistence routing for GIS map markers.
 *
 * Burial lots (single / family / apartment) stay in `plots`. Border markers
 * (incl. legacy block rectangles) persist in `border_nodes`, and path /
 * entrance markers persist in `path_nodes`. The map editor keeps a unified
 * Plot-shaped local state; these helpers translate at the API boundary.
 */
export type GisKind = 'plot' | 'border' | 'path';

export function gisKindOf(lotType: string | undefined): GisKind {
  if (lotType === 'border' || lotType === 'block') return 'border';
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
    lot_type: row.border_type === 'block_border' ? 'block' : 'border',
    capacity: 1,
    current_occupants: 0,
    status: 'available',
    width: row.width ?? undefined,
    height: row.height ?? undefined,
    rotation: row.rotation ?? undefined,
    color: row.color ?? undefined,
    cemetery_id: row.cemetery_id ?? undefined,
  };
}

/** path_nodes row -> unified marker shape used by the map editor. */
export function normalizePathNode(row: PathNode): Plot {
  return {
    id: row.id,
    plot_number: row.node_label ?? row.id,
    section: 'A',
    lat: row.lat,
    lng: row.lng,
    lot_type: row.node_type,
    capacity: 1,
    current_occupants: 0,
    status: 'available',
    rotation: row.rotation ?? undefined,
    width: row.width ?? undefined,
    height: row.height ?? undefined,
    color: row.color ?? undefined,
    cemetery_id: row.cemetery_id ?? undefined,
  };
}

function borderNodePayload(plot: Plot): Record<string, unknown> {
  return {
    cemetery_id: plot.cemetery_id ?? null,
    section: plot.section || null,
    // Blocks keep their rectangle geometry as block_border rows.
    border_type: plot.lot_type === 'block' ? 'block_border'
      : (plot.section && plot.section !== 'A' ? 'section_border' : 'cemetery_boundary'),
    label: plot.plot_number,
    lat: plot.lat ?? 0,
    lng: plot.lng ?? 0,
    width: plot.width ?? null,
    height: plot.height ?? null,
    rotation: plot.rotation ?? null,
    color: plot.color ?? null,
  };
}

function pathNodePayload(plot: Plot): Record<string, unknown> {
  return {
    cemetery_id: plot.cemetery_id ?? null,
    node_type: plot.lot_type === 'entrance' ? 'entrance' : 'path',
    node_label: plot.plot_number,
    lat: plot.lat ?? 0,
    lng: plot.lng ?? 0,
    rotation: plot.rotation ?? null,
    width: plot.width ?? null,
    height: plot.height ?? null,
    color: plot.color ?? null,
    is_accessible: true,
  };
}

/** Create a GIS marker in its dedicated table. Returns the normalized marker. */
export async function createGisMarker(plot: Plot): Promise<Plot | null> {
  const kind = gisKindOf(plot.lot_type);
  if (kind === 'plot') return null;

  const url = kind === 'border' ? '/api/border-nodes' : '/api/path-nodes';
  const payload = kind === 'border' ? borderNodePayload(plot) : pathNodePayload(plot);
  const res = await window.axios.post(url, payload);

  if (!res.data?.success || !res.data.data) return null;

  const row = res.data.data as Record<string, unknown>;
  return kind === 'border' ? normalizeBorderNode(row as unknown as BorderNode) : normalizePathNode(row as unknown as PathNode);
}

/** Update a GIS marker's fields in its dedicated table. */
export async function updateGisMarker(plot: Plot, fields: Partial<Plot>): Promise<void> {
  const kind = gisKindOf(plot.lot_type);
  if (kind === 'plot') return;

  const url = kind === 'border' ? `/api/border-nodes/${plot.id}` : `/api/path-nodes/${plot.id}`;
  await window.axios.put(url, kind === 'border' ? borderNodePayload({ ...plot, ...fields }) : pathNodePayload({ ...plot, ...fields }));
}

/** Delete a GIS marker from its dedicated table. */
export async function deleteGisMarker(id: string, lotType: string | undefined): Promise<void> {
  const kind = gisKindOf(lotType);
  if (kind === 'plot') return;

  const url = kind === 'border' ? `/api/border-nodes/${id}` : `/api/path-nodes/${id}`;
  try {
    await window.axios.delete(url);
  } catch (err: unknown) {
    if ((err as { response?: { status?: number } })?.response?.status !== 404) {
      throw err;
    }
  }
}

/**
 * Split the editor's connection list into its two physical tables:
 * plot-to-plot adjacency stays in plot_connections; routing edges between
 * path/entrance nodes go to path_connections. Border-to-border ordering is
 * derived client-side from placement order and needs no stored edge.
 */
export function splitConnections<T extends { fromId: string; toId: string }>(
  connections: T[],
  kindFor: (id: string) => GisKind,
): { plotConnections: T[]; pathConnections: T[] } {
  const plotConnections: T[] = [];
  const pathConnections: T[] = [];

  connections.forEach((conn) => {
    const fromKind = kindFor(conn.fromId);
    const toKind = kindFor(conn.toId);
    // Mixed edges (plot <-> path node) persist in plot_connections too —
    // they express "this lot connects to the walkway here". Border-to-border
    // ordering is derived from placement sequence and needs no stored edge.
    if (fromKind === 'path' && toKind === 'path') pathConnections.push(conn);
    else if (fromKind !== 'border' && toKind !== 'border') plotConnections.push(conn);
  });

  return { plotConnections, pathConnections };
}
