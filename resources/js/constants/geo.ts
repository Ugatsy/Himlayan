/**
 * Shared geometry constants for the Engineer workspace map.
 * Kept in one module so every coordinate/zoom/duration value has a name and a single source of truth.
 */

/** Default cemetery id used when a plot/map has no cemetery assignment. */
export const DEFAULT_CEMETERY_ID = 'default-himlayan';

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

/** Distance (degrees) under which a drawn point snaps to an existing path node. */
export const PATH_SNAP_THRESHOLD = 0.003;

/** Duration (seconds) of map.flyTo() animations. */
export const FLY_DURATION_SECONDS = 0.4;

/** Coordinate offset (degrees) applied when duplicating a single plot. */
export const DUPLICATE_SINGLE_OFFSET = 0.0012;

/** Coordinate offset (degrees) applied when duplicating many plots. */
export const DUPLICATE_MULTI_OFFSET = 0.003;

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

/** Convert a length in screen pixels to meters at the given zoom/latitude. */
export function pixelsToMeters(px: number, lat: number, zoomLevel: number): number {
  return px * metersPerPixel(lat, zoomLevel);
}
