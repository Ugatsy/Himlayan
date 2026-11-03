import type { Plot } from '@/types';
import { isGisMarker } from './gisApi';

/**
 * Merge rules for the Engineer workspace's collaboration poll.
 *
 * The workspace re-reads the server every few seconds so a co-engineer's work
 * shows up without a manual refresh. Both merges here are built around one
 * contract: **when the incoming data says nothing new, return the previous array
 * reference.**
 *
 * That matters because the editor keeps a debounced replace-all writer that
 * persists the whole connection graph whenever `connections` changes. Returning
 * a fresh-but-equal array would make React re-render, re-run that effect, and
 * push every edge back to the database — a destructive no-op, once per poll,
 * forever. Handing back the same reference lets React bail out of the render
 * entirely, so nothing downstream fires.
 */

/**
 * localStorage key used to tell *other* tabs that plot data changed.
 *
 * `ContractForm` writes a timestamp under this key after saving, which is what
 * makes a `storage` event fire in every other open tab. Matching on the key
 * matters: the `storage` event fires for any key that changed, so an unscoped
 * listener reloads the whole map when another tab merely writes a preference.
 */
export const PLOTS_UPDATED_STORAGE_KEY = 'himlayan_plots_updated_at';

/** A connection as the workspace editor models it. */
export interface MergeableConnection {
  id: string;
  fromId: string;
  toId: string;
  cemetery_id?: string;
}

/**
 * Sentinel scope for plots that have no `cemetery_id`.
 *
 * It is a client-side grouping key, never a real cemetery id, so it must never
 * reach an API payload. It does still appear in local state, where it is the
 * "Unassigned plots" bucket.
 */
const FALLBACK_SCOPE = 'default-himlayan';

/**
 * Read a connection's scope, mapping the absent case onto the sentinel.
 *
 * Every local read has to go through this. Comparing `c.cemetery_id` directly
 * treats "no scope" and "a real cemetery" as different, which is what made a
 * sentinel-tagged row look like it belonged to a different park.
 */
export function scopeOf(connection: { cemetery_id?: string }): string {
  return connection.cemetery_id ?? FALLBACK_SCOPE;
}

/** Read a plot's scope with the same sentinel fallback. */
export function plotScopeOf(plot: { cemetery_id?: string }): string {
  return plot.cemetery_id ?? FALLBACK_SCOPE;
}

// ---------------------------------------------------------------------------
// Plots
// ---------------------------------------------------------------------------

/**
 * The plot fields a poll is allowed to consider.
 *
 * `updated_at` and the computed occupancy fields are included because a
 * co-engineer finalising a contract changes exactly those, and a plot whose
 * status flipped server-side must still be picked up.
 */
function plotFingerprint(plot: Plot): string {
  return JSON.stringify([
    plot.id,
    plot.plot_number,
    plot.name ?? null,
    plot.section,
    plot.lot_type,
    plot.lat ?? null,
    plot.lng ?? null,
    plot.width ?? null,
    plot.height ?? null,
    plot.rotation ?? null,
    plot.color ?? null,
    plot.notes ?? null,
    plot.capacity,
    plot.status,
    plot.computed_status,
    plot.is_accessible ?? null,
    plot.lot_view ?? null,
    plot.lot_kind ?? null,
    plot.polygon_vertices ?? null,
    plot.cemetery_id ?? null,
    plot.block_id ?? null,
    plot.border_id ?? null,
    plot.updated_at ?? plot.updatedAt ?? null,
  ]);
}

/** Order-insensitive structural comparison of two plot lists. */
export function plotsEquivalent(a: Plot[], b: Plot[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;

  const byId = new Map<string, string>();
  for (const plot of a) byId.set(plot.id, plotFingerprint(plot));

  for (const plot of b) {
    const seen = byId.get(plot.id);
    if (seen === undefined) return false;
    if (seen !== plotFingerprint(plot)) return false;
    byId.delete(plot.id);
  }

  return byId.size === 0;
}

/**
 * Fold a poll's server plots into the editor's local plot list.
 *
 * Three cases, in priority order:
 *
 * - **Pending create** (`pendingIds`): the row is still being written, so the
 *   optimistic local object is the only truth. Dropping it makes the save
 *   callback believe the engineer deleted the marker.
 * - **Dirty** (`dirtyIds`): the engineer has an unsaved local edit, so the whole
 *   local object is kept. Partial preservation is not enough here — an earlier
 *   version kept only `width/height/lat/lng/rotation`, which silently reverted
 *   `polygon_vertices`, `notes`, `color`, `plot_number`, `capacity`,
 *   `is_accessible` and `lot_view` on every single poll.
 * - **Deleting** (`deletingIds`): a DELETE for this id is in flight. The
 *   optimistic removal already dropped it from `prev`, so without this case
 *   it is absent from `localById` and falls through to "clean" — and the
 *   server, which has not committed the delete yet, hands it straight back.
 *   A poll landing in that window resurrects a plot the engineer just deleted.
 *   Dropping it here instead trusts the in-flight local delete over a stale
 *   server read; the next poll after the delete commits confirms it is gone.
 * - **Clean**: the server object wins outright, so a co-engineer's change lands.
 *
 * Returns the `prev` reference unchanged when nothing differs, which is what
 * stops the poll from re-arming the debounced connection writer.
 */
export function mergeServerPlots(
  prev: Plot[],
  server: Plot[],
  options: {
    cemeteryId: string;
    pendingIds?: ReadonlySet<string>;
    dirtyIds?: ReadonlySet<string>;
    deletingIds?: ReadonlySet<string>;
    localAtRequest?: ReadonlyMap<string, Plot>;
  },
): Plot[] {
  const { cemeteryId, pendingIds, dirtyIds, deletingIds, localAtRequest } = options;

  const prevActive = prev.filter((p) => plotScopeOf(p) === cemeteryId);
  const prevOthers = prev.filter((p) => plotScopeOf(p) !== cemeteryId);

  if (prevActive.length === 0 && server.length === 0) return prev;

  const localById = new Map(prevActive.map((p) => [p.id, p]));

  const merged = server
    .filter((incoming) => !deletingIds?.has(incoming.id))
    .map((incoming) => {
      const local = localById.get(incoming.id);
      if (!local) return incoming;

      if (pendingIds?.has(incoming.id)) return local;
      if (dirtyIds?.has(incoming.id)) return local;
      if (localAtRequest && localAtRequest.get(local.id) !== local) return local;

      return incoming;
    });

  // Keep optimistic markers whose create is still in flight: they are absent
  // from the server payload, but dropping them now makes the background POST
  // callback think the engineer deleted them.
  const incomingIds = new Set(server.map((p) => p.id));
  const pendingLocals = prevActive.filter(
    (p) => (pendingIds?.has(p.id) ?? false) && !incomingIds.has(p.id)
  );

  const next = [...prevOthers, ...merged, ...pendingLocals];
  return plotsEquivalent(prev, next) ? prev : next;
}

/** Accept server-normalized fields only where no newer local edit changed them. */
export function mergeSavedPlot(local: Plot, saved: Plot, attempted: Plot): Plot {
  const newerFields = Object.fromEntries(
    (Object.keys(local) as (keyof Plot)[])
      .filter((key) => !Object.is(local[key], attempted[key]))
      .map((key) => [key, local[key]]),
  );
  return { ...saved, ...newerFields };
}

/**
 * Fold a freshly-fetched cemetery's border/block/path markers into local
 * state, used when switching the active cemetery.
 *
 * Unlike `mergeServerPlots`, `fresh` here is never the complete plot set —
 * just one cemetery's GIS markers — so this must never drop anything
 * `mergeServerPlots` would have kept untouched: every ordinary burial plot
 * (any scope), and every GIS marker belonging to a *different* cemetery.
 * Only `cemeteryId`'s own border/block/path markers are replaced outright,
 * exactly as a fresh fetch for that one cemetery dictates — except a pending
 * create or a locally-dirty marker the fetch does not yet know about, which
 * are kept so a switch mid-edit cannot discard it.
 */
export function mergeCemeteryGisMarkers(
  prev: Plot[],
  fresh: Plot[],
  options: {
    cemeteryId: string;
    pendingIds?: ReadonlySet<string>;
    dirtyIds?: ReadonlySet<string>;
  },
): Plot[] {
  const { cemeteryId, pendingIds, dirtyIds } = options;
  const freshIds = new Set(fresh.map((p) => p.id));

  const kept = prev.filter((p) => {
    if (!isGisMarker(p.lot_type)) return true;
    if (plotScopeOf(p) !== cemeteryId) return true;
    return ((pendingIds?.has(p.id) ?? false) || (dirtyIds?.has(p.id) ?? false)) && !freshIds.has(p.id);
  });

  const next = [...kept, ...fresh];
  return plotsEquivalent(prev, next) ? prev : next;
}

/**
 * Roll a failed bulk-drag save back to each plot's pre-drag position — but
 * only where the plot still sits exactly where the failed attempt left it.
 *
 * A plot moved again (another drag, a collaboration-poll update) since the
 * failed attempt is newer truth than that attempt's own starting point, so
 * reverting it would silently discard whatever moved it next. Comparing
 * against `attempted` (not just checking a dirty flag) is what catches that:
 * only an exact match proves nothing has touched the plot since.
 */
export function revertUnconfirmedPositions(
  plots: Plot[],
  attempted: ReadonlyMap<string, { lat: number; lng: number }>,
  original: Record<string, { lat: number; lng: number }>,
): Plot[] {
  return plots.map((p) => {
    const attemptedPos = attempted.get(p.id);
    const originalPos = original[p.id];
    if (!attemptedPos || !originalPos) return p;
    if (p.lat !== attemptedPos.lat || p.lng !== attemptedPos.lng) return p;
    return { ...p, lat: originalPos.lat, lng: originalPos.lng };
  });
}

// ---------------------------------------------------------------------------
// Plot-list writers (create / temp-id swap)
// ---------------------------------------------------------------------------

/**
 * Append plots, skipping any whose id is already in `prev`.
 *
 * The collaboration poll can deliver a just-created row (via the
 * `PlotWorkspaceChanged` broadcast) before the HTTP response handler appends
 * the same one. Blind `[...incoming, ...prev]` then leaves two entries with
 * the same id — a React-key collision and a landmine for every
 * id-keyed lookup downstream.
 *
 * Returns `prev` unchanged when nothing new remains, so callers that append
 * inside a `setPlots` updater do not force a re-render for a no-op.
 */
export function appendUniquePlots(prev: Plot[], incoming: Plot[]): Plot[] {
  if (incoming.length === 0) return prev;

  const existing = new Set(prev.map((p) => p.id));
  const fresh = incoming.filter((p) => !existing.has(p.id));

  return fresh.length === 0 ? prev : [...fresh, ...prev];
}

/**
 * Replace a temp-id optimistic row with its server row.
 *
 * Two shapes, and picking the wrong one is how same-id duplicates were born:
 *
 * - **Normal**: the temp is in `prev` and the real id is not. Map temp →
 *   `resolved`, and rewrite any `block_id` still pointing at the temp.
 * - **Poll won the race**: the collaboration poll already delivered
 *   `resolved.id` while the temp was still pending (the create POST had
 *   committed server-side, the response handler had not run yet). Mapping the
 *   temp onto the existing entry would leave *two* rows with the same id, so
 *   the temp is dropped and `resolved` (which already carries any local
 *   geometry edits the caller merged in) replaces the polled copy.
 *
 * Callers must handle the "temp is gone entirely" case *before* calling
 * (the user deleted the marker mid-flight → the server row is orphaned and
 * must be deleted); this helper returns `prev` unchanged in that case.
 */
export function swapTempPlotId(prev: Plot[], tempId: string, resolved: Plot): Plot[] {
  const hasTemp = prev.some((p) => p.id === tempId);
  const hasResolved = prev.some((p) => p.id === resolved.id);

  if (!hasTemp) {
    return prev;
  }

  if (hasResolved) {
    return prev
      .filter((p) => p.id !== tempId)
      .map((p) => {
        if (p.id === resolved.id) return resolved;
        if (p.block_id === tempId) return { ...p, block_id: resolved.id };
        return p;
      });
  }

  return prev.map((p) => {
    if (p.id === tempId) return resolved;
    if (p.block_id === tempId) return { ...p, block_id: resolved.id };
    return p;
  });
}

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------

/** An edge is identified by its endpoints; the server's row id is not stable. */
function connectionFingerprint(connection: MergeableConnection): string {
  return `${connection.fromId}>${connection.toId}@${scopeOf(connection)}`;
}

/** Order-insensitive structural comparison of two connection lists. */
export function connectionsEquivalent(a: MergeableConnection[], b: MergeableConnection[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;

  const seen = new Set(a.map(connectionFingerprint));
  if (seen.size !== a.length) return false;

  for (const connection of b) {
    if (!seen.delete(connectionFingerprint(connection))) return false;
  }

  return seen.size === 0;
}

/**
 * Replace one cemetery's edges with the server's, keeping other cemeteries'.
 *
 * Plot adjacency and walkway routing live in different tables but share the
 * editor's single `connections` list, so they must be merged into one incoming
 * set before replacing — two separate replacements would make the second erase
 * the first.
 *
 * The scope test goes through `scopeOf`, so rows the editor is holding without
 * an explicit `cemetery_id` are recognised as belonging to the sentinel scope
 * instead of being mistaken for a different park and kept alongside the real
 * rows. That duplication is what made the debounced writer see a changed graph
 * on every poll and re-persist an identical edge set forever.
 *
 * Returns the `prev` reference when the result is structurally unchanged.
 */
export function mergeServerConnections(
  prev: MergeableConnection[],
  server: MergeableConnection[],
  cemeteryId: string,
): MergeableConnection[] {
  const otherCemeteries = prev.filter((c) => scopeOf(c) !== cemeteryId);
  const next = [...otherCemeteries, ...server];

  return connectionsEquivalent(prev, next) ? prev : next;
}
