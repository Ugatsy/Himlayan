import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import L from 'leaflet';
import {
  useEngineerCursors,
  useEngineerPresence,
} from '@/Components/Engineer/EngineerCollaborationProvider';
import {
  FALLBACK_PROFILE_COLOR,
  type Collaborator,
  type CursorSnapshot,
  type SessionCursor,
} from '@/types/realtime';

const CURSOR_TTL_MS = 4000;
const CURSOR_TICK_MS = 1000;
const PUBLISH_INTERVAL_MS = 100;

const EMPTY_SNAPSHOT: CursorSnapshot = {};
const EMPTY_COLLABORATORS: Record<string, Collaborator> = {};
const OFFSET_ZERO = { x: 0, y: 0 };

interface RenderableCursor {
  cursor: SessionCursor;
  lat: number;
  lng: number;
}

function subscribeNothing(): () => void {
  return () => undefined;
}

function readNothing(): CursorSnapshot {
  return EMPTY_SNAPSHOT;
}

function measureOffset(
  map: L.Map,
  overlay: HTMLElement | null,
): { x: number; y: number } {
  if (!overlay) return OFFSET_ZERO;
  const container = map.getContainer().getBoundingClientRect();
  const box = overlay.getBoundingClientRect();
  return { x: container.left - box.left, y: container.top - box.top };
}

export interface MapCursorOverlayProps {
  map: L.Map | null;
}

export default function MapCursorOverlay({ map }: MapCursorOverlayProps) {
  const channel = useEngineerCursors();
  const presence = useEngineerPresence();
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const subscribe = channel?.subscribeCursors ?? subscribeNothing;
  const read = channel?.getCursors ?? readNothing;
  const cursors = useSyncExternalStore(subscribe, read, read);

  const collaborators = presence?.collaborators ?? EMPTY_COLLABORATORS;
  const cursorCount = Object.keys(cursors).length;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (cursorCount === 0) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), CURSOR_TICK_MS);
    return () => window.clearInterval(timer);
  }, [cursorCount]);

  useEffect(() => {
    setNow(Date.now());
  }, [cursors]);

  useEffect(() => {
    if (!map || !channel) return undefined;

    const { publishCursor, setCursorVisible } = channel;
    const container = map.getContainer();

    let pending: { lat: number; lng: number } | null = null;
    let timer: number | null = null;
    let lastPublishedAt = 0;

    const flush = (): void => {
      timer = null;
      if (!pending) return;
      lastPublishedAt = Date.now();
      publishCursor(pending);
      pending = null;
    };

    const handleMouseMove = (event: L.LeafletMouseEvent): void => {
      pending = { lat: event.latlng.lat, lng: event.latlng.lng };
      if (timer !== null) return;
      const elapsed = Date.now() - lastPublishedAt;
      timer = window.setTimeout(flush, Math.max(0, PUBLISH_INTERVAL_MS - elapsed));
    };

    const handleMouseEnter = (): void => setCursorVisible(true);
    const handleMouseLeave = (): void => setCursorVisible(false);

    map.on('mousemove', handleMouseMove);
    container.addEventListener('mouseenter', handleMouseEnter);
    container.addEventListener('mouseleave', handleMouseLeave);

    return () => {
      map.off('mousemove', handleMouseMove);
      container.removeEventListener('mouseenter', handleMouseEnter);
      container.removeEventListener('mouseleave', handleMouseLeave);
      if (timer !== null) window.clearTimeout(timer);
      pending = null;
    };
  }, [map, channel]);

  const renderables: RenderableCursor[] = [];

  if (map !== null) {
    for (const cursor of Object.values(cursors)) {
      if (
        cursor.lat === null ||
        cursor.lng === null ||
        !cursor.visible ||
        now - cursor.updatedAt > CURSOR_TTL_MS ||
        !(cursor.userId in collaborators)
      ) {
        continue;
      }
      renderables.push({ cursor, lat: cursor.lat, lng: cursor.lng });
    }
  }

  const offset = renderables.length > 0 && map !== null ? measureOffset(map, overlayRef.current) : OFFSET_ZERO;

  return (
    <div
      ref={overlayRef}
      data-testid="map-cursor-overlay"
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
      style={{ zIndex: 20 }}
    >
      {renderables.map(({ cursor, lat, lng }) => {
        if (map === null) return null;
        const point = map.latLngToContainerPoint([lat, lng]);
        const left = point.x + offset.x;
        const top = point.y + offset.y;
        if (!Number.isFinite(left) || !Number.isFinite(top)) return null;

        const peer = collaborators[cursor.userId];
        const name = peer ? peer.user.displayName : 'Unknown';
        const color = peer?.user.profileColor || FALLBACK_PROFILE_COLOR;

        return (
          <div
            key={cursor.sessionKey}
            data-testid={`map-cursor-${cursor.userId}`}
            className="absolute left-0 top-0"
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              transform: `translate3d(${left}px, ${top}px, 0)`,
              willChange: 'transform',
            }}
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 16 16"
              className="block drop-shadow-sm"
            >
              <path
                d="M1 1 L1 13.4 L4.7 10.1 L7.3 15.6 L9.8 14.4 L7.2 9.2 L12.3 8.6 Z"
                fill={color}
                stroke="#ffffff"
                strokeWidth="1"
                strokeLinejoin="round"
              />
            </svg>
            <span
              className="absolute left-[13px] top-[13px] max-w-[9rem] truncate rounded-md px-1.5 py-0.5 text-[10px] font-semibold leading-tight text-white shadow-md ring-1 ring-black/20"
              style={{ backgroundColor: color }}
            >
              {name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
