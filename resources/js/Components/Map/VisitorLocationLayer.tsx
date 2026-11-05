import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { CircleMarker, Marker, Polyline, useMap } from 'react-leaflet';
import type { NavSnapshot } from '@/lib/visitorNavigator';
import { easeAngle, watchHeading } from '@/lib/deviceHeading';
import { VISITOR_FOLLOW_INNER_PAD, VISITOR_FOLLOW_ZOOM, VISITOR_GPS_COLOR, VISITOR_SNAP_COLOR } from '@/constants/geo';

/**
 * The visitor marker, centred on the GPS fix: a dot until the compass reports a
 * heading, then a navigation arrow over a soft halo. The arrow is rotated by
 * writing its style directly (see the heading effect), not by rebuilding the
 * icon, because compass events arrive many times a second.
 */
const VISITOR_ICON = L.divIcon({
    className: '',
    iconSize: [40, 40],
    iconAnchor: [20, 20],
    html: `<div style="position:relative;width:40px;height:40px">
<div style="position:absolute;inset:4px;border-radius:50%;background:${VISITOR_GPS_COLOR};opacity:.18"></div>
<div data-visitor-dot style="position:absolute;left:12px;top:12px;width:16px;height:16px;box-sizing:border-box;border-radius:50%;background:${VISITOR_GPS_COLOR};border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)"></div>
<svg data-visitor-arrow width="40" height="40" viewBox="0 0 40 40" style="position:absolute;inset:0;display:none;transition:transform .15s linear;filter:drop-shadow(0 1px 3px rgba(0,0,0,.35))">
<path d="M20 6 L30 31 L20 25.5 L10 31 Z" fill="${VISITOR_GPS_COLOR}" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/></svg>
</div>`,
});

interface VisitorLocationLayerProps {
    snapshot: NavSnapshot;
    follow: boolean;
    /** Bumped by the Recenter action; each bump frames the visitor once. */
    recenterNonce: number;
    onFollowChange: (follow: boolean) => void;
}

/**
 * The visitor's location arrow (pointing where the phone points), and — while a
 * live route exists — the hollow snapped point on the walkway with a dashed
 * connector to it.
 *
 * Camera: follow mode pans only when the marker leaves the inner part of the view,
 * and dragging the map turns follow off so the camera is never forced back.
 */
const VisitorLocationLayer: React.FC<VisitorLocationLayerProps> = ({ snapshot, follow, recenterNonce, onFollowChange }) => {
    const map = useMap();
    const markerRef = useRef<L.Marker | null>(null);
    const { position, route, routeOrigin } = snapshot;
    const hasPosition = position !== null;

    useEffect(() => {
        const off = () => onFollowChange(false);
        map.on('dragstart', off);
        return () => {
            map.off('dragstart', off);
        };
    }, [map, onFollowChange]);

    useEffect(() => {
        if (!follow || !position) return;
        if (!map.getBounds().pad(VISITOR_FOLLOW_INNER_PAD).contains(position)) map.panTo(position);
    }, [map, follow, position]);

    useEffect(() => {
        if (recenterNonce === 0 || !position) return;
        map.setView(position, Math.max(map.getZoom(), VISITOR_FOLLOW_ZOOM));
        // Only the explicit tap recenters (position deliberately not a dep);
        // later fixes go through follow above.
    }, [map, recenterNonce]);

    // The map is north-up, so the arrow's rotation is the compass heading itself.
    useEffect(() => {
        if (!hasPosition) return;
        let shown: number | null = null;
        return watchHeading((heading) => {
            const el = markerRef.current?.getElement();
            const arrow = el?.querySelector<SVGElement>('[data-visitor-arrow]');
            const dot = el?.querySelector<HTMLElement>('[data-visitor-dot]');
            if (!arrow || !dot) return;
            shown = easeAngle(shown, heading);
            arrow.style.transform = `rotate(${shown}deg)`;
            arrow.style.display = 'block';
            dot.style.display = 'none';
        });
    }, [hasPosition]);

    if (!position) return null;

    return (
        <>
            {route && routeOrigin && !route.attachment.onWalkway && (
                <Polyline
                    positions={[routeOrigin, route.attachment.snap]}
                    interactive={false}
                    pathOptions={{ color: VISITOR_SNAP_COLOR, weight: 3, dashArray: '4, 6' }}
                />
            )}
            {route && (
                <CircleMarker
                    center={route.attachment.snap}
                    radius={6}
                    interactive={false}
                    pathOptions={{ color: VISITOR_SNAP_COLOR, weight: 3, fillOpacity: 0 }}
                />
            )}
            <Marker ref={markerRef} position={position} icon={VISITOR_ICON} interactive={false} keyboard={false} zIndexOffset={1000} />
        </>
    );
};

export default VisitorLocationLayer;
