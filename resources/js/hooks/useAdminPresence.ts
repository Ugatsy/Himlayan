import { useEffect, useRef, useState } from 'react';
import type Echo from 'laravel-echo';
import type { ConnectionStatus as EchoConnectionStatus } from 'laravel-echo';
import { getEcho } from '@/lib/echo';
import type { ConnectionStatus } from '@/types/realtime';

type AdminChannel = ReturnType<Echo<'pusher'>['join']>;

const ADMIN_PRESENCE_CHANNEL = 'admin.presence';

/**
 * Bounded backoff for a failed channel subscription, copied from
 * `useEngineerCollaboration`: the socket can be healthy while the auth
 * handshake fails (expired session, rotated CSRF token, transient 5xx), so
 * the subscribe is retried on a fixed 5s / 15s / 30s ladder and then stops
 * for good. A genuinely unauthorized account cannot spin.
 */
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000];

/**
 * One member of `admin.presence`, exactly as routes/channels.php returns it.
 *
 * Deliberately local: `types/realtime.ts` describes the engineer workspace
 * payload (`display_avatar_url`, `profile_color`, no role) and is not this
 * feature's file to change.
 */
export interface AdminPresenceMember {
  id: string;
  name: string;
  role: string;
}

export interface AdminPresence {
  /** Keyed by user id; `true` while that account has a tab on the channel. */
  online: Record<string, true>;
  connectionStatus: ConnectionStatus;
  /**
   * True only while the presence channel has completed its subscription —
   * the one signal that says the roster is actually being fed. While this is
   * false an empty `online` map means "unknown", not "nobody is here".
   */
  channelReady: boolean;
  /** Channel trouble, kept for consumers that want to surface it. */
  subscriptionError: string | null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPresenceMember(value: unknown): value is AdminPresenceMember {
  return isObject(value) && typeof value.id === 'string' && typeof value.name === 'string';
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

/**
 * Live staff presence for the Admin User Accounts page.
 *
 * One Pusher presence channel (`admin.presence`) is the **only** roster:
 * `here()` seeds it, `joining` adds and `leaving` removes, and a reconnect
 * re-runs `here()`. Nothing is written to or read from Laravel for presence —
 * no session rows, no join/keepalive/leave calls, no timers, no cron. The
 * persistent `users.last_seen_at` column is a separate, server-side signal
 * for accounts that are offline but were around recently; this hook never
 * touches it.
 *
 * The block below mirrors `useEngineerCollaboration`'s presence path (Echo
 * bootstrap, generation guard, here/joining/leaving/subscribed/error, the
 * connection-status mapping and the retry ladder) with the cursor store,
 * cursor whispers, plot sync and per-tab session key removed — none of those
 * have a meaning on a read-only staff roster.
 */
export function useAdminPresence(): AdminPresence {
  const [online, setOnline] = useState<Record<string, true>>({});
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [subscriptionError, setSubscriptionError] = useState<string | null>(null);
  const [channelReady, setChannelReady] = useState(false);

  /** Authoritative roster; `online` is only the render mirror. */
  const membersRef = useRef<Record<string, true>>({});

  useEffect(() => {
    const handle = getEcho();
    if (!handle.echo) {
      setConnectionStatus('failed');
      setSubscriptionError(handle.reason);
      return undefined;
    }

    const echo = handle.echo;
    const channelName = ADMIN_PRESENCE_CHANNEL;

    /**
     * Generation guard. React StrictMode runs mount -> unmount -> remount, and
     * pusher only drops a channel from its table when its subscription is not
     * still pending, so an abandoned handshake can deliver events after the
     * next mount has already joined. Every handler checks this first.
     */
    let active = true;
    let everConnected = echo.connectionStatus() === 'connected';
    let channel: AdminChannel | null = null;

    const commit = (): void => setOnline({ ...membersRef.current });

    /** Full presence snapshot; the roster is whatever the channel reports. */
    const seedHere = (members: unknown): void => {
      if (!Array.isArray(members)) return;
      const next: Record<string, true> = {};
      for (const member of members) {
        if (!isPresenceMember(member)) continue;
        next[member.id] = true;
      }
      // A reseed is authoritative: anybody it does not mention has left the
      // channel while this tab was away.
      membersRef.current = next;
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

    /** Network (null) or a server fault. */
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

      opened.here((members: unknown) => {
        if (!active) return;
        seedHere(members);
      });
      opened.joining((member: unknown) => {
        if (!active || !isPresenceMember(member)) return;
        if (membersRef.current[member.id]) return;
        membersRef.current = { ...membersRef.current, [member.id]: true };
        commit();
      });
      opened.leaving((member: unknown) => {
        if (!active || !isPresenceMember(member)) return;
        if (!membersRef.current[member.id]) return;
        const next = { ...membersRef.current };
        delete next[member.id];
        membersRef.current = next;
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
        // Retry the whole subscribe instead of leaving the roster dark until
        // a reload. A denied presence channel answers 403, which is worth
        // another attempt here even though an HTTP 403 elsewhere is terminal -
        // the role grant may simply be a beat behind the subscription attempt.
        const status =
          isObject(payload) && typeof payload.status === 'number' ? payload.status : null;
        if (status === 403 || isRetryableStatus(status)) scheduleRetry();
      });
    };

    const closeChannel = (): void => {
      setChannelReady(false);
      if (!channel) return;
      channel = null;
      echo.leave(channelName);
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
      membersRef.current = {};
      setOnline({});
      setSubscriptionError(null);
    };
  }, []);

  return {
    online,
    connectionStatus,
    channelReady,
    subscriptionError,
  };
}
