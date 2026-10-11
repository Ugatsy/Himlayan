import React from 'react';
import CollaboratorAvatar from '@/Components/Engineer/CollaboratorAvatar';

/**
 * Header popover listing who else is in the open cemetery workspace right now.
 *
 * Fed by realtime presence only — nobody is fetched, invited or remembered, so
 * no names are ever invented: an empty roster renders a message, never a
 * placeholder person.
 */

export interface NormalizedCollaborator {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  profileColor: string | null;
  online: boolean;
}

/** Realtime connection health, rendered under the panel title. */
export type CollaboratorPanelStatus = 'live' | 'reconnecting' | 'unavailable';

const STATUS_COPY: Record<CollaboratorPanelStatus, string> = {
  live: 'Live',
  reconnecting: 'Reconnecting...',
  unavailable: 'Realtime unavailable',
};

const STATUS_TONE: Record<CollaboratorPanelStatus, string> = {
  live: 'text-emerald-600',
  reconnecting: 'text-amber-600',
  unavailable: 'text-muted-fg',
};

interface CollaboratorPanelProps {
  /** DOM id referenced by the trigger's `aria-controls`. */
  id: string;
  collaborators: NormalizedCollaborator[];
  /** Realtime connection health for the header's presence feed. */
  status?: CollaboratorPanelStatus;
}

export default function CollaboratorPanel({
  id,
  collaborators,
  status = 'unavailable',
}: CollaboratorPanelProps) {
  return (
    <div
      id={id}
      role="dialog"
      aria-label="Workspace collaborators"
      className="absolute right-0 top-full z-50 mt-2 flex flex-col overflow-hidden rounded-lg border border-border bg-card font-body shadow-xl"
      style={{
        width: 'min(20rem, 100vw - 1rem)',
        maxHeight: 'min(20rem, calc(100dvh - 7rem))',
      }}
    >
      <div className="shrink-0 border-b border-border px-4 py-3">
        <h4 className="font-display font-bold text-sm text-foreground">
          Workspace Collaborators
        </h4>
        <p className="text-[11px] font-medium text-muted-fg">
          Online in this cemetery map right now
        </p>
        <p className={`text-[11px] font-semibold ${STATUS_TONE[status]}`}>
          {STATUS_COPY[status]}
        </p>
      </div>

      {collaborators.length === 0 ? (
        <p className="shrink-0 px-4 py-6 text-center text-xs text-muted-fg">
          No one else is in this workspace right now.
        </p>
      ) : (
        <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {collaborators.map((collab) => (
            <li
              key={collab.id}
              className="flex items-center gap-2 rounded-xl border border-border bg-muted/60 p-2 transition-colors hover:bg-muted"
            >
              <CollaboratorAvatar
                name={collab.displayName}
                avatarUrl={collab.avatarUrl}
                color={collab.profileColor}
                online={collab.online}
                showName="always"
                size="md"
                className="min-w-0 flex-1"
              />
              <span
                className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                  collab.online
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-border bg-muted text-muted-fg'
                }`}
              >
                {collab.online ? 'Online' : 'Offline'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
