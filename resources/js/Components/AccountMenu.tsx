import React, { useEffect, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import { LogOut, ShieldCheck, User } from 'lucide-react';
import type { AuthUser } from '@/types/inertia';

/**
 * Account entry point shared by the Admin, Cemetery Admin and profile shells.
 *
 * Replaces the "My Profile" sidebar row: the avatar itself is the only
 * account affordance, and it opens this menu.
 *
 * Deliberately calm:
 *   - no enter/exit animation, no scale, no fade — the panel appears and
 *     disappears immediately;
 *   - no transform or colour transition on the avatar;
 *   - the gold accent is a static ring, never an animated highlight.
 *
 * Keyboard support: Escape closes and returns focus to the trigger, an
 * outside click closes, and focus moves to the first item on open.
 */

export interface AccountMenuProps {
    user: AuthUser | null;
    /** Which edge the panel aligns to. */
    align?: 'left' | 'right';
    /** Extra classes for the avatar trigger (size differences per shell). */
    triggerClassName?: string;
    /**
     * When false the avatar renders as a plain, non-interactive element: no
     * click handler, no menu, no button semantics.
     *
     * Used by the sidebar's account logo, which is only an identity marker.
     * Every action — My Profile and Sign Out — lives behind the header
     * avatar, so a focusable control that opened nothing would be a broken
     * affordance; it is not a button at all.
     */
    interactive?: boolean;
}

const roleLabels: Record<string, string> = {
    super_admin: 'Super Admin',
    cemetery_admin: 'Cemetery Admin',
    engineer: 'Engineer',
};

export function accountRoleLabel(role: string | undefined): string {
    if (!role) return 'Staff';
    return roleLabels[role] ?? role;
}

/**
 * Resolve a stored avatar path to a usable URL. Handles both an uploaded file
 * on the public disk and an absolute provider URL (Google).
 */
export function resolveAvatarUrl(avatar: string | null | undefined): string | null {
    if (!avatar) return null;
    if (avatar.startsWith('data:') || avatar.startsWith('http') || avatar.startsWith('/storage/')) {
        return avatar;
    }
    return `/storage/${avatar}`;
}

/**
 * Best available picture for the signed-in account.
 *
 * Preference order:
 *   1. a photo the person uploaded — an explicit choice, never overridden
 *   2. the linked Google profile picture
 *   3. nothing (the caller falls back to initials)
 *
 * Both fields are already resolved server-side; `display_avatar_url` carries
 * that precedence and is used when present.
 */
export function accountAvatarUrl(user: AuthUser | null): string | null {
    if (!user) return null;

    const preferred =
        (user as { display_avatar_url?: string | null }).display_avatar_url ??
        (user as { google_avatar_url?: string | null }).google_avatar_url ??
        null;

    return resolveAvatarUrl(preferred) ?? resolveAvatarUrl(user.avatar);
}

export function accountInitial(user: { full_name?: string; name?: string } | null): string {
    const source = user?.full_name || user?.name || '';
    return source.charAt(0).toUpperCase() || 'U';
}

export default function AccountMenu({
    user,
    align = 'right',
    triggerClassName = '',
    interactive = true,
}: AccountMenuProps) {
    const [open, setOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const firstItemRef = useRef<HTMLButtonElement>(null);

    const displayName = user?.full_name || user?.name || 'Account';
    const initial = accountInitial(user);
    const avatar = accountAvatarUrl(user);

    // Outside click closes. Uses a plain listener rather than an overlay so
    // there is nothing to animate in or out.
    useEffect(() => {
        if (!open) return;

        const onPointerDown = (event: MouseEvent) => {
            if (!containerRef.current?.contains(event.target as Node)) {
                setOpen(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpen(false);
                triggerRef.current?.focus();
            }
        };

        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [open]);

    // Move focus into the menu when it opens so keyboard users are not
    // stranded at the top of the document.
    useEffect(() => {
        if (open) {
            firstItemRef.current?.focus();
        }
    }, [open]);

    const goToProfile = () => {
        setOpen(false);
        router.visit('/profile');
    };

    const signOut = () => {
        setOpen(false);
        router.post('/logout');
    };

    const avatarBody = avatar ? (
        <img src={avatar} alt="" className="w-full h-full object-cover" />
    ) : (
        <span className="w-full h-full flex items-center justify-center">{initial}</span>
    );

    // Static identity marker — no button semantics, no menu, no handlers.
    if (!interactive) {
        return (
            <span
                className={`flex items-center rounded-full border-2 border-secondary bg-primary text-primary-fg font-bold text-xs overflow-hidden ${triggerClassName}`}
                aria-hidden="true"
            >
                {avatarBody}
            </span>
        );
    }

    return (
        <div className="relative" ref={containerRef}>
            <button
                ref={triggerRef}
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label={`Account menu for ${displayName}`}
                title="Account"
                className={`flex items-center rounded-full border-2 border-secondary bg-primary text-primary-fg font-bold text-xs overflow-hidden ${triggerClassName}`}
            >
                {avatarBody}
            </button>

            {open && (
                <div
                    role="menu"
                    aria-label="Account"
                    className={`absolute z-50 mt-2 w-64 rounded-md bg-card border border-border shadow-lg ${
                        align === 'right' ? 'right-0' : 'left-0'
                    }`}
                >
                    {/* Account information */}
                    <div className="flex items-center gap-3 p-4 border-b border-border">
                        <div className="h-11 w-11 shrink-0 rounded-full border-2 border-secondary bg-primary text-primary-fg font-bold text-sm flex items-center justify-center overflow-hidden">
                            {avatar ? (
                                <img src={avatar} alt="" className="w-full h-full object-cover" />
                            ) : (
                                initial
                            )}
                        </div>
                        <div className="min-w-0">
                            <p className="text-sm font-bold text-foreground truncate">{displayName}</p>
                            <p className="text-[11px] text-muted-fg truncate">{user?.email}</p>
                            <span className="mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-primary/10 text-primary">
                                <ShieldCheck className="w-3 h-3" />
                                {accountRoleLabel(user?.role)}
                            </span>
                        </div>
                    </div>

                    {/* Actions */}
                    <div className="p-1.5">
                        <button
                            ref={firstItemRef}
                            type="button"
                            role="menuitem"
                            onClick={goToProfile}
                            className="w-full flex items-center gap-2.5 rounded px-3 py-2 text-left text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                        >
                            <User className="w-4 h-4 text-muted-fg shrink-0" />
                            My Profile
                        </button>
                        <button
                            type="button"
                            role="menuitem"
                            onClick={signOut}
                            className="w-full flex items-center gap-2.5 rounded px-3 py-2 text-left text-xs font-semibold text-destructive hover:bg-destructive/10 cursor-pointer"
                        >
                            <LogOut className="w-4 h-4 shrink-0" />
                            Sign Out
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
