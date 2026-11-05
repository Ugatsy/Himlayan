import { useEffect } from 'react';
import { Circle, CircleMarker, Polyline, useMap } from 'react-leaflet';
import type { NavSnapshot } from '@/lib/visitorNavigator';
import { VISITOR_FOLLOW_INNER_PAD, VISITOR_FOLLOW_ZOOM, VISITOR_GPS_COLOR, VISITOR_SNAP_COLOR } from '@/constants/geo';

interface VisitorLocationLayerProps {
    snapshot: NavSnapshot;
    follow: boolean;
    /** Bumped by the Recenter action; each bump frames the visitor once. */
    recenterNonce: number;
    onFollowChange: (follow: boolean) => void;
}

/**
 * The visitor's GPS dot + accuracy circle, and — while a live route exists —
 * the hollow snapped point on the walkway with a dashed connector to it.
 *
 * Camera: follow mode pans only when the dot leaves the inner part of the view,
 * and dragging the map turns follow off so the camera is never forced back.
 */
const VisitorLocationLayer: React.FC<VisitorLocationLayerProps> = ({ snapshot, follow, recenterNonce, onFollowChange }) => {
    const map = useMap();
    const { position, accuracy, route, routeOrigin } = snapshot;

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
            {accuracy !== null && (
                <Circle
                    center={position}
                    radius={accuracy}
                    interactive={false}
                    pathOptions={{ color: VISITOR_GPS_COLOR, weight: 1, fillColor: VISITOR_GPS_COLOR, fillOpacity: 0.12 }}
                />
            )}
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
            <CircleMarker
                center={position}
                radius={7}
                interactive={false}
                pathOptions={{ color: '#ffffff', weight: 3, fillColor: VISITOR_GPS_COLOR, fillOpacity: 1 }}
            />
        </>
    );
};

export default VisitorLocationLayer;
