import { useEffect } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import type { LatLng } from '@/lib/pathNetwork';
import { ROUTE_FIT_PADDING_PX, ROUTE_FIT_MAX_ZOOM } from '@/constants/geo';

/**
 * Milliseconds to wait before reframing after the route or the reserved space
 * changes.
 *
 * Without this, dragging the navigator sheet would call `fitBounds` on every
 * animation frame of the drag, which fights the drag: the map re-frames while
 * the visitor is moving it, and the line slides under their finger.
 */
const REFIT_DEBOUNCE_MS = 200;

/** Pixels reserved on one side of the map by an overlay that is not the map. */
export interface RouteFitInset {
    top: number;
    bottom: number;
}

interface RouteFitControllerProps {
    positions: LatLng[];
    inset: RouteFitInset;
}

/**
 * Frames the walking route so it is fully visible in the space the overlays
 * leave it.
 *
 * `fitBounds` normally centres its subject in the container, which on this page
 * is wrong twice over: the search bar and legend chip cover the top, and the
 * navigator sheet covers the bottom. Centring a route underneath a sheet hides
 * the end of the walk, which is the one end the visitor needs to see, so the
 * padding is asymmetric and driven by the live inset.
 *
 * Ordering relative to the existing fly-to: selecting a lot flies to the grave
 * immediately, which is right, because that happens before any route exists and
 * gives immediate feedback. The route arrives a moment later from the server,
 * and this controller then frames the whole walk. Both are wanted and they are
 * not in conflict, because the fly-to only ever runs on an explicit selection and
 * this only runs when there is a route to frame.
 */
const RouteFitController: React.FC<RouteFitControllerProps> = ({ positions, inset }) => {
  const map = useMap();

  // Flattened into strings rather than compared by identity. `positions` is
  // rebuilt from scratch on every render of the page, so depending on the array
  // itself would refit the map on every render, including renders that changed
  // nothing about the route.
  const routeKey = positions.map((p) => p.join(',')).join('|');
  const insetKey = `${inset.top}:${inset.bottom}`;

  useEffect(() => {
    if (positions.length < 2) return;

    const timer = setTimeout(() => {
      const bounds = L.latLngBounds(positions);
      if (!bounds.isValid()) return;

      map.fitBounds(bounds, {
        paddingTopLeft: [ROUTE_FIT_PADDING_PX, inset.top + ROUTE_FIT_PADDING_PX] as L.PointExpression,
        paddingBottomRight: [ROUTE_FIT_PADDING_PX, inset.bottom + ROUTE_FIT_PADDING_PX] as L.PointExpression,
        maxZoom: ROUTE_FIT_MAX_ZOOM,
        animate: true,
      });
    }, REFIT_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [map, positions, routeKey, insetKey, inset.top, inset.bottom]);

  return null;
};

export default RouteFitController;