import { useEffect, useRef, useState, useMemo } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import type { ReferenceImage } from '../../types';
import { pixelsPerMeter } from '../../constants/geo';

interface RotatedImageOverlayProps {
  image: ReferenceImage;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onUpdate: (id: string, fields: Partial<ReferenceImage>) => void;
  onDelete?: (id: string) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
}

const M_PER_DEG_LAT = 111320;

function metersPerDegLng(lat: number) {
  return M_PER_DEG_LAT * Math.cos((lat || 16.52559) * Math.PI / 180);
}

function imageBounds(centerLat: number, centerLng: number, widthM: number, heightM: number) {
  const halfLat = (heightM / 2) / M_PER_DEG_LAT;
  const halfLng = (widthM / 2) / metersPerDegLng(centerLat);
  return {
    south: centerLat - halfLat,
    north: centerLat + halfLat,
    west: centerLng - halfLng,
    east: centerLng + halfLng,
  };
}

function cornerLatLngs(b: ReturnType<typeof imageBounds>) {
  return [
    L.latLng(b.north, b.west),
    L.latLng(b.north, b.east),
    L.latLng(b.south, b.east),
    L.latLng(b.south, b.west),
  ];
}

const RotatedImageOverlay: React.FC<RotatedImageOverlayProps> = ({
  image,
  isSelected,
  onSelect,
  onUpdate,
  onDelete,
  onDragStart,
  onDragEnd,
}) => {
  const map = useMap();
  const overlayRef = useRef<L.ImageOverlay | null>(null);
  const [tick, setTick] = useState(0);
  const isDragActive = useRef(false);
  const imageRef = useRef(image);
  const isSelectedRef = useRef(isSelected);
  const onSelectRef = useRef(onSelect);
  const onUpdateRef = useRef(onUpdate);
  const onDeleteRef = useRef(onDelete);
  const onDragStartRef = useRef(onDragStart);
  const onDragEndRef = useRef(onDragEnd);
  imageRef.current = image;
  isSelectedRef.current = isSelected;
  onSelectRef.current = onSelect;
  onUpdateRef.current = onUpdate;
  onDeleteRef.current = onDelete;
  onDragStartRef.current = onDragStart;
  onDragEndRef.current = onDragEnd;

  const imageUrl = image.image_path.startsWith('http')
    ? image.image_path
    : `/storage/${image.image_path}`;

  const bounds = useMemo(
    () => imageBounds(image.center_lat, image.center_lng, image.width_m, image.height_m),
    [image.center_lat, image.center_lng, image.width_m, image.height_m],
  );

  const corners = useMemo(() => cornerLatLngs(bounds), [bounds]);

  const isApplyingRef = useRef(false);

  const buildTransform = (el: HTMLElement, img: ReferenceImage) => {
    const translateMatch = (el.style.transform || '').match(/translate3d\([^)]*\)/);
    const leafletTranslate = translateMatch ? translateMatch[0] : '';
    const scaleX = img.flip_horizontal ? -1 : 1;
    const scaleY = img.flip_vertical ? -1 : 1;
    return `${leafletTranslate} rotate(${img.rotation || 0}deg) scale(${scaleX}, ${scaleY})`;
  };

  useEffect(() => {
    if (!map) return;

    const applyTransform = () => {
      if (isApplyingRef.current) return;
      const el = overlayRef.current?.getElement();
      if (!el) return;
      isApplyingRef.current = true;
      el.style.transform = buildTransform(el, imageRef.current);
      requestAnimationFrame(() => { isApplyingRef.current = false; });
    };

    const overlay = L.imageOverlay(imageUrl, L.latLngBounds(
      L.latLng(bounds.south, bounds.west),
      L.latLng(bounds.north, bounds.east),
    ), {
      opacity: (image.opacity ?? 50) / 100,
      interactive: false,
      className: 'reference-image-overlay',
    });

    overlay.addTo(map);
    overlayRef.current = overlay;

    const el = overlay.getElement();
    let observer: MutationObserver | null = null;

    if (el) {
      el.style.pointerEvents = 'none';
      observer = new MutationObserver(() => applyTransform());
      observer.observe(el, { attributes: true, attributeFilter: ['style'] });
    } else {
      overlay.on('load', () => {
        const loadedEl = overlay.getElement();
        if (!loadedEl) return;
        loadedEl.style.pointerEvents = 'none';
        applyTransform();
        observer = new MutationObserver(() => applyTransform());
        observer.observe(loadedEl, { attributes: true, attributeFilter: ['style'] });
      });
    }

    return () => {
      observer?.disconnect();
      overlay.remove();
      overlayRef.current = null;
    };
  }, [map, imageUrl]);

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    overlay.setOpacity((image.opacity ?? 50) / 100);
    overlay.setBounds(L.latLngBounds(
      L.latLng(bounds.south, bounds.west),
      L.latLng(bounds.north, bounds.east),
    ));
    const el = overlay.getElement();
    if (el) {
      el.style.transform = buildTransform(el, image);
    }
  }, [image.opacity, image.rotation, image.flip_horizontal, image.flip_vertical, bounds]);

  useEffect(() => {
    if (!map) return;
    const bump = () => setTick((t) => t + 1);
    map.on('zoom move zoomend moveend', bump);
    return () => { map.off('zoom move zoomend moveend', bump); };
  }, [map]);

  const projectedCorners = useMemo(() => {
    if (!map) return null;
    return corners.map((ll) => map.latLngToContainerPoint(ll));
  }, [map, corners, tick]);

  const projectedCenter = useMemo(() => {
    if (!map) return null;
    return map.latLngToContainerPoint(L.latLng(image.center_lat, image.center_lng));
  }, [map, image.center_lat, image.center_lng, tick]);

  const disableMapInteraction = () => {
    if (!map) return;
    map.dragging?.disable();
    map.scrollWheelZoom?.disable();
    map.boxZoom?.disable();
    map.doubleClickZoom?.disable();
  };

  const restoreMapInteraction = () => {
    if (!map) return;
    map.dragging?.enable();
    map.scrollWheelZoom?.enable();
    map.boxZoom?.enable();
    map.doubleClickZoom?.enable();
  };

  const handleMouseEnter = () => {
    if (map?.dragging) map.dragging.disable();
  };

  const handleMouseLeave = () => {
    if (map?.dragging && !isDragActive.current) map.dragging.enable();
  };

  const startMove = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    onSelectRef.current(image.id);
    isDragActive.current = true;
    onDragStartRef.current?.();
    disableMapInteraction();

    const cRect = map!.getContainer().getBoundingClientRect();
    const startLatLng = map!.containerPointToLatLng([e.clientX - cRect.left, e.clientY - cRect.top]);
    const img = imageRef.current;
    const startCLat = img.center_lat;
    const startCLng = img.center_lng;

    const onMove = (ev: PointerEvent) => {
      ev.preventDefault();
      const cur = map!.containerPointToLatLng([ev.clientX - cRect.left, ev.clientY - cRect.top]);
      onUpdateRef.current(img.id, {
        center_lat: startCLat + (cur.lat - startLatLng.lat),
        center_lng: startCLng + (cur.lng - startLatLng.lng),
      });
    };

    const onUp = () => {
      isDragActive.current = false;
      onDragEndRef.current?.();
      restoreMapInteraction();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  /**
   * sx/sy name the dragged corner (-1 = west/north, 1 = east/south). The
   * opposite corner stays put, so dragging any corner inward shrinks the image.
   * The handles sit on the unrotated box, so the drag is read in screen axes.
   */
  const startResize = (e: React.PointerEvent, sx: 1 | -1, sy: 1 | -1) => {
    e.stopPropagation();
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    isDragActive.current = true;
    onDragStartRef.current?.();
    disableMapInteraction();

    const startX = e.clientX;
    const startY = e.clientY;
    const img = imageRef.current;
    const startLat = img.center_lat;
    const startLng = img.center_lng;
    const startWidthM = img.width_m;
    const startHeightM = img.height_m;
    const aspect = startWidthM / startHeightM;

    const onMove = (ev: PointerEvent) => {
      ev.preventDefault();
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;

      const ppm = pixelsPerMeter(startLat, map!.getZoom());
      // Outward movement of this corner, averaged over both axes, grows the image.
      const deltaM = (sx * dx + sy * dy) / 2 / Math.max(ppm, 0.01);
      const newWidthM = Math.max(0.1, startWidthM + deltaM);
      const newHeightM = newWidthM / aspect;

      // Shift the centre half the growth toward the dragged corner (screen y points south).
      const southM = sy * (newHeightM - startHeightM) / 2;
      const eastM = sx * (newWidthM - startWidthM) / 2;

      onUpdateRef.current(img.id, {
        center_lat: startLat - southM / M_PER_DEG_LAT,
        center_lng: startLng + eastM / metersPerDegLng(startLat),
        width_m: newWidthM,
        height_m: newHeightM,
      });
    };

    const onUp = () => {
      isDragActive.current = false;
      onDragEndRef.current?.();
      restoreMapInteraction();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startRotate = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    isDragActive.current = true;
    onDragStartRef.current?.();
    disableMapInteraction();

    if (!projectedCenter) return;
    const cRect = map!.getContainer().getBoundingClientRect();
    const centerX = cRect.left + projectedCenter.x;
    const centerY = cRect.top + projectedCenter.y;
    const startAngle = Math.atan2(e.clientY - centerY, e.clientX - centerX);
    const startR = imageRef.current.rotation || 0;

    const onMove = (ev: PointerEvent) => {
      ev.preventDefault();
      const curAngle = Math.atan2(ev.clientY - centerY, ev.clientX - centerX);
      const delta = (curAngle - startAngle) * 180 / Math.PI;
      onUpdateRef.current(imageRef.current.id, { rotation: ((startR + delta) % 360 + 360) % 360 });
    };

    const onUp = () => {
      isDragActive.current = false;
      onDragEndRef.current?.();
      restoreMapInteraction();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (!map || !projectedCorners || !projectedCenter) return null;

  const nw = projectedCorners[0];
  const ne = projectedCorners[1];
  const se = projectedCorners[2];
  const sw = projectedCorners[3];

  const cornerPositions = [
    { pt: nw, cursor: 'nw-resize', sx: -1, sy: -1 },
    { pt: ne, cursor: 'ne-resize', sx: 1, sy: -1 },
    { pt: se, cursor: 'se-resize', sx: 1, sy: 1 },
    { pt: sw, cursor: 'sw-resize', sx: -1, sy: 1 },
  ] as const;

  const topCenter = { x: (nw.x + ne.x) / 2, y: (nw.y + ne.y) / 2 };
  const rotAnchor = { x: topCenter.x, y: topCenter.y - 32 };
  const delAnchor = { x: topCenter.x, y: topCenter.y - 64 };

  return (
    <>
      {isSelected && !image.locked && (
        <div
          style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 9999 }}
        >
          <svg style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible' }}>
            <polygon
              points={`${nw.x},${nw.y} ${ne.x},${ne.y} ${se.x},${se.y} ${sw.x},${sw.y}`}
              fill="rgba(139,92,246,0.06)"
              stroke="#8b5cf6"
              strokeWidth="2"
              strokeDasharray="6 3"
              style={{ pointerEvents: 'auto', touchAction: 'none', cursor: 'move' }}
              onPointerDown={startMove}
              onMouseEnter={handleMouseEnter}
              onMouseLeave={handleMouseLeave}
            />
          </svg>

          {cornerPositions.map(({ pt, cursor, sx, sy }, i) => (
            <div
              key={i}
              onPointerDown={(e) => startResize(e, sx, sy)}
              onMouseEnter={handleMouseEnter}
              onMouseLeave={handleMouseLeave}
              style={{
                position: 'absolute',
                left: pt.x - 7,
                top: pt.y - 7,
                width: 14,
                height: 14,
                backgroundColor: 'white',
                border: '2px solid #8b5cf6',
                borderRadius: '50%',
                pointerEvents: 'auto',
                touchAction: 'none',
                cursor,
                boxShadow: '0 2px 6px rgba(139,92,246,0.4)',
                zIndex: 10000,
              }}
            />
          ))}

          <div style={{
            position: 'absolute',
            left: topCenter.x,
            top: topCenter.y,
            width: Math.hypot(rotAnchor.x - topCenter.x, rotAnchor.y - topCenter.y),
            height: 2,
            background: '#8b5cf6',
            transformOrigin: '0 0',
            transform: `rotate(${Math.atan2(rotAnchor.y - topCenter.y, rotAnchor.x - topCenter.x) * 180 / Math.PI}deg)`,
            pointerEvents: 'none',
          }} />

          <div
            onPointerDown={startRotate}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            style={{
              position: 'absolute',
              left: rotAnchor.x - 10,
              top: rotAnchor.y - 10,
              width: 20,
              height: 20,
              backgroundColor: 'white',
              border: '1.5px solid #cbd5e1',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'auto',
              touchAction: 'none',
              cursor: 'grab',
              boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
              zIndex: 10001,
            }}
            title="Rotate Image"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#334155" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.3" />
            </svg>
          </div>

          {onDelete && (
            <div
              onClick={(e) => { e.stopPropagation(); onDelete(image.id); }}
              onPointerDown={(e) => { e.stopPropagation(); }}
              onMouseEnter={handleMouseEnter}
              onMouseLeave={handleMouseLeave}
              style={{
                position: 'absolute',
                left: delAnchor.x - 13,
                top: delAnchor.y - 13,
                width: 26,
                height: 26,
                backgroundColor: '#ef4444',
                color: 'white',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                pointerEvents: 'auto',
                cursor: 'pointer',
                boxShadow: '0 2px 6px rgba(0,0,0,0.3)',
                zIndex: 10001,
              }}
              title="Delete Image"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </svg>
            </div>
          )}
        </div>
      )}
    </>
  );
};

export default RotatedImageOverlay;
