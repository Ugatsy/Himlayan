import { useEffect } from 'react';
import { useMap } from 'react-leaflet';
import type { LatLng } from '@/lib/pathNetwork';

/** Seconds the pan takes. Long enough to follow with the eye, short enough to feel immediate. */
const PAN_DURATION_S = 0.6;

interface FocusPointControllerProps {
    /** The point to bring into view, or null to do nothing. */
    point: LatLng | null;
}

/**
 * Pans the map to a point without changing zoom.
 *
 * The Directions step pager needs to follow the visitor along the route, and
 * doing that by reframing the whole route would defeat the point of paging one
 * step at a time: the whole walk would stay on screen and the current step would
 * be indistinguishable from the next. `panTo` keeps whatever zoom is already
 * there and slides the viewport, so the step the visitor is on moves to the
 * middle of the map.
 *
 * Zoom is deliberately left alone. The route fit has already chosen a zoom that
 * shows the whole walk with the overlays accounted for, and overriding it here
 * would make the map jump between zoom levels as the visitor pages.
 *
 * Deliberately separate from the existing fly-to controller. Fly-to owns explicit
 * user intent (select a plot, focus a cemetery) and takes a zoom; this owns the
 * route pager and does not. Merging them would make one component answer two
 * unrelated questions and neither caller would be able to change its behaviour
 * without affecting the other.
 */
const FocusPointController: React.FC<FocusPointControllerProps> = ({ point }) => {
  const map = useMap();

  useEffect(() => {
    if (!point) return;

    const lat = point[0];
    const lng = point[1];
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    map.panTo([lat, lng], { animate: true, duration: PAN_DURATION_S });
  }, [map, point]);

  return null;
};

export default FocusPointController;