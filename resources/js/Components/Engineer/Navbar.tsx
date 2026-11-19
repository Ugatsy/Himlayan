import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowRight, MapPin, LogIn, LogOut, Wrench, Home, Shield, User, Mail, Pencil, Camera, Check, X, Lock, RotateCcw, RotateCw, Bell, BookOpen, Trash2, Download, Map as MapIcon, ChevronDown } from 'lucide-react';
import type { AuthUser } from '@/types/inertia';
import type { UserNotification } from '@/types';
import PasswordChangeSection from '@/Components/PasswordChangeSection';
import { accountAvatarUrl, accountInitial } from '@/Components/AccountMenu';
import CollaboratorAvatar from '@/Components/Engineer/CollaboratorAvatar';
import CollaboratorPanel, {
  type CollaboratorPanelStatus,
  type NormalizedCollaborator,
} from '@/Components/Engineer/CollaboratorPanel';
import { useEngineerPresence } from '@/Components/Engineer/EngineerCollaborationProvider';
import HelpBotHeaderButton from '@/Components/HelpBot/HelpBotHeaderButton';

import solanoLguSealImg from '@/assets/images/solano_lgu_seal.jpg';
import { HimlayanMark } from '@/Components/Brand/HimlayanMark';

interface NavbarProps {
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onLogout?: () => void;
  cemeteryId?: string;
  cemeteries?: Array<{ id: string; name: string }>;
  onDownloadCemetery?: (cemeteryId: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  onLogout,
  cemeteryId,
  cemeteries = [],
  onDownloadCemetery,
}) => {
  const [scrolled, setScrolled] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const profileModalRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Collaborator panel (avatar stack → who is on this workspace)
  const [showCollaboratorPanel, setShowCollaboratorPanel] = useState(false);
  const collaboratorPanelRef = useRef<HTMLDivElement>(null);
  const collaboratorTriggerRef = useRef<HTMLButtonElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);

  const [showNotifications, setShowNotifications] = useState(false);
  const notificationsRef = useRef<HTMLDivElement>(null);

  const [showDownloadMenu, setShowDownloadMenu] = useState(false);
  const downloadMenuRef = useRef<HTMLDivElement>(null);

  const [notifications, setNotifications] = useState<UserNotification[]>([]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  useEffect(() => {
    const fetchNotifications = async () => {
      try {
        const res = await window.axios.get('/api/user-notifications', { params: { unread_only: true } });
        if (res.data?.success) {
          setNotifications(res.data.data as UserNotification[]);
        }
      } catch {
        // Ignore fetch errors; the notification list stays as-is.
      }
    };
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 60000);
    return () => clearInterval(interval);
  }, []);

  const timeAgo = (dateStr?: string) => {
    if (!dateStr) return '';
    const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
    if (seconds < 60) return `${Math.max(0, seconds)}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  };

  const notificationStyle = (type: string): 'success' | 'schedule' | 'info' | 'system' => {
    if (type === 'occupation') return 'success';
    if (type === 'inquiry') return 'info';
    if (type === 'burial_reminder') return 'schedule';
    return 'system';
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      await window.axios.post('/api/user-notifications/read-all');
    } catch {
      // Ignore errors; local state is already updated.
    }
  };

  const handleClearAll = async () => {
    setNotifications([]);
    try {
      await window.axios.post('/api/user-notifications/read-all');
    } catch {
      // Ignore errors; local state is already cleared.
    }
  };

  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState('');

  const [isEditingEmail, setIsEditingEmail] = useState(false);
  const [emailValue, setEmailValue] = useState('');

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [hasPassword, setHasPassword] = useState(true);

  const { url, props } = usePage();
  const currentPath = url.split('?')[0];
  const pageUser = props.auth.user as AuthUser | null;
  const [user, setUser] = useState<AuthUser | null>(pageUser);
  const isAuthenticated = Boolean(user);

  const updateUser = (data: Partial<AuthUser>) => {
    setUser((prev) => (prev ? { ...prev, ...data } : prev));
  };

  // The header runs several popovers; only one may be open at a time so two
  // z-50 panels never stack over the same pixels.
  const openCollaboratorPanel = () => {
    setShowProfileModal(false);
    setShowCollaboratorPanel(true);
  };

  const toggleCollaboratorPanel = () => {
    setShowProfileModal(false);
    setShowCollaboratorPanel((prev) => !prev);
  };

  const toggleProfileModal = () => {
    setShowCollaboratorPanel(false);
    setShowProfileModal((prev) => !prev);
  };

  const openPasswordModal = () => {
    setShowProfileModal(false);
    setShowPasswordModal(true);
    (async () => {
      try {
        const res = await window.axios.get('/api/profile');
        setHasPassword(!!res.data?.data?.has_password);
      } catch (e) { void e; }
    })();
  };

  useEffect(() => {
    if (user) {
      setNameValue(user.full_name || 'Cemetery Engineer');
      setEmailValue(user.email || 'engineer@himlayan.solano.gov.ph');
    }
  }, [user]);

  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 40) {
        setScrolled(true);
      } else {
        setScrolled(false);
      }
    };
    const handleClickOutside = (event: MouseEvent) => {
      if (profileModalRef.current && !profileModalRef.current.contains(event.target as Node)) {
        setShowProfileModal(false);
      }
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(event.target as Node)) {
        setShowDownloadMenu(false);
      }
      // Covers the stack, the account trigger and the panel itself (the panel
      // renders inside this ref), so a click on any of them keeps it open.
      if (collaboratorPanelRef.current && !collaboratorPanelRef.current.contains(event.target as Node)) {
        setShowCollaboratorPanel(false);
      }
    };
    window.addEventListener('scroll', handleScroll);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('scroll', handleScroll);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Escape closes whichever header popover is open and returns focus to its
  // trigger. Separate from the outside-click listener because it must react
  // to the open flags, not to pointer positions.
  useEffect(() => {
    if (!showCollaboratorPanel && !showProfileModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (showCollaboratorPanel) {
        setShowCollaboratorPanel(false);
        collaboratorTriggerRef.current?.focus();
      } else {
        setShowProfileModal(false);
        accountTriggerRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [showCollaboratorPanel, showProfileModal]);

  /**
   * Realtime presence for this workspace, or null when no provider wraps the
   * header (the Engineer home screen). Presence is the **only** source for
   * the roster: whoever has this cemetery's workspace open is online, and they
   * vanish from the stack when they leave. Nothing is fetched, so there is no
   * invite list, no offline member list and no heartbeat to refresh one.
   *
   * Everything is keyed by **user id**, so two tabs of one person are one
   * entry.
   */
  const presence = useEngineerPresence();
  const realtimeConnected = presence?.connectionStatus === 'connected';
  /**
   * The roster may only be read while the socket is up **and** the presence
   * channel has actually subscribed: a socket whose subscription was rejected
   * carries an empty map, and treating that as truth would silently drop
   * everyone who is in fact in the workspace. Until both halves are true the
   * header shows no other people at all — never an invented or stale list.
   */
  const realtimeUsable =
    presence !== null && presence.connectionStatus === 'connected' && presence.channelReady;
  const currentUserId = user ? String(user.id) : null;

  // Everyone the socket currently sees except this account, deduped by user
  // id and marked online by construction — the channel only holds members
  // that are connected right now.
  const panelCollaborators = useMemo<NormalizedCollaborator[]>(() => {
    if (!realtimeUsable || !presence) return [];
    const byId = new Map<string, NormalizedCollaborator>();
    for (const [id, member] of Object.entries(presence.collaborators)) {
      if (id === currentUserId) continue;
      byId.set(id, {
        id,
        displayName: member.user.displayName,
        avatarUrl: member.user.displayAvatarUrl,
        profileColor: member.user.profileColor,
        online: true,
      });
    }
    return Array.from(byId.values());
  }, [currentUserId, presence, realtimeUsable]);

  // Header stack: self plus at most three other online members.
  const stackCollaborators = useMemo(
    () => panelCollaborators.slice(0, 3),
    [panelCollaborators],
  );
  const overflowCount = panelCollaborators.length - stackCollaborators.length;

  // Panel header copy mirrors connection state so an absent roster is never
  // mistaken for an empty workspace: presence feeding the header -> Live,
  // socket on its way (or back) -> Reconnecting, anything else -> unavailable.
  // Subscription errors ride along in `presence.subscriptionError` for
  // display, but they do not move this label.
  const panelStatus: CollaboratorPanelStatus = realtimeUsable
    ? 'live'
    : presence !== null &&
        (presence.connectionStatus === 'connecting' || presence.connectionStatus === 'reconnecting')
      ? 'reconnecting'
      : 'unavailable';

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (uploadEvent) => {
        const result = uploadEvent.target?.result as string;
        if (result) {
          updateUser({ avatar: result });
        }
      };
      reader.readAsDataURL(file);
    }
  };

  // Same source the header avatar uses: uploaded photo → Google picture →
  // initial. The old hard-coded image fallback is gone with it.
  const accountAvatar = accountAvatarUrl(user);
  const accountInitialLetter = accountInitial(user);

  // Every Engineer route paints its chrome navy (`bg-primary/95` panels,
  // `text-primary-fg` labels — see WorkspaceLayout), so the header joins them
  // instead of floating white above a blue map. Only the bar is reskinned: the
  // notifications, download and profile panels stay `bg-card`, so their
  // token colours are untouched.
  const isEngineerHeader = currentPath.startsWith('/engineer');
  // The workspace wordmark is specific to the editing screen, not to /engineer.
  const isWorkspace = currentPath === '/engineer/workspace';

  const navLinks = [
    { name: 'Home Page', path: '/', icon: Home },
    { name: 'Interactive Map', path: '/map', icon: MapPin },
  ];

  // Bar icon buttons read as muted-white on navy instead of grey-on-white.
  // Popovers keep the light treatment on purpose.
  const iconBtnIdle = isEngineerHeader
    ? 'text-primary-fg/70 hover:text-primary-fg hover:bg-primary-fg/10'
    : 'text-muted-fg hover:text-foreground hover:bg-muted';
  const iconBtnDisabled = isEngineerHeader
    ? 'text-primary-fg/70 border-transparent cursor-not-allowed opacity-40'
    : 'text-muted-fg border-transparent cursor-not-allowed opacity-40';

  return (
    <>
      {/* h-16 is the contract with WorkspaceLayout's `mt-16`: the header is a
          fixed 64px bar (border-box, so the border is inside that), and the
          shell starts the map at exactly 64px. The old `py-2.5` sizing made the
          bar 61-65px depending on the logo breakpoint, which left a strip of
          page background between the navy header and the map. */}
      <motion.header
        initial={{ y: -50, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6 }}
        className={`fixed top-0 left-0 right-0 z-50 h-16 px-4 sm:px-8 lg:px-16 transition-all duration-300 ${
          isEngineerHeader
            ? 'bg-primary/95 backdrop-blur-md shadow-md border-b border-primary-dark text-primary-fg'
            : scrolled
              ? 'bg-card/95 backdrop-blur-md shadow-md border-b border-border text-foreground'
              : 'bg-card/90 backdrop-blur-md border-b border-border/80 text-foreground'
        }`}
      >
        <div className="h-full max-w-7xl mx-auto flex items-center justify-between relative">
        {/* Left Logo */}
        <Link href="/" className="flex min-w-0 shrink items-center gap-2 sm:gap-2.5 group">
          <img
            src={solanoLguSealImg}
            alt="LGU Solano Seal"
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-full object-cover shadow-sm border border-border group-hover:scale-105 transition-transform"
          />
          <span className="text-border font-light text-lg sm:text-xl select-none px-0.5">|</span>
          {/* HimlayanMark, not a bare <img>: the source PNG is a 500x500
              canvas whose artwork occupies only a 328x229 box, so the old
              `h-9 sm:h-10 max-w-[180px]` spent its whole height on
              transparent padding, rendered a ~17px wordmark and then clipped
              it. At height 38 the mark matches the public landing header
              exactly, and the bar stays h-16 so WorkspaceLayout's mt-16
              offset is untouched. */}
          <HimlayanMark height={38} alt="Himlayan ng Bayan Logo" className="opacity-95 transition-opacity group-hover:opacity-90" />
          {user?.role === 'engineer' && isWorkspace && (
            <>
              <span className="text-border font-light text-lg sm:text-xl select-none px-1">|</span>
              {/* Only reachable on the workspace route, so the gold accent is
                  safe here — `text-primary` would be blue-on-blue. */}
              <span className="text-secondary font-semibold tracking-widest uppercase text-[10px] sm:text-[11px] hidden md:inline-flex items-center whitespace-nowrap">
                Engineer Editing Workspace
              </span>
            </>
          )}
        </Link>

        {/* Center Pill Nav - Perfectly Centered (Hidden for Engineer) */}
        {(!isAuthenticated || user?.role !== 'engineer') && currentPath !== '/engineer/workspace' && (
          <div className="hidden md:flex items-center absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-muted/90 rounded-full p-1 border border-border gap-1 shadow-inner">
            {navLinks.map((link) => {
              const Icon = link.icon;
              const isActive = currentPath === link.path;
              return (
                <Link
                  key={link.path}
                  href={link.path}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-body font-semibold transition-all ${
                    isActive
                      ? 'bg-primary text-primary-fg shadow-sm'
                      : 'text-muted-fg hover:text-foreground hover:bg-muted'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {link.name}
                </Link>
              );
            })}
          </div>
        )}

        {/* Right CTA */}
        <div className="flex shrink-0 items-center gap-3">
          {isAuthenticated ? (
            user?.role === 'engineer' ? (
              <div className="flex items-center gap-3 relative" ref={profileModalRef}>
                {/* Hidden File Input for Avatar Upload */}
                <input
                  type="file"
                  ref={fileInputRef}
                  className="hidden"
                  accept="image/*"
                  onChange={handleAvatarChange}
                />

                {/* Undo, Redo & Notification Bell Action Buttons (Left side of circular avatar frame) */}
                <div className="flex items-center gap-1.5 mr-1" ref={notificationsRef}>
                  {/* Undo Button */}
                  <button
                    onClick={onUndo}
                    disabled={!canUndo}
                    className={`p-2 rounded-full border transition-all cursor-pointer ${
                      canUndo
                        ? `${iconBtnIdle} border-transparent `
                        : iconBtnDisabled
                    }`}
                    title="Undo Action (Ctrl+Z)"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>

                  {/* Redo Button */}
                  <button
                    onClick={onRedo}
                    disabled={!canRedo}
                    className={`p-2 rounded-full border transition-all cursor-pointer ${
                      canRedo
                        ? `${iconBtnIdle} border-transparent `
                        : iconBtnDisabled
                    }`}
                    title="Redo Action (Ctrl+Y)"
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>

                  {/* Notification Bell Button — hidden below sm, not useful on
                      a mobile editing session and the screen space matters more. */}
                  <div className="relative max-sm:hidden">
                    <button
                      onClick={() => setShowNotifications(!showNotifications)}
className={`relative p-2 rounded-full border border-transparent transition-all cursor-pointer focus:outline-none ${iconBtnIdle}`}
                    title="Engineer Notifications"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadCount > 0 && (
                      <span className="absolute -top-1 -right-1 w-4 h-4 bg-destructive text-white rounded-full text-[9px] font-bold flex items-center justify-center animate-pulse shadow-xs">
                          {unreadCount}
                        </span>
                      )}
                    </button>

                    {/* Notifications Dropdown Popover */}
                    <AnimatePresence>
                      {showNotifications && (
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.95 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.95 }}
                          transition={{ duration: 0.18 }}
                          className="absolute right-0 top-12 w-80 sm:w-96 bg-card rounded-lg shadow-xl border border-border p-4 text-foreground z-50 font-body"
                        >
                          <div className="flex items-center justify-between pb-3 border-b border-border">
                            <div className="flex items-center gap-2">
                              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 font-bold">
                                <Bell className="w-4 h-4" />
                              </div>
                              <div>
                                <h4 className="font-display font-bold text-foreground text-sm">Engineer Alerts</h4>
                                <p className="text-[11px] text-muted-fg font-medium">Inquiries, lot acquisitions & burials</p>
                              </div>
                            </div>
                            {unreadCount > 0 && (
                              <button
                                onClick={handleMarkAllRead}
                                className="text-[11px] font-bold text-primary hover:text-primary-dark hover:underline cursor-pointer"
                              >
                                Mark all read
                              </button>
                            )}
                          </div>

                          <div className="max-h-80 overflow-y-auto py-2 space-y-2 pr-0.5">
                            {notifications.length === 0 ? (
                              <div className="py-8 text-center text-muted-fg text-xs">
                                No notifications right now
                              </div>
                            ) : (
                              notifications.map((notif) => (
                                <div
                                  key={notif.id}
                                  onClick={() => {
                                    setNotifications((prev) =>
                                      prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
                                    );
                                    if (!notif.is_read) {
                                      void window.axios.post(`/api/user-notifications/${notif.id}/read`).catch(() => undefined);
                                    }
                                  }}
                                  className={`p-3 rounded-xl border text-xs transition-all cursor-pointer relative ${
                                    notif.is_read
                                      ? 'bg-muted/70 border-border text-muted-fg'
                                      : 'bg-emerald-50/60 border-emerald-200/80 text-foreground font-medium shadow-2xs'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-1.5 font-bold text-foreground text-xs">
                                      {notificationStyle(notif.type) === 'success' && <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />}
                                      {notificationStyle(notif.type) === 'schedule' && <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />}
                                      {notificationStyle(notif.type) === 'info' && <span className="w-2 h-2 rounded-full bg-primary shrink-0" />}
                                      {notificationStyle(notif.type) === 'system' && <span className="w-2 h-2 rounded-full bg-muted-fg shrink-0" />}
                                      <span>{notif.title}</span>
                                    </div>
                                    <span className="text-[10px] text-muted-fg font-mono shrink-0">{timeAgo(notif.created_at || notif.createdAt)}</span>
                                  </div>
                                  <p className="mt-1 text-[11px] leading-relaxed text-muted-fg">{notif.body}</p>
                                </div>
                              ))
                            )}
                          </div>

                          {notifications.length > 0 && (
                            <div className="pt-2 border-t border-border flex justify-end">
                              <button
                                onClick={() => setNotifications([])}
                                className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Clear all</span>
                              </button>
                            </div>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                {/* Download Cemetery Status Button — hidden below sm, see note above. */}
                <div className="relative max-sm:hidden" ref={downloadMenuRef}>
                  <button
                    onClick={() => setShowDownloadMenu(!showDownloadMenu)}
                    className={`relative p-2 rounded-full border border-transparent transition-all cursor-pointer focus:outline-none ${iconBtnIdle}`}
                    title="Download cemetery status (GeoJSON)"
                  >
                    <Download className="w-4 h-4" />
                  </button>

                  <AnimatePresence>
                    {showDownloadMenu && (
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.95 }}
                        transition={{ duration: 0.18 }}
                        className="absolute right-0 top-12 w-72 bg-card rounded-lg shadow-xl border border-border p-4 text-foreground z-50 font-body"
                      >
                        <div className="flex items-center justify-between pb-3 border-b border-border">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 font-bold">
                              <Download className="w-4 h-4" />
                            </div>
                            <div>
                              <h4 className="font-display font-bold text-foreground text-sm">Download Cemetery Status</h4>
                              <p className="text-[11px] text-muted-fg font-medium">Exports placed assets as GeoJSON</p>
                            </div>
                          </div>
                        </div>

                        <div className="max-h-72 overflow-y-auto py-2 space-y-1.5 pr-0.5">
                          {cemeteries.length === 0 ? (
                            <div className="py-6 text-center text-muted-fg text-xs">
                              No cemeteries available yet
                            </div>
                          ) : (
                            cemeteries.map((cem) => (
                              <div
                                key={cem.id}
                                className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-border bg-muted/70 hover:bg-muted hover:border-border transition-all"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <MapIcon className="w-4 h-4 text-muted-fg shrink-0" />
                                  <span className="text-xs font-semibold text-muted-fg truncate">{cem.name}</span>
                                </div>
                                <button
                                  onClick={() => {
                                    setShowDownloadMenu(false);
                                    onDownloadCemetery?.(cem.id);
                                  }}
                                  className="bg-primary hover:bg-primary-dark text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1 shrink-0 " title={`Download ${cem.name} status`}
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Download</span>
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Help & Guide — the staff manual at /guide (role-gated: its
                    screenshots show real records). Sits outside the
                    notifications ref, so opening it is not an "outside click". */}
                <Link
                  href="/guide"
                  title="Help & Guide"
                  aria-label="Help & Guide"
                  className={`max-sm:hidden p-2 rounded-full border border-transparent transition-all cursor-pointer ${iconBtnIdle}`}
                >
                  <BookOpen className="w-4 h-4" />
                </Link>

                {/* AI Help Bot — asks the same guide the link above opens.
                    Header-mounted rather than a floating bottom-right button:
                    on the workspace that corner is the map control stack.
                    Hidden below sm along with the guide link, see note above. */}
                <div className="max-sm:hidden">
                  <HelpBotHeaderButton iconClassName={iconBtnIdle} />
                </div>

                {/* Avatar stack + account trigger + collaborator panel.
                    One ref wraps all three so outside-clicks are judged
                    against the whole group, not just the stack. */}
                <div className="relative flex shrink-0 items-center gap-3" ref={collaboratorPanelRef}>
                <div className="flex items-center -space-x-3.5">
                  {/* 1st Picture: signed-in engineer → opens the collaborator panel.
                      Emerald only while the socket is actually up; amber says
                      "my own presence is not being published right now". */}
                  <CollaboratorAvatar
                    triggerRef={collaboratorTriggerRef}
                    name={user?.full_name || user?.name || 'Engineer'}
                    avatarUrl={accountAvatarUrl(user)}
                    color={user?.profile_color ?? null}
                    online={realtimeConnected}
                    showName="hover"
                    onActivate={toggleCollaboratorPanel}
                    expanded={showCollaboratorPanel}
                    controlsId="engineer-collaborator-panel"
                    className="z-20 shadow-md hover:scale-110 hover:z-30"
                  />

                  {/* Everyone else currently in this workspace — online members
                      only, keyed by user id so two tabs of one person are one
                      avatar. */}
                  {stackCollaborators.map((collab, i) => (
                    <CollaboratorAvatar
                      key={collab.id}
                      name={collab.displayName}
                      avatarUrl={collab.avatarUrl}
                      color={collab.profileColor}
                      online={collab.online}
                      showName="hover"
                      onActivate={openCollaboratorPanel}
                      expanded={showCollaboratorPanel}
                      controlsId="engineer-collaborator-panel"
                      className={`z-10 shadow-md hover:scale-110 hover:z-30 ${
                        i === 1 ? 'max-sm:hidden' : i === 2 ? 'max-md:hidden' : ''
                      }`}
                    />
                  ))}

                  {/* Overflow chip: everybody past the first three, behind one
                      neutral button that opens the same panel. */}
                  {overflowCount > 0 && (
                    <button
                      type="button"
                      onClick={openCollaboratorPanel}
                      aria-label={`${overflowCount} more people in this workspace`}
                      aria-expanded={showCollaboratorPanel}
                      aria-controls="engineer-collaborator-panel"
                      title={`${overflowCount} more online`}
                      className={`relative z-10 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 text-[11px] font-bold shadow-md transition-all hover:scale-110 hover:z-30 focus:outline-none ${
                        isEngineerHeader
                          ? 'border-primary-fg/30 bg-primary-fg/10 text-primary-fg hover:bg-primary-fg/20'
                          : 'border-border bg-muted text-muted-fg hover:bg-border'
                      }`}
                    >
                      +{overflowCount}
                    </button>
                  )}
                </div>

                {/* Account menu trigger — the profile dropdown below */}
                <button
                  ref={accountTriggerRef}
                  type="button"
                  onClick={toggleProfileModal}
                  aria-haspopup="true"
                  aria-expanded={showProfileModal}
                  aria-label="Account menu"
                  title="Account menu"
                  className={`flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-transparent transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${iconBtnIdle} ${showProfileModal ? 'rotate-180' : ''}`}
                >
                  <ChevronDown className="h-4 w-4" />
                </button>

                {/* Collaborator panel — who else is online right now */}
                {showCollaboratorPanel && (
                  <CollaboratorPanel
                    id="engineer-collaborator-panel"
                    collaborators={panelCollaborators}
                    status={panelStatus}
                  />
                )}
                </div>

                {/* Account Info White Box Dropdown (Appears on click) */}
                <AnimatePresence>
                  {showProfileModal && (
                    <motion.div
                      initial={{ opacity: 0, y: 10, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 10, scale: 0.95 }}
                      transition={{ duration: 0.2 }}
                      className="absolute right-0 top-14 w-88 bg-card rounded-lg shadow-xl border border-border p-5 text-foreground z-50 font-body"
                    >
                      <div className="flex items-center gap-3.5 pb-4 border-b border-border">
                        <div
                          className="relative w-14 h-14 rounded-full overflow-hidden border-2 border-emerald-600 shadow-md flex-shrink-0 cursor-pointer group bg-muted flex items-center justify-center"
                          onClick={() => fileInputRef.current?.click()}
                          title="Click to change profile picture"
                        >
                          {accountAvatar ? (
                            <img
                              src={accountAvatar}
                              alt={user?.full_name || 'Engineer'}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                          ) : (
                            <span className="text-lg font-bold text-foreground">{accountInitialLetter}</span>
                          )}
                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white text-[9px] font-medium">
                            <Camera className="w-4 h-4 mb-0.5" />
                            Change
                          </div>
                        </div>

                        <div className="flex-1 min-w-0">
                          {isEditingName ? (
                            <div className="flex items-center gap-1.5 mt-1">
                              <input
                                type="text"
                                value={nameValue}
                                onChange={(e) => setNameValue(e.target.value)}
                                className="w-full px-2 py-1 text-xs border border-emerald-500 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500 bg-muted font-display font-bold"
                                autoFocus
                              />
                              <button
                                onClick={() => {
                                  if (nameValue.trim()) {
                                    updateUser({ full_name: nameValue.trim() });
                                  }
                                  setIsEditingName(false);
                                }}
                                className="p-1 bg-primary hover:bg-primary-dark text-white rounded-md shadow-sm"
                                title="Save"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  setNameValue(user?.full_name || 'Cemetery Engineer');
                                  setIsEditingName(false);
                                }}
                                className="p-1 bg-muted hover:bg-border text-muted-fg rounded-md"
                                title="Cancel"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="font-display font-bold text-foreground text-sm truncate">
                                {user?.full_name || 'Cemetery Engineer'}
                              </h4>
                              <button
                                onClick={() => setIsEditingName(true)}
                                className="p-1 text-muted-fg hover:text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors flex-shrink-0"
                                title="Edit Name"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="py-3.5 space-y-3 text-xs">
                        <div className="flex items-center justify-between gap-2 text-muted-fg">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <Mail className="w-4 h-4 text-muted-fg flex-shrink-0" />
                            {isEditingEmail ? (
                              <input
                                type="email"
                                value={emailValue}
                                onChange={(e) => setEmailValue(e.target.value)}
                                className="w-full px-2 py-1 text-xs border border-emerald-500 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500 bg-muted"
                                autoFocus
                              />
                            ) : (
                              <span className="truncate">{user?.email || 'engineer@himlayan.solano.gov.ph'}</span>
                            )}
                          </div>
                          {isEditingEmail ? (
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <button
                                onClick={() => {
                                  if (emailValue.trim()) {
                                    updateUser({ email: emailValue.trim() });
                                  }
                                  setIsEditingEmail(false);
                                }}
                                className="p-1 bg-primary hover:bg-primary-dark text-white rounded-md shadow-sm"
                                title="Save"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  setEmailValue(user?.email || 'engineer@himlayan.solano.gov.ph');
                                  setIsEditingEmail(false);
                                }}
                                className="p-1 bg-muted hover:bg-border text-muted-fg rounded-md"
                                title="Cancel"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setIsEditingEmail(true)}
                              className="p-1 text-muted-fg hover:text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors flex-shrink-0"
                              title="Edit Email"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2.5 text-muted-fg">
                          <Shield className="w-4 h-4 text-muted-fg flex-shrink-0" />
                          <span>Role: <strong className="text-foreground capitalize">{user?.role || 'Engineer'}</strong></span>
                        </div>
                        <div className="flex items-center gap-2.5 text-muted-fg">
                          <Wrench className="w-4 h-4 text-muted-fg flex-shrink-0" />
                          <span>Access: <strong className="text-emerald-700">Full GIS & Lot Management</strong></span>
                        </div>
                      </div>

                      {/* Profile & Password Links */}
                      <div className="pt-3 border-t border-border space-y-2">
                        <Link
                          href={route('profile.edit')}
                          onClick={() => setShowProfileModal(false)}
                          className="w-full py-1.5 px-3 bg-card hover:bg-muted text-muted-fg rounded-lg font-medium text-xs transition-colors flex items-center justify-center gap-1.5 border border-border"
                        >
                          <User className="w-3.5 h-3.5 text-muted-fg" />
                          Edit Profile
                        </Link>
                        <Link
                          href="/guide"
                          onClick={() => setShowProfileModal(false)}
                          className="w-full py-1.5 px-3 bg-card hover:bg-muted text-muted-fg rounded-lg font-medium text-xs transition-colors flex items-center justify-center gap-1.5 border border-border"
                        >
                          <BookOpen className="w-3.5 h-3.5 text-muted-fg" />
                          Help & Guide
                        </Link>
                        <button
                          onClick={openPasswordModal}
                          className="w-full py-1.5 px-3 bg-muted hover:bg-border text-muted-fg rounded-lg font-medium text-xs transition-colors flex items-center justify-center gap-1.5 border border-border"
                        >
                          <Lock className="w-3.5 h-3.5 text-muted-fg" />
                          Change Password
                        </button>
                      </div>

                      <div className="pt-3 mt-3 border-t border-border">
                        <button
                          onClick={() => {
                            setShowProfileModal(false);
                            if (onLogout) {
                              onLogout();
                            } else {
                              router.post('/logout');
                            }
                          }}
                          className="w-full py-2 bg-primary hover:bg-primary-dark text-primary-fg rounded-xl font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          Logout
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {!isWorkspace && (
                  <button
                    onClick={() => {
                      if (onLogout) {
                        onLogout();
                      } else {
                        router.post('/logout');
                      }
                    }}
                    className={`rounded-full px-4 py-2 text-xs font-bold font-body flex items-center gap-1.5 shadow-sm transition-all cursor-pointer border ${
                      isEngineerHeader
                        ? 'bg-primary-fg/10 hover:bg-primary-fg/20 text-primary-fg border-primary-fg/20'
                        : 'bg-primary hover:bg-primary-dark text-primary-fg border-transparent'
                    }`}
                  >
                    <LogOut className="w-3.5 h-3.5 text-primary-fg" />
                    <span>Logout</span>
                  </button>
                )}
              </div>
            ) : (
              <Link
                // This branch only renders for staff (cemetery_admin/super_admin) —
                // engineers get the profile/logout cluster above instead.
                href={user?.role === 'cemetery_admin' ? '/cemetery-admin/dashboard' : '/admin/dashboard'}
                className="bg-emerald-700 hover:bg-emerald-800 text-white rounded-full px-5 py-2.5 text-xs font-semibold flex items-center gap-2 shadow-sm transition-all"
              >
                <span>Portal</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )
          ) : (
            <Link
              href="/login"
              className="bg-primary hover:bg-primary-dark text-primary-fg rounded-full px-5 py-2.5 text-xs font-bold font-body flex items-center gap-2 shadow-sm transition-all hover:scale-105"
            >
              <LogIn className="w-3.5 h-3.5 text-primary-fg" />
              <span>Login</span>
            </Link>
          )}
        </div>
      </div>
    </motion.header>

      {showPasswordModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-foreground/40 backdrop-blur-sm"
          onClick={() => setShowPasswordModal(false)}
          role="presentation"
        >
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.2 }}
            className="bg-card rounded-lg w-full max-w-md p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shadow-2xs">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-foreground text-sm">
                    {user?.full_name || user?.name || 'Account security'}
                  </h3>
                  <p className="text-[11px] text-muted-fg font-medium">{user?.email}</p>
                </div>
              </div>
              <button
                onClick={() => setShowPasswordModal(false)}
                className="p-1 rounded-lg hover:bg-muted text-muted-fg hover:text-foreground cursor-pointer transition-colors"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <PasswordChangeSection
              hasPassword={hasPassword}
              onChanged={() => setHasPassword(true)}
              divider={false}
            />
          </motion.div>
        </div>
      )}
    </>
  );
};
