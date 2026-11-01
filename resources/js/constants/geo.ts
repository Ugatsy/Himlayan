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

/**
 * Zoom level for flying to a single grave from the public "Find a loved one"
 * search (and the matching `?toLat=&toLng=` deep link) — not shared with
 * the Engineer workspace's own editing zoom.
 *
 * These call sites used to fly to 24-25. Plot icons are scaled by real
 * meters-per-pixel (see `pixelsPerMeter()`), so at 24 a ~2.5m grave renders
 * roughly 280px wide — one box fills the screen and every neighbouring lot
 * and walkway is panned off it. 20 is one step past the public map's native
 * tile zoom (`maxNativeZoom={19}`), so tiles stay sharp, and the grave still
 * renders comfortably above the `PLOT_MIN_PX` floor while leaving enough of
 * the surrounding block and paths on screen to orient by.
 */
export const SEARCH_FOCUS_ZOOM_LEVEL = 20;

/** Default zoom level when the map first loads. */
export const DEFAULT_MAP_ZOOM = 16;

/**
 * Safety-net fallback for the Engineer workspace re-read, in ms.
 *
 * The realtime path is the `plot.workspace.changed` broadcast, which points at
 * the workspace's own refetch through a 250 ms debounce in
 * `useEngineerCollaboration`. This interval only exists for writers that do not
 * yet fire that event (plot assignment, bulk imports), so it runs slowly on
 * purpose — it is a backstop, not a "keep the view fresh" dial. It is still
 * paired with the structural no-op check in lib/workspaceMerge.ts: a re-read
 * that finds nothing new changes no state and therefore triggers no writes.
 */
export const COLLAB_POLL_INTERVAL_MS = 60000;

/**
 * Walkway snapping tolerances, in REAL METERS.
 *
 * The editor works at zoom 19-21 where one screen pixel is roughly 0.2 m, so a
 * fixed *degree* threshold is meaningless across zooms. Everything path-related
 * therefore snaps on a real-world distance, measured by lib/pathNetwork.ts
 * (which projects locally to meters rather than converting via degrees here).
 */

/** A click within this distance of an existing walkway node reuses that node. */
export const PATH_NODE_SNAP_METERS = 0.5;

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
export const PATH_MIN_SEGMENT_METERS = 0.5;

/** Duration (seconds) of map.flyTo() animations. */
export const FLY_DURATION_SECONDS = 0.4;

/** Coordinate offset (degrees) applied when duplicating a single plot. */
export const DUPLICATE_SINGLE_OFFSET = 0.0012;

/** Base number used when generating a next plot number (e.g. "A-101"). */
export const PLOT_NUMBER_BASE = 101;

export const DEFAULT_REGULAR_PLOT_CAPACITY = 10;
export const MAX_REGULAR_PLOT_CAPACITY = 20;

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

/**
 * Screen-space floor for a plot footprint, in pixels.
 *
 * A lot's on-screen size is derived from its real size in metres, so it shrinks
 * as the engineer zooms out. At this latitude a standard 2.5 x 3 m lot works out
 * to roughly 1 px at zoom 16, 2 px at 17 and 4 px at 18 — still on the map, but
 * invisible in practice and impossible to grab or drag. That is why zooming out
 * to take in a whole park used to make every lot vanish while the border nodes
 * stayed put.
 *
 * lib/pathNetwork.ts already floors its node and entrance markers for exactly
 * this reason (PATH_NODE_MIN_PX, PATH_ENTRANCE_MIN_PX); this is the same floor
 * for lot footprints, so all three marker families agree on a minimum target.
 *
 * A floor only, never a ceiling: zoomed in, a lot must keep its true geographic
 * size or it could not be positioned against its neighbours. Only `scale`,
 * `baseW` and `baseH` are used for metre <-> pixel conversion, so flooring the
 * rendered box never shifts where a drag lands.
 */
export const PLOT_MIN_PX = 10;

/**
 * Layout metrics for the public Interactive Map's pathfinding surface.
 *
 * These live here, beside the geometry constants, because they are the same
 * class of value: a number that several components must agree on exactly, and
 * that must not be retyped as a literal at each use site. The navigator
 * presentation (bottom sheet vs. side panel) reads them; the Leaflet camera
 * reads the fit-padding ones so a framed route never hides behind the sheet.
 */

/**
 * Width in pixels at which the navigator switches from a bottom sheet to a
 * docked side panel. Matches Tailwind's `lg` breakpoint.
 */
export const DESKTOP_BREAKPOINT_PX = 1024;

/**
 * Height in pixels of the navigator sheet at its peek snap point: the grab
 * handle, the name/location line and a compact Directions action, so the map
 * is still readable behind it.
 *
 * Deliberately shallow — the peek point is what a visitor sees before they
 * touch anything. 136px (vs. the previous 96) is what the two-line name plus
 * the location line plus the compact Directions button actually measure;
 * going taller would eat into the map for information the visitor has not
 * asked to expand yet.
 */
export const NAV_SHEET_PEEK_PX = 136;

/** Snap point height at half screen, as a viewport-height percentage. */
export const NAV_SHEET_HALF_VH = 45;

/** Snap point height at full screen, as a viewport-height percentage. */
export const NAV_SHEET_FULL_VH = 80;

/**
 * Width in pixels of the docked side panel at and above DESKTOP_BREAKPOINT_PX.
 * Matches Tailwind's `w-96`.
 */
export const NAV_SIDE_PANEL_PX = 384;

/**
 * Height in pixels the public bottom tab bar occupies, inset included. The
 * sheet's peek point has to clear it so the two never overlap; the bar itself
 * is `bottom-3` with roughly 68px of content above it.
 */
export const NAV_BOTTOM_BAR_PX = 84;

/**
 * Uniform padding in pixels applied when framing the walking route, so the
 * route never touches the map edge under a panel or sheet.
 */
export const ROUTE_FIT_PADDING_PX = 24;

/**
 * Upper zoom bound for a route fit. Tight enough to frame a single walkway
 * leg, loose enough that a long cross-cemetery walk does not over-magnify.
 */
export const ROUTE_FIT_MAX_ZOOM = 24;

/**
 * Colour of the walkway network as a whole, drawn whenever a cemetery's pathways
 * are in view whether or not anyone has been searched for.
 *
 * Green is the "available network" colour: it matches the emerald the rest of
 * the public pages use for a confirmed, walkable thing, and it is the opposite
 * hue to the blue route so the two cannot be confused at a glance. The legend's
 * Path swatch and the generated offline map read these same constants, so the
 * three cannot drift apart.
 */
export const WALKWAY_COLOR = '#22c55e';

/**
 * Colour of the walkway segments that make up the route to a searched grave.
 *
 * Blue is the route colour throughout the app, including the route line in the
 * generated offline map and the destination pin. When a search resolves, the
 * segments on the route are re-drawn in this colour on top of the green network,
 * so the route reads as the network recoloured rather than as a second,
 * unrelated line floating above it.
 */
export const ROUTE_COLOR = '#1d4ed8';

/**
 * Colour of the casing drawn under the route, so a blue route stays legible
 * where it crosses the green network it follows.
 */
export const ROUTE_CASING_COLOR = '#ffffff';

/**
 * Largest absolute latitude a coordinate may carry.
 *
 * Sanity bound on a deep-linked coordinate pair. Not a precision bound: the
 * point is to refuse a pair that clearly is not a real place.
 */
export const MAX_ABS_LATITUDE = 90;

/**
 * Largest absolute longitude a coordinate may carry.
 */
export const MAX_ABS_LONGITUDE = 180;

/**
 * How far, in degrees, a deep-linked point may sit from the map's default
 * centre and still be treated as a genuine "get directions to this spot" link.
 *
 * Roughly 1 degree is about 111km of latitude, which is several times the span
 * of a municipal cemetery and still wide enough for any lot in it. This is the
 * check that actually catches the `0, 0` case, because `0` sits comfortably
 * inside the MAX_ABS_* range above and so a range test alone lets it through.
 *
 * Without it, `0,0` is "the nearest grave to the Atlantic", which selects the
 * southernmost, westernmost lot in the cemetery.
 */
export const DEEP_LINK_CENTER_TOLERANCE_DEG = 1;

/**
 * Width in pixels at which the public bottom tab bar disappears.
 *
 * The bar is `md:hidden`, so it only exists strictly below this width. The
 * navigator sheet and the route fit both have to reserve room for it, and the
 * reservation has to be conditional on exactly this breakpoint or the two
 * surfaces will either overlap on a tablet or leave a dead gap on a phone.
 */
export const MD_BREAKPOINT_PX = 768;

/**
 * Height in pixels of the public map's top overlay.
 *
 * The loved-one search sits at the top of the map; the legend moved to the
 * bottom-left corner, so it no longer shares this reservation. Framing a route
 * has to reserve this much at the top, or the gate end of the line disappears
 * behind the search bar.
 */
export const MAP_TOP_OVERLAY_PX = 120;

/**
 * Duration in seconds of the navigator sheet's snap animation.
 *
 * Short by design: a sheet is a direct response to a tap or a flick, and a
 * slower transition reads as lag. Also the duration of the CSS transition on the
 * map's attribution offset, which has to match so the two surfaces move
 * together.
 */
export const SHEET_SNAP_DURATION_S = 0.3;

/**
 * Flick speed in pixels per second that commits a sheet drag to the next or
 * previous snap point, regardless of how far it was actually dragged.
 *
 * A slow drag releases on proximity to the nearest snap; a fast one is treated
 * as a deliberate flick. Without this threshold, a short fast flick toward the
 * top snaps back down, which is what makes a sheet feel unresponsive.
 */
export const SHEET_DRAG_VELOCITY_PX_S = 500;
