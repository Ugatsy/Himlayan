import React, { createContext, useContext, useMemo } from 'react';
import { useAdminPresence } from '@/hooks/useAdminPresence';
import type { ConnectionStatus } from '@/types/realtime';

/**
 * Staff presence, hoisted out of the pages that read it.
 *
 * The hook runs once here, at the layout root, and hands its result to
 * consumers through one context. Admin and Engineer pages mount this
 * separately (they share no React ancestor), so a single tab joins the
 * channel exactly once either way.
 *
 * Outside a provider both the context and the hook consumer return `null`;
 * nothing renders an "online" badge from an absent provider.
 */

export interface AdminPresenceContext {
  /** Keyed by user id; two tabs of one account are one roster entry. */
  online: Record<string, true>;
  connectionStatus: ConnectionStatus;
  /**
   * Channel health only: true once the presence channel finished subscribing.
   * Until then an empty roster means "unknown", not "nobody is here".
   */
  channelReady: boolean;
  /** Channel trouble, kept for display and debugging. */
  subscriptionError: string | null;
}

const PresenceContext = createContext<AdminPresenceContext | null>(null);

/** Presence roster + socket state, or null when no provider wraps this subtree. */
export function useAdminPresenceContext(): AdminPresenceContext | null {
  return useContext(PresenceContext);
}

export interface AdminPresenceProviderProps {
  children: React.ReactNode;
}

export default function AdminPresenceProvider({ children }: AdminPresenceProviderProps) {
  const presence = useAdminPresence();

  const value = useMemo<AdminPresenceContext>(
    () => ({
      online: presence.online,
      connectionStatus: presence.connectionStatus,
      channelReady: presence.channelReady,
      subscriptionError: presence.subscriptionError,
    }),
    [
      presence.online,
      presence.connectionStatus,
      presence.channelReady,
      presence.subscriptionError,
    ],
  );

  // `children` comes in as one stable element from the page, so a presence
  // update re-renders this provider and the context subscribers only — the
  // subtree below is left alone.
  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
}
