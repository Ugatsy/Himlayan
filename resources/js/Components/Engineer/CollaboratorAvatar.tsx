import React from 'react';
import { accountInitial } from '@/Components/AccountMenu';
import { FALLBACK_PROFILE_COLOR } from '@/types/realtime';

/**
 * One engineer presence avatar for the header stack and the collaborator
 * panel.
 *
 * The whole colour story is sourced from a single custom property: the root
 * sets `--collab-color` (server `profile_color`, else the realtime fallback),
 * the ring around the picture reads it, and the hover/focus emphasis ring
 * reads the very same variable — so the two can never drift apart.
 */

export type CollaboratorAvatarSize = 'sm' | 'md';
export type CollaboratorAvatarNameMode = 'always' | 'hover' | 'none';

export interface CollaboratorAvatarProps {
  /** Account name — also the accessible label and the initial fallback. */
  name: string;
  /** Already-resolved picture URL, or null to render the initial. */
  avatarUrl: string | null;
  /** Raw `users.profile_color`; null falls back inside the component. */
  color: string | null;
  online: boolean;
  /**
   * `always` — inline name row (collaborator panel),
   * `hover`  — name tooltip beside the avatar, right side, vertically centred
   *            (header stack),
   * `none`   — picture only; the surrounding row carries the name.
   */
  showName?: CollaboratorAvatarNameMode;
  /** When present the avatar renders as a button with expanded/controls wiring. */
  onActivate?: () => void;
  expanded?: boolean;
  controlsId?: string;
  size?: CollaboratorAvatarSize;
  className?: string;
  /** Focus target for Escape-to-close handlers in the shell. */
  triggerRef?: React.Ref<HTMLButtonElement>;
}

export default function CollaboratorAvatar({
  name,
  avatarUrl,
  color,
  online,
  showName = 'none',
  onActivate,
  expanded,
  controlsId,
  size = 'sm',
  className = '',
  triggerRef,
}: CollaboratorAvatarProps) {
  const rootStyle = { '--collab-color': color || FALLBACK_PROFILE_COLOR } as React.CSSProperties;
  const statusLabel = `${name}, ${online ? 'online' : 'offline'}`;
  const initial = accountInitial({ name });

  const circleSize = size === 'md' ? 'h-8 w-8' : 'h-10 w-10';
  const dotSize = size === 'md' ? 'h-2 w-2' : 'h-2.5 w-2.5';
  const layout =
    showName === 'always'
      ? 'flex min-w-0 items-center gap-2.5'
      : 'relative inline-flex shrink-0';

  const nameNode =
    showName === 'always' ? (
      <span className="min-w-0 flex-1 truncate rounded-lg border px-2 py-1 text-xs font-semibold text-foreground [border-color:var(--collab-color)]">
        {name}
      </span>
    ) : showName === 'hover' ? (
      <span className="pointer-events-none absolute left-full top-1/2 z-40 ml-2 max-w-[11rem] -translate-y-1/2 truncate rounded-md border bg-card px-1.5 py-0.5 text-[10px] font-semibold text-foreground shadow-sm opacity-0 transition-opacity [border-color:var(--collab-color)] group-hover:opacity-100 group-focus-visible:opacity-100">
        {name}
      </span>
    ) : null;

  const body = (
    <>
      <span
        className={`relative rounded-full p-[2px] [background-color:var(--collab-color)] ${circleSize}`}
      >
        <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-card text-foreground">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="text-sm font-bold">{initial}</span>
          )}
        </span>
        {/* Emphasis ring: 0px at rest, 3px on hover/focus — same var. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full [box-shadow:0_0_0_0_var(--collab-color)] group-hover:[box-shadow:0_0_0_3px_var(--collab-color)] group-focus-visible:[box-shadow:0_0_0_3px_var(--collab-color)]"
        />
        <span
          aria-hidden="true"
          className={`absolute bottom-0 right-0 rounded-full border border-white ${dotSize} ${
            online ? 'bg-emerald-500' : 'bg-amber-400'
          }`}
        />
      </span>
      {nameNode}
    </>
  );

  if (onActivate) {
    return (
      <button
        ref={triggerRef}
        type="button"
        onClick={onActivate}
        aria-label={statusLabel}
        aria-expanded={expanded}
        aria-controls={controlsId}
        style={rootStyle}
        className={`group cursor-pointer transition-all focus:outline-none ${layout} ${className}`}
      >
        {body}
      </button>
    );
  }

  return (
    <span
      role="img"
      aria-label={statusLabel}
      style={rootStyle}
      className={`group ${layout} ${className}`}
    >
      {body}
    </span>
  );
}
