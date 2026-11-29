import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, CheckCircle2, Clock3, Info, LockKeyhole, ShieldCheck, UsersRound } from 'lucide-react';
import { clubs as defaultClubs } from './data.js';
import { getSupabaseClient, isSupabaseConfigured } from './auth/supabase.js';

const REQUEST_TABLE = 'campustwin_club_leader_requests';
const REQUEST_COLUMNS = 'id, club_id, club_name, leadership_role, verification_note, reviewer_message, verified_club_id, status, created_at';
const LEGACY_REQUEST_COLUMNS = 'id, club_id, club_name, leadership_role, verification_note, status, created_at';
const localRequestPrefix = 'campustwin-club-leader-requests-v1';

function getLocalRequestKey(user) {
  return `${localRequestPrefix}:${user?.id || 'local-preview'}`;
}

function loadLocalRequests(key) {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) || '[]');
    if (!Array.isArray(saved)) return [];
    return saved
      .filter((request) => request && typeof request.club_name === 'string')
      .map((request) => ({
        id: typeof request.id === 'string' ? request.id : `local-${Date.now()}`,
        club_id: typeof request.club_id === 'string' ? request.club_id : 'local-club',
        club_name: request.club_name.slice(0, 120),
        leadership_role: request.leadership_role === 'core-team' ? 'core-team' : 'club-leader',
        verification_note: typeof request.verification_note === 'string' ? request.verification_note.slice(0, 600) : '',
        // Browser-local state is never accepted as proof of verification.
        status: 'pending',
        created_at: typeof request.created_at === 'string' ? request.created_at : new Date().toISOString(),
        local_only: true,
      }));
  } catch {
    return [];
  }
}

function getProfileName(user) {
  const metadata = user?.user_metadata || {};
  return metadata.name?.trim()
    || metadata.full_name?.trim()
    || metadata.user_name?.trim()
    || user?.email?.split('@')[0]
    || 'CampusTwin member';
}

function getInitials(name) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0][0]}${parts.at(-1)[0]}`.toUpperCase();
  return (parts[0] || 'CT').slice(0, 2).toUpperCase();
}

function getRoleLabel(role) {
  return role === 'core-team' ? 'Club core team' : 'Club leader';
}

function getStatusLabel(status) {
  if (status === 'approved') return 'Accepted';
  if (status === 'rejected') return 'Review needed';
  return 'Pending review';
}

function getStatusTone(status) {
  // An accepted application alone is not verified access; the assignment row is authoritative.
  if (status === 'approved') return 'pending';
  if (status === 'rejected') return 'needs-update';
  return 'pending';
}

function isMissingRequestTable(error) {
  return error?.code === '42P01'
    || error?.code === 'PGRST205'
    || /campustwin_club_leader_requests.*(not found|does not exist)|schema cache/i.test(error?.message || '');
}

function isMissingReviewerFields(error) {
  return ['42703', 'PGRST204'].includes(error?.code)
    && /reviewer_message|verified_club_id/i.test(error?.message || '');
}

async function fetchUserRequests(client, userId) {
  const extended = await client
    .from(REQUEST_TABLE)
    .select(REQUEST_COLUMNS)
    .eq('requester_id', userId)
    .order('created_at', { ascending: false })
    .limit(20);
  if (!isMissingReviewerFields(extended.error)) return { ...extended, hasReviewerFields: true };
  const legacy = await client
    .from(REQUEST_TABLE)
    .select(LEGACY_REQUEST_COLUMNS)
    .eq('requester_id', userId)
    .order('created_at', { ascending: false })
    .limit(20);
  return { ...legacy, hasReviewerFields: false };
}

function getLoadErrorMessage(error) {
  if (isMissingRequestTable(error)) {
    return 'Verification requests are not connected yet. A maintainer needs to apply the isolated CampusTwin request-table migration before applications can be sent.';
  }
  return 'Could not load verification requests. Check your connection and reload this page.';
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function IncomingLeaderTransfers({ transfers, onAccept, onDecline }) {
  const [busyId, setBusyId] = useState('');
  const [feedback, setFeedback] = useState(null);
  const respond = async (transfer, action) => {
    if (busyId) return;
    setBusyId(transfer.id);
    setFeedback(null);
    const { error } = await action(transfer.id);
    setFeedback(error
      ? { type: 'error', text: error.message || 'This ownership transfer could not be completed.' }
      : { type: 'success', text: action === onAccept ? 'Ownership accepted. Verified leader access is being updated.' : 'Transfer declined.' });
    setBusyId('');
  };

  return (
    <section className="leader-request-history leader-transfer-inbox" aria-labelledby="leader-transfer-inbox-title">
      <div className="leader-history-heading"><div><small>OWNERSHIP TRANSFER</small><h2 id="leader-transfer-inbox-title">Incoming invitation</h2></div><span>{transfers.length}</span></div>
      <p className="leader-history-empty leader-transfer-explainer">A verified Club Leader has offered you ownership of a group. Accepting moves the assignment to this account; no administrator approval is required for later transfers.</p>
      <div className="leader-history-list">
        {transfers.map((transfer) => (
          <article className="leader-history-item" key={transfer.id}>
            <span className="leader-history-icon leader-status-icon-pending"><UsersRound size={16} /></span>
            <div className="leader-history-copy"><strong>{transfer.club_name}</strong><span>Invitation sent to {transfer.recipient_email} · {formatDate(transfer.created_at)}</span><small className="leader-transfer-rule">The current leader keeps ownership until you accept.</small></div>
            <div className="leader-transfer-actions">
              <button className="button button-lime" type="button" disabled={busyId === transfer.id} onClick={() => respond(transfer, onAccept)}>{busyId === transfer.id ? 'Updating…' : 'Accept'}</button>
              <button className="button button-outline" type="button" disabled={busyId === transfer.id} onClick={() => respond(transfer, onDecline)}>Decline</button>
            </div>
          </article>
        ))}
      </div>
      {feedback && <p className={`leader-feedback leader-feedback-${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>{feedback.text}</p>}
    </section>
  );
}

export default function ClubLeaderApplicationPage({ user, developerMode = false, clubList = defaultClubs, assignments = [], accessLoading = false, accessError = '', incomingTransfers = [], onAcceptTransfer, onDeclineTransfer, onRefreshAccess, onOpenLeaderProfile }) {
  const isLocalOnly = developerMode || !user?.id || !isSupabaseConfigured;
  const localRequestKey = getLocalRequestKey(user);
  const [requests, setRequests] = useState(() => (isLocalOnly ? loadLocalRequests(localRequestKey) : []));
  const [supportsReviewerFields, setSupportsReviewerFields] = useState(true);
  const [requestRefreshKey, setRequestRefreshKey] = useState(0);
  const [isLoading, setIsLoading] = useState(!isLocalOnly);
  const [isStorageReady, setIsStorageReady] = useState(isLocalOnly);
  const [storageError, setStorageError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [selectedClubId, setSelectedClubId] = useState('');
  const [newClubName, setNewClubName] = useState('');
  const [leadershipRole, setLeadershipRole] = useState('club-leader');
  const [verificationNote, setVerificationNote] = useState('');
  const [confirmsRole, setConfirmsRole] = useState(false);

  useEffect(() => {
    if (!isLocalOnly) return;
    try {
      window.localStorage.setItem(localRequestKey, JSON.stringify(requests));
    } catch {
      // Preview requests remain usable in memory when local storage is unavailable.
    }
  }, [isLocalOnly, localRequestKey, requests]);

  useEffect(() => {
    if (isLocalOnly || !user?.id) return undefined;
    let isMounted = true;
    const client = getSupabaseClient();
    setIsLoading(true);
    setIsStorageReady(false);
    setStorageError('');

    if (!client) {
      setStorageError('CampusTwin request storage is not available in this session.');
      setIsLoading(false);
      return undefined;
    }

    const loadRequests = async () => {
      const { data, error, hasReviewerFields } = await fetchUserRequests(client, user.id);
      if (!isMounted) return;
      setSupportsReviewerFields(hasReviewerFields);
      if (error) {
        setStorageError(getLoadErrorMessage(error));
        setRequests([]);
        setIsStorageReady(false);
      } else {
        setRequests(Array.isArray(data) ? data : []);
        setIsStorageReady(true);
      }
      setIsLoading(false);
    };

    loadRequests().catch(() => {
      if (!isMounted) return;
      setStorageError('Could not load verification requests. Check your connection and reload this page.');
      setIsStorageReady(false);
      setIsLoading(false);
    });

    return () => { isMounted = false; };
  }, [isLocalOnly, requestRefreshKey, user?.id]);

  const accountRole = developerMode
    ? 'Developer preview'
    : hasVerifiedLeaderAccess ? 'Verified Club leader'
      : user?.user_metadata?.campustwin_profile_role === 'club-leader' ? 'Club leader' : 'Student';
  const accountRoleSuffix = developerMode
    ? ' · local only'
    : accountRole === 'Verified Club leader' ? ` · ${assignments.length} verified ${assignments.length === 1 ? 'club' : 'clubs'}`
      : accountRole === 'Club leader' ? ' · self-reported' : user?.id ? ' account' : ' · local profile';
  const name = getProfileName(user);
  const hasVerifiedLeaderAccess = !isLocalOnly && assignments.length > 0;
  const hasAcceptedRequest = requests.some((request) => request.status === 'approved');
  const hasPendingRequest = requests.some((request) => request.status === 'pending');
  const hasNeedsUpdate = requests.some((request) => request.status === 'rejected');
  const profileStatus = isLocalOnly
    ? { label: 'Local preview only', tone: 'checking' }
    : isLoading || accessLoading
      ? { label: 'Checking access', tone: 'checking' }
      : hasVerifiedLeaderAccess
        ? { label: 'Verified access active', tone: 'verified' }
        : hasPendingRequest
          ? { label: 'In-person verification pending', tone: 'pending' }
          : hasAcceptedRequest
            ? { label: 'Accepted · access not active', tone: 'pending' }
            : hasNeedsUpdate
              ? { label: 'Review needed', tone: 'needs-update' }
              : { label: 'No application', tone: 'unverified' };
  const ProfileStatusIcon = profileStatus.tone === 'verified'
    ? ShieldCheck
    : profileStatus.tone === 'pending' || profileStatus.tone === 'checking' ? Clock3 : Info;
  const selectedClub = clubList.find((club) => club.id === selectedClubId);
  const clubName = selectedClubId === 'new-club' ? newClubName.trim() : selectedClub?.name || '';
  const isFormValid = Boolean(clubName && confirmsRole && !isSubmitting && (isLocalOnly || isStorageReady));
  const memberName = user?.email || (developerMode ? 'Developer preview · local only' : 'Local demo · no account');
  const refreshStatus = () => {
    setRequestRefreshKey((current) => current + 1);
    onRefreshAccess?.();
  };

  const submitRequest = async (event) => {
    event.preventDefault();
    if (!isFormValid) return;
    setIsSubmitting(true);
    setFeedback(null);

    const requestPayload = {
      requester_id: user?.id,
      club_id: selectedClubId === 'new-club' ? 'new-club' : selectedClubId,
      club_name: clubName,
      leadership_role: leadershipRole,
      verification_note: verificationNote.trim(),
    };

    if (isLocalOnly) {
      const localRequest = {
        ...requestPayload,
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        status: 'pending',
        created_at: new Date().toISOString(),
        local_only: true,
      };
      setRequests((current) => [localRequest, ...current]);
      setFeedback({ type: 'success', text: 'Saved in this browser preview only. It was not sent to an administrator and cannot unlock the verified profile or leader actions.' });
    } else {
      try {
        const client = getSupabaseClient();
        if (!client) {
          setFeedback({ type: 'error', text: 'CampusTwin request storage is not available in this session.' });
          setIsSubmitting(false);
          return;
        }
        const { data, error } = await client
          .from(REQUEST_TABLE)
          .insert(requestPayload)
          .select(supportsReviewerFields ? REQUEST_COLUMNS : LEGACY_REQUEST_COLUMNS)
          .single();
        if (error) {
          const message = isMissingRequestTable(error)
            ? 'The Club Leader Requests migration has not been applied yet. No request was sent.'
            : 'The verification request could not be sent. Check the CampusTwin request-table setup and try again.';
          setFeedback({ type: 'error', text: message });
          setIsSubmitting(false);
          return;
        }
        setRequests((current) => [data, ...current]);
        setFeedback({ type: 'success', text: 'Application submitted. First-time leader allocation requires in-person administrator verification. The private profile stays locked until an administrator records the verified club assignment.' });
      } catch {
        setFeedback({ type: 'error', text: 'The verification request could not be sent. Check your connection and try again.' });
        setIsSubmitting(false);
        return;
      }
    }

    setSelectedClubId('');
    setNewClubName('');
    setLeadershipRole('club-leader');
    setVerificationNote('');
    setConfirmsRole(false);
    setIsSubmitting(false);
  };

  return (
    <div className="page-stack leader-profile-page leader-application-page">
      <div className="page-intro leader-page-intro">
        <div>
          <div className="eyebrow"><span className="eyebrow-live-dot" />CAMPUS LIFE / LEADER APPLICATION</div>
          <h1>Club leader access request</h1>
          <p>This is the application and status page. A club’s first leader allocation requires an accepted application and in-person administrator verification; later ownership transfers can be accepted on the web without another administrator review.</p>
        </div>
        <span className="leader-account-role"><Info size={14} /> {accountRole}{accountRoleSuffix}</span>
      </div>

      <section className="leader-profile-identity" aria-label="Your CampusTwin profile">
        <span className="leader-profile-avatar" aria-hidden="true">{getInitials(name)}</span>
        <div className="leader-profile-identity-copy">
          <small>{developerMode || !user?.id ? 'YOUR LOCAL PROFILE' : 'YOUR ACCOUNT'}</small>
          <h2>{name}</h2>
          <span>{memberName}</span>
        </div>
        <span className={`leader-status-pill leader-status-${profileStatus.tone}`}><ProfileStatusIcon size={15} />{profileStatus.label}</span>
      </section>

      {isLocalOnly && (
        <aside className="leader-local-notice" role="note">
          <Info size={16} />
          <span><strong>Local preview only.</strong> Requests stay in this browser and are never sent to an administrator. They cannot unlock the verified profile, event publishing, or ownership transfer.</span>
        </aside>
      )}
      {!isLocalOnly && storageError && (
        <aside className="leader-storage-notice" role="status">
          <Info size={16} />
          <span>{storageError}</span>
        </aside>
      )}
      {!isLocalOnly && accessError && (
        <aside className="leader-storage-notice" role="status">
          <LockKeyhole size={16} />
          <span>{accessError}</span>
        </aside>
      )}
      {hasVerifiedLeaderAccess && (
        <aside className="leader-local-notice leader-active-assignment-notice" role="status">
          <ShieldCheck size={16} />
          <span><strong>Verified leader access is active.</strong> This account has {assignments.length} administrator-verified club {assignments.length === 1 ? 'assignment' : 'assignments'}.</span>
          {onOpenLeaderProfile && <button type="button" onClick={onOpenLeaderProfile}>Open profile <ArrowRight size={14} /></button>}
        </aside>
      )}
      {incomingTransfers.length > 0 && <IncomingLeaderTransfers transfers={incomingTransfers} onAccept={onAcceptTransfer} onDecline={onDeclineTransfer} />}

      <div className="leader-profile-grid">
        <section className="leader-panel leader-request-panel" aria-labelledby="leader-request-title">
          <div className="leader-panel-heading">
            <span className="leader-panel-icon"><ShieldCheck size={18} /></span>
            <div><small>FIRST-TIME ACCESS</small><h2 id="leader-request-title">Apply for Club leader access</h2></div>
          </div>
          <p className="leader-panel-intro">Tell us which group you represent. First-time leader allocation requires an administrator to verify you in person; they may send meeting details or next steps in the application message below.</p>
          <form className="leader-request-form" onSubmit={submitRequest}>
            <label>
              <span>STUDENT GROUP</span>
              <select value={selectedClubId} onChange={(event) => setSelectedClubId(event.target.value)} required>
                <option value="" disabled>Select a club</option>
                {clubList.filter((club) => club.category && club.description).map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}
                <option value="new-club">A new student group</option>
              </select>
            </label>
            {selectedClubId === 'new-club' && (
              <label>
                <span>PROPOSED GROUP NAME</span>
                <input value={newClubName} onChange={(event) => setNewClubName(event.target.value)} placeholder="e.g. Campus Robotics Circle" maxLength={120} required />
              </label>
            )}
            <label>
              <span>YOUR ROLE IN THIS GROUP</span>
              <select value={leadershipRole} onChange={(event) => setLeadershipRole(event.target.value)}>
                <option value="club-leader">Club leader</option>
                <option value="core-team">Club core team</option>
              </select>
            </label>
            <label>
              <span>IN-PERSON VERIFICATION NOTES <small>OPTIONAL</small></span>
              <textarea value={verificationNote} onChange={(event) => setVerificationNote(event.target.value)} placeholder="For example, a suitable time or place to meet the campus administrator. First-time allocation still requires in-person verification. Do not include passwords or sensitive documents." rows={4} maxLength={600} />
              <small className="leader-character-count">{verificationNote.length}/600</small>
            </label>
            <label className="leader-confirm-row">
              <input type="checkbox" checked={confirmsRole} onChange={(event) => setConfirmsRole(event.target.checked)} required />
              <span>I understand this is an application only. Choosing a Club leader signup role does not verify me or unlock the private profile; initial access requires administrator verification.</span>
            </label>
            {feedback && <p className={`leader-feedback leader-feedback-${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>{feedback.text}</p>}
            <button className="button button-lime leader-submit-button" type="submit" disabled={!isFormValid}>
              {isSubmitting ? 'Submitting…' : isLocalOnly ? 'Save local preview application' : 'Submit access application'}
              {!isSubmitting && <ArrowRight size={15} />}
            </button>
            {!isLocalOnly && !isStorageReady && !storageError && <p className="leader-form-wait">Checking secure request storage…</p>}
          </form>
        </section>

        <div className="leader-profile-side-stack">
          <section className="leader-panel leader-verification-panel" aria-labelledby="leader-status-title">
            <div className="leader-verification-header">
              <div className="leader-panel-heading">
                <span className={`leader-panel-icon leader-status-icon-${profileStatus.tone}`}><Clock3 size={18} /></span>
                <div><small>APPLICATION STATUS</small><h2 id="leader-status-title">{profileStatus.label}</h2></div>
              </div>
              {!isLocalOnly && <button className="leader-refresh-button" type="button" onClick={refreshStatus} disabled={isLoading || accessLoading}>{isLoading || accessLoading ? 'Refreshing…' : 'Refresh status'}</button>}
            </div>
            <p>{isLocalOnly
              ? 'A local application is only a browser preview. It cannot create a verified assignment or reveal the private profile.'
              : hasVerifiedLeaderAccess
                ? 'This account currently owns an administrator-verified club assignment. The private profile is available from the verified profile link.'
                : hasPendingRequest
                  ? 'Your first-time allocation is awaiting administrator review and in-person verification. The private profile and publishing remain locked.'
                  : hasAcceptedRequest
                    ? 'The application is accepted, but the private profile stays locked until an administrator provisions the verified account-to-club assignment.'
                    : hasNeedsUpdate
                      ? 'An administrator reviewed the application. Read any message below and follow the next steps before reapplying.'
                      : 'No access application is recorded yet. Submit one to begin first-time administrator verification.'}</p>
            <div className="leader-verification-rule"><LockKeyhole size={14} /><span>Only a first-time administrator-verified assignment unlocks the profile. Future ownership transfers are initiated by the current leader and accepted by the receiving account; no admin approval is needed for those handoffs.</span></div>
          </section>

          <section className="leader-panel leader-tools-panel" aria-labelledby="leader-tools-title">
            <div className="leader-panel-heading">
              <span className="leader-panel-icon leader-panel-icon-muted"><LockKeyhole size={17} /></span>
              <div><small>ACCESS AFTER VERIFICATION</small><h2 id="leader-tools-title">What approval unlocks</h2></div>
            </div>
            <p>Only an active verified assignment unlocks the private leader profile and publishing for its assigned club. The signup role and application status alone do not grant access.</p>
            <ul className="leader-tool-list">
              <li><span><ShieldCheck size={15} />Open private Club leader profile</span><small>{hasVerifiedLeaderAccess ? 'Available' : 'Locked'}</small></li>
              <li><span><CalendarDays size={15} />Publish events for assigned clubs</span><small>{hasVerifiedLeaderAccess ? 'Available' : 'Locked'}</small></li>
              <li><span><UsersRound size={15} />Manage club members</span><small>Not included</small></li>
            </ul>
          </section>
        </div>
      </div>

      <section className="leader-request-history" aria-labelledby="leader-history-title">
        <div className="leader-history-heading"><div><small>YOUR REQUESTS</small><h2 id="leader-history-title">Application history</h2></div><span>{isLoading ? 'Loading…' : `${requests.length} ${requests.length === 1 ? 'application' : 'applications'}`}</span></div>
        {requests.length ? (
          <div className="leader-history-list">
            {requests.slice(0, 10).map((request) => (
              <article className="leader-history-item" key={request.id}>
                <span className={`leader-history-icon leader-status-icon-${getStatusTone(request.status)}`}>
                  {request.status === 'approved' ? <CheckCircle2 size={16} /> : request.status === 'rejected' ? <Info size={16} /> : <Clock3 size={16} />}
                </span>
                <div className="leader-history-copy"><strong>{request.club_name}</strong><span>{getRoleLabel(request.leadership_role)} · Submitted {formatDate(request.created_at)}</span>{request.reviewer_message?.trim() && <small className="leader-reviewer-message"><Info size={13} />Administrator message: {request.reviewer_message}</small>}</div>
                <span className={`leader-status-pill leader-status-${getStatusTone(request.status)}`}>{getStatusLabel(request.status)}</span>
              </article>
            ))}
          </div>
        ) : (
          <p className="leader-history-empty">{isLoading ? 'Loading your applications…' : 'No applications yet. Submit a request to begin first-time administrator verification.'}</p>
        )}
      </section>
    </div>
  );
}
