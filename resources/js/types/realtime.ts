/**
 * Wire and store shapes for the Engineer Workspace realtime layer.
 *
 * The backend contract is the Pusher presence handshake at
 * `POST /broadcasting/auth` (routes/channels.php + `WorkspacePresence`);
 * this module is the client-side mirror of it. It deliberately carries no
 * React types so it can be imported by the Echo bootstrap module, the
 * collaboration hook and any future cursor renderer without dragging React
 * in.
 */

/**
 * Socket state as the hook reports it to consumers.
 *
 * Laravel Echo's own `ConnectionStatus` union has the same five values, but it
 * never says "reconnecting": the Pusher connector maps `failed`/`unavailable`
 * to `failed` and everything else unknown to `disconnected`. The hook derives
 * `reconnecting` by remembering whether the socket has ever been connected, so
 * this is a distinct (though structurally identical) type.
 */
export type ConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'failed';

/**
 * First entry of `User::PROFILE_COLORS`, used when the server omits a colour.
 *
 * Keeping the literal here rather than importing the PHP constant means the
 * bundle never has to know about the backend; the value only matters for the
 * sub-second before a `presence` payload supplies the real one.
 */
export const FALLBACK_PROFILE_COLOR = '#0891b2';

/** Everything a peer is allowed to know about one participant. */
export interface RealtimeUser {
  id: string;
  displayName: string;
  /** Resolved image URL, or null when the account has no usable picture. */
  displayAvatarUrl: string | null;
  /** Stable per-account colour, straight from `users.profile_color`. */
  profileColor: string;
}

/**
 * One participant in the cemetery workspace, keyed by user id.
 *
 * Two tabs of one account are one presence member (and one roster entry).
 * `lastSeenAt` is local receipt time - when this client last saw the member
 * in a `here()` / `joining` payload. Nothing is stored server-side: the
 * channel itself says who is online, so there is no row to age out and no
 * heartbeat to refresh.
 */
export interface Collaborator {
  user: RealtimeUser;
  lastSeenAt: number;
}

/**
 * Live cursor for one tab.
 *
 * Kept out of React state on purpose: the map is a ~9,000 line component and
 * re-rendering it at mouse-move rate would make the workspace unusable.
 * Consumers read these through `subscribeCursors`/`getCursors` instead.
 *
 * `lat`/`lng` are nullable because a `cursor-visibility` whisper can arrive
 * before the first `cursor-moved`; rendering must skip null coordinates.
 */
export interface SessionCursor {
  sessionKey: string;
  userId: string;
  lat: number | null;
  lng: number | null;
  visible: boolean;
  /** Epoch ms of the last whisper, used to age out abandoned cursors. */
  updatedAt: number;
}

/**
 * Immutable snapshot of every known cursor.
 *
 * The reference only changes when a cursor actually changes, which is what
 * lets a subscriber use it directly as a `useSyncExternalStore` snapshot.
 */
export type CursorSnapshot = Readonly<Record<string, SessionCursor>>;

/**
 * The only fields other subscribers ever receive about a participant.
 *
 * Mirrors WorkspacePresence::presenceInfoFor(): no email, no role.
 */
export interface PresenceInfo {
  id: string;
  name: string;
  display_avatar_url: string | null;
  profile_color: string | null;
}

/** Wire shape of the `client-cursor-moved` whisper. */
export interface CursorMovedWhisper {
  session_key: string;
  user_id: string;
  lat: number;
  lng: number;
}

/** Wire shape of the `client-cursor-visibility` whisper. */
export interface CursorVisibilityWhisper {
  session_key: string;
  user_id: string;
  visible: boolean;
}
