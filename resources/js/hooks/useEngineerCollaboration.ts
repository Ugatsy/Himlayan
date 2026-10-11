import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type Echo from 'laravel-echo';
import type { ConnectionStatus as EchoConnectionStatus } from 'laravel-echo';
import { accountAvatarUrl, resolveAvatarUrl } from '@/Components/AccountMenu';
import { getEcho } from '@/lib/echo';
import type { AuthUser } from '@/types/inertia';
import {
  FALLBACK_PROFILE_COLOR,
  type Collaborator,
  type ConnectionStatus,
  type CursorSnapshot,
  type PresenceInfo,
  type RealtimeUser,
  type SessionCursor,
} from '@/types/realtime';

type WorkspaceChannel = ReturnType<Echo<'pusher'>['join']>;

const PRESENCE_CHANNEL_PREFIX = 'engineer.cemetery.';
/**
 * Bounded backoff for a failed channel subscription.
 *
 * The motivating case is a brand-new cemetery: `WorkspacePresence` answers
 * 404 until the workspace's first save, and Pusher rejects the channel until
 * the same row exists. A fixed 5s/15s/30s ladder covers that window and then
 * stops for good, so a genuinely unauthorized id cannot spin.
 */
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000];

/**
 * Trailing-edge debounce for `plot.workspace.changed`.
 *
 * The broadcast arrives once per plot row written, so dragging twenty nodes
 * fires twenty events. Collapsing them into one refetch after 250 ms of quiet
 * keeps the merge cost proportional to how fast an engineer actually edits,
 * not to how many rows a single gesture touched.
 *
 * Module-level rather than hook-level on purpose: the listener lives inside
 * `openChannel` (which re-runs on every reconnect) while the refetch target
 * lives in `EngineerWorkspacePage`. A hook-scoped timer would be torn down
 * with the effect that created it, dropping an in-flight debounce mid-flight.
 */
const PLOT_SYNC_DEBOUNCE_MS = 250;
let plotSyncTimer: ReturnType<typeof setTimeout> | null = null;
let plotSyncHandler: (() => void) | null = null;

/**
 * Register (or clear, with null) the refetch the debounced broadcast calls.
 * The workspace passes its existing `sync` from the collaboration poll effect.
 */
export function setPlotSyncHandler(handler: (() => void) | null): void {
  plotSyncHandler = handler;
}

/** Debounced request to re-read plots from the server. Safe to call unthrottled. */
export function schedulePlotSync(): void {
  if (plotSyncTimer !== null) clearTimeout(plotSyncTimer);
  plotSyncTimer = setTimeout(() => {
    plotSyncTimer = null;
    plotSyncHandler?.();
  }, PLOT_SYNC_DEBOUNCE_MS);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPresenceInfo(value: unknown): value is PresenceInfo {
  return isObject(value) && typeof value.id === 'string' && typeof value.name === 'string';
}

function toRealtimeUser(info: PresenceInfo): RealtimeUser {
  return {
    id: info.id,
    displayName: info.name.trim() === '' ? 'Unknown' : info.name,
    displayAvatarUrl: resolveAvatarUrl(info.display_avatar_url),
    profileColor: info.profile_color && info.profile_color !== '' ? info.profile_color : FALLBACK_PROFILE_COLOR,
  };
}

function fromAuthUser(user: AuthUser): RealtimeUser {
  return {
    id: String(user.id),
    displayName: user.full_name || user.name,
    displayAvatarUrl: accountAvatarUrl(user),
    profileColor: user.profile_color && user.profile_color !== '' ? user.profile_color : FALLBACK_PROFILE_COLOR,
  };
}

function describeHttpFailure(status: number): string {
  if (status === 401 || status === 419) return 'Your session has expired. Sign in again to collaborate.';
  if (status === 403) return 'You do not have access to this cemetery workspace.';
  // WorkspacePresence answers both "unknown cemetery" and "no access" with 404
  // on purpose, so the wording has to cover both.
  if (status === 404) return 'This cemetery workspace is not available to you.';
  if (status === 429) return 'Too many requests. Wait a moment, then reload.';
  if (status >= 500) return 'The server could not authorize the realtime channel.';
  // 200 here means the handshake got HTML instead of a Pusher auth payload -
  // almost always a redirect to the login page after the session expired.
  if (status === 200) return 'Realtime authorization returned an unexpected response. Reload the page.';
  return `Realtime authorization failed (HTTP ${status}).`;
}

function describeSubscriptionFailure(payload: unknown): string {
  if (isObject(payload) && typeof payload.status === 'number') {
    return describeHttpFailure(payload.status);
  }
  if (isObject(payload) && typeof payload.error === 'string' && payload.error !== '') {
    return `Realtime subscription failed: ${payload.error}`;
  }
  return 'Could not reach the realtime service. Retrying automatically.';
}

/**
 * Pusher has no `reconnecting` state: a drop lands on `connecting` (while it
 * retries) or `disconnected` (just before it does), and Echo maps both
 * straight through. `reconnecting` is derived here from "this socket has
 * connected before", which is the only way to tell a first attempt from a
 * recovery.
 */
function mapConnectionStatus(raw: EchoConnectionStatus, everConnected: boolean): ConnectionStatus {
  if (raw === 'connected') return 'connected';
  if (raw === 'failed') return 'failed';
  if (raw === 'reconnecting') return 'reconnecting';
  if (raw === 'connecting') return everConnected ? 'reconnecting' : 'connecting';
  return everConnected ? 'disconnected' : 'connecting';
}

interface CursorStore {
  getSnapshot: () => CursorSnapshot;
  subscribe: (listener: () => void) => () => void;
  put: (
    sessionKey: string,
    userId: string,
    patch: { lat?: number | null; lng?: number | null; visible?: boolean },
  ) => void;
  remove: (sessionKey: string) => void;
  /** Drop every cursor belonging to one participant (all of their tabs). */
  removeByUser: (userId: string) => void;
  clear: () => void;
}

/**
 * Cursors live here rather than in React state: the workspace map is a ~9,000
 * line component and re-rendering it at mouse-move rate would make editing
 * unusable. The snapshot object is only replaced when something actually
 * changed, so a `useSyncExternalStore` subscriber sees a stable reference
 * between writes instead of looping.
 *
 * Idle hiding is the cursor layer's own job - there is no server-side TTL to
 * reconcile against, so nothing here ever prunes on age.
 */
function createCursorStore(): CursorStore {
  let snapshot: CursorSnapshot = {};
  const listeners = new Set<() => void>();

  const publish = (): void => {
    for (const listener of listeners) listener();
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    put: (sessionKey, userId, patch) => {
      const previous: SessionCursor | undefined = snapshot[sessionKey];
      const next: SessionCursor = {
        sessionKey,
        userId,
        lat: 'lat' in patch ? (patch.lat ?? null) : (previous?.lat ?? null),
        lng: 'lng' in patch ? (patch.lng ?? null) : (previous?.lng ?? null),
        visible: patch.visible ?? previous?.visible ?? true,
        updatedAt: Date.now(),
      };
      const unchanged =
        previous !== undefined &&
        previous.lat === next.lat &&
        previous.lng === next.lng &&
        previous.visible === next.visible &&
        previous.userId === next.userId;
      if (unchanged) return;
      snapshot = { ...snapshot, [sessionKey]: next };
      publish();
    },
    remove: (sessionKey) => {
      if (!(sessionKey in snapshot)) return;
      const next: Record<string, SessionCursor> = {};
      for (const key of Object.keys(snapshot)) {
        if (key !== sessionKey) next[key] = snapshot[key];
      }
      snapshot = next;
      publish();
    },
    removeByUser: (userId) => {
      let changed = false;
      const next: Record<string, SessionCursor> = {};
      for (const key of Object.keys(snapshot)) {
        const cursor = snapshot[key];
        if (cursor.userId === userId) {
          changed = true;
          continue;
        }
        next[key] = cursor;
      }
      if (!changed) return;
      snapshot = next;
      publish();
    },
    clear: () => {
      if (Object.keys(snapshot).length === 0) return;
      snapshot = {};
      publish();
    },
  };
}

function createSessionKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export interface EngineerCollaborationOptions {
  /** Cemetery whose workspace this tab belongs to. Nothing happens while null. */
  cemeteryId: string | null;
  /** Signed-in account, straight from `usePage().props.auth.user`. */
  user: AuthUser | null;
}

export interface EngineerCollaboration {
  /** Stable per-tab id. Two tabs of one account never share one. */
  sessionKey: string;
  currentUser: RealtimeUser | null;
  displayName: string | null;
  displayAvatarUrl: string | null;
  profileColor: string;
  /** Keyed by user id; the Pusher presence channel is the only source. */
  collaborators: Record<string, Collaborator>;
  isOnline: boolean;
  connectionStatus: ConnectionStatus;
  /**
   * True only while the presence channel has completed its subscription -
   * the one signal that says the roster is actually being fed. Independent of
   * `subscriptionError`, which carries subscription and Echo-bootstrap errors.
   */
  channelReady: boolean;
  subscriptionError: string | null;
  /** Read-only snapshot; reference is stable between cursor updates. */
  getCursors: () => CursorSnapshot;
  subscribeCursors: (listener: () => void) => () => void;
  publishCursor: (position: { lat: number; lng: number }) => void;
  setCursorVisible: (visible: boolean) => void;
  /** Debounced trigger for a plot refetch; safe to call on every change event. */
  scheduleSync: () => void;
  /** Hand the workspace's refetch to the debouncer; pass null to detach. */
  setSyncHandler: (handler: (() => void) | null) => void;
}

/**
 * Socket, presence and cursor plumbing for one Engineer Workspace tab.
 *
 * The Pusher presence channel is the **only** roster: `here()` seeds it,
 * `joining` adds and `leaving` removes, and a reconnect re-runs `here()`.
 * Nothing is written to or read from Laravel for presence - no session rows,
 * no join/keepalive/leave calls, no timers, no cron. Cursors are client
 * whispers that never leave the socket layer.
 */
export function useEngineerCollaboration({
  cemeteryId,
  user,
}: EngineerCollaborationOptions): EngineerCollaboration {
  const [collaborators, setCollaborators] = useState<Record<string, Collaborator>>({});
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [subscriptionError, setSubscriptionError] = useState<string | null>(null);
  /**
   * Channel health, deliberately separate from the socket state: the socket
   * can be `connected` while the channel subscription is still failing. Only a
   * completed subscribe makes the roster trustworthy, so this - not
   * `subscriptionError` - is what the header consults before it shows anybody
   * beyond the signed-in user.
   */
  const [channelReady, setChannelReady] = useState(false);

  const [sessionKey] = useState(createSessionKey);
  const [cursorStore] = useState(createCursorStore);

  /** Authoritative collaborator map; `collaborators` is only the render mirror. */
  const collaboratorsRef = useRef<Record<string, Collaborator>>({});
  const channelRef = useRef<WorkspaceChannel | null>(null);

  const userId = user ? String(user.id) : null;

  const currentUser = useMemo(() => (user ? fromAuthUser(user) : null), [user]);

  const getCursors = useCallback(() => cursorStore.getSnapshot(), [cursorStore]);
  const subscribeCursors = useCallback(
    (listener: () => void) => cursorStore.subscribe(listener),
    [cursorStore],
  );

  const publishCursor = useCallback(
    (position: { lat: number; lng: number }): void => {
      const channel = channelRef.current;
      if (!channel || !userId) return;
      try {
        channel.whisper('cursor-moved', {
          session_key: sessionKey,
          user_id: userId,
          lat: position.lat,
          lng: position.lng,
        });
      } catch {
        // Pusher resolves the channel straight out of its own table, which is
        // already empty while the socket tears down. A dropped cursor frame
        // must never surface as an error in a drawing tool.
      }
    },
    [sessionKey, userId],
  );

  const setCursorVisible = useCallback(
    (visible: boolean): void => {
      const channel = channelRef.current;
      if (!channel || !userId) return;
      try {
        channel.whisper('cursor-visibility', {
          session_key: sessionKey,
          user_id: userId,
          visible,
        });
      } catch {
        // Same teardown race as publishCursor: visibility is advisory.
      }
    },
    [sessionKey, userId],
  );

  useEffect(() => {
    if (!cemeteryId || !userId) return undefined;

    const handle = getEcho();
    if (!handle.echo) {
      setConnectionStatus('failed');
      setSubscriptionError(handle.reason);
      return undefined;
    }

    const echo = handle.echo;
    const channelName = `${PRESENCE_CHANNEL_PREFIX}${cemeteryId}`;

    /**
     * Generation guard. React StrictMode runs mount -> unmount -> remount, and
     * pusher only drops a channel from its table when its subscription is not
     * still pending, so an abandoned handshake can deliver events after the
     * next mount has already joined. Every handler checks this first.
     */
    let active = true;
    let everConnected = echo.connectionStatus() === 'connected';
    let channel: WorkspaceChannel | null = null;

    const commit = (): void => setCollaborators({ ...collaboratorsRef.current });

    /** Full presence snapshot; the roster is whatever the channel reports. */
    const seedHere = (members: unknown): void => {
      if (!Array.isArray(members)) return;
      const next: Record<string, Collaborator> = {};
      for (const member of members) {
        if (!isPresenceInfo(member)) continue;
        const previous = collaboratorsRef.current[member.id];
        next[member.id] = {
          user: toRealtimeUser(member),
          lastSeenAt: previous?.lastSeenAt ?? Date.now(),
        };
      }
      // A reseed is authoritative: anybody it does not mention has left the
      // channel while this tab was away, so their cursors go with them.
      for (const id of Object.keys(collaboratorsRef.current)) {
        if (!(id in next)) cursorStore.removeByUser(id);
      }
      collaboratorsRef.current = next;
      commit();
    };

    /**
     * Bounded retry state for channel subscription.
     *
     * The attempt counter is reset the instant a subscription succeeds, so a
     * healthy connection starts a fresh budget; the timer is a single slot -
     * only one retry is ever in flight, and the effect cleanup clears it.
     */
    let retryAttempt = 0;
    let retryTimer: number | null = null;

    const clearRetry = (): void => {
      if (retryTimer === null) return;
      window.clearTimeout(retryTimer);
      retryTimer = null;
    };

    const resetRetry = (): void => {
      retryAttempt = 0;
      clearRetry();
    };

    /** Network (null), a not-yet-authorized workspace (404) or a server fault. */
    const isRetryableStatus = (status: number | null): boolean =>
      status === null || status === 404 || status >= 500;

    /**
     * Schedule the next subscribe attempt on the 5s / 15s / 30s ladder. While
     * the socket is down `applyStatus` owns the reopening; only a live socket
     * needs a manual teardown-and-resubscribe here.
     */
    const scheduleRetry = (): void => {
      if (!active || retryTimer !== null || retryAttempt >= RETRY_DELAYS_MS.length) return;
      const delay = RETRY_DELAYS_MS[retryAttempt];
      retryAttempt += 1;
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (!active) return;
        closeChannel();
        if (echo.connectionStatus() === 'connected') openChannel();
      }, delay);
    };

    const openChannel = (): void => {
      if (channel) return;
      const opened = echo.join(channelName);
      channel = opened;
      channelRef.current = opened;

      opened.here((members: unknown) => {
        if (!active) return;
        seedHere(members);
      });
      opened.joining((member: unknown) => {
        if (!active || !isPresenceInfo(member)) return;
        if (collaboratorsRef.current[member.id]) return;
        collaboratorsRef.current = {
          ...collaboratorsRef.current,
          [member.id]: { user: toRealtimeUser(member), lastSeenAt: Date.now() },
        };
        commit();
      });
      opened.leaving((member: unknown) => {
        if (!active || !isPresenceInfo(member)) return;
        // A member leaving carries every one of their tabs. Their cursors
        // have to go with them even when the roster entry is already gone,
        // otherwise a ghost pointer outlives the participant it belonged to.
        cursorStore.removeByUser(member.id);
        if (!collaboratorsRef.current[member.id]) return;
        const next = { ...collaboratorsRef.current };
        delete next[member.id];
        collaboratorsRef.current = next;
        commit();
      });
      opened.subscribed(() => {
        if (!active) return;
        setChannelReady(true);
        resetRetry();
      });
      opened.error((payload: unknown) => {
        if (!active) return;
        setChannelReady(false);
        setSubscriptionError(describeSubscriptionFailure(payload));
        // A brand-new cemetery id is rejected by the channel's auth until the
        // workspace's first save; retry the whole subscribe on that ladder
        // instead of leaving the header dark until a reload. A denied presence
        // channel answers 403, which is worth another attempt here even though
        // an HTTP 403 elsewhere is terminal - the role grant may simply be a
        // beat behind the subscription attempt.
        const status =
          isObject(payload) && typeof payload.status === 'number' ? payload.status : null;
        if (status === 403 || isRetryableStatus(status)) scheduleRetry();
      });
      opened.listenForWhisper('cursor-moved', (payload: unknown) => {
        if (!active || !isObject(payload)) return;
        const { session_key: key, user_id: owner, lat, lng } = payload;
        if (typeof key !== 'string' || typeof owner !== 'string') return;
        if (key === sessionKey) return;
        if (typeof lat !== 'number' || typeof lng !== 'number') return;
        cursorStore.put(key, owner, { lat, lng });
      });
      opened.listenForWhisper('cursor-visibility', (payload: unknown) => {
        if (!active || !isObject(payload)) return;
        const { session_key: key, user_id: owner, visible } = payload;
        if (typeof key !== 'string' || typeof owner !== 'string') return;
        if (key === sessionKey) return;
        if (typeof visible !== 'boolean') return;
        cursorStore.put(key, owner, { visible });
      });
      /**
       * Server-published plot change. Unlike the whispers above this is a
       * regular Laravel broadcast on the same presence channel, and the only
       * thing it asks of this tab is to re-read plots a moment later. The
       * leading dot is required: without it laravel-echo prefixes the app
       * namespace and the event never matches.
       */
      opened.listen('.plot.workspace.changed', () => {
        if (!active) return;
        schedulePlotSync();
      });
    };

    const closeChannel = (): void => {
      setChannelReady(false);
      if (!channel) return;
      const closing = channel;
      channel = null;
      echo.leave(channelName);
      if (channelRef.current === closing) channelRef.current = null;
    };

    const applyStatus = (raw: EchoConnectionStatus): void => {
      if (raw === 'connected') everConnected = true;
      setConnectionStatus(mapConnectionStatus(raw, everConnected));
      if (!active) return;
      if (raw === 'connected') openChannel();
      else closeChannel();
    };

    const unsubscribeStatus = echo.connector.onConnectionChange(applyStatus);
    applyStatus(echo.connectionStatus());

    return () => {
      active = false;
      clearRetry();
      unsubscribeStatus();
      closeChannel();
      setChannelReady(false);
      collaboratorsRef.current = {};
      setCollaborators({});
      setSubscriptionError(null);
      cursorStore.clear();
    };
  }, [cemeteryId, cursorStore, sessionKey, userId]);

  return {
    sessionKey,
    currentUser,
    displayName: currentUser?.displayName ?? null,
    displayAvatarUrl: currentUser?.displayAvatarUrl ?? null,
    profileColor: currentUser?.profileColor ?? FALLBACK_PROFILE_COLOR,
    collaborators,
    isOnline: connectionStatus === 'connected',
    connectionStatus,
    channelReady,
    subscriptionError,
    getCursors,
    subscribeCursors,
    publishCursor,
    setCursorVisible,
    scheduleSync: schedulePlotSync,
    setSyncHandler: setPlotSyncHandler,
  };
}
