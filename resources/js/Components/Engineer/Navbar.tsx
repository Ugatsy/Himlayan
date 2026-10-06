import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowRight, MapPin, LogIn, LogOut, Wrench, Home, Shield, User, Mail, Pencil, Camera, Check, X, Lock, RotateCcw, RotateCw, Bell, Trash2, Calendar, CheckCircle2, Plus, UserPlus, Copy, Sparkles, Link as LinkIcon, Download, Map as MapIcon } from 'lucide-react';
import type { AuthUser } from '@/types/inertia';
import type { UserNotification } from '@/types';
import PasswordChangeSection from '@/Components/PasswordChangeSection';

import solanoLguSealImg from '@/assets/images/solano_lgu_seal.jpg';
import himlayanLogoOfficialImg from '@/assets/images/himlayan.png';
import engineerAvatarImg from '@/assets/images/untitled_design_1784969951289.jpg';

interface Collaborator {
  id: string;
  cemetery_id: string;
  token: string;
  email: string | null;
  role: 'editor' | 'viewer';
  status: 'pending' | 'accepted' | 'revoked';
  is_online: boolean;
  user: { id: string; name: string; email: string; avatar?: string } | null;
  inviter: { id: string; name: string; email: string } | null;
}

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

  // Invite Co-Engineer & Live Collaboration State
  const [showInviteModal, setShowInviteModal] = useState(false);
  const inviteModalRef = useRef<HTMLDivElement>(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviteEmailInput, setInviteEmailInput] = useState('');
  const [inviteRoleSelect, setInviteRoleSelect] = useState<'editor' | 'viewer'>('editor');
  const [inviteSuccessMsg, setInviteSuccessMsg] = useState('');
  const [inviteErrorMsg, setInviteErrorMsg] = useState('');
  const [inviteLink, setInviteLink] = useState('');
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);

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
      if (inviteModalRef.current && !inviteModalRef.current.contains(event.target as Node)) {
        setShowInviteModal(false);
      }
    };
    window.addEventListener('scroll', handleScroll);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('scroll', handleScroll);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const fetchCollaborators = useCallback(async () => {
    if (!cemeteryId) return;
    try {
      const res = await window.axios.get('/api/invites', { params: { cemetery_id: cemeteryId } });
      const rows = (res.data as { data?: Collaborator[] }).data || [];
      setCollaborators(rows);
      if (!inviteLink) {
        const firstEditor = rows.find((r) => r.status === 'pending' && r.email === null);
        if (firstEditor) setInviteLink(`${window.location.origin}/engineer/invite/${firstEditor.token}`);
      }
    } catch {
      // Ignore fetch errors; collaborators list stays as-is.
    }
  }, [cemeteryId, inviteLink]);

  useEffect(() => {
    fetchCollaborators();
  }, [cemeteryId, fetchCollaborators]);

  const copyInviteLink = async () => {
    if (!cemeteryId) return;
    try {
      if (!inviteLink) {
        const res = await window.axios.post('/api/invites', {
          cemetery_id: cemeteryId,
          role: inviteRoleSelect,
        });
        const link = (res.data as { link?: string }).link || '';
        setInviteLink(link);
        await fetchCollaborators();
        if (link) await navigator.clipboard.writeText(link);
      } else {
        await navigator.clipboard.writeText(inviteLink);
      }
      setInviteCopied(true);
      setInviteErrorMsg('');
      setTimeout(() => setInviteCopied(false), 2500);
    } catch {
      setInviteErrorMsg('Could not create invite link.');
    }
  };

  const sendEmailInvite = async () => {
    if (!cemeteryId || !inviteEmailInput.trim()) return;
    try {
      await window.axios.post('/api/invites', {
        cemetery_id: cemeteryId,
        email: inviteEmailInput.trim(),
        role: inviteRoleSelect,
      });
      setInviteEmailInput('');
      setInviteSuccessMsg(`Invite sent to ${inviteEmailInput.trim()}!`);
      setInviteErrorMsg('');
      await fetchCollaborators();
      setTimeout(() => setInviteSuccessMsg(''), 3000);
    } catch {
      setInviteErrorMsg('Could not send invite. Check the email and try again.');
    }
  };

  const removeCollaborator = async (id: string) => {
    try {
      await window.axios.delete(`/api/invites/${id}`);
      setCollaborators((prev) => prev.filter((c) => c.id !== id));
    } catch {
      setInviteErrorMsg('Could not remove collaborator.');
    }
  };

  useEffect(() => {
    if (!cemeteryId || !isAuthenticated || !user) return;
    const heartbeat = setInterval(() => {
      window.axios.post('/api/invites/presence', { cemetery_id: cemeteryId }).catch(() => {});
      fetchCollaborators();
    }, 45000);
    return () => clearInterval(heartbeat);
  }, [cemeteryId, isAuthenticated, user, fetchCollaborators]);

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

  const currentAvatar = user?.avatar || engineerAvatarImg;

  // Every Engineer route paints its chrome navy (`bg-primary/95` panels,
  // `text-primary-fg` labels — see WorkspaceLayout), so the header joins them
  // instead of floating white above a blue map. Only the bar is reskinned: the
  // notifications, download, invite and profile panels stay `bg-card`, so their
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
        <Link href="/" className="flex items-center gap-2 sm:gap-2.5 group">
          <img
            src={solanoLguSealImg}
            alt="LGU Solano Seal"
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-full object-cover shadow-sm border border-border group-hover:scale-105 transition-transform"
          />
          <span className="text-border font-light text-lg sm:text-xl select-none px-0.5">|</span>
          <div className="flex items-center">
            <img
              src={himlayanLogoOfficialImg}
              alt="Himlayan ng Bayan Logo"
              className="h-9 sm:h-10 max-w-[180px] sm:max-w-[220px] object-contain group-hover:opacity-90 transition-opacity"
            />
          </div>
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
        <div className="flex items-center gap-3">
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

                  {/* Notification Bell Button */}
                  <div className="relative">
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

                {/* Download Cemetery Status Button */}
                <div className="relative" ref={downloadMenuRef}>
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

                {/* Compact Canva-Style Avatar Stack & Green Plus Button */}
                <div className="flex items-center -space-x-3.5">
                  {/* 1st Picture: Owner / Inviter / Current User */}
                  <button
                    onClick={() => setShowProfileModal(!showProfileModal)}
                    className={`relative w-10 h-10 rounded-full p-[2.5px] shadow-md hover:scale-110 hover:z-30 transition-all cursor-pointer focus:outline-none group shrink-0 z-20 ${
                      isEngineerHeader ? 'bg-primary-fg' : 'bg-primary'
                    }`}
                    title={`Owner: ${user?.full_name || 'Engineer'} (Click for account info)`}
                  >
                    <div className={`w-full h-full rounded-full overflow-hidden border ${isEngineerHeader ? 'bg-primary-fg border-primary-fg' : 'bg-primary border-primary'}`}>
                      <img
                        src={currentAvatar}
                        alt={user?.full_name || 'Engineer'}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <span className={`absolute bottom-0 right-0 w-3 h-3 bg-emerald-500 border-2 rounded-full animate-pulse ${isEngineerHeader ? 'border-primary-fg' : 'border-primary'}`}></span>
                  </button>

                  {/* Active Co-Editor / Invited Avatars */}
                  {collaborators.filter((c) => c.status === 'accepted' && c.is_online).slice(0, 3).map((collab) => (
                    <div
                      key={collab.id}
                      className={`relative w-10 h-10 rounded-full p-[2px] shadow-md hover:scale-110 hover:z-30 transition-all cursor-pointer group shrink-0 z-10 ${isEngineerHeader ? 'bg-primary-fg' : 'bg-primary'}`}
                      title={`${collab.user?.name || collab.email} (${collab.role === 'editor' ? 'Co-Editor' : 'Viewer'}) - Active Now`}
                    >
                      <div className={`w-full h-full rounded-full overflow-hidden border ${isEngineerHeader ? 'bg-primary-fg border-primary-fg' : 'bg-primary border-primary'}`}>
                        {collab.user?.avatar ? (
                          <img src={collab.user.avatar} alt={collab.user.name} className="w-full h-full object-cover" />
                        ) : (
                          <div className={`w-full h-full flex items-center justify-center text-sm font-bold ${isEngineerHeader ? 'bg-primary-fg text-primary' : 'bg-primary text-white'}`}>
                            {(collab.user?.name || collab.email || '?').charAt(0).toUpperCase()}
                          </div>
                        )}
                      </div>
                      <span className={`absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 border rounded-full ${isEngineerHeader ? 'border-primary-fg' : 'border-primary'}`}></span>
                    </div>
                  ))}

                  {/* Plus (+) Invite Collaborator Button - Styled Green */}
                  <div className="relative z-0" ref={inviteModalRef}>
                    <button
                      onClick={() => {
                        copyInviteLink();
                        setShowInviteModal(!showInviteModal);
                      }}
                      className={`relative w-10 h-10 rounded-full border-2 flex items-center justify-center shadow-lg hover:scale-110 hover:z-30 transition-all cursor-pointer group shrink-0 ${
                        isEngineerHeader
                          ? 'border-primary-fg/30 bg-primary-fg/10 hover:bg-primary-fg/20 text-primary-fg'
                          : 'border-primary-dark bg-primary hover:bg-primary-dark text-white'
                      }`}
                      title="Add Engineer / Copy Invite Link"
                    >
                      <Plus className={`w-5 h-5 stroke-[3] group-hover:rotate-90 transition-transform duration-300 ${isEngineerHeader ? 'text-primary-fg' : 'text-white'}`} />
                      {inviteCopied && (
                        <span className={`absolute -top-9 left-1/2 -translate-x-1/2 font-bold text-[10px] px-2.5 py-1 rounded-lg shadow-xl whitespace-nowrap z-50 ${
                          isEngineerHeader
                            ? 'bg-secondary text-secondary-fg border border-primary-dark'
                            : 'bg-primary text-primary-fg border border-primary-dark'
                        }`}>
                          Copied Invite Link!
                        </span>
                      )}
                    </button>

                  {/* Invite Popover / Modal */}
                  <AnimatePresence>
                    {showInviteModal && (
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.95 }}
                        transition={{ duration: 0.2 }}
                        className="absolute right-0 top-14 w-88 sm:w-[410px] bg-card rounded-lg shadow-xl border border-border p-5 text-foreground z-50 font-body"
                      >
                        <div className="flex items-center justify-between pb-3.5 border-b border-border">
                          <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold shrink-0 shadow-2xs">
                              <UserPlus className="w-5 h-5 text-primary" />
                            </div>
                            <div>
                              <h3 className="font-display font-bold text-foreground text-sm flex items-center gap-1.5">
                                <span>Invite Engineer Co-Editor</span>
                                <span className="bg-primary/10 text-primary text-[10px] px-2 py-0.5 rounded-full font-bold">Live Sync</span>
                              </h3>
                              <p className="text-[11px] text-muted-fg font-medium">Both of you can edit this cemetery map simultaneously</p>
                            </div>
                          </div>
                          <button
                            onClick={() => setShowInviteModal(false)}
                            className="p-1 rounded-lg hover:bg-muted text-muted-fg hover:text-foreground cursor-pointer transition-colors"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Section 1: Copy Link Box */}
                        <div className="mt-4 space-y-2">
                          <label className="text-[11px] font-bold text-muted-fg uppercase tracking-wider flex items-center justify-between">
                            <span className="flex items-center gap-1 text-muted-fg">
                              <LinkIcon className="w-3.5 h-3.5 text-primary" />
                              Shared Workspace Invite Link
                            </span>
                            {inviteCopied && <span className="text-emerald-600 text-[10px] lowercase font-bold">✓ Copied to clipboard</span>}
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              readOnly
                              value={inviteLink || `${window.location.origin}/engineer/workspace?cemetery=${cemeteryId || 'default'}`}
                              className="flex-1 bg-card border border-border rounded-lg px-3 py-2 text-xs font-mono text-foreground focus:outline-none select-all truncate"
                            />
                            <button
                              onClick={copyInviteLink}
                              className="bg-primary hover:bg-primary-dark text-white font-bold text-xs py-2 px-3.5 rounded-xl shadow-sm flex items-center gap-1.5 transition-all cursor-pointer shrink-0 "
                            >
                              {inviteCopied ? <Check className="w-4 h-4 text-emerald-200" /> : <Copy className="w-4 h-4" />}
                              <span>{inviteCopied ? 'Copied!' : 'Copy Link'}</span>
                            </button>
                          </div>
                        </div>

                        {/* Section 2: Direct Email Invite */}
                        <div className="mt-4 space-y-2 bg-muted/50 p-3 rounded-lg border border-border">
                          <label className="text-[11px] font-bold text-foreground uppercase tracking-wider flex items-center gap-1">
                            <Mail className="w-3.5 h-3.5 text-primary" />
                            Send Direct Email Invite
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="email"
                              placeholder="e.g. engr.santos@solano.gov.ph"
                              value={inviteEmailInput}
                              onChange={(e) => setInviteEmailInput(e.target.value)}
                              className="flex-1 bg-card border border-border rounded-lg px-3 py-1.5 text-xs text-foreground placeholder-muted-fg focus:outline-none focus:ring-2 focus:ring-ring/30"
                            />
                            <select
                              value={inviteRoleSelect}
                              onChange={(e) => setInviteRoleSelect(e.target.value as 'editor' | 'viewer')}
                              className="bg-card border border-border text-xs font-bold text-foreground rounded-lg px-2 py-1.5 focus:outline-none"
                            >
                              <option value="editor">Can Edit</option>
                              <option value="viewer">Can View</option>
                            </select>
                            <button
                              onClick={sendEmailInvite}
                              className="bg-primary hover:bg-primary-dark text-primary-fg font-bold text-xs py-1.5 px-3 rounded-xl shadow-xs transition-colors cursor-pointer shrink-0"
                            >
                              Send
                            </button>
                          </div>
                          {inviteSuccessMsg && (
                            <p className="text-[10px] text-emerald-700 font-bold flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              <span>{inviteSuccessMsg}</span>
                            </p>
                          )}
                          {inviteErrorMsg && (
                            <p className="text-[10px] text-rose-600 font-bold flex items-center gap-1">
                              <X className="w-3 h-3 text-rose-500" />
                              <span>{inviteErrorMsg}</span>
                            </p>
                          )}
                        </div>

                        {/* Section 3: Active Collaborators List */}
                        <div className="mt-4 space-y-2">
                          <div className="flex items-center justify-between text-[11px] font-bold text-muted-fg uppercase tracking-wider">
                            <span>Current Workspace Members</span>
                            <span className="text-purple-700 font-mono text-[10px]">{collaborators.length + 1} Active</span>
                          </div>
                          <div className="max-h-48 overflow-y-auto space-y-2 pr-0.5">
                            {/* Primary Engineer (You) */}
                            <div className="flex items-center justify-between p-2 rounded-xl bg-muted border border-border text-xs">
                              <div className="flex items-center gap-2.5">
                                <div className="relative w-8 h-8 rounded-full overflow-hidden border border-emerald-500 shrink-0">
                                  <img src={currentAvatar} alt="You" className="w-full h-full object-cover" />
                                  <span className="absolute bottom-0 right-0 w-2 h-2 bg-emerald-500 rounded-full border border-white"></span>
                                </div>
                                <div>
                                  <div className="font-bold text-foreground flex items-center gap-1">
                                    <span>{user?.full_name || 'Cemetery Engineer'}</span>
                                    <span className="text-[10px] text-emerald-700 bg-emerald-100 font-bold px-1.5 py-0.2 rounded-md">You</span>
                                  </div>
                                  <div className="text-[10px] text-muted-fg truncate">{user?.email || 'engineer@solano.gov.ph'}</div>
                                </div>
                              </div>
                              <span className="text-[10px] font-bold text-muted-fg bg-border/70 px-2 py-0.5 rounded-full">Lead Owner</span>
                            </div>

                            {/* Invited / Active Co-Engineers */}
                            {collaborators.map((c) => (
                              <div key={c.id} className="flex items-center justify-between p-2 rounded-xl bg-card border border-border hover:border-purple-200 transition-colors text-xs">
                                <div className="flex items-center gap-2.5">
                                  <div className="relative w-8 h-8 rounded-full overflow-hidden border border-primary shrink-0">
                                    {c.user?.avatar ? (
                                      <img src={c.user.avatar} alt={c.user.name} className="w-full h-full object-cover" />
                                    ) : (
                                      <div className="w-full h-full bg-purple-600 flex items-center justify-center text-white text-xs font-bold">
                                        {(c.user?.name || c.email || '?').charAt(0).toUpperCase()}
                                      </div>
                                    )}
                                    <span className={`absolute bottom-0 right-0 w-2 h-2 rounded-full border border-white ${c.status === 'accepted' && c.is_online ? 'bg-emerald-500' : 'bg-amber-400'}`}></span>
                                  </div>
                                  <div>
                                    <div className="font-bold text-foreground capitalize">{c.user?.name || c.email || 'Pending invite'}</div>
                                    <div className="text-[10px] text-muted-fg truncate">{c.email || 'No email - shared link'}</div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full">
                                    {c.status === 'pending' ? 'Invited' : c.role === 'editor' ? 'Co-Editor' : 'Viewer'}
                                  </span>
                                  <button
                                    onClick={() => removeCollaborator(c.id)}
                                    className="p-1 text-muted-fg hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                    title="Remove access"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Footer Note */}
                        <div className="mt-4 pt-3 border-t border-border flex items-center gap-2 text-[11px] text-muted-fg font-medium bg-muted/80 p-2.5 rounded-xl">
                          <Sparkles className="w-4 h-4 text-primary shrink-0" />
                          <span>Co-engineers opening your invite link can view and edit plots in real time.</span>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  </div>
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
                          className="relative w-14 h-14 rounded-full overflow-hidden border-2 border-emerald-600 shadow-md flex-shrink-0 cursor-pointer group"
                          onClick={() => fileInputRef.current?.click()}
                          title="Click to change profile picture"
                        >
                          <img
                            src={currentAvatar}
                            alt={user?.full_name || 'Engineer'}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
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
              </div>
            ) : (
              <Link
                // This branch only renders for staff (rcc/super_admin) —
                // engineers get the profile/logout cluster above instead.
                href={user?.role === 'rcc' ? '/rcc/dashboard' : '/admin/dashboard'}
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
