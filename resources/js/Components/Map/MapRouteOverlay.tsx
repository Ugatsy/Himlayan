import { Pane, Polyline, Marker } from 'react-leaflet';
import L from 'leaflet';
import type { LatLng } from '@/lib/pathNetwork';
import { ROUTE_COLOR, ROUTE_CASING_COLOR } from '@/constants/geo';

/**
 * Leaflet z-index bands, as named constants.
 *
 * Leaflet's own panes sit at fixed values (tiles 200, overlay 400, markers 600,
 * popups 700), so a component that wants to sit between two of them has to
 * hard-code a number. Naming them here keeps the intent readable: the route
 * line is above ordinary overlays but below markers, and the route's own
 * endpoints are above everything the map draws itself.
 */
const ROUTE_LINE_PANE_Z = 450;
const ROUTE_MARKER_PANE_Z = 650;

/** Gold used for the gate badge. Matches the gold accent on the public pages. */
const GATE_BADGE_FILL = '#c9a24d';

/** Pixel size of the gate badge. */
const GATE_BADGE_PX = 26;

/** Escape a value interpolated into the marker's HTML. */
function escapeHtml(value: string): string {
  return value.replace(
    /[<>&"']/g,
    (ch) =>
      ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[ch] as string,
  );
}

/**
 * Cap a label chip so a long gate name cannot cover the route.
 *
 * The chip is a map annotation, not a paragraph, so it is truncated rather than
 * wrapped. The full name stays in the marker's accessible title.
 */
function chipText(value: string, maxChars: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars - 1)}…`;
}

interface RouteEndpoint {
    lat: number;
    lng: number;
    label?: string | null;
}

interface MapRouteOverlayProps {
    positions: LatLng[];
    /** Where the walk starts. Null when the route has no resolved gate. */
    gate: RouteEndpoint | null;
}

/**
 * The walking route: its line, and its starting gate.
 *
 * The line is a white casing under a solid blue stroke. The casing is what makes
 * a route legible where it crosses the teal walkway network it follows, because
 * both are lines of similar weight and would otherwise read as one ambiguous
 * stroke. The stroke is solid rather than dashed deliberately: a dash pattern is
 * read as "you have not walked this part yet", which is not true of a route that
 * has already been computed and is being described.
 *
 * There is deliberately no destination marker here. The selected plot already
 * has its own pulsing highlight pin drawn by the page, and a second lot marker
 * at the same coordinate used to sit on top of it labelled with the lot number
 * — one grave, two overlapping pins. The gate is the only endpoint this overlay
 * draws, since nothing else marks where the walk starts.
 *
 * The marker is `interactive={false}`. It carries no popup and no click
 * behaviour, and leaving it non-interactive means the line and the plot markers
 * underneath still receive pointer events as normal.
 */
const MapRouteOverlay: React.FC<MapRouteOverlayProps> = ({ positions, gate }) => {
  if (positions.length < 2) return null;

  const gateChip = gate?.label ? chipText(gate.label, 18) : 'Gate';

  const gateIcon = L.divIcon({
    className: 'himlayan-route-gate',
    html: `
      <div style="display:flex;align-items:center;gap:6px;white-space:nowrap;">
        <div style="
          width:${GATE_BADGE_PX}px;height:${GATE_BADGE_PX}px;border-radius:50%;
          background:${GATE_BADGE_FILL};border:2px solid #ffffff;
          display:flex;align-items:center;justify-content:center;
          font:800 ${Math.round(GATE_BADGE_PX * 0.44)}px/1 system-ui,sans-serif;
          color:#0b1535;box-shadow:0 2px 6px rgba(11,21,53,0.35);
        ">G</div>
        <div style="
          background:rgba(255,255,255,0.95);border:1px solid #e2e8f0;
          border-radius:999px;padding:2px 7px;
          font:600 10px/1.2 system-ui,sans-serif;color:#0b1535;
        ">${escapeHtml(gateChip)}</div>
      </div>
    `,
    // The chip extends to the right of the badge, so the icon box has to cover
    // both or the browser will clip the div.
    iconSize: [GATE_BADGE_PX + 78, GATE_BADGE_PX],
    iconAnchor: [GATE_BADGE_PX / 2, GATE_BADGE_PX / 2],
  });

  return (
    <>
      {/* The route, drawn OVER the green network rather than instead of it. The
          vertices are the same walkway nodes, so this reads as the network
          recoloured blue along the walked path rather than as a separate line
          floating above an unrelated one. The white casing is what keeps it
          legible at the crossings, where green and blue meet. */}
      <Pane name="route-line" style={{ zIndex: ROUTE_LINE_PANE_Z }}>
        <Polyline
          positions={positions}
          pathOptions={{
            color: ROUTE_CASING_COLOR,
            weight: 11,
            opacity: 0.9,
            lineCap: 'round',
            lineJoin: 'round',
          }}
        />
        <Polyline
          positions={positions}
          pathOptions={{
            color: ROUTE_COLOR,
            weight: 6,
            opacity: 1,
            lineCap: 'round',
            lineJoin: 'round',
          }}
        />
      </Pane>

      <Pane name="route-markers" style={{ zIndex: ROUTE_MARKER_PANE_Z }}>
        {gate && (
          <Marker
            position={[gate.lat, gate.lng]}
            icon={gateIcon}
            interactive={false}
            keyboard={false}
            alt={gate.label?.trim() || 'Gate'}
            title={gate.label?.trim() || 'Gate'}
          />
        )}
      </Pane>
    </>
  );
};

export default MapRouteOverlay;