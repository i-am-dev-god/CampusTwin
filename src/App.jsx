import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  BrainCircuit,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  CircleAlert,
  ChevronRight,
  Code2,
  Command,
  ContactRound,
  Copy,
  Cpu,
  GraduationCap,
  Heart,
  HeartHandshake,
  HeartPulse,
  LayoutDashboard,
  Leaf,
  LifeBuoy,
  Lightbulb,
  Laptop,
  LockKeyhole,
  LogOut,
  Mail,
  RotateCcw,
  Megaphone,
  Menu,
  MessageSquareText,
  Music2,
  Palette,
  Pin,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  UsersRound,
  Utensils,
  X,
} from 'lucide-react';
import { announcements as defaultAnnouncements, classDeadlines as defaultClassDeadlines, clubs as defaultClubs, directory as defaultDirectory, events as defaultEvents, initialClassUpdates as defaultClassUpdates, pageLabels } from './data.js';
import { updateLogEntries } from './updateLog.js';
import AuthScreen from './auth/AuthScreen.jsx';
import AdminAccessRequestPage from './AdminAccessRequestPage.jsx';
import AdminConsolePage from './AdminConsolePage.jsx';
import ClubLeaderApplicationPage from './ClubLeaderApplicationPage.jsx';
import ClubLeaderPortalPage from './ClubLeaderPortalPage.jsx';
import { getSupabaseClient, isSupabaseConfigured } from './auth/supabase.js';
import { mergeAdminContent, normalizeAdminPayload } from './adminContent.js';
import { ADMIN_CONTENT_TABLE, ADMIN_REQUESTS_TABLE, getAdminStorageError, loadAdminSnapshot, loadPublicContent } from './admin/adminApi.js';
import { addPreviewAuditEntry, createAdminPreviewState, upsertPreviewContent } from './admin/adminPreview.js';
import { useAuthSession } from './auth/useAuthSession.js';

const iconMap = {
  Activity,
  BookOpen,
  BrainCircuit,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  Camera,
  Code2,
  ContactRound,
  Cpu,
  GraduationCap,
  Heart,
  HeartHandshake,
  HeartPulse,
  Leaf,
  Laptop,
  Lightbulb,
  Megaphone,
  Music2,
  Palette,
  ShieldCheck,
  Sparkles,
  Star,
  Utensils,
};

const MIN_CLASS_PIN_DURATION_MS = 24 * 60 * 60 * 1000;
const MAX_CLASS_PIN_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const CLUB_LEADER_ASSIGNMENTS_TABLE = 'campustwin_club_leader_assignments';
const CLUB_LEADER_TRANSFERS_TABLE = 'campustwin_club_leader_transfers';
const CLUB_EVENTS_TABLE = 'campustwin_club_events';
const developerModeStorageKey = 'campustwin-developer-mode-v1';
const developerPreviewUser = {
  id: 'campustwin-developer-preview',
  user_metadata: { name: 'CampusTwin Developer' },
};

function loadDeveloperMode() {
  try {
    return window.localStorage.getItem(developerModeStorageKey) === 'enabled';
  } catch {
    return false;
  }
}

function saveDeveloperMode(enabled) {
  try {
    if (enabled) window.localStorage.setItem(developerModeStorageKey, 'enabled');
    else window.localStorage.removeItem(developerModeStorageKey);
  } catch {
    // Developer Mode still works for this tab if local storage is unavailable.
  }
}

function getUserDisplayName(user) {
  if (!user) return 'Demo student';
  const metadata = user.user_metadata || {};
  return metadata.name?.trim()
    || metadata.full_name?.trim()
    || metadata.user_name?.trim()
    || user.email?.split('@')[0]
    || 'CampusTwin member';
}

function getUserInitials(name) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0][0]}${parts.at(-1)[0]}`.toUpperCase();
  return (parts[0] || 'CT').slice(0, 2).toUpperCase();
}

function getScopedStorageKey(key, user) {
  return user?.id ? `${key}:${user.id}` : key;
}

const navSections = [
  {
    label: 'STUDENT PORTAL',
    items: [{ id: 'overview', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    label: 'CAMPUS LIFE',
    items: [
      { id: 'events', label: 'Events', icon: CalendarDays },
      { id: 'clubs', label: 'Clubs & student groups', icon: UsersRound },
      { id: 'leaderApplication', label: 'Club leader application', icon: ShieldCheck },
    ],
  },
  {
    label: 'MY CLASS',
    items: [{ id: 'class', label: 'My class', icon: BookOpen }],
  },
  {
    label: 'INFORMATION',
    items: [
      { id: 'directory', label: 'Campus directory', icon: ContactRound },
      { id: 'announcements', label: 'Announcements', icon: Megaphone },
    ],
  },
  {
    label: 'CAMPUS TWIN',
    items: [{ id: 'updateLog', label: 'Update log', icon: Activity }],
  },
];

function useStoredSet(key, fallback) {
  const [value, setValue] = useState(() => {
    try {
      const saved = window.localStorage.getItem(key);
      return new Set(saved ? JSON.parse(saved) : fallback);
    } catch {
      return new Set(fallback);
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify([...value]));
    } catch {
      // The dashboard still works if local storage is unavailable.
    }
  }, [key, value]);

  return [value, setValue];
}

function useStoredList(key, fallback = [], normalize = (list) => list) {
  const [value, setValue] = useState(() => {
    try {
      const saved = window.localStorage.getItem(key);
      const parsed = saved ? JSON.parse(saved) : fallback;
      return normalize(Array.isArray(parsed) ? parsed : fallback);
    } catch {
      return fallback;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // The portal still works if local storage is unavailable.
    }
  }, [key, value]);

  return [value, setValue];
}

function getClassPinExpiry(item) {
  if (!item || typeof item !== 'object' || typeof item.pinnedUntil !== 'string') return Number.NaN;
  return Date.parse(item.pinnedUntil);
}

function normalizeClassUpdates(updates) {
  if (!Array.isArray(updates)) return [];
  const now = Date.now();
  let hasActivePin = false;
  return updates
    .filter((item) => item && typeof item === 'object' && !Array.isArray(item) && typeof item.id === 'string' && typeof item.title === 'string' && typeof item.body === 'string')
    .map((item) => {
      const expiry = getClassPinExpiry(item);
      const keepPin = !hasActivePin && Number.isFinite(expiry) && expiry > now && expiry <= now + MAX_CLASS_PIN_DURATION_MS;
      if (keepPin) hasActivePin = true;
      return { ...item, pinnedUntil: keepPin ? new Date(expiry).toISOString() : null };
    });
}

function normalizeLocalClassUpdates(updates) {
  return normalizeClassUpdates(updates).filter((item) => item.isLocal === true);
}

function useStoredValue(key, fallback, validValues) {
  const [value, setValue] = useState(() => {
    try {
      const saved = window.localStorage.getItem(key);
      return validValues.includes(saved) ? saved : fallback;
    } catch {
      return fallback;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // The selected mode still works if local storage is unavailable.
    }
  }, [key, value]);

  return [value, setValue];
}

function toDateTimeInputValue(date) {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 16);
}

function getDayOffsetForDate(date) {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const eventDate = new Date(date);
  eventDate.setHours(12, 0, 0, 0);
  return Math.round((eventDate.getTime() - today.getTime()) / 86400000);
}

function formatDuration(start, end) {
  const totalMinutes = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return [hours ? `${hours} hour${hours === 1 ? '' : 's'}` : '', minutes ? `${minutes} minutes` : ''].filter(Boolean).join(' ');
}

function getDateParts(offset = 0) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return {
    day: date.toLocaleDateString('en-US', { day: '2-digit' }),
    month: date.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
    weekday: date.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase(),
    full: date.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }),
  };
}

function getEventDayLabel(offset) {
  if (offset === 0) return 'TODAY';
  if (offset === 1) return 'TOMORROW';
  return getDateParts(offset).weekday;
}

function getDeadlineDueLabel(offset) {
  if (offset < 0) return offset === -1 ? '1 DAY OVERDUE' : `${Math.abs(offset)} DAYS OVERDUE`;
  if (offset === 0) return 'DUE TODAY';
  if (offset === 1) return 'DUE TOMORROW';
  return `DUE IN ${offset} DAYS`;
}

function getEventStartTimestamp(event) {
  if (event.startsAt && Number.isFinite(Date.parse(event.startsAt))) return Date.parse(event.startsAt);
  const date = new Date();
  date.setDate(date.getDate() + event.dayOffset);
  date.setHours(12, 0, 0, 0);
  const time = event.time.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (time) {
    const hour = (Number(time[1]) % 12) + (time[3].toUpperCase() === 'PM' ? 12 : 0);
    date.setHours(hour, Number(time[2]), 0, 0);
  }
  return date.getTime();
}

function mapSharedClubEvent(row, clubList = defaultClubs) {
  const start = new Date(row.starts_at);
  const end = new Date(row.ends_at);
  const club = clubList.find((item) => item.id === row.club_id);
  return {
    id: row.id,
    clubId: row.club_id,
    title: row.title,
    category: 'Club event',
    summary: `A new event posted by ${row.club_name}.`,
    host: row.club_name,
    time: start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    venue: row.venue,
    dayOffset: getDayOffsetForDate(start),
    duration: formatDuration(start, end),
    color: club?.color || 'lime',
    icon: club?.icon || 'CalendarDays',
    seats: 'Open to all',
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    postedAt: row.created_at,
  };
}

function getCardRect(element) {
  if (!element?.getBoundingClientRect) return undefined;
  const { left, top, width, height } = element.getBoundingClientRect();
  const borderRadius = window.getComputedStyle?.(element).borderRadius;
  return { element, left, top, width, height, borderRadius };
}

function openCardFromSurface(event, onOpen) {
  if (event.currentTarget.classList.contains('origin-card-expanded')) return;
  if (event.target.closest?.('button, a, input, select, textarea, [data-card-action]')) return;
  onOpen(getCardRect(event.currentTarget));
}

function openCardFromControl(event, onOpen) {
  const card = event.currentTarget.closest('.clickable-card');
  if (!card || card.classList.contains('origin-card-expanded')) return;
  onOpen(getCardRect(card));
}

function Icon({ name, size = 18, strokeWidth = 1.8, ...props }) {
  const LucideIcon = iconMap[name] || Sparkles;
  return <LucideIcon size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

function BrandMark({ small = false }) {
  return (
    <span className={`brand-mark${small ? ' brand-mark-small' : ''}`} aria-hidden="true">
      <span className="brand-mark-core" />
      <span className="brand-mark-orbit" />
    </span>
  );
}

function SidebarPlan({ event, joinedClubs, registeredCount, navigate, onOpenEvent, onOpenClub }) {
  const firstJoinedClub = joinedClubs[0];
  const planItemCount = registeredCount + joinedClubs.length;

  return (
    <section className="sidebar-plan" aria-label="Your campus plan">
      <div className="sidebar-plan-heading">
        <span className="sidebar-plan-icon"><CalendarDays size={15} /></span>
        <span className="sidebar-plan-heading-copy"><small>YOUR CAMPUS</small><strong>My plan</strong></span>
        {planItemCount > 0 && <span className="sidebar-plan-count" aria-label={`${planItemCount} items in your plan`}>{planItemCount}</span>}
      </div>
      {event ? (
        <button className="sidebar-plan-item" onClick={() => onOpenEvent(event)} aria-label={`Open your RSVP: ${event.title}`}>
          <small className="sidebar-plan-kicker">YOUR NEXT RSVP · {getEventDayLabel(event.dayOffset)}</small>
          <strong>{event.title}</strong>
          <span>{event.time} · {event.venue}</span>
        </button>
      ) : (
        <button className="sidebar-plan-empty" onClick={() => navigate('events')}>
          <span className="sidebar-plan-empty-icon"><CalendarDays size={14} /></span>
          <span className="sidebar-plan-empty-copy"><strong>No events on your plan</strong><small>Explore events and RSVP to save one</small></span>
          <ArrowRight size={14} />
        </button>
      )}
      {firstJoinedClub ? (
        <button className="sidebar-plan-item sidebar-plan-community" onClick={() => onOpenClub(firstJoinedClub)} aria-label={`Open ${firstJoinedClub.name}, one of ${joinedClubs.length} joined groups`}>
          <small className="sidebar-plan-kicker">{joinedClubs.length > 1 ? `${joinedClubs.length} GROUPS JOINED` : 'YOUR COMMUNITY'}</small>
          <strong>{firstJoinedClub.name}</strong>
          <span>{firstJoinedClub.next}</span>
        </button>
      ) : (
        <button className="sidebar-plan-empty" onClick={() => navigate('clubs')}>
          <span className="sidebar-plan-empty-icon"><UsersRound size={14} /></span>
          <span className="sidebar-plan-empty-copy"><strong>No groups joined yet</strong><small>Find a community that fits you</small></span>
          <ArrowRight size={14} />
        </button>
      )}
    </section>
  );
}

function Sidebar({ activePage, navigate, unreadCount, unreadClassUpdateCount, isOpen, onClose, onFeedback, eventList, clubList = defaultClubs, registeredEvents, clubsJoined, roleMode, onRoleChange, onOpenEvent, onOpenClub, profileName, profileEmail, profileRoleLabel, profileInitials, onSignOut, developerMode, onRestartPreview, hasVerifiedLeaderAccess, isAdmin = false, showAdminRequest = false, showAdminPreview = false, pendingAdminRequestCount = 0 }) {
  const [isRoleMenuOpen, setIsRoleMenuOpen] = useState(false);
  const roleSwitcherRef = useRef(null);
  const isAdminPreviewActive = showAdminPreview && activePage === 'adminConsole';
  const CurrentRoleIcon = roleMode === 'class-representative' || isAdminPreviewActive ? ShieldCheck : GraduationCap;
  const currentRoleLabel = isAdminPreviewActive ? 'Admin preview' : roleMode === 'class-representative' ? 'Class representative' : 'Student';
  const sidebarNavSections = [
    ...navSections.map((section) => section.label === 'CAMPUS LIFE' && hasVerifiedLeaderAccess
      ? { ...section, items: [...section.items, { id: 'leaderProfile', label: 'Club Leader profile', icon: ShieldCheck }] }
      : section),
    ...(isAdmin || showAdminRequest ? [{
      label: 'ACCESS & SECURITY',
      items: [{
        id: isAdmin ? 'adminConsole' : 'adminRequest',
        label: isAdmin ? 'Administrator console' : 'Request admin access',
        icon: ShieldCheck,
      }],
    }] : []),
  ];
  const now = Date.now();

  useEffect(() => {
    if (!isRoleMenuOpen) return undefined;
    const handlePointerDown = (event) => {
      if (roleSwitcherRef.current && !roleSwitcherRef.current.contains(event.target)) setIsRoleMenuOpen(false);
    };
    const handleKeyDown = (event) => { if (event.key === 'Escape') setIsRoleMenuOpen(false); };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isRoleMenuOpen]);
  const plannedEvents = eventList.filter((event) => {
    if (!registeredEvents.has(event.id)) return false;
    const endTime = Date.parse(event.endsAt || '');
    return Number.isFinite(endTime) ? endTime > now : getEventStartTimestamp(event) >= now;
  });
  const joinedClubList = clubList.filter((club) => clubsJoined.has(club.id));

  return (
    <>
      <button className={`sidebar-scrim${isOpen ? ' sidebar-scrim-open' : ''}`} aria-label="Close navigation" onClick={onClose} disabled={!isOpen} tabIndex={isOpen ? 0 : -1} aria-hidden={!isOpen} />
      <aside className={`sidebar${isOpen ? ' sidebar-open' : ''}`}>
        <div className="sidebar-brand-row">
          <div className="brand-lockup">
            <BrandMark />
            <span className="brand-wordmark">campus<span>twin</span></span>
          </div>
          <button className="icon-button sidebar-close" onClick={onClose} aria-label="Close menu"><X size={19} /></button>
        </div>

        <div className="role-switcher-wrap" ref={roleSwitcherRef}>
          <button className="campus-switcher" type="button" onClick={() => setIsRoleMenuOpen((open) => !open)} aria-haspopup="menu" aria-expanded={isRoleMenuOpen} aria-controls="role-mode-menu">
            <span className="campus-switcher-icon"><CurrentRoleIcon size={17} /></span>
            <span className="campus-switcher-copy"><small>{developerMode ? 'DEVELOPER PREVIEW · LOCAL' : 'VIEW AS · DEMO MODE'}</small><strong>{currentRoleLabel}</strong></span>
            <ChevronDown size={15} className={`campus-switcher-chevron${isRoleMenuOpen ? ' role-menu-chevron-open' : ''}`} />
          </button>
          {isRoleMenuOpen && (
            <div className="role-menu" id="role-mode-menu" role="menu" aria-label="Switch demo role">
              <p className="role-menu-label">SWITCH DEMO ROLE</p>
              <button className={`role-menu-option${roleMode === 'student' ? ' role-menu-option-active' : ''}`} role="menuitemradio" aria-checked={roleMode === 'student'} onClick={() => { onRoleChange('student'); setIsRoleMenuOpen(false); onClose(); }}>
                <span className="role-menu-option-icon"><GraduationCap size={16} /></span>
                <span className="role-menu-option-copy"><strong>Student</strong><small>Class schedule and personal tasks</small></span>
                {roleMode === 'student' && <Check size={15} className="role-menu-option-check" />}
              </button>
              <button className={`role-menu-option${roleMode === 'class-representative' ? ' role-menu-option-active' : ''}`} role="menuitemradio" aria-checked={roleMode === 'class-representative'} onClick={() => { onRoleChange('class-representative'); setIsRoleMenuOpen(false); onClose(); }}>
                <span className="role-menu-option-icon"><ShieldCheck size={16} /></span>
                <span className="role-menu-option-copy"><strong>Class representative</strong><small>Post and manage class updates</small></span>
                {roleMode === 'class-representative' && <Check size={15} className="role-menu-option-check" />}
              </button>
              {showAdminPreview && <>
                <p className="role-menu-label role-menu-tool-label">DEVELOPER TOOLS</p>
                <button className={`role-menu-option role-menu-option-admin${isAdminPreviewActive ? ' role-menu-option-active' : ''}`} role="menuitem" onClick={() => { setIsRoleMenuOpen(false); onClose(); navigate('adminConsole'); }}>
                  <span className="role-menu-option-icon"><ShieldCheck size={16} /></span>
                  <span className="role-menu-option-copy"><strong>Administrator profile preview</strong><small>Sample controls · no real access</small></span>
                  <span className="role-menu-tool-badge">PREVIEW</span>
                </button>
              </>}
              <p className="role-menu-note">These are local previews only. They do not grant account permissions.</p>
            </div>
          )}
        </div>

        <nav className="side-nav" aria-label="Main navigation">
          {sidebarNavSections.map((section) => (
            <div className="nav-section" key={section.label}>
              <p className="nav-section-label">{section.label}</p>
              {section.items.map(({ id, label, icon: NavIcon }) => (
                <button
                  key={id}
                  className={`nav-link${activePage === id ? ' nav-link-active' : ''}${id === 'leaderProfile' || id === 'leaderApplication' ? ' nav-link-leader' : ''}`}
                  onClick={() => navigate(id)}
                  aria-current={activePage === id ? 'page' : undefined}
                >
                  <NavIcon size={18} strokeWidth={1.8} />
                  <span>{label}</span>
                  {id === 'leaderProfile' && <span className="nav-leader-badge">VERIFIED</span>}
                  {id === 'leaderApplication' && <span className="nav-leader-badge">{hasVerifiedLeaderAccess ? 'STATUS' : 'APPLY'}</span>}
                  {id === 'announcements' && unreadCount > 0 && <span className="nav-count">{unreadCount}</span>}
                  {id === 'class' && unreadClassUpdateCount > 0 && <span className="nav-count nav-count-class" aria-label={`${unreadClassUpdateCount} new class updates`}>{unreadClassUpdateCount}</span>}
                  {id === 'adminConsole' && pendingAdminRequestCount > 0 && <span className="nav-count nav-count-class">{pendingAdminRequestCount}</span>}
                  {activePage === id && <span className="nav-active-mark" />}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <SidebarPlan
            event={plannedEvents[0]}
            joinedClubs={joinedClubList}
            registeredCount={plannedEvents.length}
            navigate={navigate}
            onOpenEvent={(event) => { onClose(); onOpenEvent(event); }}
            onOpenClub={(club) => { onClose(); onOpenClub(club); }}
          />
          <button className="sidebar-help" onClick={() => { onClose(); onFeedback(); }}>
            <LifeBuoy size={17} />
            <span>Feedback</span>
            <ArrowUpRight size={14} className="help-arrow" />
          </button>
          {developerMode && <button className="sidebar-restart-preview" type="button" onClick={() => { onClose(); onRestartPreview(); }}>
            <RotateCcw size={16} />
            <span>Start from start</span>
          </button>}
          <div className="sidebar-user">
            <div className="avatar avatar-sidebar">{profileInitials}</div>
            <div className="sidebar-user-copy"><strong>{profileName}</strong><small>{profileEmail}</small>{profileRoleLabel && <small className="sidebar-user-role">{profileRoleLabel}</small>}</div>
            {onSignOut && <button className="sidebar-signout" type="button" onClick={() => { onClose(); onSignOut(); }} aria-label={developerMode ? 'Exit developer mode' : 'Sign out'} title={developerMode ? 'Exit developer mode' : 'Sign out'}><LogOut size={15} /></button>}
          </div>
        </div>
      </aside>
    </>
  );
}

function UpdateLogPage() {
  const updateCount = String(updateLogEntries.length).padStart(2, '0');
  const changeCount = updateLogEntries.reduce((total, entry) => total + entry.changes.length, 0);

  return (
    <div className="page-stack update-log-page">
      <PageIntro
        eyebrow="CAMPUS TWIN / PROJECT HISTORY"
        title="Update log"
        description="A change-by-change record of CampusTwin, from the original student portal to the latest update."
        action={<span className="update-log-order-chip"><Activity size={14} /> Newest first</span>}
      />

      <section className="update-log-summary" aria-label="History summary">
        <div><span>PROJECT HISTORY</span><strong>{updateCount} updates</strong></div>
        <div><span>ITEMIZED CHANGES</span><strong>{String(changeCount).padStart(2, '0')} changes</strong></div>
        <div><span>ORDER</span><strong>Latest to launch</strong></div>
      </section>

      <section className="update-log-list" aria-label="CampusTwin changes, newest update first">
        {updateLogEntries.map((entry) => (
          <article className="update-log-entry" key={entry.id}>
            <span className="update-log-marker" aria-hidden="true">{String(entry.version).padStart(2, '0')}</span>
            <div className="update-log-entry-copy">
              <div className="update-log-entry-meta">
                <span>UPDATE {String(entry.version).padStart(2, '0')}</span>
                {entry.href
                  ? <a href={entry.href} target="_blank" rel="noreferrer">{entry.reference}<ArrowUpRight size={12} /></a>
                  : <span className="update-log-current">{entry.reference}</span>}
              </div>
              <h2>{entry.title}</h2>
              <p>{entry.summary}</p>
              <ul className="update-log-change-list">
                {entry.changes.map((change) => <li key={change}>{change}</li>)}
              </ul>
            </div>
          </article>
        ))}
      </section>

      <aside className="update-log-footer"><ShieldCheck size={16} /><span>History of the shipped prototype. Campus content, class posts, and role previews remain browser-local.</span></aside>
    </div>
  );
}

function Topbar({ activePage, roleMode, profileRole, hasVerifiedLeaderAccess, isAdmin = false, showAdminRequest = false, onOpenAdminArea, unreadCount, onNotifications, isNotificationsOpen, onMobileMenu, onOpenLeaderArea, searchValue, setSearchValue, searchOpen, setSearchOpen, searchResults, onSearchResult, searchRef, userName, userInitials, authConfigured, developerMode }) {
  const inputRef = useRef(null);

  useEffect(() => {
    function handleShortcut(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
        setSearchOpen(true);
      }
      if (event.key === 'Escape') setSearchOpen(false);
    }
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [setSearchOpen]);

  return (
    <header className="topbar">
      <div className="topbar-leading">
        <button className="icon-button mobile-menu-button" onClick={onMobileMenu} aria-label="Open navigation"><Menu size={20} /></button>
        <BrandMark small />
        <div className="topbar-page-label"><span className={developerMode ? 'topbar-developer-label' : undefined}>{developerMode ? `DEVELOPER MODE · ${roleMode === 'class-representative' ? 'CLASS REP' : 'LOCAL ONLY'}` : isAdmin ? 'ADMINISTRATOR · SHARED CONTROL' : hasVerifiedLeaderAccess ? 'VERIFIED CLUB LEADER' : profileRole === 'club-leader' ? 'CLUB LEADER · SELF-REPORTED' : roleMode === 'class-representative' ? 'CLASS REP · DEMO' : `STUDENT PORTAL${authConfigured ? '' : ' · DEMO MODE'}`}</span><strong>{developerMode && activePage === 'adminConsole' ? 'Administrator preview' : pageLabels[activePage] || 'Dashboard'}</strong></div>
      </div>

      <div className="topbar-search-wrap" ref={searchRef}>
        <div className={`topbar-search${searchOpen ? ' topbar-search-focused' : ''}`}>
          <Search size={17} />
          <input
            ref={inputRef}
            type="search"
            value={searchValue}
            placeholder={developerMode ? 'Search clubs, events, or administrator preview...' : 'Search clubs, events, leader profile, services...'}
            aria-label="Search campus"
            onChange={(event) => { setSearchValue(event.target.value); setSearchOpen(true); }}
            onFocus={() => setSearchOpen(true)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && searchResults.length) {
                event.preventDefault();
                onSearchResult(searchResults[0]);
              }
            }}
          />
          {!searchValue && <kbd><Command size={11} /> K</kbd>}
          {searchValue && <button className="search-clear" onClick={() => { setSearchValue(''); setSearchOpen(false); }} aria-label="Clear search"><X size={15} /></button>}
        </div>
        {searchOpen && searchValue.trim() && (
          <div className="search-results-popover">
            <div className="popover-eyebrow">CAMPUS SEARCH <span>{searchResults.length} {searchResults.length === 1 ? 'result' : 'results'}</span></div>
            {searchResults.length ? searchResults.map((result) => (
              <button className="search-result" key={`${result.type}-${result.id}`} onClick={() => onSearchResult(result)}>
                <span className={`search-result-icon tone-${result.color || 'cyan'}`}><Icon name={result.icon || 'Sparkles'} size={16} /></span>
                <span className="search-result-copy"><strong>{result.title}</strong><small>{result.typeLabel}</small></span>
                <ArrowUpRight size={14} />
              </button>
            )) : <div className="search-empty">No results found. Try a club, event, service, notice, or leader verification.</div>}
            <div className="search-footer">{developerMode ? 'Search campus content or the local Administrator profile preview.' : 'Search campus content, Club Leader applications, and verified profiles.'}</div>
          </div>
        )}
      </div>

      <div className="topbar-actions">
        {(isAdmin || showAdminRequest) && <button className="topbar-admin-link" type="button" onClick={onOpenAdminArea}><ShieldCheck size={15} />{isAdmin ? 'Admin console' : 'Admin access'}</button>}
        <div className="notification-wrap">
          <button className={`icon-button notification-button${isNotificationsOpen ? ' icon-button-selected' : ''}`} onClick={onNotifications} aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}>
            <Bell size={18} />
            {unreadCount > 0 && <span className="notification-dot" />}
          </button>
        </div>
        <button className="avatar avatar-topbar" type="button" onClick={developerMode ? onOpenAdminArea : onOpenLeaderArea} title={developerMode ? 'Open the local administrator profile preview' : hasVerifiedLeaderAccess ? 'Open your verified Club Leader profile' : 'Request Club Leader access'} aria-label={developerMode ? 'Open administrator profile preview' : hasVerifiedLeaderAccess ? 'Open Club Leader profile' : 'Open Club Leader application'}>{userInitials}</button>
      </div>
    </header>
  );
}

function NotificationPanel({ announcementList = defaultAnnouncements, unreadCount, unreadClassUpdates, readAnnouncements, onOpenNotice, onOpenClass, onAllRead }) {
  const totalUnread = unreadCount + unreadClassUpdates.length;
  return (
    <div className="notification-popover notification-popover-content">
      <div className="notification-popover-head">
        <div><strong>Updates</strong><span>{totalUnread ? `${totalUnread} unread` : 'You’re all caught up'}</span></div>
        {totalUnread > 0 && <button onClick={onAllRead}>Mark all read</button>}
      </div>
      <div className="notification-list">
        {unreadClassUpdates.length > 0 && <p className="notification-group-label">YOUR CLASS REP · NEW</p>}
        {unreadClassUpdates.slice(0, 3).map((item) => (
          <button key={item.id} className="notification-row notification-row-class notification-unread" onClick={onOpenClass}>
            <span className={`notice-icon tone-${item.color || 'lime'}`}><Icon name={item.icon || 'Megaphone'} size={15} /></span>
            <span className="notification-row-copy"><strong>{item.title}</strong><small>Class update · {item.time}</small></span>
            <span className="notification-unread-dot" />
          </button>
        ))}
        <p className="notification-group-label">CAMPUS NOTICES</p>
        {announcementList.slice(0, 3).map((item) => (
          <button key={item.id} className={`notification-row${!readAnnouncements.has(item.id) ? ' notification-unread' : ''}`} onClick={() => onOpenNotice(item)}>
            <span className={`notice-icon tone-${item.color}`}><Icon name={item.icon} size={15} /></span>
            <span className="notification-row-copy"><strong>{item.title}</strong><small>{item.time}</small></span>
            {!readAnnouncements.has(item.id) && <span className="notification-unread-dot" />}
          </button>
        ))}
      </div>
      <button className="notification-see-all" onClick={() => onOpenNotice(null)}>View all announcements <ArrowRight size={14} /></button>
    </div>
  );
}

function LeaderProfileLockedPage({ isLoading, error, onOpenApplication }) {
  return (
    <div className="page-stack leader-profile-lock-page">
      <div className="page-intro">
        <div>
          <div className="eyebrow"><span className="eyebrow-live-dot" />CAMPUS LIFE / VERIFIED ACCESS</div>
          <h1>Club leader profile</h1>
          <p>The private profile is only available to the account currently assigned to an administrator-verified club.</p>
        </div>
      </div>
      <section className="leader-profile-lock-card" role={isLoading ? 'status' : 'region'} aria-label="Club leader profile access">
        <span className="leader-profile-lock-icon"><LockKeyhole size={20} /></span>
        <div>
          <small>{isLoading ? 'CHECKING ACCESS' : 'PROFILE LOCKED'}</small>
          <h2>{isLoading ? 'Checking verified assignment…' : 'Request access first'}</h2>
          <p>{error || 'Submit a Club leader application. First-time allocation requires in-person administrator verification; selecting a signup role or saving a local preview request does not unlock this profile.'}</p>
          <button className="button button-lime" type="button" onClick={onOpenApplication}>Open application and status <ArrowRight size={15} /></button>
        </div>
      </section>
    </div>
  );
}

function OverviewPage({ navigate, onOpenEvent, onOpenNotice, registeredEvents, readAnnouncements, eventList, announcementList = defaultAnnouncements, unreadClassUpdates, displayName, hasVerifiedLeaderAccess, onOpenLeaderArea, isLocalPreview }) {
  const date = getDateParts(0);
  const unreadCount = announcementList.filter((item) => !readAnnouncements.has(item.id)).length;
  const shortcuts = [
    { title: 'Events', fullTitle: 'Events & RSVP', detail: 'Find events', icon: 'CalendarDays', tone: 'quick-cyan', page: 'events' },
    { title: 'Clubs', fullTitle: 'Clubs & communities', detail: 'Explore clubs', icon: 'UsersRound', tone: 'quick-violet', page: 'clubs' },
    { title: 'Directory', fullTitle: 'People & services', detail: 'People & services', icon: 'ContactRound', tone: 'quick-lime', page: 'directory' },
    { title: 'Notices', fullTitle: 'Announcements', detail: 'Campus updates', icon: 'Megaphone', tone: 'quick-pink', page: 'announcements' },
  ];

  return (
    <div className="page-stack overview-page">
      <div className="page-intro overview-intro">
        <div>
          <div className="eyebrow"><span className="eyebrow-live-dot" />{date.full.toUpperCase()} <span className="eyebrow-divider">/</span> CAMPUS DASHBOARD</div>
          <h1>Welcome back, {displayName}</h1>
        </div>
      </div>

      {unreadClassUpdates.length > 0 && (
        <section className="class-update-alert" role="status" aria-live="polite" aria-label={`${unreadClassUpdates.length} new class updates`}>
          <span className="class-update-alert-icon"><Bell size={19} /></span>
          <div className="class-update-alert-copy">
            <small>{unreadClassUpdates.length === 1 ? 'FROM YOUR CLASS REP' : `${unreadClassUpdates.length} NEW FROM YOUR CLASS REP`}</small>
            <strong>{unreadClassUpdates[0].title}</strong>
            <p>{unreadClassUpdates[0].body}</p>
            <span>From {unreadClassUpdates[0].author} · {unreadClassUpdates[0].time}</span>
          </div>
          <button className="class-update-alert-action" onClick={() => navigate('class')}>Read updates <ArrowRight size={15} /></button>
        </section>
      )}

      <section className="dashboard-shortcut-section" aria-label="Quick access shortcuts">
        <div className="section-heading shortcuts-heading">
          <div><p className="section-overline">PORTAL SHORTCUTS</p><h2>Quick access</h2></div>
          <span className="shortcuts-pinned"><Star size={13} /> Pinned shortcuts</span>
        </div>
        <div className="quick-actions dashboard-shortcuts">
          {shortcuts.map((shortcut) => (
            <button className="quick-action" key={shortcut.page} aria-label={`${shortcut.fullTitle}: ${shortcut.detail}`} onClick={() => navigate(shortcut.page)}>
              <span className={`quick-action-icon ${shortcut.tone}`}><Icon name={shortcut.icon} size={18} /></span>
              <span><strong>{shortcut.title}</strong><small>{shortcut.detail}</small></span>
              <ArrowUpRight size={16} className="quick-arrow" />
            </button>
          ))}
        </div>
      </section>

      <ClubLeaderPrompt hasVerifiedLeaderAccess={hasVerifiedLeaderAccess} onOpen={onOpenLeaderArea} isLocalPreview={isLocalPreview} variant="dashboard" />

      <div className="content-grid overview-content-grid">
        <section className="surface-card upcoming-panel">
          <div className="section-heading">
            <div><p className="section-overline">CAMPUS CALENDAR</p><h2>Upcoming events <span className="heading-count">{String(Math.min(eventList.length, 3)).padStart(2, '0')}</span></h2></div>
            <button className="text-button" onClick={() => navigate('events')}>View all <ArrowRight size={15} /></button>
          </div>
          <div className="upcoming-list">
            {eventList.slice(0, 3).map((item) => <UpcomingEvent key={item.id} event={item} onClick={(origin) => onOpenEvent(item, origin)} registered={registeredEvents.has(item.id)} />)}
          </div>
          <button className="panel-footer-link" onClick={() => navigate('events')}>View all events <ArrowRight size={15} /></button>
        </section>

        <section className="surface-card bulletin-panel">
          <div className="section-heading">
            <div><p className="section-overline">OFFICIAL ANNOUNCEMENTS</p><h2>Announcements {unreadCount > 0 && <span className="new-indicator">{unreadCount} UNREAD</span>}</h2></div>
            <button className="icon-button subtle-icon-button" onClick={() => navigate('announcements')} aria-label="View all announcements"><ArrowUpRight size={16} /></button>
          </div>
          <div className="bulletin-list">
            {announcementList.slice(0, 3).map((item) => <BulletinItem key={item.id} item={item} onClick={(origin) => onOpenNotice(item, origin)} />)}
          </div>
          <button className="panel-footer-link" onClick={() => navigate('announcements')}>View all announcements <ArrowRight size={15} /></button>
        </section>
      </div>

      <footer className="content-footer"><span>CampusTwin <i>·</i> Student portal</span><span>Preview with sample campus content</span></footer>
    </div>
  );
}

function ClubLeaderPrompt({ hasVerifiedLeaderAccess = false, onOpen, isLocalPreview = false, variant = 'clubs' }) {
  return (
    <section className={`club-leader-prompt club-leader-prompt-${variant}`} aria-label={hasVerifiedLeaderAccess ? 'Verified Club leader profile access' : 'Club leader application access'}>
      <span className="club-leader-prompt-icon"><ShieldCheck size={21} /></span>
      <div className="club-leader-prompt-copy">
        <small>{hasVerifiedLeaderAccess ? 'VERIFIED CLUB LEADER' : 'CLUB LEADER APPLICATION'}</small>
        <h2>{hasVerifiedLeaderAccess ? 'Your Club leader profile is ready' : 'Lead a club or student group?'}</h2>
        <p>{hasVerifiedLeaderAccess
          ? 'Your profile is available for the verified club assignment currently owned by this account.'
          : isLocalPreview
            ? 'Try the local application flow. Requests are not sent; the verified profile and leader actions stay locked.'
            : 'Request access and track the first-time in-person administrator verification. The leader profile stays locked until access is approved.'}</p>
      </div>
      <div className="club-leader-prompt-actions">
        <span className={`club-leader-prompt-tag${isLocalPreview && !hasVerifiedLeaderAccess ? ' club-leader-prompt-tag-local' : ''}`}>{hasVerifiedLeaderAccess ? 'ACCESS VERIFIED' : isLocalPreview ? 'LOCAL APPLICATION' : 'ADMIN VERIFICATION REQUIRED'}</span>
        <button type="button" onClick={onOpen}>{hasVerifiedLeaderAccess ? 'Open leader profile' : 'Request leader access'}<ArrowRight size={15} /></button>
      </div>
    </section>
  );
}

function UpcomingEvent({ event, onClick, registered }) {
  const date = getDateParts(event.dayOffset);
  return (
    <article className="upcoming-event clickable-card" onClick={(clickEvent) => openCardFromSurface(clickEvent, onClick)}>
      <div className={`date-tile tone-${event.color}`}><span>{date.month}</span><strong>{date.day}</strong><small>{getEventDayLabel(event.dayOffset)}</small></div>
      <div className="upcoming-event-copy">
        <div className="event-meta-line"><span className={`event-category-dot dot-${event.color}`} />{event.category}<span className="meta-divider">·</span>{event.time}</div>
        <button className="upcoming-event-title" onClick={(clickEvent) => openCardFromControl(clickEvent, onClick)}>{event.title}</button>
        <div className="upcoming-event-venue"><Building2 size={13} /> {event.venue}</div>
      </div>
      {registered && <span className="registered-mini" title="You’re registered"><Check size={13} /></span>}
      <button className="upcoming-event-open" onClick={(clickEvent) => openCardFromControl(clickEvent, onClick)} aria-label={`View ${event.title}`}><ChevronRight size={17} /></button>
    </article>
  );
}

function BulletinItem({ item, onClick }) {
  const open = (event) => {
    if (event.currentTarget.classList.contains('origin-card-expanded')) return;
    onClick(getCardRect(event.currentTarget));
  };
  return (
    <article className="bulletin-item clickable-card" role="button" tabIndex={0} onClick={open} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(event); } }}>
      <span className={`bulletin-symbol tone-${item.color}`}><Icon name={item.icon} size={16} /></span>
      <span className="bulletin-copy"><span className="bulletin-meta">{item.category}<i />{item.time.split('·')[0].trim()}</span><strong>{item.title}</strong><small>{item.author}</small></span>
      <ArrowUpRight size={15} className="bulletin-arrow" />
    </article>
  );
}

function EventsPage({ onOpenEvent, registeredEvents, eventList }) {
  const [activeFilter, setActiveFilter] = useState('All events');
  const [eventView, setEventView] = useState('all');
  const [expandedGroup, setExpandedGroup] = useState('');
  const filters = ['All events', 'Workshops', 'Talks', 'Hackathons', 'Culture & community', 'Club events'];
  const filteredEvents = eventList.filter((event) => {
    if (activeFilter === 'All events') return true;
    if (activeFilter === 'Culture & community') return ['culture', 'community'].includes(event.category.toLowerCase());
    if (activeFilter === 'Club events') return event.category.toLowerCase() === 'club event';
    return event.category.toLowerCase() === activeFilter.replace(/s$/, '').toLowerCase();
  });
  const weekEvents = eventList.filter((event) => event.dayOffset < 7);
  const nextEvent = eventList[0];
  const groups = [...new Set(eventList.map((event) => event.host))].map((name) => ({
    name,
    events: eventList.filter((event) => event.host === name),
  }));
  const visibleCount = eventView === 'all' ? filteredEvents.length : eventList.length;

  return (
    <div className="page-stack">
      <PageIntro eyebrow="STUDENT PORTAL / EVENTS" title="Events & activities" />

      <section className="events-glance" aria-labelledby="events-glance-title">
        <div className="events-glance-heading">
          <div><p className="section-overline">QUICK SUMMARY</p><h2 id="events-glance-title">At a glance</h2></div>
          <span className="events-glance-period">UPCOMING THIS WEEK</span>
        </div>
        <div className="events-glance-grid">
          <article className="events-glance-item">
            <span className="events-glance-icon tone-lime"><CalendarDays size={17} /></span>
            <span className="events-glance-copy"><small>THIS WEEK</small><strong>{weekEvents.length} events</strong></span>
          </article>
          <article className="events-glance-item events-glance-next clickable-card" role="button" tabIndex={0} onClick={(clickEvent) => openCardFromSurface(clickEvent, (origin) => onOpenEvent(nextEvent, origin))} onKeyDown={(keyEvent) => { if ((keyEvent.key === 'Enter' || keyEvent.key === ' ') && !keyEvent.currentTarget.classList.contains('origin-card-expanded')) { keyEvent.preventDefault(); onOpenEvent(nextEvent, getCardRect(keyEvent.currentTarget)); } }} aria-label={`View details for ${nextEvent.title}`}>
            <span className="events-glance-icon tone-cyan"><Activity size={17} /></span>
            <span className="events-glance-copy"><small>NEXT UP · {getEventDayLabel(nextEvent.dayOffset)} · {nextEvent.time}</small><strong>{nextEvent.title}</strong></span>
            <ArrowUpRight size={15} className="events-glance-arrow" />
          </article>
          <article className="events-glance-item">
            <span className="events-glance-icon tone-violet"><CheckCheck size={17} /></span>
            <span className="events-glance-copy"><small>YOUR RSVPS</small><strong>{registeredEvents.size} registered</strong></span>
          </article>
        </div>
      </section>

      <section className="events-control-section" aria-label="Browse events">
        <div className="section-toolbar events-toolbar">
          <div><p className="section-overline">CAMPUS CALENDAR</p><h2>Upcoming events <span className="heading-count">{String(visibleCount).padStart(2, '0')}</span></h2></div>
          <div className="events-view-switch" role="group" aria-label="Choose event view">
            <button type="button" className={`events-view-button${eventView === 'all' ? ' events-view-button-active' : ''}`} aria-pressed={eventView === 'all'} onClick={() => setEventView('all')}><CalendarDays size={15} /><span>All events</span><small>{eventList.length}</small></button>
            <button type="button" className={`events-view-button${eventView === 'groups' ? ' events-view-button-active' : ''}`} aria-pressed={eventView === 'groups'} onClick={() => { setEventView('groups'); setExpandedGroup(''); }}><UsersRound size={15} /><span>By club</span><small>{groups.length}</small></button>
          </div>
        </div>

        {eventView === 'all' && (
          <div className="events-filter-row">
            <span className="events-filter-label">FILTER BY TYPE</span>
            <div className="filter-pills" role="group" aria-label="Filter events by type">
              {filters.map((filter) => <button key={filter} className={`filter-pill${activeFilter === filter ? ' filter-pill-active' : ''}`} onClick={() => setActiveFilter(filter)}>{filter}</button>)}
            </div>
          </div>
        )}
      </section>

      {eventView === 'all' ? (
        <div className="event-page-grid">
          {filteredEvents.map((event) => <EventCard key={event.id} event={event} onOpen={(origin) => onOpenEvent(event, origin)} registered={registeredEvents.has(event.id)} />)}
          {filteredEvents.length === 0 && <EmptyState title="No events found" copy="Try another category or check back later." />}
        </div>
      ) : (
        <div className="club-event-groups">
          {groups.map((group) => {
            const isExpanded = expandedGroup === group.name;
            return (
              <section className={`club-event-group${isExpanded ? ' club-event-group-expanded' : ''}`} key={group.name}>
                <button className="club-event-group-toggle" aria-expanded={isExpanded} onClick={() => setExpandedGroup(isExpanded ? '' : group.name)}>
                  <span className={`club-event-group-icon tone-${group.events[0].color}`}><UsersRound size={18} /></span>
                  <span className="club-event-group-copy"><small>CLUB / STUDENT GROUP</small><strong>{group.name}</strong></span>
                  <span className="club-event-group-count">{group.events.length} {group.events.length === 1 ? 'event' : 'events'}</span>
                  <ChevronDown size={17} className="club-event-group-chevron" />
                </button>
                {isExpanded && (
                  <div className="club-event-group-content">
                    <div className="event-page-grid">
                      {group.events.map((event) => <EventCard key={event.id} event={event} onOpen={(origin) => onOpenEvent(event, origin)} registered={registeredEvents.has(event.id)} />)}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

    </div>
  );
}

function EventCard({ event, onOpen, registered }) {
  const date = getDateParts(event.dayOffset);
  return (
    <article className={`event-card event-card-${event.color} clickable-card`} onClick={(clickEvent) => openCardFromSurface(clickEvent, onOpen)}>
      <div className="event-card-heading">
        <span className={`event-card-symbol tone-${event.color}`}><Icon name={event.icon} size={18} /></span>
        <span className={`category-pill category-${event.color}`}>{event.category}</span>
        <span className="event-date-summary">{date.month} {date.day}</span>
      </div>
      <div className="event-card-content">
        <div className="event-day-label">{getEventDayLabel(event.dayOffset)} · {event.time}</div>
        <button className="event-card-title" onClick={(clickEvent) => openCardFromControl(clickEvent, onOpen)}>{event.title}</button>
        <p>{event.summary}</p>
        <div className="event-card-details"><span><Building2 size={14} />{event.venue}</span><span><UsersRound size={14} />{event.host}</span></div>
        <div className="event-card-footer"><span className="event-seat-label"><span className="seat-indicator" />{event.seats}</span><button className={`button button-small${registered ? ' button-registered' : ' button-dark'}`} onClick={(clickEvent) => openCardFromControl(clickEvent, onOpen)}>{registered ? <><Check size={14} /> Registered</> : <>View details <ArrowRight size={14} /></>}</button></div>
      </div>
    </article>
  );
}

function ClubsPage({ clubsJoined, onToggleClub, onOpenClub, onOpenEvent, eventList, clubList = defaultClubs, onPostEvent, hasVerifiedLeaderAccess, onOpenLeaderArea, isLocalPreview }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState('All groups');
  const categories = ['All groups', ...new Set(clubList.map((club) => club.category).filter(Boolean))];
  const upcomingClubEvents = eventList.filter((event) => event.dayOffset >= 0).slice(0, 3);
  const filteredClubs = clubList.filter((club) => {
    const matchesCategory = activeCategory === 'All groups' || club.category === activeCategory;
    const query = searchTerm.trim().toLowerCase();
    const matchesQuery = !query || `${club.name} ${club.category} ${club.description}`.toLowerCase().includes(query);
    return matchesCategory && matchesQuery;
  });

  return (
    <div className="page-stack">
      <PageIntro eyebrow="STUDENT PORTAL / STUDENT GROUPS" title="Clubs & student groups" action={onPostEvent ? <button className="button button-outline club-post-event" onClick={onPostEvent}><CalendarDays size={15} /> Post a club event</button> : undefined} />
      <ClubLeaderPrompt hasVerifiedLeaderAccess={hasVerifiedLeaderAccess} onOpen={onOpenLeaderArea} isLocalPreview={isLocalPreview} variant="clubs" />
      <section className="club-glance" aria-labelledby="club-glance-title">
        <div className="club-glance-heading"><div><p className="section-overline">AT A GLANCE</p><h2 id="club-glance-title">Nearest club events</h2></div></div>
        <div className="club-glance-columns" aria-hidden="true"><span>Date</span><span>Club</span><span>Event</span><span>Location</span></div>
        <div className="club-glance-list">
          {upcomingClubEvents.map((event) => {
            const date = getDateParts(event.dayOffset);
            return (
              <article className="club-glance-row clickable-card" key={event.id} onClick={(clickEvent) => openCardFromSurface(clickEvent, (origin) => onOpenEvent(event, origin))}>
                <span className="club-glance-date" data-label="DATE">{getEventDayLabel(event.dayOffset)} · {date.day} {date.month} · {event.time}</span>
                <span className="club-glance-club" data-label="CLUB">{event.host}</span>
                <span className="club-glance-title" data-label="EVENT">{event.title}</span>
                <span className="club-glance-location" data-label="LOCATION">{event.venue}</span>
              </article>
            );
          })}
          {upcomingClubEvents.length === 0 && <p className="club-glance-empty">No upcoming club events.</p>}
        </div>
      </section>
      <div className="directory-toolbar">
        <div className="filter-pills filter-pills-wrap" role="group" aria-label="Filter clubs">
          {categories.map((category) => <button key={category} className={`filter-pill${activeCategory === category ? ' filter-pill-active' : ''}`} onClick={() => setActiveCategory(category)}>{category}</button>)}
        </div>
        <label className="inline-search"><Search size={16} /><input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search student groups" aria-label="Search student groups" />{searchTerm && <button onClick={() => setSearchTerm('')} aria-label="Clear group search"><X size={14} /></button>}</label>
      </div>
      <div className="club-grid">
        {filteredClubs.map((club) => <ClubCard key={club.id} club={club} joined={clubsJoined.has(club.id)} onToggle={() => onToggleClub(club)} onOpen={(origin) => onOpenClub(club, origin)} />)}
        {filteredClubs.length === 0 && <EmptyState title="No student groups found" copy="Try a different search or category." />}
      </div>
      <div className="club-callout"><span className="club-callout-icon"><Lightbulb size={17} /></span><span><strong>Propose a new student group</strong><small>Submit an idea for review by the Student Life team.</small></span><button onClick={() => onOpenClub({ id: 'new-club', name: 'Propose a student group', category: 'Student group proposal', description: 'Submit a group idea for review by the Student Life team. Include the purpose of the group and the activities you would like to organise.', members: 0, next: 'Proposals are reviewed by Student Life', icon: 'Lightbulb', color: 'lime', initials: 'NEW' })}>Submit proposal <ArrowRight size={14} /></button></div>
    </div>
  );
}

function ClubCard({ club, joined, onToggle, onOpen }) {
  return (
    <article className={`club-card club-card-${club.color} clickable-card`} onClick={(clickEvent) => openCardFromSurface(clickEvent, onOpen)}>
      <div className="club-card-top"><span className={`club-mark tone-${club.color}`}><Icon name={club.icon} size={22} /></span><span className="club-members"><UsersRound size={13} />{club.members}</span></div>
      <span className="club-category">{club.category}</span>
      <button className="club-card-title" onClick={(clickEvent) => openCardFromControl(clickEvent, onOpen)}>{club.name}<ArrowUpRight size={15} /></button>
      <p>{club.description}</p>
      <div className="club-next"><span className="club-next-dot" /><span><small>NEXT MEETING</small><strong>{club.next}</strong></span></div>
      <div className="club-card-footer"><button className="club-details-link" onClick={(clickEvent) => openCardFromControl(clickEvent, onOpen)}>View group details <ArrowRight size={14} /></button><button className={`button button-small${joined ? ' button-joined' : ' button-light'}`} onClick={onToggle}>{joined ? <><Check size={14} /> Joined</> : <>Join group <PlusIcon /></>}</button></div>
    </article>
  );
}

function PlusIcon() {
  return <span className="plus-glyph" aria-hidden="true">+</span>;
}

function DirectoryPage({ directoryList = defaultDirectory }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState('Everything');
  const [copiedId, setCopiedId] = useState('');
  const categories = ['Everything', ...new Set(directoryList.map((entry) => entry.category).filter(Boolean))];
  const filteredDirectory = directoryList.filter((entry) => {
    const matchesCategory = activeCategory === 'Everything' || entry.category === activeCategory;
    const query = searchTerm.trim().toLowerCase();
    const matchesQuery = !query || `${entry.name} ${entry.detail} ${entry.category}`.toLowerCase().includes(query);
    return matchesCategory && matchesQuery;
  });

  const copyContact = async (entry) => {
    try {
      await navigator.clipboard.writeText(entry.contact);
      setCopiedId(entry.id);
      window.setTimeout(() => setCopiedId(''), 1700);
    } catch {
      window.location.href = `mailto:${entry.contact}`;
    }
  };

  return (
    <div className="page-stack">
      <PageIntro eyebrow="STUDENT PORTAL / DIRECTORY" title="Campus directory" action={<span className="intro-chip"><ContactRound size={14} /> {directoryList.length} listings</span>} />
      <section className="directory-welcome">
        <div className="directory-welcome-icon"><ContactRound size={21} /></div>
        <div><span>PEOPLE AND SERVICES</span><h2>Campus contacts and resources</h2></div>
        <div className="directory-welcome-art" aria-hidden="true"><span /><span /><span /><span /><span /></div>
      </section>
      <div className="directory-toolbar">
        <div className="filter-pills filter-pills-wrap" role="group" aria-label="Filter directory">
          {categories.map((category) => <button key={category} className={`filter-pill${activeCategory === category ? ' filter-pill-active' : ''}`} onClick={() => setActiveCategory(category)}>{category}</button>)}
        </div>
        <label className="inline-search"><Search size={16} /><input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search people and services" aria-label="Search directory" />{searchTerm && <button onClick={() => setSearchTerm('')} aria-label="Clear directory search"><X size={14} /></button>}</label>
      </div>
      <div className="directory-grid">
        {filteredDirectory.map((entry) => <article className="directory-card" key={entry.id}>
          <div className="directory-card-top"><span className={`directory-icon tone-${entry.color}`}><Icon name={entry.icon} size={20} /></span><span className="directory-type">{entry.category}</span><button className="directory-more" aria-label={`Copy email for ${entry.name}`} title={`Copy ${entry.contact}`} onClick={() => copyContact(entry)}>{copiedId === entry.id ? <Check size={16} /> : <Copy size={14} />}</button></div>
          <h3>{entry.name}</h3><p>{entry.detail}</p>
          <div className="directory-note"><span className="directory-note-dot" />{entry.note}</div>
          <button className="directory-contact" onClick={() => copyContact(entry)}><Mail size={14} />{copiedId === entry.id ? 'Email copied' : 'Copy email'}<ArrowRight size={14} /></button>
        </article>)}
        {filteredDirectory.length === 0 && <EmptyState title="No directory results" copy="Try searching for a person, service, or department." />}
      </div>
    </div>
  );
}

function AnnouncementsPage({ announcementList = defaultAnnouncements, readAnnouncements, onReadNotice, onAllRead, onOpenNotice }) {
  const unreadCount = announcementList.filter((item) => !readAnnouncements.has(item.id)).length;
  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="STUDENT PORTAL / CAMPUS ANNOUNCEMENTS"
        title="Notices & announcements"
        action={unreadCount > 0 ? <button className="button button-outline" onClick={onAllRead}><CheckCheck size={16} /> Mark all as read</button> : <span className="intro-chip"><Check size={14} /> All notices read</span>}
      />
      <div className="section-toolbar bulletin-toolbar">
        <div><p className="section-overline">RECENT UPDATES</p><h2>All announcements <span className="heading-count">{String(announcementList.length).padStart(2, '0')}</span></h2></div>
        <span className="bulletin-sort"><Activity size={15} /> Most recent</span>
      </div>
      <div className="announcement-feed">
        {announcementList.map((item) => <AnnouncementCard key={item.id} item={item} isRead={readAnnouncements.has(item.id)} onClick={(origin) => { onReadNotice(item.id); onOpenNotice(item, origin); }} />)}
      </div>
    </div>
  );
}

function AnnouncementCard({ item, isRead, onClick }) {
  return (
    <article className={`announcement-card clickable-card${isRead ? '' : ' announcement-unread'}`} onClick={(clickEvent) => openCardFromSurface(clickEvent, onClick)}>
      <span className={`announcement-icon tone-${item.color}`}><Icon name={item.icon} size={19} /></span>
      <div className="announcement-card-content"><div className="announcement-meta"><span>{item.category}</span><i />{item.time}<i />Posted by {item.author}</div><button onClick={(clickEvent) => openCardFromControl(clickEvent, onClick)} className="announcement-title">{item.title}</button><p>{item.body}</p></div>
      {!isRead && <span className="announcement-new">UNREAD</span>}
      <button className="announcement-open" onClick={(clickEvent) => openCardFromControl(clickEvent, onClick)} aria-label={`Read ${item.title}`}><ArrowUpRight size={16} /></button>
    </article>
  );
}

function ClassPage({ roleMode, deadlineList = defaultClassDeadlines, classUpdates, unreadClassUpdateIds, completedTasks, onToggleTask, onPostUpdate, onRemoveUpdate, onMarkUpdatesRead, clockNow }) {
  const orderedDeadlines = [...deadlineList].sort((first, second) => first.dayOffset - second.dayOffset);
  const nextDeadline = orderedDeadlines.find((task) => !completedTasks.has(task.id));
  const nextDeadlineDate = nextDeadline ? getDateParts(nextDeadline.dayOffset) : null;
  const otherDeadlines = orderedDeadlines
    .filter((task) => task.id !== nextDeadline?.id)
    .sort((first, second) => Number(completedTasks.has(first.id)) - Number(completedTasks.has(second.id)) || first.dayOffset - second.dayOffset);
  const openDeadlineCount = orderedDeadlines.filter((task) => !completedTasks.has(task.id)).length;
  const unreadUpdateCount = classUpdates.filter((item) => unreadClassUpdateIds.has(item.id)).length;
  const activePinnedUpdate = classUpdates.find((item) => Number.isFinite(getClassPinExpiry(item)) && getClassPinExpiry(item) > clockNow);
  const regularUpdates = activePinnedUpdate ? classUpdates.filter((item) => item.id !== activePinnedUpdate.id) : classUpdates;
  const isRepresentative = roleMode === 'class-representative';

  return (
    <div className="page-stack class-page">
      <PageIntro
        eyebrow="MY CLASS / YEAR 2 · SECTION A"
        title="My class"
        action={isRepresentative && <button className="button button-lime" onClick={onPostUpdate}><Megaphone size={15} /> Post class update</button>}
      />

      <section className="class-deadlines-panel" aria-labelledby="class-deadlines-title">
        <div className="class-panel-heading class-deadlines-heading">
          <div><p className="section-overline">YOUR NEXT ACTION</p><h2 id="class-deadlines-title">Due soon</h2></div>
          <span className={`class-deadline-count${openDeadlineCount === 0 ? ' class-deadline-count-done' : ''}`}>
            {openDeadlineCount === 0 ? 'ALL CAUGHT UP' : `${openDeadlineCount} TO DO`}
          </span>
        </div>

        {nextDeadline ? (
          <article className={`class-deadline-feature${nextDeadline.dayOffset <= 1 ? ' class-deadline-feature-urgent' : ''}`}>
            <span className="class-deadline-date" aria-label={`${nextDeadlineDate.weekday}, ${nextDeadlineDate.day} ${nextDeadlineDate.month}`}>
              <small>{nextDeadlineDate.month}</small>
              <strong>{nextDeadlineDate.day}</strong>
              <span>{nextDeadlineDate.weekday}</span>
            </span>
            <div className="class-deadline-feature-copy">
              <div className="class-deadline-feature-meta"><span className="class-deadline-kind">{nextDeadline.kind}</span><span>{nextDeadline.course}</span></div>
              <h3>{nextDeadline.title}</h3>
              <p><CalendarDays size={13} />{getDeadlineDueLabel(nextDeadline.dayOffset)} <i /> {nextDeadline.dueTime}</p>
            </div>
            <button className="class-deadline-primary-action" onClick={() => onToggleTask(nextDeadline.id)} aria-label={`Mark done in my tracker: ${nextDeadline.title}`}>
              <Check size={15} /><span>Mark done</span>
            </button>
          </article>
        ) : (
          <div className="class-deadline-all-clear"><span><CheckCheck size={18} /></span><div><strong>All caught up</strong><small>You’ve completed every deadline in this list.</small></div></div>
        )}

        {otherDeadlines.length > 0 && (
          <div className="class-deadline-list" aria-label="Other class deadlines">
            {otherDeadlines.map((task) => {
              const isComplete = completedTasks.has(task.id);
              return (
                <article className={`class-deadline-row${isComplete ? ' class-deadline-done' : ''}`} key={task.id}>
                  <button className={`class-task-check${isComplete ? ' class-task-check-done' : ''}`} onClick={() => onToggleTask(task.id)} aria-label={`${isComplete ? 'Mark not done' : 'Mark done'} in my tracker: ${task.title}`} aria-pressed={isComplete}>
                    {isComplete && <Check size={13} />}
                  </button>
                  <span className="class-deadline-copy"><strong>{task.title}</strong><small>{task.course} · {task.kind.toLowerCase()}</small></span>
                  <span className="class-deadline-when">{getDeadlineDueLabel(task.dayOffset)}<small>{task.dueTime}</small></span>
                </article>
              );
            })}
          </div>
        )}
        <p className="class-deadline-footnote"><CheckCheck size={13} /> Personal checklist only · marking done doesn’t submit coursework.</p>
      </section>

      <section className="class-updates-panel">
        <div className="class-panel-heading class-updates-heading">
          <div><p className="section-overline">CLASS REP · SECTION A ONLY</p><h2>Class updates {unreadUpdateCount > 0 && <span className="new-indicator">{unreadUpdateCount} NEW</span>}</h2></div>
          {!isRepresentative && unreadUpdateCount > 0 && <button className="class-update-mark-read" onClick={onMarkUpdatesRead}>Mark all read</button>}
        </div>
        <div className="class-update-list">
          {activePinnedUpdate && <ClassUpdateCard key={activePinnedUpdate.id} item={activePinnedUpdate} isUnread={unreadClassUpdateIds.has(activePinnedUpdate.id)} isPinned canManage={isRepresentative && activePinnedUpdate.isLocal} onRemove={() => onRemoveUpdate(activePinnedUpdate.id)} />}
          {regularUpdates.map((item) => <ClassUpdateCard key={item.id} item={item} isUnread={unreadClassUpdateIds.has(item.id)} isPinned={false} canManage={isRepresentative && item.isLocal} onRemove={() => onRemoveUpdate(item.id)} />)}
          {classUpdates.length === 0 && <p className="class-empty">No class-rep updates yet.</p>}
        </div>
      </section>
    </div>
  );
}

function ClassUpdateCard({ item, isUnread, isPinned = false, canManage, onRemove }) {
  const pinnedUntilLabel = isPinned
    ? new Date(item.pinnedUntil).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
    : '';

  return (
    <article className={`class-update-card${isUnread ? ' class-update-unread' : ''}${isPinned ? ' class-update-pinned' : ''}`} aria-label={isPinned ? `Pinned class update, expires ${pinnedUntilLabel}` : undefined}>
      <span className={`class-update-icon tone-${item.color || 'lime'}`}><Icon name={item.icon || 'Megaphone'} size={17} /></span>
      <div className="class-update-copy">
        <div className="class-update-meta"><span>{item.category}</span>{isPinned && <b className="class-update-pinned-pill"><Pin size={11} /> PINNED</b>}{isUnread && <b className="class-update-new-pill">NEW</b>}<i />{item.time}</div>
        <h3>{item.title}</h3><p>{item.body}</p><small>From {item.author}</small>
        {isPinned && <small className="class-update-pin-expiry">Pinned until {pinnedUntilLabel}</small>}
      </div>
      {canManage && <button className="class-update-remove" onClick={onRemove} aria-label={`Remove your update: ${item.title}`} title="Remove preview update"><X size={15} /></button>}
    </article>
  );
}

function PostClassUpdateModal({ onClose, onPublish }) {
  const [category, setCategory] = useState('Class notice');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [pinImportantUpdate, setPinImportantUpdate] = useState(false);
  const [pinUntil, setPinUntil] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinWindow] = useState(() => {
    const openedAt = Date.now();
    const minPinUntilTime = Math.ceil((openedAt + MIN_CLASS_PIN_DURATION_MS) / 60000) * 60000;
    return {
      min: toDateTimeInputValue(new Date(minPinUntilTime)),
      max: toDateTimeInputValue(new Date(openedAt + MAX_CLASS_PIN_DURATION_MS)),
    };
  });

  const handlePinToggle = (checked) => {
    setPinImportantUpdate(checked);
    setPinError('');
    if (!checked) setPinUntil('');
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    let pinnedUntil = null;
    if (pinImportantUpdate) {
      const expiry = new Date(pinUntil);
      const expiryTime = expiry.getTime();
      const now = Date.now();
      if (!pinUntil || !Number.isFinite(expiryTime) || expiryTime < now + MIN_CLASS_PIN_DURATION_MS) {
        setPinError('Choose an expiry at least 1 day from now.');
        return;
      }
      if (expiryTime > now + MAX_CLASS_PIN_DURATION_MS) {
        setPinError('Pinned updates can stay pinned for up to 30 days.');
        return;
      }
      pinnedUntil = expiry.toISOString();
    }

    const now = new Date();
    const icon = category === 'Schedule change' ? 'CalendarDays' : category === 'Assessment reminder' ? 'BookOpen' : 'Megaphone';
    const color = category === 'Schedule change' ? 'orange' : category === 'Assessment reminder' ? 'violet' : 'lime';
    onPublish({
      id: `class-update-${Date.now()}`,
      category,
      title: title.trim(),
      body: body.trim(),
      author: 'Class representative',
      time: `Today · ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`,
      icon,
      color,
      isLocal: true,
      pinnedUntil,
    });
  };

  return (
    <Modal onClose={onClose}>
      <div className="feedback-modal-icon class-update-modal-icon"><Megaphone size={21} /></div>
      <div className="modal-main feedback-modal-main">
        <div className="modal-eyebrow">CLASS REPRESENTATIVE · PREVIEW</div>
        <h2>Post a class update</h2>
        <p className="modal-description">Share a schedule change, class notice, or assessment reminder with this section preview.</p>
        <form onSubmit={handleSubmit} className="feedback-form class-update-form">
          <label>UPDATE TYPE<select value={category} onChange={(event) => setCategory(event.target.value)}><option>Class notice</option><option>Schedule change</option><option>Assessment reminder</option></select></label>
          <label>HEADLINE<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Keep the headline specific" maxLength={90} required /></label>
          <label>DETAILS<textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="What does your class need to know?" rows={4} maxLength={360} required /></label>
          <label className="class-update-pin-toggle">
            <input type="checkbox" checked={pinImportantUpdate} onChange={(event) => handlePinToggle(event.target.checked)} aria-describedby="class-update-pin-help" />
            <span><strong>Pin as important</strong><small id="class-update-pin-help">Optional · one active pin per section; a new pin replaces the current one.</small></span>
          </label>
          {pinImportantUpdate && (
            <>
              <label className="class-update-pin-until">PIN UNTIL<input type="datetime-local" value={pinUntil} min={pinWindow.min} max={pinWindow.max} onChange={(event) => { setPinUntil(event.target.value); setPinError(''); }} required /></label>
              <p className="class-update-pin-help">Expiry is required · choose a time 1–30 days from now.</p>
            </>
          )}
          {pinError && <p className="class-update-pin-error" role="alert">{pinError}</p>}
          <div className="modal-footer"><span className="modal-seat"><ShieldCheck size={14} /> Saved in this browser only</span><button className="button button-lime" type="submit" disabled={!title.trim() || !body.trim() || (pinImportantUpdate && !pinUntil)}>Post update <ArrowRight size={15} /></button></div>
        </form>
      </div>
    </Modal>
  );
}

function PageIntro({ eyebrow, title, description, action }) {
  return (
    <div className={`page-intro${description ? '' : ' page-intro-compact'}`}>
      <div><div className="eyebrow"><span className="eyebrow-live-dot" />{eyebrow}</div><h1>{title}</h1>{description && <p>{description}</p>}</div>
      {action && <div className="page-intro-action">{action}</div>}
    </div>
  );
}

function EmptyState({ title, copy }) {
  return <div className="empty-state"><span><Search size={19} /></span><strong>{title}</strong><p>{copy}</p></div>;
}

function EventModal({ event, isRegistered, onRegister, onClose, showToast, origin }) {
  return <Modal onClose={onClose} origin={origin}><EventModalContent event={event} isRegistered={isRegistered} onRegister={onRegister} showToast={showToast} /></Modal>;
}

function EventModalContent({ event, isRegistered, onRegister, showToast }) {
  const date = getDateParts(event.dayOffset);
  return (
    <>
      <div className={`modal-banner modal-banner-${event.color}`}><span className="modal-banner-icon"><Icon name={event.icon} size={27} /></span><span className="category-pill category-pill-light">{event.category}</span><span className="modal-banner-date"><b>{date.day}</b><small>{date.month}</small></span></div>
      <div className="modal-main"><div className="modal-eyebrow">{getEventDayLabel(event.dayOffset)} · {event.duration}</div><h2>{event.title}</h2><p className="modal-description">{event.summary}</p>
        <div className="modal-facts"><div><span className="modal-fact-icon"><CalendarDays size={16} /></span><span><small>WHEN</small><strong>{date.full} · {event.time}</strong></span></div><div><span className="modal-fact-icon"><Building2 size={16} /></span><span><small>WHERE</small><strong>{event.venue}</strong></span></div><div><span className="modal-fact-icon"><UsersRound size={16} /></span><span><small>HOSTED BY</small><strong>{event.host}</strong></span></div></div>
        <div className="modal-footer"><span className="modal-seat"><span className="seat-indicator" />{event.seats}</span><button className={`button${isRegistered ? ' button-registered' : ' button-lime'}`} onClick={() => { if (isRegistered) { showToast('You are already registered for this event.'); return; } onRegister(event); showToast('Registration saved in this demo.'); }}>{isRegistered ? <><Check size={16} /> Registered</> : <>Register for event <ArrowRight size={15} /></>}</button></div>
      </div>
    </>
  );
}

function ClubModal({ club, joined, onToggle, onClose, showToast, origin }) {
  return <Modal onClose={onClose} origin={origin}><ClubModalContent club={club} joined={joined} onToggle={onToggle} showToast={showToast} /></Modal>;
}

function ClubModalContent({ club, joined, onToggle, showToast }) {
  return (
    <>
      <div className={`club-modal-cover club-modal-cover-${club.color || 'lime'}`}><span className="club-modal-symbol"><Icon name={club.icon || 'Lightbulb'} size={29} /></span><span className="club-modal-mark">STUDENT GROUP DETAILS</span><span className="club-modal-stars">✳</span></div>
      <div className="modal-main"><div className="modal-eyebrow">{club.category} <i /> {club.members ? `${club.members} MEMBERS` : 'SUBMIT A PROPOSAL'}</div><h2>{club.name}</h2><p className="modal-description">{club.description}</p><div className="club-modal-next"><span className="club-next-dot" /><span><small>NEXT MEETING</small><strong>{club.next}</strong></span></div><div className="modal-footer"><span className="modal-seat"><UsersRound size={15} />{club.members ? `${club.members} members` : 'Submit a group proposal for review'}</span><button className={`button${joined ? ' button-registered' : ' button-lime'}`} onClick={() => { onToggle(club); if (!joined && club.id !== 'new-club') showToast(`Your membership status for ${club.name} was updated.`); }}>{joined ? <><Check size={16} /> Joined</> : <>{club.id === 'new-club' ? 'Submit proposal' : 'Join group'} <ArrowRight size={15} /></>}</button></div></div>
    </>
  );
}

function NoticeModal({ item, onClose, origin }) {
  return <Modal onClose={onClose} origin={origin}><NoticeModalContent item={item} onClose={onClose} /></Modal>;
}

function NoticeModalContent({ item, onClose }) {
  return (
    <>
      <div className={`notice-modal-mark tone-${item.color}`}><Icon name={item.icon} size={22} /></div>
      <div className="modal-main notice-modal-main"><div className="modal-eyebrow">{item.category} <i /> {item.time}</div><h2>{item.title}</h2><p className="modal-description notice-modal-body">{item.body}</p><div className="notice-author"><span className="notice-author-avatar"><Icon name={item.icon} size={15} /></span><span><small>POSTED BY</small><strong>{item.author}</strong></span></div><div className="modal-footer"><span className="modal-seat">Campus announcement <span className="tiny-divider" /> Sample data</span><button className="button button-dark" onClick={onClose}>Close <Check size={15} /></button></div></div>
    </>
  );
}

function FeedbackModal({ onClose, showToast }) {
  const [category, setCategory] = useState('A feature idea');
  const [message, setMessage] = useState('');
  const handleSubmit = (event) => {
    event.preventDefault();
    onClose();
    showToast('Thank you for your feedback. Nothing is sent or stored in this demo.');
  };
  return (
    <Modal onClose={onClose}>
      <div className="feedback-modal-icon"><MessageSquareText size={22} /></div>
      <div className="modal-main feedback-modal-main"><div className="modal-eyebrow">STUDENT PORTAL FEEDBACK</div><h2>Submit feedback</h2><p className="modal-description">Send feedback about campus information, student services, events, or a technical issue.</p>
        <form onSubmit={handleSubmit} className="feedback-form"><label>THIS IS ABOUT<select value={category} onChange={(event) => setCategory(event.target.value)}><option>A feature idea</option><option>Campus information</option><option>An event or club</option><option>Something not working</option></select></label><label>YOUR NOTE<textarea value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Describe your feedback..." required rows={4} /></label><div className="modal-footer"><span className="modal-seat"><ShieldCheck size={14} /> Just a prototype — no data is sent</span><button className="button button-lime" type="submit" disabled={!message.trim()}>Submit feedback <Send size={15} /></button></div></form>
      </div>
    </Modal>
  );
}

function PostClubEventModal({ onClose, onPublish, leaderClubs = [] }) {
  const [clubId, setClubId] = useState(leaderClubs[0]?.id || '');
  const [title, setTitle] = useState('');
  const [venue, setVenue] = useState('');
  const [startsAt, setStartsAt] = useState(() => {
    const start = new Date();
    start.setDate(start.getDate() + 1);
    start.setHours(17, 0, 0, 0);
    return toDateTimeInputValue(start);
  });
  const [endsAt, setEndsAt] = useState(() => {
    const end = new Date();
    end.setDate(end.getDate() + 1);
    end.setHours(18, 0, 0, 0);
    return toDateTimeInputValue(end);
  });
  const [timeError, setTimeError] = useState('');
  const club = leaderClubs.find((item) => item.id === clubId);
  const minStart = toDateTimeInputValue(new Date());

  const handleStartChange = (value) => {
    setStartsAt(value);
    setTimeError('');
    if (value && endsAt && new Date(endsAt) <= new Date(value)) {
      const nextEnd = new Date(value);
      nextEnd.setHours(nextEnd.getHours() + 1);
      setEndsAt(toDateTimeInputValue(nextEnd));
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const start = new Date(startsAt);
    const end = new Date(endsAt);
    if (!club || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
      setTimeError('Choose an end time after the event starts.');
      return;
    }

    onPublish({
      id: `club-event-${Date.now()}`,
      clubId: club.id,
      title: title.trim(),
      category: 'Club event',
      summary: `A new event posted by ${club.name}.`,
      host: club.name,
      time: start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
      venue: venue.trim(),
      dayOffset: getDayOffsetForDate(start),
      duration: formatDuration(start, end),
      color: club.color,
      icon: club.icon,
      seats: 'Open to all',
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      postedAt: new Date().toISOString(),
    });
  };

  return (
    <Modal onClose={onClose}>
      <div className="feedback-modal-icon post-event-modal-icon"><CalendarDays size={22} /></div>
      <div className="modal-main feedback-modal-main">
        <div className="modal-eyebrow">CLUB EVENTS</div>
        <h2>Post a club event</h2>
        <p className="modal-description">Publish an event for a club assigned to this verified account. It will appear in the shared campus events list.</p>
        <form onSubmit={handleSubmit} className="feedback-form post-event-form">
          <label>CLUB / STUDENT GROUP<select value={clubId} onChange={(event) => setClubId(event.target.value)} required>{leaderClubs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>EVENT TITLE<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Event title" required maxLength={90} /></label>
          <div className="post-event-time-grid">
            <label>STARTS<input type="datetime-local" value={startsAt} min={minStart} onChange={(event) => handleStartChange(event.target.value)} required /></label>
            <label>ENDS<input type="datetime-local" value={endsAt} min={startsAt || minStart} onChange={(event) => { setEndsAt(event.target.value); setTimeError(''); }} required /></label>
          </div>
          {timeError && <p className="post-event-error" role="alert">{timeError}</p>}
          <label>LOCATION<input value={venue} onChange={(event) => setVenue(event.target.value)} placeholder="Building or campus location" required maxLength={100} /></label>
          <div className="modal-footer">
            <span className="modal-seat"><ShieldCheck size={14} /> Verified leader · shared event</span>
            <button className="button button-lime" type="submit">Publish event <ArrowRight size={15} /></button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

function PostedEventPopup({ event, onDismiss }) {
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  const dateLabel = start.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const endLabel = `${end.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} · ${end.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;

  return (
    <aside className="posted-event-popup" role="status" aria-live="polite">
      <span className="posted-event-popup-icon"><CalendarDays size={18} /></span>
      <div className="posted-event-popup-copy">
        <small>NEW CLUB EVENT</small>
        <strong>{event.title}</strong>
        <span>{event.host} · {dateLabel} · {event.time}</span>
        <span>{event.venue}</span>
        <em>Visible until {endLabel}</em>
      </div>
      <button className="icon-button posted-event-dismiss" onClick={onDismiss} aria-label="Dismiss this event notice"><X size={16} /></button>
    </aside>
  );
}

function Modal({ children, onClose, origin }) {
  const shellRef = useRef(null);
  const hasOrigin = Boolean(origin && origin.width > 0 && origin.height > 0 && typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function');

  useLayoutEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
    const computedPaddingRight = Number.parseFloat(window.getComputedStyle(document.body).paddingRight) || 0;
    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${computedPaddingRight + scrollbarWidth}px`;

    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPaddingRight;
    };
  }, []);

  useLayoutEffect(() => {
    const shell = shellRef.current;
    if (!shell || !hasOrigin || typeof shell.animate !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;

    const target = shell.getBoundingClientRect();
    if (!target.width || !target.height) return undefined;
    shell.getAnimations().forEach((animation) => animation.cancel());

    const translateX = origin.left - target.left;
    const translateY = origin.top - target.top;
    const scaleX = origin.width / target.width;
    const scaleY = origin.height / target.height;
    const finalRadius = window.getComputedStyle(shell).borderRadius;
    const animation = shell.animate([
      { transformOrigin: 'top left', transform: `translate3d(${translateX}px, ${translateY}px, 0) scale(${scaleX}, ${scaleY})`, borderRadius: origin.borderRadius || '14px', opacity: .94 },
      { transformOrigin: 'top left', transform: 'translate3d(0, 0, 0) scale(1, 1)', borderRadius: finalRadius, opacity: 1 },
    ], { duration: 620, easing: 'cubic-bezier(.22, .72, .2, 1)', fill: 'both' });

    return () => {
      animation.onfinish = null;
      if (animation.playState !== 'idle') animation.cancel();
    };
  }, [hasOrigin, origin]);

  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={shellRef} className={`modal-shell${hasOrigin ? ' modal-shell-origin' : ''}`} role="dialog" aria-modal="true">
        <button className="modal-close icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
        {children}
      </section>
    </div>
  );
}

function OriginCardExpansion({ modal, onClose, isClosing, closeAnimationDuration, animationRef, isRegistered, onRegister, showToast }) {
  const element = modal.origin?.element;
  const registerTarget = modal.type === 'event' && element?.isConnected
    ? element.querySelector('.event-card-footer') || element
    : null;
  const [phase, setPhase] = useState('opening');

  useLayoutEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
    const computedPaddingRight = Number.parseFloat(window.getComputedStyle(document.body).paddingRight) || 0;
    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${computedPaddingRight + scrollbarWidth}px`;
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPaddingRight;
    };
  }, []);

  useLayoutEffect(() => {
    if (!element?.isConnected) return undefined;
    const origin = modal.restoreOrigin?.width && modal.restoreOrigin?.height
      ? modal.restoreOrigin
      : modal.origin?.width && modal.origin?.height ? modal.origin : getCardRect(element);
    const openingOrigin = modal.origin?.width && modal.origin?.height ? modal.origin : origin;
    if (!origin?.width || !origin?.height || !openingOrigin?.width || !openingOrigin?.height) return undefined;

    const styleProperties = ['position', 'left', 'top', 'width', 'height', 'zIndex', 'maxHeight', 'maxWidth', 'overflow', 'minHeight', 'minWidth', 'transformOrigin'];
    const previousStyles = Object.fromEntries(styleProperties.map((property) => [property, element.style[property]]));
    const previousAttributes = Object.fromEntries(['role', 'aria-modal', 'aria-label', 'tabindex'].map((name) => [name, element.getAttribute(name)]));
    const transitionClasses = ['modal-shell', 'modal-shell-origin', 'origin-card-expanded', 'origin-card-expansion-opening', 'origin-card-expansion-open', 'origin-card-expansion-closing'];
    const originalClasses = new Map(transitionClasses.map((name) => [name, element.classList.contains(name)]));
    const sourceLayout = window.getComputedStyle(element);
    const placeholder = document.createElement('div');
    placeholder.className = 'origin-card-placeholder';
    placeholder.setAttribute('aria-hidden', 'true');
    placeholder.style.boxSizing = 'border-box';
    placeholder.style.width = `${origin.width}px`;
    placeholder.style.height = `${origin.height}px`;
    placeholder.style.borderRadius = sourceLayout.borderRadius;
    placeholder.style.margin = sourceLayout.margin;
    placeholder.style.flex = sourceLayout.flex;
    placeholder.style.gridColumn = sourceLayout.gridColumn;
    placeholder.style.gridRow = sourceLayout.gridRow;
    placeholder.style.alignSelf = sourceLayout.alignSelf;
    placeholder.style.justifySelf = sourceLayout.justifySelf;
    placeholder.style.minWidth = '0';
    placeholder.style.minHeight = '0';
    element.parentNode?.insertBefore(placeholder, element);

    const restoreSource = () => {
      element.getAnimations?.().forEach((animation) => animation.cancel());
      for (const property of styleProperties) element.style[property] = previousStyles[property];
      for (const [name, wasPresent] of originalClasses) element.classList.toggle(name, wasPresent);
      element.focus?.({ preventScroll: true });
      for (const [name, value] of Object.entries(previousAttributes)) {
        if (value === null) element.removeAttribute(name);
        else element.setAttribute(name, value);
      }
      placeholder.remove();
    };

    element.classList.add('modal-shell', 'modal-shell-origin', 'origin-card-expanded', 'origin-card-expansion-opening');
    element.setAttribute('role', 'dialog');
    element.setAttribute('aria-modal', 'true');
    element.setAttribute('aria-label', modal.item?.title || modal.item?.name || 'Details');
    element.setAttribute('tabindex', '-1');
    element.focus?.({ preventScroll: true });
    element.style.position = 'fixed';
    element.style.zIndex = '101';
    element.style.overflow = 'auto';
    element.style.minHeight = '0';
    element.style.minWidth = '0';
    element.style.maxWidth = 'none';

    const pagePadding = window.innerWidth <= 600 ? 12 : 24;
    const targetWidth = Math.max(1, Math.min(560, window.innerWidth - pagePadding * 2));
    const maxHeight = Math.max(1, Math.min(760, window.innerHeight - pagePadding * 2));
    element.style.width = `${targetWidth}px`;
    element.style.height = 'auto';
    element.style.left = `${(window.innerWidth - targetWidth) / 2}px`;
    element.style.top = '0px';
    element.style.maxHeight = `${maxHeight}px`;

    const minimumHeight = element.classList.contains('announcement-card') ? 260 : 350;
    const targetHeight = Math.max(Math.min(minimumHeight, maxHeight), Math.min(maxHeight, element.scrollHeight));
    const targetLeft = (window.innerWidth - targetWidth) / 2;
    const targetTop = (window.innerHeight - targetHeight) / 2;
    element.style.height = `${targetHeight}px`;
    element.style.left = `${targetLeft}px`;
    element.style.top = `${targetTop}px`;

    const focusCloseButton = () => {
      if (element.isConnected) element.querySelector(':scope > .origin-card-close')?.focus({ preventScroll: true });
    };
    const finalRadius = window.getComputedStyle(element).borderRadius;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || typeof element.animate !== 'function') {
      animationRef.current = null;
      setPhase('open');
      window.requestAnimationFrame(focusCloseButton);
      return restoreSource;
    }

    const translateX = openingOrigin.left - targetLeft;
    const translateY = openingOrigin.top - targetTop;
    const scaleX = openingOrigin.width / targetWidth;
    const scaleY = openingOrigin.height / targetHeight;
    const animation = element.animate([
      { transformOrigin: 'top left', transform: `translate3d(${translateX}px, ${translateY}px, 0) scale(${scaleX}, ${scaleY})`, borderRadius: openingOrigin.borderRadius || '14px', opacity: 1 },
      { transformOrigin: 'top left', transform: 'translate3d(0, 0, 0) scale(1, 1)', borderRadius: finalRadius, opacity: 1 },
    ], { duration: 620, easing: 'cubic-bezier(.22, .72, .2, 1)', fill: 'both' });
    animationRef.current = animation;
    animation.onfinish = () => {
      setPhase('open');
      window.requestAnimationFrame(focusCloseButton);
    };

    return () => {
      animation.onfinish = null;
      if (animationRef.current === animation) animationRef.current = null;
      restoreSource();
    };
  }, [animationRef, element, modal.item, modal.origin, modal.restoreOrigin]);

  useLayoutEffect(() => {
    if (!element?.isConnected) return;
    element.classList.toggle('origin-card-expansion-opening', phase === 'opening' && !isClosing);
    element.classList.toggle('origin-card-expansion-open', phase === 'open' && !isClosing);
    element.classList.toggle('origin-card-expansion-closing', isClosing);
  }, [element, isClosing, phase]);

  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const registerEvent = (event) => {
    event.stopPropagation();
    if (isRegistered) {
      showToast('You are already registered for this event.');
      return;
    }
    onRegister(modal.item);
    showToast('Registration saved in this demo.');
  };

  return (
    <>
      <div className="modal-backdrop modal-backdrop-origin" style={isClosing ? { animationDuration: `${closeAnimationDuration}ms` } : undefined} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }} />
      {element?.isConnected && createPortal(
        <button className="modal-close icon-button origin-card-close" type="button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>,
        element,
      )}
      {registerTarget && createPortal(
        <button className={`button origin-card-register${isRegistered ? ' button-registered' : ' button-lime'}`} type="button" onClick={registerEvent}>
          {isRegistered ? <><Check size={16} /> Registered</> : <>Register for event <ArrowRight size={15} /></>}
        </button>,
        registerTarget,
      )}
    </>
  );
}

function CampusTwinWorkspace({ user, authConfigured, onSignOut, developerMode = false, onExitDeveloperMode }) {
  const displayName = getUserDisplayName(user);
  const userInitials = getUserInitials(displayName);
  const [activePage, setActivePage] = useState('overview');
  const [isPageTransitionSettled, setIsPageTransitionSettled] = useState(false);
  const [searchValue, setSearchValue] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [modal, setModal] = useState(null);
  const [isModalClosing, setIsModalClosing] = useState(false);
  const [toast, setToast] = useState('');
  const [clubsJoined, setClubsJoined] = useStoredSet(getScopedStorageKey('campustwin-joined-clubs', user), ['first-principles']);
  const [registeredEvents, setRegisteredEvents] = useStoredSet(getScopedStorageKey('campustwin-registered-events', user), []);
  const [readAnnouncements, setReadAnnouncements] = useStoredSet(getScopedStorageKey('campustwin-read-notices', user), ['open-studio']);
  const [roleMode, setRoleMode] = useStoredValue(getScopedStorageKey('campustwin-role-mode', user), 'student', ['student', 'class-representative']);
  const [completedClassTasks, setCompletedClassTasks] = useStoredSet(getScopedStorageKey('campustwin-completed-class-tasks', user), []);
  const [localClassUpdates, setLocalClassUpdates] = useStoredList(getScopedStorageKey('campustwin-class-updates', user), [], normalizeLocalClassUpdates);
  const [seenClassUpdates, setSeenClassUpdates] = useStoredSet(getScopedStorageKey('campustwin-seen-class-updates', user), defaultClassUpdates.map((item) => item.id));
  const [portalContentState, setPortalContentState] = useState(() => ({
    records: [],
    mode: user?.id && !developerMode && authConfigured ? 'loading' : 'demo',
  }));
  const [adminPreviewState, setAdminPreviewState] = useState(() => developerMode ? createAdminPreviewState() : null);
  const portalContentRecords = portalContentState.records;
  const allowPortalDefaults = portalContentState.mode === 'demo';
  const [adminConsoleData, setAdminConsoleData] = useState({ userId: null, isAdmin: false, isReady: false, loading: true, error: '', ownRequests: [], contentRecords: [], leaderRequests: [], leaderAssignments: [], leaderTransfers: [], leaderEvents: [], adminRequests: [], auditLog: [], userSummaries: {} });
  const [leaderAccess, setLeaderAccess] = useState(() => ({
    userId: user?.id && !developerMode && isSupabaseConfigured ? user.id : null,
    assignments: [],
    incomingTransfers: [],
    outgoingTransfers: [],
    loading: Boolean(user?.id && !developerMode && isSupabaseConfigured),
    error: '',
  }));
  const [sharedClubEvents, setSharedClubEvents] = useState([]);
  const [activeEventNotice, setActiveEventNotice] = useState(null);
  const [clockNow, setClockNow] = useState(Date.now());
  const [modalCloseAnimationDuration, setModalCloseAnimationDuration] = useState(240);
  const searchWrapRef = useRef(null);
  const originCardAnimationRef = useRef(null);
  const toastTimeoutRef = useRef(null);
  const modalCloseTimerRef = useRef(null);
  const modalCloseLockRef = useRef(false);
  const leaderAccessRequestRef = useRef(0);
  const portalContentRequestRef = useRef(0);
  const adminSnapshotRequestRef = useRef(0);
  const leaderAccessUserId = user?.id && !developerMode && isSupabaseConfigured ? user.id : null;
  const adminAccessUserId = user?.id && !developerMode && isSupabaseConfigured ? user.id : null;
  const currentAdminConsole = adminConsoleData.userId === adminAccessUserId
    ? adminConsoleData
    : { ...adminConsoleData, userId: adminAccessUserId, isAdmin: false, isReady: false, loading: Boolean(adminAccessUserId), error: '', ownRequests: [], contentRecords: [], leaderRequests: [], leaderAssignments: [], leaderTransfers: [], leaderEvents: [], adminRequests: [], auditLog: [], userSummaries: {} };
  const isAdmin = Boolean(adminAccessUserId && currentAdminConsole.isAdmin && currentAdminConsole.isReady);
  const campusEvents = useMemo(() => mergeAdminContent(defaultEvents, portalContentRecords, 'event', allowPortalDefaults), [allowPortalDefaults, portalContentRecords]);
  const campusClubs = useMemo(() => mergeAdminContent(defaultClubs, portalContentRecords, 'club', allowPortalDefaults), [allowPortalDefaults, portalContentRecords]);
  const campusAnnouncements = useMemo(() => mergeAdminContent(defaultAnnouncements, portalContentRecords, 'announcement', allowPortalDefaults), [allowPortalDefaults, portalContentRecords]);
  const campusDirectory = useMemo(() => mergeAdminContent(defaultDirectory, portalContentRecords, 'directory', allowPortalDefaults), [allowPortalDefaults, portalContentRecords]);
  const campusDeadlines = useMemo(() => mergeAdminContent(defaultClassDeadlines, portalContentRecords, 'deadline', allowPortalDefaults), [allowPortalDefaults, portalContentRecords]);
  const campusClassUpdates = useMemo(() => [
    ...normalizeLocalClassUpdates(localClassUpdates),
    ...mergeAdminContent(defaultClassUpdates, portalContentRecords, 'class_update', allowPortalDefaults),
  ], [allowPortalDefaults, localClassUpdates, portalContentRecords]);
  const currentLeaderAccess = leaderAccess.userId === leaderAccessUserId
    ? leaderAccess
    : {
      userId: leaderAccessUserId,
      assignments: [],
      incomingTransfers: [],
      outgoingTransfers: [],
      loading: Boolean(leaderAccessUserId),
      error: '',
    };
  const hasVerifiedLeaderAccess = Boolean(leaderAccessUserId)
    && !currentLeaderAccess.error
    && currentLeaderAccess.assignments.length > 0;

  const refreshLeaderAccess = useCallback(async () => {
    const requestId = ++leaderAccessRequestRef.current;
    if (!user?.id || developerMode || !isSupabaseConfigured) {
      if (requestId !== leaderAccessRequestRef.current) return;
      setLeaderAccess({ userId: null, assignments: [], incomingTransfers: [], outgoingTransfers: [], loading: false, error: '' });
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      if (requestId !== leaderAccessRequestRef.current) return;
      setLeaderAccess({ userId: user.id, assignments: [], incomingTransfers: [], outgoingTransfers: [], loading: false, error: 'Secure leader access storage is unavailable.' });
      return;
    }

    setLeaderAccess((current) => ({
      userId: user.id,
      assignments: current.userId === user.id ? current.assignments : [],
      incomingTransfers: current.userId === user.id ? current.incomingTransfers : [],
      outgoingTransfers: current.userId === user.id ? current.outgoingTransfers : [],
      loading: true,
      error: '',
    }));
    try {
      const transferColumns = 'id, club_id, club_name, from_user_id, to_user_id, recipient_email, status, created_at';
      const [assignmentsResult, incomingResult, outgoingResult] = await Promise.all([
        client.from(CLUB_LEADER_ASSIGNMENTS_TABLE)
          .select('club_id, club_name, leader_user_id, first_verified_at, updated_at')
          .eq('leader_user_id', user.id)
          .order('club_name'),
        client.from(CLUB_LEADER_TRANSFERS_TABLE)
          .select(transferColumns)
          .eq('to_user_id', user.id)
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
        client.from(CLUB_LEADER_TRANSFERS_TABLE)
          .select(transferColumns)
          .eq('from_user_id', user.id)
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
      ]);
      if (requestId !== leaderAccessRequestRef.current) return;
      const error = assignmentsResult.error || incomingResult.error || outgoingResult.error;
      if (error) {
        const schemaMissing = ['42P01', 'PGRST202', 'PGRST205'].includes(error.code)
          || /campustwin_club_leader_(assignments|transfers).*(not found|does not exist)|schema cache/i.test(error.message || '');
        setLeaderAccess({
          userId: user.id,
          assignments: [],
          incomingTransfers: [],
          outgoingTransfers: [],
          loading: false,
          error: schemaMissing
            ? 'Verified leader access is not connected yet. A maintainer must apply the Club Leader access migration after the request migration.'
            : 'Could not confirm leader access. The profile and leader actions remain locked until access can be checked.',
        });
        return;
      }
      setLeaderAccess({
        userId: user.id,
        assignments: Array.isArray(assignmentsResult.data) ? assignmentsResult.data : [],
        incomingTransfers: Array.isArray(incomingResult.data) ? incomingResult.data : [],
        outgoingTransfers: Array.isArray(outgoingResult.data) ? outgoingResult.data : [],
        loading: false,
        error: '',
      });
    } catch {
      if (requestId !== leaderAccessRequestRef.current) return;
      setLeaderAccess({ userId: user.id, assignments: [], incomingTransfers: [], outgoingTransfers: [], loading: false, error: 'Could not confirm leader access. The profile and leader actions remain locked until access can be checked.' });
    }
  }, [developerMode, user?.id]);

  const refreshPortalContent = useCallback(async () => {
    const requestId = ++portalContentRequestRef.current;
    if (!user?.id || developerMode || !isSupabaseConfigured) {
      if (requestId === portalContentRequestRef.current) setPortalContentState({ records: [], mode: 'demo' });
      return { data: [], error: null };
    }
    const client = getSupabaseClient();
    if (!client) {
      if (requestId === portalContentRequestRef.current) setPortalContentState({ records: [], mode: 'unavailable' });
      return { data: [], error: { message: 'Shared CampusTwin content storage is unavailable.' } };
    }
    try {
      const result = await loadPublicContent(client);
      if (requestId === portalContentRequestRef.current) {
        setPortalContentState(result.error
          ? { records: [], mode: 'unavailable' }
          : { records: result.data, mode: 'shared' });
      }
      return result;
    } catch {
      if (requestId === portalContentRequestRef.current) setPortalContentState({ records: [], mode: 'unavailable' });
      return { data: [], error: { message: 'Shared campus content could not be refreshed.' } };
    }
  }, [developerMode, user?.id]);

  const refreshAdminConsole = useCallback(async () => {
    const requestId = ++adminSnapshotRequestRef.current;
    if (!user?.id || developerMode || !isSupabaseConfigured) {
      if (requestId === adminSnapshotRequestRef.current) {
        setAdminConsoleData({ userId: null, isAdmin: false, isReady: false, loading: false, error: '', ownRequests: [], contentRecords: [], leaderRequests: [], leaderAssignments: [], leaderTransfers: [], leaderEvents: [], adminRequests: [], auditLog: [], userSummaries: {} });
      }
      return null;
    }
    const client = getSupabaseClient();
    if (!client) {
      setAdminConsoleData({ userId: user.id, isAdmin: false, isReady: false, loading: false, error: 'Secure CampusTwin administrator storage is unavailable.', ownRequests: [], contentRecords: [], leaderRequests: [], leaderAssignments: [], leaderTransfers: [], leaderEvents: [], adminRequests: [], auditLog: [], userSummaries: {} });
      return null;
    }
    setAdminConsoleData((current) => current.userId === user.id
      ? { ...current, loading: true, error: '' }
      : { userId: user.id, isAdmin: false, isReady: false, loading: true, error: '', ownRequests: [], contentRecords: [], leaderRequests: [], leaderAssignments: [], leaderTransfers: [], leaderEvents: [], adminRequests: [], auditLog: [], userSummaries: {} });
    try {
      const snapshot = await loadAdminSnapshot(client, user.id);
      if (requestId === adminSnapshotRequestRef.current) {
        setAdminConsoleData({ userId: user.id, ...snapshot, loading: false });
      }
      return snapshot;
    } catch {
      const snapshot = { isAdmin: false, isReady: false, error: 'Secure administrator data could not be loaded. Access stays locked until the database confirms the current role.', ownRequests: [], contentRecords: [], leaderRequests: [], leaderAssignments: [], leaderTransfers: [], leaderEvents: [], adminRequests: [], auditLog: [], userSummaries: {} };
      if (requestId === adminSnapshotRequestRef.current) setAdminConsoleData({ userId: user.id, ...snapshot, loading: false });
      return snapshot;
    }
  }, [developerMode, user?.id]);

  const refreshSharedClubEvents = useCallback(async () => {
    if (!user?.id || developerMode || !isSupabaseConfigured) {
      setSharedClubEvents([]);
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      setSharedClubEvents([]);
      return;
    }
    try {
      const columns = 'id, club_id, club_name, title, venue, starts_at, ends_at, created_at';
      let result = await client.from(CLUB_EVENTS_TABLE)
        .select(`${columns}, is_published`)
        .eq('is_published', true)
        .gt('ends_at', new Date().toISOString())
        .order('starts_at');
      if (result.error && /is_published|schema cache/i.test(result.error.message || '')) {
        result = await client.from(CLUB_EVENTS_TABLE)
          .select(columns)
          .gt('ends_at', new Date().toISOString())
          .order('starts_at');
      }
      setSharedClubEvents(!result.error && Array.isArray(result.data) ? result.data.map((row) => mapSharedClubEvent(row, campusClubs)) : []);
    } catch {
      setSharedClubEvents([]);
    }
  }, [campusClubs, developerMode, user?.id]);

  useEffect(() => { refreshLeaderAccess(); }, [refreshLeaderAccess]);
  useEffect(() => { refreshSharedClubEvents(); }, [refreshSharedClubEvents]);
  useEffect(() => { refreshAdminConsole(); }, [refreshAdminConsole]);
  useEffect(() => {
    refreshPortalContent();
    if (!user?.id || developerMode || !isSupabaseConfigured) return undefined;
    const refreshWhenVisible = () => { if (document.visibilityState === 'visible') refreshPortalContent(); };
    const interval = window.setInterval(refreshPortalContent, 90000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [developerMode, refreshPortalContent, user?.id]);

  const showModal = useCallback((nextModal) => {
    originCardAnimationRef.current?.cancel();
    originCardAnimationRef.current = null;
    document.querySelector('.modal-shell')?.getAnimations?.().forEach((animation) => animation.cancel());
    window.clearTimeout(modalCloseTimerRef.current);
    modalCloseTimerRef.current = null;
    modalCloseLockRef.current = false;
    setIsModalClosing(false);

    let modalToShow = nextModal;
    const originElement = nextModal?.origin?.element;
    if (originElement) {
      originElement.closest('.page-transition')?.classList.add('page-transition-settled');
      setIsPageTransitionSettled(true);
      const measuredOrigin = originElement.isConnected ? getCardRect(originElement) : null;
      if (measuredOrigin?.width && measuredOrigin?.height) modalToShow = { ...nextModal, restoreOrigin: measuredOrigin };
    }
    setModal(modalToShow);
  }, []);

  const closeModal = useCallback(() => {
    if (!modal || modalCloseLockRef.current) return;
    const shell = document.querySelector('.modal-shell');
    const originElement = modal.origin?.element;
    const isExpandedSource = Boolean(originElement?.classList.contains('origin-card-expanded'));

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      shell?.getAnimations?.().forEach((animation) => animation.cancel());
      originCardAnimationRef.current = null;
      setModal(null);
      setIsModalClosing(false);
      return;
    }

    let closeDelay = 260;
    let closeAnimationDuration = 240;
    let closeAnimation = null;
    const sourceAnimation = isExpandedSource ? originCardAnimationRef.current : null;
    const originPlaceholder = isExpandedSource && originElement?.previousElementSibling?.classList.contains('origin-card-placeholder')
      ? originElement.previousElementSibling
      : null;
    const measuredOrigin = originPlaceholder ? getCardRect(originPlaceholder) : originElement?.isConnected ? getCardRect(originElement) : null;
    const restoreOrigin = modal.restoreOrigin || modal.origin;
    // The live placeholder can move after opening; use it as the fallback target instead of a stale rect snapshot.
    const currentOrigin = isExpandedSource
      ? { ...(measuredOrigin || restoreOrigin || modal.origin), borderRadius: measuredOrigin?.borderRadius || restoreOrigin?.borderRadius || modal.origin?.borderRadius || '14px' }
      : measuredOrigin || modal.origin;
    const originMatchesOpening = isExpandedSource && modal.origin && currentOrigin
      && ['left', 'top', 'width', 'height'].every((key) => Math.abs(currentOrigin[key] - modal.origin[key]) < 0.5)
      && (!currentOrigin.borderRadius || !modal.origin.borderRadius || currentOrigin.borderRadius === modal.origin.borderRadius);

    if (sourceAnimation && sourceAnimation.playState !== 'idle' && typeof sourceAnimation.reverse === 'function' && originMatchesOpening) {
      const rawCurrentTime = sourceAnimation.currentTime;
      const currentTime = typeof rawCurrentTime === 'number' ? rawCurrentTime : Number.NaN;
      const playbackRate = Math.abs(sourceAnimation.playbackRate) || 1;
      const animationDuration = Number(sourceAnimation.effect?.getTiming?.().duration);
      const reverseDuration = Number.isFinite(currentTime)
        ? Math.max(0, currentTime) / playbackRate
        : Number.isFinite(animationDuration) ? animationDuration / playbackRate : 620;
      sourceAnimation.onfinish = null;
      sourceAnimation.reverse();
      closeAnimation = sourceAnimation;
      closeAnimationDuration = reverseDuration;
      closeDelay = reverseDuration + 30;
    } else if (shell?.animate && modal.origin?.width && modal.origin?.height) {
      const currentRect = shell.getBoundingClientRect();
      const currentStyle = window.getComputedStyle(shell);
      const currentRadius = currentStyle.borderRadius;
      const parsedOpacity = Number.parseFloat(currentStyle.opacity);
      const currentOpacity = Number.isFinite(parsedOpacity) ? parsedOpacity : 1;
      shell.getAnimations().forEach((animation) => animation.cancel());
      if (isExpandedSource) originCardAnimationRef.current = null;
      const layoutRect = shell.getBoundingClientRect();
      if (layoutRect.width && layoutRect.height) {
        const translateX = currentOrigin.left - layoutRect.left;
        const translateY = currentOrigin.top - layoutRect.top;
        const scaleX = currentOrigin.width / layoutRect.width;
        const scaleY = currentOrigin.height / layoutRect.height;
        const startX = currentRect.left - layoutRect.left;
        const startY = currentRect.top - layoutRect.top;
        const startScaleX = currentRect.width / layoutRect.width;
        const startScaleY = currentRect.height / layoutRect.height;
        const originRadius = currentOrigin.borderRadius || '14px';
        closeAnimationDuration = 520;
        closeAnimation = shell.animate([
          { transformOrigin: 'top left', transform: `translate3d(${startX}px, ${startY}px, 0) scale(${startScaleX}, ${startScaleY})`, borderRadius: currentRadius, opacity: currentOpacity },
          { offset: .82, transformOrigin: 'top left', transform: `translate3d(${translateX}px, ${translateY}px, 0) scale(${scaleX}, ${scaleY})`, borderRadius: originRadius, opacity: isExpandedSource ? currentOpacity : .98 },
          { transformOrigin: 'top left', transform: `translate3d(${translateX}px, ${translateY}px, 0) scale(${scaleX}, ${scaleY})`, borderRadius: originRadius, opacity: isExpandedSource ? currentOpacity : 0 },
        ], { duration: closeAnimationDuration, easing: 'cubic-bezier(.38, 0, .22, 1)', fill: 'both' });
        closeDelay = closeAnimationDuration + 30;
      }
    } else {
      shell?.getAnimations?.().forEach((animation) => animation.cancel());
      originCardAnimationRef.current = null;
    }

    modalCloseLockRef.current = true;
    setModalCloseAnimationDuration(closeAnimationDuration);
    setIsModalClosing(true);
    const finishModalClose = () => {
      if (!modalCloseLockRef.current) return;
      setModal(null);
      setIsModalClosing(false);
      modalCloseLockRef.current = false;
      modalCloseTimerRef.current = null;
    };
    if (closeAnimation?.finished && typeof closeAnimation.finished.then === 'function') {
      closeAnimation.finished.then(() => {
        if (modalCloseLockRef.current) modalCloseTimerRef.current = window.setTimeout(finishModalClose, 30);
      }).catch(() => {});
    } else {
      modalCloseTimerRef.current = window.setTimeout(finishModalClose, closeDelay);
    }
  }, [modal]);

  const eventList = useMemo(() => {
    const liveSharedEvents = developerMode
      ? (adminPreviewState?.leaderEvents || [])
        .filter((event) => event.is_published && Number.isFinite(Date.parse(event.ends_at)) && Date.parse(event.ends_at) > clockNow)
        .map((event) => mapSharedClubEvent({
          id: event.id,
          club_id: event.club_id,
          club_name: event.club_name,
          title: event.title,
          venue: event.venue,
          starts_at: event.starts_at,
          ends_at: event.ends_at,
          created_at: event.created_at,
        }, campusClubs))
      : sharedClubEvents.filter((event) => Number.isFinite(Date.parse(event.endsAt)) && Date.parse(event.endsAt) > clockNow);
    return [...campusEvents, ...liveSharedEvents].sort((first, second) => getEventStartTimestamp(first) - getEventStartTimestamp(second));
  }, [adminPreviewState?.leaderEvents, campusClubs, campusEvents, clockNow, developerMode, sharedClubEvents]);
  const unreadCount = campusAnnouncements.filter((item) => !readAnnouncements.has(item.id)).length;
  const unreadClassUpdates = roleMode === 'student' ? campusClassUpdates.filter((item) => !seenClassUpdates.has(item.id)) : [];
  const unreadClassUpdateIds = new Set(unreadClassUpdates.map((item) => item.id));
  const notificationCount = unreadCount + unreadClassUpdates.length;
  const searchResults = useMemo(() => {
    const query = searchValue.trim().toLowerCase();
    if (!query) return [];
    const isLocalPreview = developerMode || !authConfigured;
    const leaderResult = hasVerifiedLeaderAccess
      ? { id: 'club-leader-profile', title: 'Club leader profile', detail: 'Manage verified club access, transfer ownership to another account, and publish events for assigned clubs.', type: 'leaderProfile', typeLabel: 'Verified leader access', icon: 'ShieldCheck', color: 'lime' }
      : { id: 'club-leader-application', title: 'Club leader application', detail: isLocalPreview ? 'Try a browser-only application; the verified profile and event posting stay locked.' : 'Apply for first-time in-person administrator verification, check status messages, or accept a web ownership invitation.', type: 'leaderApplication', typeLabel: isLocalPreview ? 'Application · local preview only' : 'Application · administrator verification', icon: 'ShieldCheck', color: 'lime' };
    const adminPreviewResult = developerMode ? {
      id: 'admin-profile-preview',
      title: 'Administrator profile preview',
      detail: 'Explore sample campus content, Club Leader review, moderation, and change history. Local-only; real permissions and admin transfer stay locked.',
      type: 'adminPreview',
      typeLabel: 'Admin preview · no permissions',
      icon: 'ShieldCheck',
      color: 'lime',
    } : null;
    const allResults = [
      ...(adminPreviewResult ? [adminPreviewResult] : []),
      leaderResult,
      ...eventList.map((item) => ({ id: item.id, title: item.title, detail: item.summary, type: 'event', typeLabel: `Event · ${item.category}`, icon: item.icon, color: item.color, item })),
      ...campusClubs.map((item) => ({ id: item.id, title: item.name, detail: `${item.category} ${item.description}`, type: 'club', typeLabel: `Community · ${item.category}`, icon: item.icon, color: item.color, item })),
      ...campusDirectory.map((item) => ({ id: item.id, title: item.name, detail: `${item.category} ${item.detail}`, type: 'directory', typeLabel: `Directory · ${item.category}`, icon: item.icon, color: item.color, item })),
      ...campusAnnouncements.map((item) => ({ id: item.id, title: item.title, detail: `${item.category} ${item.body}`, type: 'notice', typeLabel: `Announcement · ${item.category}`, icon: item.icon, color: item.color, item })),
    ];
    return allResults.filter((item) => `${item.title} ${item.detail}`.toLowerCase().includes(query)).slice(0, 6);
  }, [authConfigured, campusAnnouncements, campusClubs, campusDirectory, developerMode, eventList, hasVerifiedLeaderAccess, searchValue]);

  const showToast = useCallback((message) => {
    setToast(message);
    window.clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = window.setTimeout(() => setToast(''), 3400);
  }, []);
  const runLeaderTransferAction = useCallback(async (functionName, args, requiresCurrentLeader = false) => {
    if (!user?.id || developerMode || !isSupabaseConfigured) {
      return { error: { message: 'Sign in to a regular CampusTwin account to transfer verified ownership.' } };
    }
    if (requiresCurrentLeader && !hasVerifiedLeaderAccess) {
      return { error: { message: 'Only the current verified Club Leader can transfer ownership.' } };
    }
    const client = getSupabaseClient();
    if (!client) return { error: { message: 'Secure Club Leader transfer storage is unavailable.' } };
    try {
      const result = await client.rpc(functionName, args);
      if (!result.error) await refreshLeaderAccess();
      return result;
    } catch {
      return { error: { message: 'The transfer could not be completed. Check your connection and try again.' } };
    }
  }, [developerMode, hasVerifiedLeaderAccess, refreshLeaderAccess, user?.id]);
  const requestLeaderTransfer = useCallback((clubId, email) => runLeaderTransferAction(
    'campustwin_request_club_leader_transfer',
    { p_club_id: clubId, p_recipient_email: email },
    true,
  ), [runLeaderTransferAction]);
  const acceptLeaderTransfer = useCallback((transferId) => runLeaderTransferAction(
    'campustwin_accept_club_leader_transfer',
    { p_transfer_id: transferId },
  ), [runLeaderTransferAction]);
  const declineLeaderTransfer = useCallback((transferId) => runLeaderTransferAction(
    'campustwin_decline_club_leader_transfer',
    { p_transfer_id: transferId },
  ), [runLeaderTransferAction]);
  const cancelLeaderTransfer = useCallback((transferId) => runLeaderTransferAction(
    'campustwin_cancel_club_leader_transfer',
    { p_transfer_id: transferId },
    true,
  ), [runLeaderTransferAction]);
  const signOut = useCallback(async () => {
    if (!onSignOut) return;
    const { error } = await onSignOut();
    if (error) showToast(`Sign out failed: ${error.message}`);
  }, [onSignOut, showToast]);

  useEffect(() => () => {
    window.clearTimeout(toastTimeoutRef.current);
    window.clearTimeout(modalCloseTimerRef.current);
  }, []);

  useEffect(() => {
    const endTimes = [
      ...sharedClubEvents.map((event) => Date.parse(event.endsAt)),
      ...campusClassUpdates.map((item) => getClassPinExpiry(item)),
    ].filter((endTime) => Number.isFinite(endTime) && endTime > clockNow);
    if (!endTimes.length) return undefined;
    const nextEndTime = Math.min(...endTimes);
    const timer = window.setTimeout(() => setClockNow(Date.now()), Math.min(nextEndTime - clockNow, 2147483647));
    return () => window.clearTimeout(timer);
  }, [campusClassUpdates, sharedClubEvents, clockNow]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(event.target)) setSearchOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const navigate = useCallback((page) => {
    let targetPage = page;
    if (page === 'leaderProfile' && !hasVerifiedLeaderAccess) targetPage = 'leaderApplication';
    if (page === 'adminConsole' && !isAdmin && !developerMode) targetPage = user?.id ? 'adminRequest' : 'overview';
    if (page === 'adminRequest' && (developerMode || !user?.id)) targetPage = 'overview';
    if (page === 'adminRequest' && isAdmin) targetPage = 'adminConsole';
    const isPageChange = activePage !== targetPage;
    if (isPageChange) setIsPageTransitionSettled(false);
    setActivePage(targetPage);
    setIsMobileNavOpen(false);
    setIsNotificationsOpen(false);
    setSearchOpen(false);
    setSearchValue('');
    if (isPageChange) {
      const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      window.scrollTo({ top: 0, behavior });
    }
  }, [activePage, developerMode, hasVerifiedLeaderAccess, isAdmin, user?.id]);

  useEffect(() => {
    if (activePage === 'leaderProfile' && !currentLeaderAccess.loading && !hasVerifiedLeaderAccess) navigate('leaderApplication');
  }, [activePage, currentLeaderAccess.loading, hasVerifiedLeaderAccess, navigate]);
  useEffect(() => {
    if (activePage === 'adminConsole' && !developerMode && !currentAdminConsole.loading && !isAdmin) navigate('overview');
    else if (activePage === 'adminRequest' && isAdmin) navigate('adminConsole');
  }, [activePage, currentAdminConsole.loading, developerMode, isAdmin, navigate]);

  const restartPreview = useCallback(() => {
    originCardAnimationRef.current?.cancel();
    originCardAnimationRef.current = null;
    document.querySelector('.modal-shell')?.getAnimations?.().forEach((animation) => animation.cancel());
    window.clearTimeout(modalCloseTimerRef.current);
    modalCloseTimerRef.current = null;
    modalCloseLockRef.current = false;
    setModal(null);
    setIsModalClosing(false);
    setIsNotificationsOpen(false);
    setIsMobileNavOpen(false);
    setSearchOpen(false);
    setSearchValue('');
    setActivePage('overview');
    setIsPageTransitionSettled(false);
    setRoleMode('student');
    window.scrollTo({ top: 0, behavior: 'auto' });
    showToast('Back at the start. Your saved preview data stays in this browser.');
  }, [setRoleMode, showToast]);

  const setNoticeRead = useCallback((id) => {
    setReadAnnouncements((current) => new Set([...current, id]));
  }, [setReadAnnouncements]);

  const markAllRead = useCallback(() => {
    setReadAnnouncements(new Set(campusAnnouncements.map((item) => item.id)));
    showToast('All announcements have been marked as read.');
  }, [campusAnnouncements, setReadAnnouncements, showToast]);

  const markAllClassUpdatesRead = useCallback(() => {
    setSeenClassUpdates((current) => new Set([...current, ...campusClassUpdates.map((item) => item.id)]));
  }, [campusClassUpdates, setSeenClassUpdates]);

  const markAllNotificationsRead = useCallback(() => {
    setReadAnnouncements(new Set(campusAnnouncements.map((item) => item.id)));
    markAllClassUpdatesRead();
    showToast('All updates have been marked as read.');
  }, [campusAnnouncements, markAllClassUpdatesRead, setReadAnnouncements, showToast]);

  const toggleRegistration = useCallback((event) => {
    setRegisteredEvents((current) => {
      const next = new Set(current);
      if (next.has(event.id)) next.delete(event.id);
      else next.add(event.id);
      return next;
    });
  }, [setRegisteredEvents]);

  const toggleClassTask = useCallback((taskId) => {
    setCompletedClassTasks((current) => {
      const next = new Set(current);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }, [setCompletedClassTasks]);

  const toggleClub = useCallback((club) => {
    if (club.id === 'new-club') {
      showModal({ type: 'feedback' });
      return;
    }
    setClubsJoined((current) => {
      const next = new Set(current);
      if (next.has(club.id)) next.delete(club.id);
      else next.add(club.id);
      return next;
    });
  }, [setClubsJoined, showModal]);

  const openNotice = useCallback((item, origin) => {
    setIsNotificationsOpen(false);
    if (!item) {
      navigate('announcements');
      return;
    }
    setNoticeRead(item.id);
    showModal({ type: 'notice', item, origin });
  }, [navigate, setNoticeRead, showModal]);

  const chooseSearchResult = useCallback((result) => {
    const targetPage = result.type === 'adminPreview' ? 'adminConsole'
      : result.type === 'leaderProfile'
        ? hasVerifiedLeaderAccess ? 'leaderProfile' : 'leaderApplication'
      : result.type === 'leaderApplication' ? 'leaderApplication'
        : result.type === 'notice' ? 'announcements'
          : result.type === 'event' ? 'events'
            : result.type === 'club' ? 'clubs' : 'directory';
    setSearchOpen(false);
    setSearchValue('');
    if (activePage !== targetPage) setIsPageTransitionSettled(false);
    setActivePage(targetPage);
    setIsMobileNavOpen(false);
    setIsNotificationsOpen(false);
    if (result.type === 'event') showModal({ type: 'event', item: result.item });
    if (result.type === 'club') showModal({ type: 'club', item: result.item });
    if (result.type === 'notice') {
      setNoticeRead(result.id);
      showModal({ type: 'notice', item: result.item });
    }
    const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    window.scrollTo({ top: 0, behavior });
  }, [activePage, hasVerifiedLeaderAccess, setNoticeRead, showModal]);

  const openLeaderArea = useCallback(() => navigate(hasVerifiedLeaderAccess ? 'leaderProfile' : 'leaderApplication'), [hasVerifiedLeaderAccess, navigate]);
  const openAdminArea = useCallback(() => navigate(developerMode ? 'adminConsole' : isAdmin ? 'adminConsole' : 'adminRequest'), [developerMode, isAdmin, navigate]);
  const openFeedback = useCallback(() => showModal({ type: 'feedback' }), [showModal]);
  const openEvent = useCallback((event, origin) => showModal({ type: 'event', item: event, origin }), [showModal]);
  const openClub = useCallback((club, origin) => showModal({ type: 'club', item: club, origin }), [showModal]);
  const openPostEvent = useCallback(() => {
    if (developerMode || !hasVerifiedLeaderAccess) {
      showToast('Club event publishing is available only to a currently verified Club Leader.');
      return;
    }
    showModal({ type: 'post-event' });
  }, [developerMode, hasVerifiedLeaderAccess, showModal, showToast]);
  const openPostClassUpdate = useCallback(() => showModal({ type: 'class-update' }), [showModal]);
  const publishClassUpdate = useCallback((update) => {
    if (roleMode !== 'class-representative') {
      showToast('Only the class representative can post updates in this preview.');
      return;
    }

    if (update.pinnedUntil) {
      const expiry = getClassPinExpiry(update);
      const now = Date.now();
      if (!Number.isFinite(expiry) || expiry < now + MIN_CLASS_PIN_DURATION_MS || expiry > now + MAX_CLASS_PIN_DURATION_MS) {
        showToast('A pinned update needs an expiry 1–30 days from now.');
        return;
      }
    }

    setLocalClassUpdates((current) => {
      const safeCurrent = normalizeLocalClassUpdates(current);
      const now = Date.now();
      const updates = update.pinnedUntil
        ? safeCurrent.map((item) => getClassPinExpiry(item) > now ? { ...item, pinnedUntil: null } : item)
        : safeCurrent;
      return [update, ...updates];
    });
    closeModal();
    showToast(update.pinnedUntil ? 'Pinned class update added to this browser preview.' : 'Class update added to this browser preview.');
  }, [closeModal, roleMode, setLocalClassUpdates, showToast]);
  const removeClassUpdate = useCallback((id) => {
    setLocalClassUpdates((current) => current.filter((item) => item.id !== id));
    showToast('Class update removed from this browser preview.');
  }, [setLocalClassUpdates, showToast]);
  const publishClubEvent = useCallback(async (event) => {
    if (developerMode || !user?.id || !hasVerifiedLeaderAccess || !isSupabaseConfigured) {
      showToast('Only the currently verified Club Leader can publish a club event.');
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      showToast('Secure event publishing is unavailable. No event was published.');
      return;
    }
    const { data, error } = await client.rpc('campustwin_publish_club_event', {
      p_club_id: event.clubId,
      p_title: event.title,
      p_starts_at: event.startsAt,
      p_ends_at: event.endsAt,
      p_venue: event.venue,
    });
    if (error) {
      showToast(error.message?.includes('campustwin_publish_club_event')
        ? 'The verified leader publishing migration is not applied. No event was published.'
        : 'The event could not be published for this verified club. No event was saved.');
      return;
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.id) {
      await refreshSharedClubEvents();
      closeModal();
      showToast('Event submitted. Refresh the event list to confirm it is visible.');
      return;
    }
    const publishedEvent = mapSharedClubEvent(row, campusClubs);
    setSharedClubEvents((current) => [publishedEvent, ...current.filter((item) => item.id !== publishedEvent.id)]);
    setActiveEventNotice(publishedEvent);
    setClockNow(Date.now());
    closeModal();
    showToast(`Club event published for ${publishedEvent.host}.`);
  }, [campusClubs, closeModal, developerMode, hasVerifiedLeaderAccess, refreshSharedClubEvents, showToast, user?.id]);
  const dismissEventNotice = useCallback(() => setActiveEventNotice(null), []);

  const runAdminRpc = useCallback(async (functionName, args, options = {}) => {
    if (!user?.id || developerMode || !isSupabaseConfigured || !isAdmin) {
      return { error: { message: 'Only the currently active CampusTwin administrator can perform this action.' } };
    }
    const client = getSupabaseClient();
    if (!client) return { error: { message: 'Secure CampusTwin administrator storage is unavailable.' } };
    try {
      const result = await client.rpc(functionName, args);
      if (result.error) return result;
      if (options.fullHandoff) {
        setAdminConsoleData((current) => ({ ...current, isAdmin: false, isReady: false, loading: true }));
      }
      const refreshes = [refreshAdminConsole()];
      if (options.refreshLeaderAccess) refreshes.push(refreshLeaderAccess());
      if (options.refreshClubEvents) refreshes.push(refreshSharedClubEvents());
      await Promise.all(refreshes);
      return result;
    } catch {
      return { error: { message: 'The administrator action could not be completed. Check the connection and try again.' } };
    }
  }, [developerMode, isAdmin, refreshAdminConsole, refreshLeaderAccess, refreshSharedClubEvents, user?.id]);

  const saveAdminContent = useCallback(async (type, id, payload, status) => {
    if (!user?.id || developerMode || !isAdmin || !isSupabaseConfigured) {
      return { error: { message: 'Only the active CampusTwin administrator can change shared portal content.' } };
    }
    const client = getSupabaseClient();
    if (!client) return { error: { message: 'Secure shared content storage is unavailable.' } };
    const normalized = normalizeAdminPayload(type, payload);
    if (type === 'event') {
      const startsAt = new Date(normalized.startsAt || '');
      const endsAt = new Date(normalized.endsAt || '');
      if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) {
        return { error: { message: 'Choose valid event start and end times, with the end after the start.' } };
      }
    }
    if (type === 'deadline' && !Number.isFinite(new Date(normalized.dueAt || '').getTime())) {
      return { error: { message: 'Choose a valid deadline date and time.' } };
    }
    try {
      const result = await client.from(ADMIN_CONTENT_TABLE).upsert({
        content_type: type,
        content_id: id,
        payload: normalized,
        status,
      }, { onConflict: 'content_type,content_id' });
      if (result.error) return result;
      await Promise.all([refreshPortalContent(), refreshAdminConsole()]);
      return { data: true, error: null };
    } catch {
      return { error: { message: 'Shared portal content could not be saved. No change was published.' } };
    }
  }, [developerMode, isAdmin, refreshAdminConsole, refreshPortalContent, user?.id]);

  const saveAdminPreviewContent = useCallback(async (type, id, payload, status) => {
    if (!developerMode || !adminPreviewState) {
      return { error: { message: 'The local administrator preview is only available in Developer Mode.' } };
    }
    const existing = adminPreviewState.contentRecords.find((record) => record.content_type === type && record.content_id === id);
    if (!existing && adminPreviewState.contentRecords.length >= 100) {
      return { error: { message: 'The local preview is limited to 100 changed content records to keep memory use bounded.' } };
    }
    const now = new Date().toISOString();
    const record = {
      content_type: type,
      content_id: id,
      payload,
      status,
      created_by: existing?.created_by || developerPreviewUser.id,
      updated_by: developerPreviewUser.id,
      created_at: existing?.created_at || now,
      updated_at: now,
    };
    setAdminPreviewState((current) => {
      if (!current) return current;
      const audited = addPreviewAuditEntry(current, existing ? 'content_updated' : 'content_created', type, id, { status }, now);
      return { ...audited, contentRecords: upsertPreviewContent(current.contentRecords, record) };
    });
    setPortalContentState((current) => ({
      ...current,
      mode: 'demo',
      records: upsertPreviewContent(current.records, record),
    }));
    return { data: true, error: null };
  }, [adminPreviewState, developerMode]);

  const reviewAdminPreviewLeaderRequest = useCallback(async (requestId, decision, details = {}) => {
    if (!developerMode) return { error: { message: 'Leader reviews are disabled outside the local admin preview.' } };
    const now = new Date().toISOString();
    setAdminPreviewState((current) => {
      const request = current?.leaderRequests.find((item) => item.id === requestId);
      if (!current || !request) return current;
      const updatedRequest = {
        ...request,
        reviewer_id: developerPreviewUser.id,
        reviewer_message: details.message || '',
        reviewed_at: now,
        ...(decision === 'accept' ? { status: 'approved', verified_club_id: details.verifiedClubId } : {}),
        ...(decision === 'reject' ? { status: 'rejected' } : {}),
      };
      let next = {
        ...current,
        leaderRequests: current.leaderRequests.map((item) => item.id === requestId ? updatedRequest : item),
      };
      if (decision === 'accept') {
        const assignment = {
          club_id: details.verifiedClubId,
          club_name: request.club_name,
          request_id: request.id,
          leader_user_id: request.requester_id,
          first_verified_at: now,
          verified_by: developerPreviewUser.id,
          updated_at: now,
          is_active: true,
        };
        const assignments = current.leaderAssignments.filter((item) => item.club_id !== assignment.club_id);
        next = { ...next, leaderAssignments: [assignment, ...assignments] };
      }
      const action = decision === 'accept' ? 'leader_application_accepted_preview'
        : decision === 'reject' ? 'leader_application_rejected_preview' : 'leader_application_message_preview';
      return addPreviewAuditEntry(next, action, 'club_leader_request', requestId, { preview: true }, now);
    });
    return { data: true, error: null };
  }, [developerMode]);

  const revokeAdminPreviewAssignment = useCallback(async (clubId) => {
    if (!developerMode) return { error: { message: 'Assignment changes are disabled outside the local admin preview.' } };
    const now = new Date().toISOString();
    setAdminPreviewState((current) => {
      if (!current?.leaderAssignments.some((item) => item.club_id === clubId && item.is_active)) return current;
      const next = {
        ...current,
        leaderAssignments: current.leaderAssignments.map((item) => item.club_id === clubId ? { ...item, is_active: false, updated_at: now } : item),
      };
      return addPreviewAuditEntry(next, 'leader_assignment_revoked_preview', 'club_leader_assignment', clubId, {}, now);
    });
    return { data: true, error: null };
  }, [developerMode]);

  const cancelAdminPreviewTransfer = useCallback(async (transferId) => {
    if (!developerMode) return { error: { message: 'Transfer changes are disabled outside the local admin preview.' } };
    const now = new Date().toISOString();
    setAdminPreviewState((current) => {
      if (!current?.leaderTransfers.some((item) => item.id === transferId && item.status === 'pending')) return current;
      const transfer = current.leaderTransfers.find((item) => item.id === transferId);
      const next = { ...current, leaderTransfers: current.leaderTransfers.map((item) => item.id === transferId ? { ...item, status: 'cancelled', responded_at: now } : item) };
      return addPreviewAuditEntry(next, 'leader_transfer_cancelled_preview', 'club_leader_transfer', transferId, { club_id: transfer.club_id }, now);
    });
    return { data: true, error: null };
  }, [developerMode]);

  const moderateAdminPreviewEvent = useCallback(async (eventId, shouldPublish) => {
    if (!developerMode) return { error: { message: 'Event moderation is disabled outside the local admin preview.' } };
    const now = new Date().toISOString();
    setAdminPreviewState((current) => {
      const event = current?.leaderEvents.find((item) => item.id === eventId);
      if (!current || !event) return current;
      const next = {
        ...current,
        leaderEvents: current.leaderEvents.map((item) => item.id === eventId
          ? { ...item, is_published: shouldPublish, moderated_by: developerPreviewUser.id, moderated_at: now }
          : item),
      };
      return addPreviewAuditEntry(next, shouldPublish ? 'leader_event_published_preview' : 'leader_event_hidden_preview', 'club_event', eventId, { club_id: event.club_id }, now);
    });
    return { data: true, error: null };
  }, [developerMode]);

  const handoffAdminPreviewControl = useCallback(async () => ({
    error: { message: 'A real administrator handoff cannot be performed in Developer Mode.' },
  }), []);

  const reviewLeaderRequest = useCallback((requestId, decision, details = {}) => runAdminRpc(
    'campustwin_admin_review_club_leader_request',
    {
      p_request_id: requestId,
      p_decision: decision,
      p_reviewer_message: details.message || '',
      p_verified_club_id: details.verifiedClubId || null,
      p_physical_verified: details.physicalConfirmed === true,
    },
    { refreshLeaderAccess: true },
  ), [runAdminRpc]);
  const revokeLeaderAssignment = useCallback((clubId) => runAdminRpc(
    'campustwin_admin_revoke_club_leader_assignment', { p_club_id: clubId }, { refreshLeaderAccess: true },
  ), [runAdminRpc]);
  const cancelAdminLeaderTransfer = useCallback((transferId) => runAdminRpc(
    'campustwin_admin_cancel_club_leader_transfer', { p_transfer_id: transferId }, { refreshLeaderAccess: true },
  ), [runAdminRpc]);
  const moderateAdminLeaderEvent = useCallback((eventId, shouldPublish) => runAdminRpc(
    'campustwin_admin_moderate_club_event', { p_event_id: eventId, p_is_published: shouldPublish }, { refreshClubEvents: true },
  ), [runAdminRpc]);
  const handoffAdminControl = useCallback((requestId, message) => runAdminRpc(
    'campustwin_admin_transfer_control',
    { p_request_id: requestId, p_reviewer_message: message || '' },
    { fullHandoff: true },
  ), [runAdminRpc]);
  const submitAdminRequest = useCallback(async (requestNote) => {
    if (!user?.id || developerMode || !isSupabaseConfigured) {
      return { error: { message: 'Sign in with a confirmed CampusTwin account to request administrator access.' } };
    }
    if (!currentAdminConsole.isReady) {
      return { error: { message: currentAdminConsole.error || 'Secure administrator request storage is not ready.' } };
    }
    const client = getSupabaseClient();
    if (!client) return { error: { message: 'Secure administrator request storage is unavailable.' } };
    try {
      const result = await client.rpc('campustwin_submit_admin_request', { p_request_note: requestNote || '' });
      if (!result.error) await refreshAdminConsole();
      return result;
    } catch {
      return { error: { message: getAdminStorageError({ code: 'PGRST202', message: 'campustwin_admin_requests function not found' }) } };
    }
  }, [currentAdminConsole.error, currentAdminConsole.isReady, developerMode, refreshAdminConsole, user?.id]);
  const refreshAdminWorkspace = useCallback(async () => {
    await Promise.all([refreshAdminConsole(), refreshPortalContent(), refreshLeaderAccess(), refreshSharedClubEvents()]);
  }, [refreshAdminConsole, refreshLeaderAccess, refreshPortalContent, refreshSharedClubEvents]);

  const canPostClubEvents = hasVerifiedLeaderAccess && !developerMode;
  const showAdminRequest = Boolean(user?.id && authConfigured && !developerMode && !isAdmin);
  const showAdminPreview = developerMode;
  const leaderClubs = currentLeaderAccess.assignments.map((assignment) => {
    const sampleClub = campusClubs.find((club) => club.id === assignment.club_id);
    return { id: assignment.club_id, name: assignment.club_name, color: sampleClub?.color || 'lime', icon: sampleClub?.icon || 'UsersRound' };
  });

  if (activePage === 'adminConsole' && (isAdmin || developerMode)) {
    const adminPageData = developerMode ? adminPreviewState : currentAdminConsole;
    return <AdminConsolePage
      user={user}
      isPreview={developerMode}
      contentRecords={adminPageData?.contentRecords || []}
      leaderRequests={adminPageData?.leaderRequests || []}
      leaderAssignments={adminPageData?.leaderAssignments || []}
      leaderTransfers={adminPageData?.leaderTransfers || []}
      leaderEvents={adminPageData?.leaderEvents || []}
      adminRequests={adminPageData?.adminRequests || []}
      auditLog={adminPageData?.auditLog || []}
      userSummaries={adminPageData?.userSummaries || {}}
      clubs={campusClubs}
      loadError={developerMode ? '' : currentAdminConsole.error}
      isRefreshing={developerMode ? false : currentAdminConsole.loading}
      onRefresh={developerMode ? () => {} : refreshAdminWorkspace}
      onExit={() => navigate('overview')}
      onSignOut={developerMode ? onExitDeveloperMode : signOut}
      onSaveContent={developerMode ? saveAdminPreviewContent : saveAdminContent}
      onReviewLeaderRequest={developerMode ? reviewAdminPreviewLeaderRequest : reviewLeaderRequest}
      onRevokeAssignment={developerMode ? revokeAdminPreviewAssignment : revokeLeaderAssignment}
      onCancelLeaderTransfer={developerMode ? cancelAdminPreviewTransfer : cancelAdminLeaderTransfer}
      onModerateLeaderEvent={developerMode ? moderateAdminPreviewEvent : moderateAdminLeaderEvent}
      onHandoffAdmin={developerMode ? handoffAdminPreviewControl : handoffAdminControl}
    />;
  }

  let currentPage;
  if (activePage === 'events') currentPage = <EventsPage onOpenEvent={openEvent} registeredEvents={registeredEvents} eventList={eventList} />;
  else if (activePage === 'clubs') currentPage = <ClubsPage clubsJoined={clubsJoined} clubList={campusClubs} onToggleClub={(club) => { const wasJoined = clubsJoined.has(club.id); toggleClub(club); if (!wasJoined) showToast(`Your membership status for ${club.name} was updated.`); }} onOpenClub={openClub} onOpenEvent={openEvent} eventList={eventList} onPostEvent={canPostClubEvents ? openPostEvent : undefined} hasVerifiedLeaderAccess={hasVerifiedLeaderAccess} onOpenLeaderArea={openLeaderArea} isLocalPreview={developerMode || !authConfigured} />;
  else if (activePage === 'leaderApplication') currentPage = <ClubLeaderApplicationPage key={`${developerMode ? 'developer' : 'account'}-${user?.id || 'local'}`} user={user} developerMode={developerMode} clubList={campusClubs} assignments={currentLeaderAccess.assignments} accessLoading={currentLeaderAccess.loading} accessError={currentLeaderAccess.error} incomingTransfers={currentLeaderAccess.incomingTransfers} onAcceptTransfer={acceptLeaderTransfer} onDeclineTransfer={declineLeaderTransfer} onRefreshAccess={refreshLeaderAccess} onOpenLeaderProfile={() => navigate('leaderProfile')} />;
  else if (activePage === 'leaderProfile') currentPage = hasVerifiedLeaderAccess
    ? <ClubLeaderPortalPage user={user} assignments={currentLeaderAccess.assignments} outgoingTransfers={currentLeaderAccess.outgoingTransfers} onRequestTransfer={requestLeaderTransfer} onCancelTransfer={cancelLeaderTransfer} onPostEvent={openPostEvent} />
    : <LeaderProfileLockedPage isLoading={currentLeaderAccess.loading} error={currentLeaderAccess.error} onOpenApplication={() => navigate('leaderApplication')} />;
  else if (activePage === 'class') currentPage = <ClassPage roleMode={roleMode} deadlineList={campusDeadlines} classUpdates={campusClassUpdates} unreadClassUpdateIds={unreadClassUpdateIds} completedTasks={completedClassTasks} onToggleTask={toggleClassTask} onPostUpdate={openPostClassUpdate} onRemoveUpdate={removeClassUpdate} onMarkUpdatesRead={markAllClassUpdatesRead} clockNow={clockNow} />;
  else if (activePage === 'directory') currentPage = <DirectoryPage directoryList={campusDirectory} />;
  else if (activePage === 'announcements') currentPage = <AnnouncementsPage announcementList={campusAnnouncements} readAnnouncements={readAnnouncements} onReadNotice={setNoticeRead} onAllRead={markAllRead} onOpenNotice={(item, origin) => showModal({ type: 'notice', item, origin })} />;
  else if (activePage === 'adminRequest') currentPage = <AdminAccessRequestPage user={user} requests={currentAdminConsole.ownRequests} isAdmin={isAdmin} isSecureReady={currentAdminConsole.isReady} isLoading={currentAdminConsole.loading} loadError={currentAdminConsole.error} isRefreshing={currentAdminConsole.loading} onSubmit={submitAdminRequest} onRefresh={refreshAdminConsole} onOpenConsole={() => navigate('adminConsole')} />;
  else if (activePage === 'updateLog') currentPage = <UpdateLogPage />;
  else currentPage = <OverviewPage navigate={navigate} onOpenEvent={openEvent} onOpenNotice={openNotice} registeredEvents={registeredEvents} readAnnouncements={readAnnouncements} eventList={eventList} announcementList={campusAnnouncements} unreadClassUpdates={unreadClassUpdates} displayName={displayName} hasVerifiedLeaderAccess={hasVerifiedLeaderAccess} onOpenLeaderArea={openLeaderArea} isLocalPreview={developerMode || !authConfigured} />;

  const hasLiveCardOrigin = Boolean(modal?.origin?.element?.isConnected);
  const isOriginModalClosing = Boolean(isModalClosing && modal?.origin && typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function');
  const usesSharedCardExpansion = Boolean(hasLiveCardOrigin && ['event', 'club', 'notice'].includes(modal?.type));

  return (
    <div className={`app-shell${isModalClosing ? ' app-shell-modal-closing' : ''}${isOriginModalClosing ? ' app-shell-modal-origin-closing' : ''}${usesSharedCardExpansion ? ' app-shell-modal-origin-active' : ''}`}>
      <Sidebar
        activePage={activePage}
        navigate={navigate}
        unreadCount={unreadCount}
        unreadClassUpdateCount={unreadClassUpdates.length}
        isOpen={isMobileNavOpen}
        onClose={() => setIsMobileNavOpen(false)}
        onFeedback={openFeedback}
        eventList={eventList}
        clubList={campusClubs}
        registeredEvents={registeredEvents}
        clubsJoined={clubsJoined}
        roleMode={roleMode}
        onRoleChange={setRoleMode}
        onOpenEvent={openEvent}
        onOpenClub={openClub}
        profileName={displayName}
        profileEmail={developerMode ? 'Developer mode · local only' : user?.email || 'Local demo · not signed in'}
        profileRoleLabel={developerMode ? 'Developer Mode · local only' : isAdmin ? 'CampusTwin administrator' : hasVerifiedLeaderAccess ? 'Verified club leader' : user?.user_metadata?.campustwin_profile_role === 'club-leader' ? 'Club leader · self-reported' : 'Student account'}
        profileInitials={userInitials}
        onSignOut={developerMode ? onExitDeveloperMode : authConfigured ? signOut : undefined}
        developerMode={developerMode}
        onRestartPreview={restartPreview}
        hasVerifiedLeaderAccess={hasVerifiedLeaderAccess}
        isAdmin={isAdmin}
        showAdminRequest={showAdminRequest}
        showAdminPreview={showAdminPreview}
        pendingAdminRequestCount={(developerMode ? adminPreviewState?.adminRequests || [] : currentAdminConsole.adminRequests).filter((request) => request.status === 'pending').length}
      />
      <div className="workspace">
        <Topbar
          activePage={activePage}
          roleMode={roleMode}
          profileRole={user?.user_metadata?.campustwin_profile_role}
          hasVerifiedLeaderAccess={hasVerifiedLeaderAccess}
          isAdmin={isAdmin}
          showAdminRequest={showAdminRequest}
          onOpenAdminArea={openAdminArea}
          unreadCount={notificationCount}
          onNotifications={() => setIsNotificationsOpen((current) => !current)}
          isNotificationsOpen={isNotificationsOpen}
          onMobileMenu={() => setIsMobileNavOpen(true)}
          onOpenLeaderArea={openLeaderArea}
          searchValue={searchValue}
          setSearchValue={setSearchValue}
          searchOpen={searchOpen}
          setSearchOpen={setSearchOpen}
          searchResults={searchResults}
          onSearchResult={chooseSearchResult}
          searchRef={searchWrapRef}
          userName={displayName}
          userInitials={userInitials}
          authConfigured={authConfigured}
          developerMode={developerMode}
        />
        {isNotificationsOpen && <NotificationPanel announcementList={campusAnnouncements} unreadCount={unreadCount} unreadClassUpdates={unreadClassUpdates} readAnnouncements={readAnnouncements} onOpenNotice={openNotice} onOpenClass={() => navigate('class')} onAllRead={markAllNotificationsRead} />}
        <main className="main-content" id="main-content">
          <div className="main-content-inner">
            {portalContentState.mode === 'unavailable' && <aside className="portal-content-unavailable" role="status"><CircleAlert size={16} /><span>Shared campus content is unavailable. Check the Supabase connection and confirm the CampusTwin administrator-console migration is installed.</span></aside>}
            <div className={`page-transition${isPageTransitionSettled ? ' page-transition-settled' : ''}`} key={activePage === 'class' ? `${activePage}-${roleMode}` : activePage} onAnimationEnd={(event) => { if (event.target === event.currentTarget && event.animationName === 'page-arrive') setIsPageTransitionSettled(true); }}>{currentPage}</div>
          </div>
        </main>
      </div>

      {usesSharedCardExpansion && <OriginCardExpansion modal={modal} onClose={closeModal} isClosing={isModalClosing} closeAnimationDuration={modalCloseAnimationDuration} animationRef={originCardAnimationRef} isRegistered={registeredEvents.has(modal.item.id)} onRegister={toggleRegistration} showToast={showToast} />}
      {modal?.type === 'event' && !usesSharedCardExpansion && <EventModal event={modal.item} isRegistered={registeredEvents.has(modal.item.id)} onRegister={toggleRegistration} onClose={closeModal} showToast={showToast} />}
      {modal?.type === 'club' && !usesSharedCardExpansion && <ClubModal club={modal.item} joined={clubsJoined.has(modal.item.id)} onToggle={toggleClub} onClose={closeModal} showToast={showToast} />}
      {modal?.type === 'notice' && !usesSharedCardExpansion && <NoticeModal item={modal.item} onClose={closeModal} />}
      {modal?.type === 'feedback' && <FeedbackModal onClose={closeModal} showToast={showToast} />}
      {modal?.type === 'post-event' && <PostClubEventModal onClose={closeModal} onPublish={publishClubEvent} leaderClubs={leaderClubs} />}
      {modal?.type === 'class-update' && <PostClassUpdateModal onClose={closeModal} onPublish={publishClassUpdate} />}
      {!modal && activeEventNotice && <PostedEventPopup event={activeEventNotice} onDismiss={dismissEventNotice} />}

      {toast && <div className={`toast-message${activeEventNotice ? ' toast-message-with-event' : ''}`} role="status"><span className="toast-check"><Check size={14} /></span>{toast}</div>}
    </div>
  );
}

function AuthLoadingScreen() {
  return (
    <main className="auth-loading" aria-busy="true">
      <span className="auth-brand-mark"><span /></span>
      <strong>Checking your session…</strong>
    </main>
  );
}

function App() {
  const [developerMode, setDeveloperMode] = useState(loadDeveloperMode);
  const { ready, user, passwordRecovery, clearPasswordRecovery } = useAuthSession({ enabled: !developerMode });
  const signOut = useCallback(() => getSupabaseClient()?.auth.signOut(), []);
  const startDeveloperMode = useCallback(() => {
    saveDeveloperMode(true);
    setDeveloperMode(true);
  }, []);
  const exitDeveloperMode = useCallback(() => {
    saveDeveloperMode(false);
    setDeveloperMode(false);
  }, []);

  if (developerMode) {
    return <CampusTwinWorkspace key={developerPreviewUser.id} user={developerPreviewUser} authConfigured={isSupabaseConfigured} developerMode onExitDeveloperMode={exitDeveloperMode} />;
  }
  if (isSupabaseConfigured && !ready) return <AuthLoadingScreen />;
  if (isSupabaseConfigured && (!user || passwordRecovery)) {
    return <AuthScreen
      key={passwordRecovery ? 'password-recovery' : 'sign-in'}
      client={getSupabaseClient()}
      isPasswordRecovery={passwordRecovery}
      onPasswordUpdated={clearPasswordRecovery}
      onStartDeveloperMode={startDeveloperMode}
    />;
  }

  return <CampusTwinWorkspace key={user?.id || 'local-demo'} user={user} authConfigured={isSupabaseConfigured} onSignOut={signOut} />;
}

export default App;
