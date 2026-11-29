import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, CheckCircle2, Clock3, Info, LockKeyhole, ShieldCheck, UsersRound } from 'lucide-react';
import { clubs } from './data.js';
import { getSupabaseClient, isSupabaseConfigured } from './auth/supabase.js';

const REQUEST_TABLE = 'campustwin_club_leader_requests';
const REQUEST_COLUMNS = 'id, club_id, club_name, leadership_role, verification_note, status, created_at';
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
  if (status === 'approved') return 'Verified';
  if (status === 'rejected') return 'Review needed';
  return 'Pending review';
}

function getStatusTone(status) {
  if (status === 'approved') return 'verified';
  if (status === 'rejected') return 'needs-update';
  return 'pending';
}

function isMissingRequestTable(error) {
  return error?.code === '42P01'
    || error?.code === 'PGRST205'
    || /campustwin_club_leader_requests.*(not found|does not exist)|schema cache/i.test(error?.message || '');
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

export default function ClubLeaderProfilePage({ user, developerMode = false, previewLeaderMode = false }) {
  const isLocalOnly = developerMode || !user?.id || !isSupabaseConfigured;
  const localRequestKey = getLocalRequestKey(user);
  const [requests, setRequests] = useState(() => (isLocalOnly ? loadLocalRequests(localRequestKey) : []));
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
      const { data, error } = await client
        .from(REQUEST_TABLE)
        .select(REQUEST_COLUMNS)
        .eq('requester_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20);
      if (!isMounted) return;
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
  }, [isLocalOnly, user?.id]);

  const accountRole = developerMode
    ? previewLeaderMode ? 'Club leader preview' : 'Developer preview'
    : user?.user_metadata?.campustwin_profile_role === 'club-leader' ? 'Club leader' : 'Student';
  const accountRoleSuffix = developerMode ? ' · local only' : accountRole === 'Club leader' ? ' · selected' : user?.id ? ' account' : ' · local profile';
  const name = getProfileName(user);
  const hasVerifiedClub = requests.some((request) => request.status === 'approved');
  const hasPendingRequest = requests.some((request) => request.status === 'pending');
  const hasNeedsUpdate = requests.some((request) => request.status === 'rejected');
  const profileStatus = isLoading
    ? { label: 'Checking status', tone: 'checking' }
    : hasVerifiedClub
      ? { label: 'Verified', tone: 'verified' }
      : hasPendingRequest
        ? { label: 'Verification pending', tone: 'pending' }
        : hasNeedsUpdate
          ? { label: 'Review needed', tone: 'needs-update' }
          : { label: 'Not verified', tone: 'unverified' };
  const ProfileStatusIcon = profileStatus.tone === 'verified'
    ? ShieldCheck
    : profileStatus.tone === 'pending' || profileStatus.tone === 'checking' ? Clock3 : Info;
  const selectedClub = clubs.find((club) => club.id === selectedClubId);
  const clubName = selectedClubId === 'new-club' ? newClubName.trim() : selectedClub?.name || '';
  const isFormValid = Boolean(clubName && confirmsRole && !isSubmitting && (isLocalOnly || isStorageReady));
  const memberName = user?.email || (developerMode ? 'Developer preview · local only' : 'Local demo · no account');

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
      setFeedback({ type: 'success', text: 'Saved in this browser preview only. This did not send a request for review or grant leader access.' });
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
          .select(REQUEST_COLUMNS)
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
        setFeedback({ type: 'success', text: 'Verification request submitted. Your account remains unverified until a reviewer approves it.' });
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
    <div className="page-stack leader-profile-page">
      <div className="page-intro leader-page-intro">
        <div>
          <div className="eyebrow"><span className="eyebrow-live-dot" />CAMPUS LIFE / LEADER PROFILE</div>
          <h1>Club leader profile</h1>
          <p>Link your account to a student group and request verification. Choosing a leader role is not proof of leadership.</p>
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
          <span><strong>Local preview only.</strong> Requests stay in this browser and are never sent for review or used to grant permissions.</span>
        </aside>
      )}
      {!isLocalOnly && storageError && (
        <aside className="leader-storage-notice" role="status">
          <Info size={16} />
          <span>{storageError}</span>
        </aside>
      )}

      <div className="leader-profile-grid">
        <section className="leader-panel leader-request-panel" aria-labelledby="leader-request-title">
          <div className="leader-panel-heading">
            <span className="leader-panel-icon"><ShieldCheck size={18} /></span>
            <div><small>REQUEST ACCESS</small><h2 id="leader-request-title">Verify your club role</h2></div>
          </div>
          <p className="leader-panel-intro">Tell us which group you represent and how your role can be confirmed. A reviewer must approve the request before the profile is marked verified.</p>
          <form className="leader-request-form" onSubmit={submitRequest}>
            <label>
              <span>STUDENT GROUP</span>
              <select value={selectedClubId} onChange={(event) => setSelectedClubId(event.target.value)} required>
                <option value="" disabled>Select a club</option>
                {clubs.filter((club) => club.category && club.description).map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}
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
              <span>HOW CAN YOUR ROLE BE CONFIRMED? <small>OPTIONAL</small></span>
              <textarea value={verificationNote} onChange={(event) => setVerificationNote(event.target.value)} placeholder="For example: a public club page, staff contact, or where your appointment is recorded. Do not include passwords or sensitive documents." rows={4} maxLength={600} />
              <small className="leader-character-count">{verificationNote.length}/600</small>
            </label>
            <label className="leader-confirm-row">
              <input type="checkbox" checked={confirmsRole} onChange={(event) => setConfirmsRole(event.target.checked)} required />
              <span>I understand this is a request only; it does not make me verified or unlock publishing and member-management tools.</span>
            </label>
            {feedback && <p className={`leader-feedback leader-feedback-${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>{feedback.text}</p>}
            <button className="button button-lime leader-submit-button" type="submit" disabled={!isFormValid}>
              {isSubmitting ? 'Submitting…' : isLocalOnly ? 'Save local preview request' : 'Send verification request'}
              {!isSubmitting && <ArrowRight size={15} />}
            </button>
            {!isLocalOnly && !isStorageReady && !storageError && <p className="leader-form-wait">Checking secure request storage…</p>}
          </form>
        </section>

        <div className="leader-profile-side-stack">
          <section className="leader-panel leader-verification-panel" aria-labelledby="leader-status-title">
            <div className="leader-panel-heading">
              <span className={`leader-panel-icon leader-status-icon-${profileStatus.tone}`}><Clock3 size={18} /></span>
              <div><small>VERIFICATION</small><h2 id="leader-status-title">{profileStatus.label}</h2></div>
            </div>
            <p>{hasVerifiedClub
              ? 'A CampusTwin reviewer approved at least one club association for this account.'
              : hasPendingRequest
                ? 'Your request is awaiting review. The role remains unverified until its status is changed by a trusted reviewer.'
                : hasNeedsUpdate
                  ? 'A reviewer completed a review. Check the request history for details before sending another request.'
                  : 'No approved club association is linked to this account yet.'}</p>
            <div className="leader-verification-rule"><LockKeyhole size={14} /><span>Only a reviewer can change request status. Self-selected roles and browser-local data never grant access.</span></div>
          </section>

          <section className="leader-panel leader-tools-panel" aria-labelledby="leader-tools-title">
            <div className="leader-panel-heading">
              <span className="leader-panel-icon leader-panel-icon-muted"><LockKeyhole size={17} /></span>
              <div><small>LEADER CONTROLS</small><h2 id="leader-tools-title">Kept safe for now</h2></div>
            </div>
            <p>These are the controls this profile is designed to support. They stay unavailable until verified roles and secure shared publishing are connected.</p>
            <ul className="leader-tool-list">
              <li><span><UsersRound size={15} />Edit club details</span><small>Locked</small></li>
              <li><span><CalendarDays size={15} />Create club events</span><small>Locked</small></li>
              <li><span><ShieldCheck size={15} />Review membership requests</span><small>Locked</small></li>
            </ul>
          </section>
        </div>
      </div>

      <section className="leader-request-history" aria-labelledby="leader-history-title">
        <div className="leader-history-heading"><div><small>YOUR REQUESTS</small><h2 id="leader-history-title">Verification history</h2></div><span>{isLoading ? 'Loading…' : `${requests.length} ${requests.length === 1 ? 'request' : 'requests'}`}</span></div>
        {requests.length ? (
          <div className="leader-history-list">
            {requests.slice(0, 10).map((request) => (
              <article className="leader-history-item" key={request.id}>
                <span className={`leader-history-icon leader-status-icon-${getStatusTone(request.status)}`}>
                  {request.status === 'approved' ? <CheckCircle2 size={16} /> : request.status === 'rejected' ? <Info size={16} /> : <Clock3 size={16} />}
                </span>
                <div className="leader-history-copy"><strong>{request.club_name}</strong><span>{getRoleLabel(request.leadership_role)} · Submitted {formatDate(request.created_at)}</span></div>
                <span className={`leader-status-pill leader-status-${getStatusTone(request.status)}`}>{getStatusLabel(request.status)}</span>
              </article>
            ))}
          </div>
        ) : (
          <p className="leader-history-empty">{isLoading ? 'Loading your requests…' : 'No verification requests yet. Your account has no verified club association.'}</p>
        )}
      </section>
    </div>
  );
}
