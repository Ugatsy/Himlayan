import React, { createContext, useContext, useMemo } from 'react';
import { useEngineerCollaboration } from '@/hooks/useEngineerCollaboration';
import type { AuthUser } from '@/types/inertia';
import type { Collaborator, ConnectionStatus, CursorSnapshot, RealtimeUser } from '@/types/realtime';

/**
 * Realtime collaboration, hoisted out of `EngineerWorkspacePage`.
 *
 * The page is ~9,000 lines; calling `useEngineerCollaboration` in its body
 * would re-render all of it on every presence event. The hook therefore runs
 * once, here, and hands its result to consumers through two contexts:
 *
 *  - **presence** — the roster and socket state, which change often. Only the
 *    header avatar stack and the collaborator panel subscribe to it.
 *  - **cursors** — session-scoped callbacks with an identity that never
 *    changes between presence updates, so a future cursor renderer can take
 *    them without re-rendering on a peer join.
 *
 * Outside a provider both hooks return `null`; `EngineerHomeScreen` renders
 * the same `Navbar` with no provider mounted and therefore shows nobody but
 * the signed-in user.
 */

export interface EngineerPresenceContext {
  /** Keyed by user id; two tabs of one person are one roster entry. */
  collaborators: Record<string, Collaborator>;
  connectionStatus: ConnectionStatus;
  /**
   * Channel health only: true once the presence channel finished subscribing.
   * Subscription and Echo-bootstrap failures surface through
   * `subscriptionError` without flipping this, so a rejected subscription
   * never makes an empty roster look trustworthy.
   */
  channelReady: boolean;
  /** Channel trouble, kept for display and debugging. */
  subscriptionError: string | null;
  currentUser: RealtimeUser | null;
}

export interface EngineerCursorContext {
  /** Stable per-tab id; two tabs of one account never share one. */
  sessionKey: string;
  getCursors: () => CursorSnapshot;
  subscribeCursors: (listener: () => void) => () => void;
  publishCursor: (position: { lat: number; lng: number }) => void;
  setCursorVisible: (visible: boolean) => void;
}

const PresenceContext = createContext<EngineerPresenceContext | null>(null);
const CursorContext = createContext<EngineerCursorContext | null>(null);

/** Roster + socket state, or null when no provider wraps this subtree. */
export function useEngineerPresence(): EngineerPresenceContext | null {
  return useContext(PresenceContext);
}

/** Cursor channel, or null when no provider wraps this subtree. */
export function useEngineerCursors(): EngineerCursorContext | null {
  return useContext(CursorContext);
}

export interface EngineerCollaborationProviderProps {
  /** Null until the page has validated the id from the URL. */
  cemeteryId: string | null;
  /** Signed-in account, straight from `usePage().props.auth.user`. */
  user: AuthUser | null;
  children: React.ReactNode;
}

export default function EngineerCollaborationProvider({
  cemeteryId,
  user,
  children,
}: EngineerCollaborationProviderProps) {
  const collaboration = useEngineerCollaboration({ cemeteryId, user });

  const presenceValue = useMemo<EngineerPresenceContext>(
    () => ({
      collaborators: collaboration.collaborators,
      connectionStatus: collaboration.connectionStatus,
      channelReady: collaboration.channelReady,
      subscriptionError: collaboration.subscriptionError,
      currentUser: collaboration.currentUser,
    }),
    [
      collaboration.collaborators,
      collaboration.connectionStatus,
      collaboration.channelReady,
      collaboration.subscriptionError,
      collaboration.currentUser,
    ],
  );

  const cursorValue = useMemo<EngineerCursorContext>(
    () => ({
      sessionKey: collaboration.sessionKey,
      getCursors: collaboration.getCursors,
      subscribeCursors: collaboration.subscribeCursors,
      publishCursor: collaboration.publishCursor,
      setCursorVisible: collaboration.setCursorVisible,
    }),
    [
      collaboration.sessionKey,
      collaboration.getCursors,
      collaboration.subscribeCursors,
      collaboration.publishCursor,
      collaboration.setCursorVisible,
    ],
  );

  // `children` comes in as one stable element from the page, so a presence
  // update re-renders this provider and the context subscribers only — the
  // workspace subtree below is left alone.
  return (
    <PresenceContext.Provider value={presenceValue}>
      <CursorContext.Provider value={cursorValue}>{children}</CursorContext.Provider>
    </PresenceContext.Provider>
  );
}
