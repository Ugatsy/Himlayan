import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import type { LatLng } from '@/lib/pathNetwork';
import { ROUTE_FIT_PADDING_PX, ROUTE_FIT_MAX_ZOOM } from '@/constants/geo';

/**
 * Milliseconds to wait before reframing after a new route arrives.
 *
 * Without this the fit would run on the same tick as the state update that
 * brought the route in, before the sheet has finished moving out of the way of
 * the frame it is about to pick.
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
 * is wrong twice over: the search bar covers the top, and the navigator sheet
 * covers the bottom. Centring a route underneath a sheet hides the end of the
 * walk, which is the one end the visitor needs to see, so the padding is
 * asymmetric and driven by the live inset. On desktop the docked panel is a
 * sibling of the map rather than an overlay of it, so the container is already
 * narrow and the bottom inset is zero.
 *
 * It runs ONCE per route arrival and never again. Two things used to make it
 * re-run, and both were wrong:
 *
 *   - `positions` is a fresh array on every render of the page, so listing it
 *     as a dependency restarted the debounce on any page render — including the
 *     render caused by the sheet reporting a new height. The route is therefore
 *     keyed as a string, and a key that has already been framed is skipped.
 *   - the inset is animated by the sheet, and listing it as a dependency meant
 *     every snap point the sheet settled on reframed the map. The inset is now
 *     read at fit time through a ref, so it still pads the frame it is used
 *     for, but it no longer *triggers* one.
 *
 * The visitor's own drag also wins outright: grabbing the map cancels the
 * pending debounce and stops any animation in flight, so a fit that was queued
 * before they touched the map cannot land on top of where they panned to.
 */
const RouteFitController: React.FC<RouteFitControllerProps> = ({ positions, inset }) => {
  const map = useMap();

  // Flattened into strings rather than compared by identity, for the reason
  // above: one string per arrival, not one run per render.
  const routeKey = positions.map((p) => p.join(',')).join('|');

  const insetRef = useRef(inset);
  useEffect(() => {
    insetRef.current = inset;
  }, [inset]);

  /** The key last framed, so a re-render of the same route is a no-op. */
  const framedKeyRef = useRef<string | null>(null);
  /** The key currently queued in the debounce, so a re-render cannot re-queue it. */
  const pendingKeyRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPending = (): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingKeyRef.current = null;
  };

  // A visitor who grabs the map has taken over: drop the queued fit and stop
  // whatever the map is animating, or the queued frame lands after they have
  // moved and yanks the map back.
  useEffect(() => {
    const cancel = () => {
      cancelPending();
      map.stop();
    };

    map.on('dragstart', cancel);
    return () => {
      map.off('dragstart', cancel);
      cancelPending();
    };
  }, [map]);

  useEffect(() => {
    // A cleared route must also drop a fit that is still queued, or the old
    // route would be framed after the visitor has already dismissed it.
    if (positions.length < 2) {
      cancelPending();
      return;
    }
    // Already framed this route, or a fit for it is already queued: this run
    // (a page render, a height report) must neither start a second one nor
    // cancel the one already on its way.
    if (routeKey === framedKeyRef.current || pendingKeyRef.current === routeKey) return;

    // A different route superseded whatever was queued.
    cancelPending();
    pendingKeyRef.current = routeKey;

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      pendingKeyRef.current = null;
      const bounds = L.latLngBounds(positions);
      if (!bounds.isValid()) return;

      // Marked only now, because only now did the frame actually happen: a key
      // marked before the debounce could never be retried if the queue was
      // cancelled before it fired, and the route would never frame.
      framedKeyRef.current = routeKey;

      const current = insetRef.current;
      map.fitBounds(bounds, {
        paddingTopLeft: [ROUTE_FIT_PADDING_PX, current.top + ROUTE_FIT_PADDING_PX] as L.PointExpression,
        paddingBottomRight: [ROUTE_FIT_PADDING_PX, current.bottom + ROUTE_FIT_PADDING_PX] as L.PointExpression,
        maxZoom: ROUTE_FIT_MAX_ZOOM,
        animate: true,
      });
    }, REFIT_DEBOUNCE_MS);
    // Deliberately no per-run timer cleanup: this effect re-runs on every page
    // render (`positions` is a fresh array), and clearing the pending fit on
    // each of those runs is what made the queued frame evaporate. Cancellation
    // happens explicitly above, on dragstart, and on unmount.
  }, [map, positions, routeKey]);

  return null;
};

export default RouteFitController;
