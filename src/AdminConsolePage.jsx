import { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  BadgeCheck,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock3,
  ContactRound,
  FilePlus2,
  Filter,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Megaphone,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  UsersRound,
  X,
} from 'lucide-react';
import {
  ADMIN_CONTENT_COLORS,
  ADMIN_CONTENT_FIELDS,
  ADMIN_CONTENT_SECTIONS,
  composeAdminContent,
  createEmptyAdminContent,
  normalizeAdminPayload,
  toAdminDateTime,
} from './adminContent.js';

const adminNavigation = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'event', label: 'Events', icon: CalendarDays },
  { id: 'club', label: 'Clubs', icon: UsersRound },
  { id: 'announcement', label: 'Announcements', icon: Megaphone },
  { id: 'directory', label: 'Directory', icon: ContactRound },
  { id: 'deadline', label: 'Deadlines', icon: BookOpen },
  { id: 'class_update', label: 'Class updates', icon: Bell },
  { id: 'leader-access', label: 'Club Leaders', icon: BadgeCheck },
  { id: 'admin-handoff', label: 'Admin access requests', icon: ArrowLeftRight },
  { id: 'audit', label: 'Change history', icon: Activity },
];

function getAdminDisplayName(user) {
  return user?.user_metadata?.name?.trim()
    || user?.user_metadata?.full_name?.trim()
    || user?.email?.split('@')[0]
    || 'Administrator';
}

function getInitials(value) {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'AD';
}

function formatDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function getRecordTitle(type, record) {
  const content = record.content || {};
  if (type === 'event') return content.title || 'Untitled event';
  if (type === 'club') return content.name || 'Untitled club';
  if (type === 'announcement') return content.title || 'Untitled announcement';
  if (type === 'directory') return content.name || 'Untitled directory listing';
  if (type === 'deadline') return content.title || 'Untitled deadline';
  return content.title || 'Untitled class update';
}

function getRecordSubtitle(type, record) {
  const content = record.content || {};
  if (type === 'event') return `${content.category || 'Event'} · ${content.host || 'CampusTwin'}`;
  if (type === 'club') return `${content.category || 'Student group'} · ${content.members ?? 0} members`;
  if (type === 'announcement') return `${content.category || 'Campus update'} · ${content.author || 'CampusTwin'}`;
  if (type === 'directory') return `${content.category || 'Directory'} · ${content.contact || 'No contact listed'}`;
  if (type === 'deadline') return `${content.course || 'Course'} · ${content.kind || 'ASSIGNMENT'}`;
  return `${content.category || 'Class update'} · ${content.author || 'Campus administration'}`;
}

function statusLabel(status, label) {
  if (label) return label;
  if (status === 'published') return 'Live';
  if (status === 'draft') return 'Draft';
  if (status === 'hidden') return 'Hidden';
  if (status === 'approved') return 'Approved';
  if (status === 'rejected') return 'Declined';
  if (status === 'accepted') return 'Accepted';
  return 'Pending';
}

function statusTone(status) {
  if (['published', 'approved', 'accepted'].includes(status)) return 'good';
  if (['rejected', 'hidden', 'cancelled'].includes(status)) return 'muted';
  return 'pending';
}

function AdminBadge({ status, label }) {
  return <span className={`admin-status-badge admin-status-${statusTone(status)}`}><span />{statusLabel(status, label)}</span>;
}

function Overview({ stats, recentActivity, onNavigate, isPreview = false }) {
  const tiles = [
    { label: 'Live campus items', value: stats.publishedContent, icon: FilePlus2, note: 'Visible to students' },
    { label: 'Club Leader applications', value: stats.pendingLeaderRequests, icon: BadgeCheck, note: 'Waiting for review' },
    { label: 'Clubs with active leaders', value: stats.activeAssignments, icon: UsersRound, note: 'Verified Club Leader access' },
    { label: 'Admin access requests', value: stats.pendingAdminRequests, icon: ArrowLeftRight, note: 'Waiting for review' },
  ];
  const reviewQueue = [
    { id: 'leader-access', label: 'Club Leader applications', count: stats.pendingLeaderRequests, detail: 'Confirm first-time verification in person before assigning access.', icon: BadgeCheck },
    { id: 'admin-handoff', label: 'Admin access requests', count: stats.pendingAdminRequests, detail: 'Each accepted request transfers the one administrator account.', icon: ArrowLeftRight },
  ].filter((item) => item.count > 0);

  return (
    <div className="admin-view-stack">
      <section className="admin-welcome-card">
        <div><small>{isPreview ? 'DEVELOPER PREVIEW / SAMPLE DATA' : 'CAMPUS ADMINISTRATION'}</small><h2>{isPreview ? 'Administrator profile preview' : 'Campus overview'}</h2><p>{isPreview ? 'Try the admin tools with sample records. Changes are temporary and never affect real accounts or campus data.' : 'See what needs your attention, check recent changes, and manage information students see.'}</p></div>
        <span className="admin-welcome-mark"><ShieldCheck size={25} /></span>
      </section>
      <section className="admin-stat-grid" aria-label="Campus overview">
        {tiles.map(({ label, value, icon: Icon, note }) => <article className="admin-stat-card" key={label}><span className="admin-stat-icon"><Icon size={18} /></span><small>{label}</small><strong>{value}</strong><span>{note}</span></article>)}
      </section>
      {reviewQueue.length > 0 && <section className="admin-review-queue" aria-labelledby="admin-review-queue-title">
        <div className="admin-panel-heading"><div><small>ITEMS NEEDING ATTENTION</small><h3 id="admin-review-queue-title">Needs your review</h3></div><span className="admin-review-total">{reviewQueue.reduce((total, item) => total + item.count, 0)}</span></div>
        <div className="admin-review-items">{reviewQueue.map(({ id, label, count, detail, icon: Icon }) => <button type="button" className="admin-review-item" key={id} onClick={() => onNavigate(id)} aria-label={`Review ${count} ${label.toLowerCase()}`}><span className="admin-review-count">{count}</span><span className="admin-review-copy"><strong>{label}</strong><small>{detail}</small></span><Icon size={16} className="admin-review-icon" /><ArrowRight size={14} className="admin-review-arrow" /></button>)}</div>
      </section>}
      <div className="admin-overview-grid">
        <section className="admin-panel admin-quick-actions">
          <div className="admin-panel-heading"><div><small>SHORTCUTS</small><h3>Common tasks</h3></div><Settings2 size={17} /></div>
          <div className="admin-quick-grid">
            {[
              ['event', 'New event', CalendarDays], ['club', 'New club', UsersRound],
              ['announcement', 'New announcement', Megaphone], ['leader-access', 'Review Club Leaders', BadgeCheck],
            ].map(([id, label, Icon]) => <button type="button" className="admin-quick-action" key={id} onClick={() => onNavigate(id)}><Icon size={17} /><span>{label}</span><ArrowRight size={14} /></button>)}
          </div>
        </section>
        <section className="admin-panel admin-audit-preview">
          <div className="admin-panel-heading"><div><small>LATEST UPDATES</small><h3>Recent changes</h3></div><button type="button" onClick={() => onNavigate('audit')}>All changes <ArrowRight size={14} /></button></div>
          {recentActivity.length ? <div className="admin-activity-list">{recentActivity.slice(0, 5).map((item) => <article className="admin-activity-row" key={item.id}><span className="admin-activity-icon"><Activity size={14} /></span><div><strong>{(item.action || 'change').replaceAll('_', ' ')}</strong><small>{(item.resource_type || 'campus item').replaceAll('_', ' ')} · {item.actor_email || item.actor_user_id?.slice(0, 8) || 'Administrator'}</small></div><time>{formatDate(item.created_at)}</time></article>)}</div> : <p className="admin-empty-state">No changes have been recorded yet.</p>}
        </section>
      </div>
      <aside className="admin-security-callout"><LockKeyhole size={16} /><p>{isPreview ? <><strong>Sample data only.</strong> Preview edits stay in memory for this visit. They do not change account access or shared campus content.</> : <><strong>Database-verified access.</strong> The database decides who can administer CampusTwin; profile labels and browser storage cannot grant access.</>}</p></aside>
    </div>
  );
}

function ContentManager({ type, baseContent, records, onSaveContent, isPreview = false }) {
  const section = ADMIN_CONTENT_SECTIONS.find((item) => item.id === type) || ADMIN_CONTENT_SECTIONS[0];
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState(null);
  const [editorError, setEditorError] = useState('');
  const [listError, setListError] = useState('');
  const [updatingId, setUpdatingId] = useState('');
  const [busy, setBusy] = useState(false);
  const composed = useMemo(() => composeAdminContent(section.items, records, type), [records, section.items, type]);
  const visibleRows = composed.filter((row) => {
    const matchesFilter = filter === 'all' || row.status === filter;
    const query = search.trim().toLowerCase();
    return matchesFilter && (!query || `${getRecordTitle(type, row)} ${getRecordSubtitle(type, row)} ${row.id}`.toLowerCase().includes(query));
  });

  const beginCreate = () => {
    const id = `${type.replaceAll('_', '-')}-${globalThis.crypto?.randomUUID?.() || Date.now().toString(36)}`;
    const content = createEmptyAdminContent(type);
    for (const field of ADMIN_CONTENT_FIELDS[type] || []) {
      if (field.type === 'datetime-local' && content[field.key]) content[field.key] = toAdminDateTime(content[field.key]);
    }
    setEditorError('');
    setEditing({ id, content, status: 'published', isDefault: false, isNew: true });
  };
  const beginEdit = (row) => {
    const content = { ...row.content };
    for (const field of ADMIN_CONTENT_FIELDS[type] || []) {
      if (field.type === 'datetime-local' && content[field.key]) content[field.key] = toAdminDateTime(content[field.key]);
      if (field.type === 'datetime-local' && !content[field.key] && type === 'event' && field.key === 'startsAt') {
        const date = new Date();
        const dayOffset = Number(content.dayOffset);
        date.setDate(date.getDate() + (Number.isFinite(dayOffset) ? dayOffset : 1));
        const match = String(content.time || '5:00 PM').match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
        if (match) date.setHours((Number(match[1]) % 12) + (match[3].toUpperCase() === 'PM' ? 12 : 0), Number(match[2]), 0, 0);
        content[field.key] = toAdminDateTime(date.toISOString());
      }
      if (field.type === 'datetime-local' && !content[field.key] && type === 'event' && field.key === 'endsAt') {
        const start = new Date(content.startsAt || '');
        if (Number.isFinite(start.getTime())) {
          const end = new Date(start.getTime() + 60 * 60 * 1000);
          content[field.key] = toAdminDateTime(end.toISOString());
        }
      }
      if (field.type === 'datetime-local' && !content[field.key] && type === 'deadline' && field.key === 'dueAt') {
        const due = new Date();
        const dayOffset = Number(content.dayOffset);
        due.setDate(due.getDate() + (Number.isFinite(dayOffset) ? dayOffset : 1));
        content[field.key] = toAdminDateTime(due.toISOString());
      }
      if (field.type === 'number' && content[field.key] == null) content[field.key] = 0;
    }
    setEditorError('');
    setEditing({ ...row, content, isNew: false });
  };

  const updateStatus = async (row, status) => {
    setListError('');
    setUpdatingId(row.id);
    try {
      const result = await onSaveContent(type, row.id, row.content, status);
      if (result?.error) setListError(result.error.message || 'Could not update this content.');
    } catch (error) {
      setListError(error.message || 'Could not update this content.');
    } finally {
      setUpdatingId('');
    }
  };

  const save = async (event) => {
    event.preventDefault();
    if (!editing || busy) return;
    setBusy(true);
    setEditorError('');
    try {
      const payload = normalizeAdminPayload(type, editing.content);
      const result = await onSaveContent(type, editing.id, payload, editing.status);
      if (result?.error) {
        setEditorError(result.error.message || 'This change could not be saved.');
        return;
      }
      setEditing(null);
    } catch (error) {
      setEditorError(error.message || 'This change could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const changeField = (key, value) => setEditing((current) => ({ ...current, content: { ...current.content, [key]: value } }));

  return (
    <div className="admin-view-stack">
      <section className="admin-section-header"><div><small>CAMPUS CONTENT / {section.label.toUpperCase()}</small><h2>{section.label}</h2><p>Add or edit campus information. Draft or hidden items stay off the student portal.</p></div><button type="button" className="admin-primary-button" onClick={beginCreate}><Plus size={16} />New {section.singular}</button></section>
      <section className="admin-content-toolbar"><label className="admin-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${section.label.toLowerCase()}`} /></label><label className="admin-filter"><Filter size={14} /><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">All statuses</option><option value="published">Live</option><option value="draft">Draft</option><option value="hidden">Hidden</option></select></label><span>{visibleRows.length} items</span></section>
      {listError && <p className="admin-inline-error" role="alert"><CircleAlert size={15} />{listError}</p>}
      <section className="admin-content-list" aria-label={`${section.label} content`}>
        {visibleRows.map((row) => {
          const nextStatus = row.status === 'published' ? 'hidden' : 'published';
          return <article className={`admin-content-row admin-content-row-${row.status}`} key={row.id}>
            <span className="admin-content-type-icon"><FilePlus2 size={17} /></span>
            <div className="admin-content-row-copy"><strong>{getRecordTitle(type, row)}</strong><span>{getRecordSubtitle(type, row)}</span><small>ID · {row.id}{row.updatedAt ? ` · Updated ${formatDate(row.updatedAt)}` : ' · Built-in campus entry'}</small></div>
            <AdminBadge status={row.status} />
            <div className="admin-content-row-actions"><button type="button" className="admin-quiet-button" onClick={() => beginEdit(row)}>Edit</button><button type="button" className="admin-icon-button" disabled={updatingId === row.id} onClick={() => updateStatus(row, nextStatus)} aria-label={`${nextStatus === 'published' ? 'Publish' : 'Hide'} ${getRecordTitle(type, row)}`} title={nextStatus === 'published' ? 'Publish' : 'Hide'}>{nextStatus === 'published' ? <Check size={15} /> : <Trash2 size={15} />}</button></div>
          </article>;
        })}
        {!visibleRows.length && <div className="admin-empty-state">No {section.label.toLowerCase()} match this view.</div>}
      </section>

      {editing && <div className="admin-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target && !busy) setEditing(null); }}>
        <section className="admin-editor-modal" role="dialog" aria-modal="true" aria-labelledby="admin-editor-title">
          <div className="admin-editor-heading"><div><small>{editing.isNew ? 'CREATE CAMPUS CONTENT' : `EDIT / ${editing.id}`}</small><h3 id="admin-editor-title">{editing.isNew ? `New ${section.singular}` : getRecordTitle(type, editing)}</h3></div><button className="admin-icon-button" type="button" onClick={() => setEditing(null)} aria-label="Close editor"><X size={17} /></button></div>
          <form onSubmit={save} className="admin-editor-form">
            <div className="admin-editor-grid">
              {(ADMIN_CONTENT_FIELDS[type] || []).map((field) => <label className={field.type === 'textarea' ? 'admin-editor-field admin-editor-field-wide' : 'admin-editor-field'} key={field.key}><span>{field.label}{field.required && <b>Required</b>}</span>{field.type === 'textarea'
                ? <textarea value={editing.content[field.key] ?? ''} onChange={(event) => changeField(field.key, event.target.value)} required={field.required} rows={4} maxLength={field.key === 'body' ? 1000 : 1800} />
                : field.type === 'color-name'
                  ? <select value={editing.content[field.key] || 'lime'} onChange={(event) => changeField(field.key, event.target.value)}>{ADMIN_CONTENT_COLORS.map((color) => <option key={color} value={color}>{color}</option>)}</select>
                  : <input type={field.type || 'text'} value={editing.content[field.key] ?? ''} onChange={(event) => changeField(field.key, event.target.value)} required={field.required} min={field.type === 'number' ? 0 : undefined} maxLength={field.type === 'number' || field.type === 'datetime-local' ? undefined : 160} />}</label>)}
            </div>
            <label className="admin-editor-field"><span>Publication status</span><select value={editing.status} onChange={(event) => setEditing((current) => ({ ...current, status: event.target.value }))}><option value="published">Publish live</option><option value="draft">Save as draft</option><option value="hidden">Hide from student portal</option></select></label>
            {editorError && <p className="admin-inline-error" role="alert"><CircleAlert size={15} />{editorError}</p>}
            <div className="admin-editor-footer"><span><LockKeyhole size={14} />{isPreview ? 'Changes stay in local memory and are discarded on exit.' : 'Changes are saved to the CampusTwin database.'}</span><button type="submit" className="admin-primary-button" disabled={busy}>{busy ? 'Saving…' : isPreview ? 'Apply preview change' : 'Save changes'}<Check size={15} /></button></div>
          </form>
        </section>
      </div>}
    </div>
  );
}

function LeaderRequestCard({ request, userSummary, clubs, onReview }) {
  const [message, setMessage] = useState(request.reviewer_message || '');
  const [verifiedClubId, setVerifiedClubId] = useState(request.verified_club_id || (request.club_id === 'new-club' ? '' : request.club_id));
  const [physicalConfirmed, setPhysicalConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requesterLabel = userSummary?.display_name || userSummary?.email || request.requester_id;

  const review = async (decision) => {
    if (busy) return;
    if (decision === 'accept' && (!physicalConfirmed || !verifiedClubId.trim())) {
      setError('Confirm you met the applicant in person and enter a club ID before assigning access.');
      return;
    }
    setBusy(true);
    setError('');
    const result = await onReview(request.id, decision, { message: message.trim(), verifiedClubId: verifiedClubId.trim(), physicalConfirmed });
    setBusy(false);
    if (result?.error) setError(result.error.message || 'The review could not be saved.');
  };

  const isPending = request.status === 'pending' || (request.status === 'approved' && !request.verified_club_id);
  return (
    <article className="admin-request-card">
      <div className="admin-request-card-head"><div><small>CLUB LEADER APPLICATION · {request.leadership_role === 'core-team' ? 'CORE TEAM' : 'LEADER'}</small><h3>{request.club_name}</h3><span>Applicant · {requesterLabel}{userSummary?.email && userSummary.display_name ? ` · ${userSummary.email}` : ''}</span></div><AdminBadge status={request.status} label={request.status === 'approved' ? 'Accepted' : undefined} /></div>
      <div className="admin-request-context"><p><strong>Applicant note:</strong> {request.verification_note || 'No note provided.'}</p><small>Submitted {formatDate(request.created_at)} · request ID {request.id}</small></div>
      {isPending ? <div className="admin-review-controls">
        <label><span>CLUB ID</span><input value={verifiedClubId} onChange={(event) => setVerifiedClubId(event.target.value)} placeholder="e.g. first-principles" list={`leader-club-options-${request.id}`} aria-describedby={`leader-club-help-${request.id}`} maxLength={80} /><datalist id={`leader-club-options-${request.id}`}>{clubs.filter((club) => club.id !== 'new-club').map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}</datalist><small id={`leader-club-help-${request.id}`} className="admin-field-help">Choose a listed club ID, or add a new club under Campus content first.</small></label>
        <label className="admin-message-field"><span>MESSAGE TO APPLICANT</span><textarea value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Meeting details, next steps, or review outcome" maxLength={1000} rows={3} /></label>
        <label className="admin-confirm-check"><input type="checkbox" checked={physicalConfirmed} onChange={(event) => setPhysicalConfirmed(event.target.checked)} /><span>I verified this applicant in person and approve the first allocation.</span></label>
        {error && <p className="admin-inline-error" role="alert"><CircleAlert size={15} />{error}</p>}
        <div className="admin-review-actions"><button type="button" className="admin-secondary-button" disabled={busy} onClick={() => review('message')}>{busy ? 'Saving…' : 'Send message'}</button><button type="button" className="admin-danger-button" disabled={busy} onClick={() => review('reject')}>Decline</button><button type="button" className="admin-primary-button" disabled={busy || !physicalConfirmed || !verifiedClubId.trim()} onClick={() => review('accept')}>{busy ? 'Assigning…' : 'Accept & assign'}<CheckCircle2 size={15} /></button></div>
      </div> : <div className="admin-request-context"><p><strong>Administrator message:</strong> {request.reviewer_message || 'No reviewer message.'}</p>{request.verified_club_id && <small>Verified club ID · {request.verified_club_id}</small>}</div>}
    </article>
  );
}

function LeaderAccessView({ requests, assignments, transfers, leaderEvents, userSummaries, clubs, onReview, onRevokeAssignment, onCancelTransfer, onModerateEvent }) {
  const [activeTab, setActiveTab] = useState('applications');
  const [search, setSearch] = useState('');
  const requestTabs = [
    ['applications', `Applications (${requests.filter((item) => ['pending', 'approved'].includes(item.status)).length})`],
    ['assignments', `Assignments (${assignments.filter((item) => item.is_active).length})`],
    ['transfers', `Transfers (${transfers.filter((item) => item.status === 'pending').length})`],
    ['events', `Club events (${leaderEvents.length})`],
  ];
  const filteredRequests = requests.filter((request) => ['pending', 'approved'].includes(request.status) && `${request.club_name} ${request.requester_id} ${userSummaries[request.requester_id]?.email || ''}`.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="admin-view-stack">
      <section className="admin-section-header"><div><small>ACCESS / CLUB LEADERS</small><h2>Club Leader management</h2><p>Review applications, confirm first-time checks made in person, manage access transfers, and moderate club events.</p></div></section>
      <div className="admin-tabs" role="tablist" aria-label="Leader access views">{requestTabs.map(([id, label]) => <button type="button" role="tab" aria-selected={activeTab === id} className={activeTab === id ? 'admin-tab-active' : ''} key={id} onClick={() => setActiveTab(id)}>{label}</button>)}</div>
      {(activeTab === 'applications' || activeTab === 'assignments') && <label className="admin-search admin-access-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by club or applicant" /></label>}
      {activeTab === 'applications' && <div className="admin-request-list">{filteredRequests.map((request) => <LeaderRequestCard key={request.id} request={request} userSummary={userSummaries[request.requester_id]} clubs={clubs} onReview={onReview} />)}{!filteredRequests.length && <div className="admin-empty-state">No leader applications need review.</div>}</div>}
      {activeTab === 'assignments' && <div className="admin-governance-list">{assignments.filter((item) => `${item.club_name} ${item.leader_user_id} ${userSummaries[item.leader_user_id]?.email || ''}`.toLowerCase().includes(search.trim().toLowerCase())).map((assignment) => <article className="admin-governance-row" key={assignment.club_id}><span className="admin-governance-icon"><UsersRound size={17} /></span><div><strong>{assignment.club_name}</strong><small>{userSummaries[assignment.leader_user_id]?.display_name || assignment.leader_user_id}{userSummaries[assignment.leader_user_id]?.email ? ` · ${userSummaries[assignment.leader_user_id].email}` : ''}</small><small>Verified {formatDate(assignment.first_verified_at)} · {assignment.club_id}</small></div><AdminBadge status={assignment.is_active ? 'accepted' : 'hidden'} />{assignment.is_active && <button className="admin-danger-button" type="button" onClick={() => onRevokeAssignment(assignment.club_id)}>Revoke access</button>}</article>)}{!assignments.length && <div className="admin-empty-state">No verified leader assignments.</div>}</div>}
      {activeTab === 'transfers' && <div className="admin-governance-list">{transfers.map((transfer) => <article className="admin-governance-row" key={transfer.id}><span className="admin-governance-icon"><ArrowLeftRight size={17} /></span><div><strong>{transfer.club_name}</strong><small>{userSummaries[transfer.from_user_id]?.email || transfer.from_user_id} → {userSummaries[transfer.to_user_id]?.email || transfer.to_user_id}</small><small>{formatDate(transfer.created_at)}</small></div><AdminBadge status={transfer.status} />{transfer.status === 'pending' && <button type="button" className="admin-quiet-button" onClick={() => onCancelTransfer(transfer.id)}>Cancel transfer</button>}</article>)}{!transfers.length && <div className="admin-empty-state">No ownership transfers are recorded.</div>}</div>}
      {activeTab === 'events' && <div className="admin-governance-list">{leaderEvents.map((event) => <article className="admin-governance-row" key={event.id}><span className="admin-governance-icon"><CalendarDays size={17} /></span><div><strong>{event.title}</strong><small>{event.club_name} · {event.venue} · ends {formatDate(event.ends_at)}</small><small>Posted by {userSummaries[event.created_by]?.email || event.created_by}</small></div><AdminBadge status={event.is_published === false ? 'hidden' : 'published'} /><button type="button" className="admin-quiet-button" onClick={() => onModerateEvent(event.id, event.is_published === false)}>{event.is_published === false ? 'Republish' : 'Hide event'}</button></article>)}{!leaderEvents.length && <div className="admin-empty-state">No Club Leader events need review.</div>}</div>}
    </div>
  );
}

function AdminHandoffView({ requests, userSummaries, onHandoff, isPreview = false }) {
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = requests.filter((request) => request.status === 'pending');
  const performHandoff = async () => {
    if (!confirmation || busy || isPreview) return;
    setBusy(true);
    setError('');
    const result = await onHandoff(confirmation.id, `Full administrator control transferred to ${userSummaries[confirmation.requester_id]?.email || 'the approved account'}.`);
    setBusy(false);
    if (result?.error) setError(result.error.message || 'Admin access could not be transferred.');
    else setConfirmation(null);
  };

  return (
    <div className="admin-view-stack">
      <section className="admin-section-header"><div><small>ADMIN ACCESS / REQUESTS</small><h2>Admin access requests</h2><p>{isPreview ? 'Review a sample request. A real admin transfer is disabled in Developer Mode.' : 'Accepting a request transfers the only administrator account. Your access ends immediately.'}</p></div></section>
      <aside className={`admin-security-callout admin-handoff-warning${isPreview ? ' admin-preview-handoff-note' : ''}`}><ArrowDownLeft size={16} /><p>{isPreview ? <><strong>Sample only.</strong> No account or permission can be transferred from this preview.</> : <><strong>Before you transfer:</strong> The other account becomes the only administrator, and you lose access at once. You would need to submit a new request to regain it.</>}</p></aside>
      {error && <p className="admin-inline-error" role="alert"><CircleAlert size={15} />{error}</p>}
      <div className="admin-request-list">{pending.map((request) => <article className="admin-request-card admin-handoff-card" key={request.id}><div className="admin-request-card-head"><div><small>ADMIN ACCESS REQUEST</small><h3>{userSummaries[request.requester_id]?.display_name || userSummaries[request.requester_id]?.email || request.requester_id}</h3><span>{userSummaries[request.requester_id]?.email || request.requester_id}</span></div><AdminBadge status={request.status} /></div><div className="admin-request-context"><p>{request.request_note || 'No reason supplied.'}</p><small>Submitted {formatDate(request.created_at)}</small></div><button type="button" className="admin-danger-button" disabled={isPreview} onClick={() => { setConfirmation(request); setError(''); }}>{isPreview ? 'Unavailable in local preview' : 'Transfer admin access'} <ArrowLeftRight size={15} /></button></article>)}{!pending.length && <div className="admin-empty-state">No admin access requests are waiting.</div>}</div>
      {confirmation && <div className="admin-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target && !busy) setConfirmation(null); }}><section className="admin-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="admin-handoff-confirm-title"><span className="admin-confirm-icon admin-confirm-icon-danger"><LockKeyhole size={22} /></span><small>FINAL CONFIRMATION / FULL TRANSFER</small><h3 id="admin-handoff-confirm-title">Transfer admin access?</h3><p><strong>{userSummaries[confirmation.requester_id]?.email || confirmation.requester_id}</strong> will become the only administrator. You will lose admin access immediately and must submit a new request to regain it.</p><div><button type="button" className="admin-secondary-button" onClick={() => setConfirmation(null)} disabled={busy}>Keep control</button><button type="button" className="admin-danger-button" onClick={performHandoff} disabled={busy}>{busy ? 'Transferring…' : 'Confirm transfer'}</button></div></section></div>}
    </div>
  );
}

function AuditView({ items, userSummaries, isPreview = false }) {
  return <div className="admin-view-stack"><section className="admin-section-header"><div><small>CAMPUS CHANGES</small><h2>Change history</h2><p>{isPreview ? 'These are sample changes. Actions in this preview are not sent to a server.' : 'Review who changed campus information or access, and when the change happened.'}</p></div></section><div className="admin-audit-table">{items.map((item) => <article className="admin-audit-row" key={item.id}><span className="admin-activity-icon"><Activity size={15} /></span><div><strong>{(item.action || 'change').replaceAll('_', ' ')}</strong><small>{(item.resource_type || 'campus item').replaceAll('_', ' ')} · {item.resource_id || '—'}</small><small>{item.actor_email || userSummaries[item.actor_user_id]?.email || item.actor_user_id || 'Administrator'}</small></div><time>{formatDate(item.created_at)}</time></article>)}{!items.length && <div className="admin-empty-state">No changes have been recorded yet.</div>}</div></div>;
}

export default function AdminConsolePage({
  user,
  isPreview = false,
  contentRecords = [],
  leaderRequests = [],
  leaderAssignments = [],
  leaderTransfers = [],
  leaderEvents = [],
  adminRequests = [],
  auditLog = [],
  userSummaries = {},
  clubs = [],
  loadError = '',
  isRefreshing = false,
  onRefresh,
  onExit,
  onSignOut,
  onSaveContent,
  onReviewLeaderRequest,
  onRevokeAssignment,
  onCancelLeaderTransfer,
  onModerateLeaderEvent,
  onHandoffAdmin,
}) {
  const [activeSection, setActiveSection] = useState('overview');
  const displayName = getAdminDisplayName(user);
  const section = ADMIN_CONTENT_SECTIONS.find((item) => item.id === activeSection);
  const activeNav = adminNavigation.find((item) => item.id === activeSection);
  const summaryContent = ADMIN_CONTENT_SECTIONS.flatMap((item) => composeAdminContent(item.items, contentRecords, item.id));
  const stats = {
    publishedContent: summaryContent.filter((item) => item.status === 'published').length,
    pendingLeaderRequests: leaderRequests.filter((item) => item.status === 'pending').length,
    activeAssignments: leaderAssignments.filter((item) => item.is_active).length,
    pendingAdminRequests: adminRequests.filter((item) => item.status === 'pending').length,
  };

  return (
    <div className="admin-console-shell">
      <aside className="admin-console-sidebar">
        <div className="admin-console-brand"><span className="admin-brand-mark"><span /><span /></span><div><strong>CampusTwin</strong><small>ADMINISTRATION</small></div></div>
        <div className="admin-identity-card"><span>{getInitials(displayName)}</span><div><strong>{displayName}</strong><small>{isPreview ? 'LOCAL SAMPLE PREVIEW' : 'ACTIVE ADMINISTRATOR'}</small></div><ShieldCheck size={16} /></div>
        <nav className="admin-console-nav" aria-label="Administrator navigation">
          <p>OVERVIEW</p>
          {adminNavigation.slice(0, 1).map(({ id, label, icon: Icon }) => <button type="button" className={activeSection === id ? 'admin-nav-active' : ''} key={id} onClick={() => setActiveSection(id)}><Icon size={17} /><span>{label}</span>{activeSection === id && <ChevronRight size={14} />}</button>)}
          <p>CAMPUS CONTENT</p>
          {adminNavigation.slice(1, 7).map(({ id, label, icon: Icon }) => <button type="button" className={activeSection === id ? 'admin-nav-active' : ''} key={id} onClick={() => setActiveSection(id)}><Icon size={17} /><span>{label}</span>{activeSection === id && <ChevronRight size={14} />}</button>)}
          <p>ACCESS & HISTORY</p>
          {adminNavigation.slice(7).map(({ id, label, icon: Icon }) => <button type="button" className={activeSection === id ? 'admin-nav-active' : ''} key={id} onClick={() => setActiveSection(id)}><Icon size={17} /><span>{label}</span>{id === 'leader-access' && leaderRequests.filter((item) => item.status === 'pending').length > 0 && <b>{leaderRequests.filter((item) => item.status === 'pending').length}</b>}{activeSection === id && <ChevronRight size={14} />}</button>)}
        </nav>
        <div className="admin-console-sidebar-footer"><button type="button" onClick={onRefresh} disabled={isRefreshing || isPreview} title={isPreview ? 'Sample data does not need refreshing' : undefined}><RefreshCw size={15} className={isRefreshing ? 'admin-refresh-spin' : ''} />{isPreview ? 'Sample data' : isRefreshing ? 'Refreshing data…' : 'Refresh data'}</button><button type="button" onClick={onExit}><ArrowRight size={15} />Return to portal</button><button type="button" onClick={onSignOut}><LogOut size={15} />{isPreview ? 'Exit Developer Mode' : 'Sign out'}</button></div>
      </aside>
      <main className="admin-console-main">
        <header className="admin-console-topbar"><div><small>{isPreview ? 'SAMPLE PREVIEW / ' : 'ADMINISTRATION / '}{activeNav?.label.toUpperCase() || 'OVERVIEW'}</small><h1>{activeNav?.label || 'Overview'}</h1></div><div className="admin-console-topbar-actions"><span className={`admin-live-status${isPreview ? ' admin-preview-status' : ''}`}><i />{isPreview ? 'SAMPLE DATA' : 'ADMIN ACTIVE'}</span><span className="admin-console-avatar" aria-hidden="true">{getInitials(displayName)}</span></div></header>
        {isPreview && <aside className="admin-preview-banner" role="status"><LockKeyhole size={15} /><span>Sample preview only. Edits stay in memory and disappear when you exit or refresh. Nothing changes in real accounts or shared campus data.</span></aside>}
        {loadError && <aside className="admin-load-error" role="alert"><CircleAlert size={16} /><span>{loadError}</span><button type="button" onClick={onRefresh}>Retry</button></aside>}
        {activeSection === 'overview' && <Overview stats={stats} recentActivity={auditLog} onNavigate={setActiveSection} isPreview={isPreview} />}
        {section && <ContentManager key={activeSection} type={activeSection} baseContent={section.items} records={contentRecords} onSaveContent={onSaveContent} isPreview={isPreview} />}
        {activeSection === 'leader-access' && <LeaderAccessView requests={leaderRequests} assignments={leaderAssignments} transfers={leaderTransfers} leaderEvents={leaderEvents} userSummaries={userSummaries} clubs={clubs} onReview={onReviewLeaderRequest} onRevokeAssignment={onRevokeAssignment} onCancelTransfer={onCancelLeaderTransfer} onModerateEvent={onModerateLeaderEvent} />}
        {activeSection === 'admin-handoff' && <AdminHandoffView requests={adminRequests} userSummaries={userSummaries} onHandoff={onHandoffAdmin} isPreview={isPreview} />}
        {activeSection === 'audit' && <AuditView items={auditLog} userSummaries={userSummaries} isPreview={isPreview} />}
      </main>
    </div>
  );
}
