/**
 * Shared geometry constants for the Engineer workspace map.
 * Kept in one module so every coordinate/zoom/duration value has a name and a single source of truth.
 */

/** Default cemetery id used when a plot/map has no cemetery assignment. */
export const DEFAULT_CEMETERY_ID = 'default-himlayan';

/**
 * Label for the `DEFAULT_CEMETERY_ID` scope in the cemetery picker.
 *
 * `DEFAULT_CEMETERY_ID` is an internal scoping sentinel — it is what plots that
 * have no `cemetery_id` fall back to — and it is not a real cemetery. It used to
 * be labelled "Himlayan Memorial Park" at "Metro Manila", which made the
 * placeholder read as a genuine record and left engineers adding boundary
 * geometry to a cemetery that was never theirs. Nothing here is persisted: the
 * label is purely so the UI can say, honestly, that these plots are not yet
 * assigned to a cemetery of their own.
 */
export const UNASSIGNED_CEMETERY_NAME = 'Unassigned plots';

/** Default map view center (Himlayan Memorial Park). */
export const DEFAULT_MAP_CENTER: [number, number] = [16.52559, 121.18897];

/** Default polygon corner coords for a new Himlayan cemetery. */
export const DEFAULT_HIMLAYAN_POLYGON: [number, number][] = [
  [16.528, 121.187],
  [16.528, 121.191],
  [16.523, 121.191],
  [16.523, 121.187],
];

/** Fallback latitude used when a plot has no coordinates yet. */
export const FALLBACK_PLOT_LAT = 16.52559;

/** Fallback longitude used when a plot has no coordinates yet. */
export const FALLBACK_PLOT_LNG = 121.18897;

/** Zoom level used by map.flyTo() when focusing a cemetery or plot. */
export const FOCUS_ZOOM_LEVEL = 17;

/** Default zoom level when the map first loads. */
export const DEFAULT_MAP_ZOOM = 16;

/**
 * Walkway snapping tolerances, in REAL METERS.
 *
 * The editor works at zoom 19-21 where one screen pixel is roughly 0.2 m, so a
 * fixed *degree* threshold is meaningless across zooms. Everything path-related
 * therefore snaps on a real-world distance, measured by lib/pathNetwork.ts
 * (which projects locally to meters rather than converting via degrees here).
 */

/** A click within this distance of an existing walkway node reuses that node. */
export const PATH_NODE_SNAP_METERS = 2.5;

/**
 * A click within this distance of an existing walkway segment splits it.
 *
 * Treated as a floor only: `lib/pathNetwork.ts` widens the real tolerance to at
 * least `PATHWAY_HIT_TOLERANCE_PX` screen pixels, because hit testing is a
 * screen-space concern and a fixed meter threshold becomes sub-pixel when the
 * engineer zooms out to the whole cemetery.
 */
export const PATH_SEGMENT_SNAP_METERS = 1.5;

/** Two consecutive draft points closer than this are a duplicate, not a segment. */
export const PATH_MIN_SEGMENT_METERS = 1;

/** Duration (seconds) of map.flyTo() animations. */
export const FLY_DURATION_SECONDS = 0.4;

/** Coordinate offset (degrees) applied when duplicating a single plot. */
export const DUPLICATE_SINGLE_OFFSET = 0.0012;

/** Base number used when generating a next plot number (e.g. "A-101"). */
export const PLOT_NUMBER_BASE = 101;

/** Minimum number of border nodes required to form a boundary polygon. */
export const MIN_BORDER_PLOTS = 3;

/** Minimum number of polygon corners required to render a boundary. */
export const MIN_POLYGON_POINTS = 3;

/** Ground resolution (meters per pixel) at zoom 0 on the equator for Web Mercator tiles. */
export const METERS_PER_PIXEL_AT_ZOOM_0 = 156543.03392;

/**
 * Meters represented by one screen pixel at the given zoom and latitude
 * (Web Mercator ground resolution). Plots store width/height in meters, so
 * multiplying by pixelsPerMeter() yields their true geographic footprint in
 * screen space at any zoom level.
 */
export function metersPerPixel(lat: number, zoomLevel: number): number {
  return (
    METERS_PER_PIXEL_AT_ZOOM_0 *
    Math.cos((lat || FALLBACK_PLOT_LAT) * (Math.PI / 180)) /
    Math.pow(2, zoomLevel)
  );
}

/** Screen pixels occupied by one meter at the given zoom and latitude. */
export function pixelsPerMeter(lat: number, zoomLevel: number): number {
  return 1 / metersPerPixel(lat, zoomLevel);
}
