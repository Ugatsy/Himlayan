import { useEffect } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import type { ReferenceImage } from '@/types';

/** Read-only counterpart of the engineer's RotatedImageOverlay. */
export default function ReferenceImageOverlay({ image }: { image: ReferenceImage }) {
  const map = useMap();

  useEffect(() => {
    if (!image.visible) return;
    const halfLat = image.height_m / 2 / 111320;
    const halfLng = image.width_m / 2 / (111320 * Math.cos((image.center_lat || 16.52559) * Math.PI / 180));
    const bounds = L.latLngBounds(
      [image.center_lat - halfLat, image.center_lng - halfLng],
      [image.center_lat + halfLat, image.center_lng + halfLng],
    );
    const url = image.image_path.startsWith('http') ? image.image_path : `/storage/${image.image_path}`;
    const overlay = L.imageOverlay(url, bounds, {
      opacity: (image.opacity ?? 50) / 100,
      interactive: false,
      className: 'reference-image-overlay',
    }).addTo(map);
    const el = overlay.getElement();
    let observer: MutationObserver | undefined;
    if (el) {
      el.style.pointerEvents = 'none';
      const applyTransform = () => {
        // Leaflet rewrites the translation on zoom; restore the engineer's rotation and flips.
        const translate = el.style.transform.match(/translate3d\([^)]*\)/)?.[0] ?? '';
        const transform = `${translate} rotate(${image.rotation || 0}deg) scale(${image.flip_horizontal ? -1 : 1}, ${image.flip_vertical ? -1 : 1})`;
        if (el.style.transform !== transform) el.style.transform = transform;
      };
      applyTransform();
      observer = new MutationObserver(applyTransform);
      observer.observe(el, { attributes: true, attributeFilter: ['style'] });
    }
    return () => {
      observer?.disconnect();
      overlay.remove();
    };
  }, [map, image]);

  return null;
}
