import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReferenceImage } from '@/types';

const mocks = vi.hoisted(() => ({
  element: { style: { transform: 'translate3d(20px, 40px, 0)', pointerEvents: '' } },
  cleanup: undefined as (() => void) | undefined,
  observerCallback: undefined as (() => void) | undefined,
  disconnect: vi.fn(),
  remove: vi.fn(),
  imageOverlay: vi.fn(),
  bounds: vi.fn((southWest, northEast) => [southWest, northEast]),
}));

vi.mock('react', () => ({ useEffect: (effect: () => (() => void) | undefined) => { mocks.cleanup = effect(); } }));
vi.mock('react-leaflet', () => ({ useMap: () => ({}) }));
vi.mock('leaflet', () => ({ default: { imageOverlay: mocks.imageOverlay, latLngBounds: mocks.bounds } }));

import ReferenceImageOverlay from './ReferenceImageOverlay';

const image: ReferenceImage = {
  id: 'reference', name: 'Plan', image_path: 'plans/cemetery.png',
  center_lat: 16.5, center_lng: 121.1, width_m: 180, height_m: 90,
  rotation: 35, flip_horizontal: true, flip_vertical: true,
  opacity: 60, visible: true, public_visible: true, locked: true, z_index: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.element.style.transform = 'translate3d(20px, 40px, 0)';
  mocks.imageOverlay.mockReturnValue({
    addTo() { return this; },
    getElement: () => mocks.element,
    remove: mocks.remove,
  });
  vi.stubGlobal('MutationObserver', class {
    constructor(callback: () => void) { mocks.observerCallback = callback; }
    observe() {}
    disconnect = mocks.disconnect;
  });
});

describe('reference image alignment', () => {
  it('keeps the engineer footprint and applies rotation and both flips without enlarging the bounds', () => {
    ReferenceImageOverlay({ image });
    const halfLat = 45 / 111320;
    const halfLng = 90 / (111320 * Math.cos(16.5 * Math.PI / 180));
    expect(mocks.bounds).toHaveBeenCalledWith([16.5 - halfLat, 121.1 - halfLng], [16.5 + halfLat, 121.1 + halfLng]);
    expect(mocks.imageOverlay).toHaveBeenCalledWith('/storage/plans/cemetery.png', expect.anything(), expect.objectContaining({ opacity: 0.6, interactive: false }));
    expect(mocks.element.style.transform).toBe('translate3d(20px, 40px, 0) rotate(35deg) scale(-1, -1)');

    mocks.element.style.transform = 'translate3d(70px, 90px, 0)';
    mocks.observerCallback?.();
    expect(mocks.element.style.transform).toBe('translate3d(70px, 90px, 0) rotate(35deg) scale(-1, -1)');
    mocks.observerCallback?.();
    expect(mocks.element.style.transform).toBe('translate3d(70px, 90px, 0) rotate(35deg) scale(-1, -1)');
    mocks.cleanup?.();
    expect(mocks.disconnect).toHaveBeenCalledOnce();
    expect(mocks.remove).toHaveBeenCalledOnce();
  });

  it('does not render hidden images', () => {
    ReferenceImageOverlay({ image: { ...image, visible: false } });
    expect(mocks.imageOverlay).not.toHaveBeenCalled();
  });
});
