import { useEffect } from 'react';
import L from 'leaflet';
import { CircleMarker, Marker, Polyline, useMap } from 'react-leaflet';
import type { NavSnapshot } from '@/lib/visitorNavigator';
import { VISITOR_FOLLOW_INNER_PAD, VISITOR_FOLLOW_ZOOM, VISITOR_GPS_COLOR, VISITOR_SNAP_COLOR } from '@/constants/geo';

/** Map pin for the visitor; the tip (bottom centre) sits on the GPS fix. */
const VISITOR_PIN = L.divIcon({
    className: '',
    iconSize: [30, 40],
    iconAnchor: [15, 39],
    html: `<svg width="30" height="40" viewBox="0 0 30 40" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))">
<path d="M15 1C7.3 1 1 7.2 1 14.9 1 25.3 15 39 15 39s14-13.7 14-24.1C29 7.2 22.7 1 15 1z" fill="${VISITOR_GPS_COLOR}" stroke="#fff" stroke-width="2"/>
<circle cx="15" cy="15" r="5.5" fill="#fff"/></svg>`,
});

interface VisitorLocationLayerProps {
    snapshot: NavSnapshot;
    follow: boolean;
    /** Bumped by the Recenter action; each bump frames the visitor once. */
    recenterNonce: number;
    onFollowChange: (follow: boolean) => void;
}

/**
 * The visitor's location pin, and — while a live route exists —
 * the hollow snapped point on the walkway with a dashed connector to it.
 *
 * Camera: follow mode pans only when the dot leaves the inner part of the view,
 * and dragging the map turns follow off so the camera is never forced back.
 */
const VisitorLocationLayer: React.FC<VisitorLocationLayerProps> = ({ snapshot, follow, recenterNonce, onFollowChange }) => {
    const map = useMap();
    const { position, route, routeOrigin } = snapshot;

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
            <Marker position={position} icon={VISITOR_PIN} interactive={false} keyboard={false} zIndexOffset={1000} />
        </>
    );
};

export default VisitorLocationLayer;
