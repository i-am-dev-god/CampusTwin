import { useState } from 'react';
import { ArrowRight, CalendarDays, CheckCircle2, Info, Mail, ShieldCheck, UsersRound, X } from 'lucide-react';

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function AssignmentCard({ assignment, pendingTransfers, onRequestTransfer, onCancelTransfer }) {
  const [recipientEmail, setRecipientEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const pendingTransfer = pendingTransfers.find((transfer) => transfer.club_id === assignment.club_id);

  const requestTransfer = async (event) => {
    event.preventDefault();
    if (busy || !recipientEmail.trim()) return;
    setBusy(true);
    setFeedback(null);
    const { error } = await onRequestTransfer(assignment.club_id, recipientEmail.trim());
    setFeedback(error
      ? { type: 'error', text: error.message || 'The transfer invitation could not be sent.' }
      : { type: 'success', text: 'Invitation sent. Your verified access remains active until the receiving account accepts.' });
    if (!error) setRecipientEmail('');
    setBusy(false);
  };

  const cancelTransfer = async () => {
    if (!pendingTransfer || busy) return;
    setBusy(true);
    setFeedback(null);
    const { error } = await onCancelTransfer(pendingTransfer.id);
    setFeedback(error
      ? { type: 'error', text: error.message || 'The pending transfer could not be cancelled.' }
      : { type: 'success', text: 'Transfer cancelled. Ownership stays with this account.' });
    setBusy(false);
  };

  return (
    <article className="leader-assignment-card">
      <div className="leader-assignment-heading">
        <span className="leader-panel-icon"><UsersRound size={18} /></span>
        <div><small>VERIFIED CLUB ASSIGNMENT</small><h2>{assignment.club_name}</h2></div>
        <span className="leader-status-pill leader-status-verified"><CheckCircle2 size={14} />Active</span>
      </div>
      <div className="leader-assignment-meta">
        <span><ShieldCheck size={14} /> First verified {formatDate(assignment.first_verified_at)}</span>
        {assignment.updated_at && assignment.updated_at !== assignment.first_verified_at && <span>Ownership last changed {formatDate(assignment.updated_at)}</span>}
      </div>

      <section className="leader-transfer-panel" aria-labelledby={`transfer-title-${assignment.club_id}`}>
        <div className="leader-panel-heading">
          <span className="leader-panel-icon leader-panel-icon-muted"><ArrowRight size={17} /></span>
          <div><small>HAND OVER OWNERSHIP</small><h3 id={`transfer-title-${assignment.club_id}`}>Transfer to another account</h3></div>
        </div>
        {pendingTransfer ? (
          <div className="leader-transfer-pending">
            <p>Invitation pending for <strong>{pendingTransfer.recipient_email}</strong>. The recipient must sign in and accept; no administrator approval is needed for a later transfer.</p>
            <button className="button button-outline" type="button" onClick={cancelTransfer} disabled={busy}><X size={14} />{busy ? 'Cancelling…' : 'Cancel invitation'}</button>
          </div>
        ) : (
          <>
            <p>Enter the email address of an existing, confirmed CampusTwin account. The recipient must accept before ownership moves; until then, you remain the verified leader.</p>
            <form className="leader-transfer-form" onSubmit={requestTransfer}>
              <label><span>RECEIVING ACCOUNT EMAIL</span><span className="leader-transfer-email"><Mail size={15} /><input type="email" value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} placeholder="leader@example.edu" autoComplete="email" required /></span></label>
              <button className="button button-lime" type="submit" disabled={busy || !recipientEmail.trim()}>{busy ? 'Sending…' : 'Send transfer invitation'}<ArrowRight size={14} /></button>
            </form>
          </>
        )}
        {feedback && <p className={`leader-feedback leader-feedback-${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>{feedback.text}</p>}
      </section>
    </article>
  );
}

export default function ClubLeaderPortalPage({ user, assignments = [], outgoingTransfers = [], onRequestTransfer, onCancelTransfer, onPostEvent }) {
  const pendingTransfers = outgoingTransfers.filter((transfer) => transfer.status === 'pending');
  const displayName = user?.user_metadata?.name?.trim()
    || user?.user_metadata?.full_name?.trim()
    || user?.email?.split('@')[0]
    || 'CampusTwin member';

  return (
    <div className="page-stack leader-portal-page">
      <div className="page-intro leader-page-intro">
        <div>
          <div className="eyebrow"><span className="eyebrow-live-dot" />CAMPUS LIFE / VERIFIED CLUB LEADER</div>
          <h1>Club leader profile</h1>
          <p>Private leader access is active for the administrator-verified club assignments listed below.</p>
        </div>
        {onPostEvent && <button className="button button-lime" type="button" onClick={onPostEvent}><CalendarDays size={15} /> Post a club event</button>}
      </div>

      <section className="leader-profile-identity" aria-label="Verified Club leader account">
        <span className="leader-profile-avatar" aria-hidden="true">{displayName.split(/\s+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</span>
        <div className="leader-profile-identity-copy"><small>VERIFIED ACCOUNT</small><h2>{displayName}</h2><span>{user?.email}</span></div>
        <span className="leader-status-pill leader-status-verified"><ShieldCheck size={15} />Verified leader</span>
      </section>

      <aside className="leader-verified-notice" role="note"><Info size={16} /><span><strong>First allocation verified.</strong> The first leader for each club requires administrator verification in person. Future ownership transfers can be initiated here and completed when the receiving account accepts—no administrator step is required for those handoffs.</span></aside>

      <section className="leader-assignment-list" aria-label="Verified club assignments">
        {assignments.map((assignment) => (
          <AssignmentCard
            key={assignment.club_id}
            assignment={assignment}
            pendingTransfers={pendingTransfers}
            onRequestTransfer={onRequestTransfer}
            onCancelTransfer={onCancelTransfer}
          />
        ))}
      </section>

      <section className="leader-panel leader-tools-panel leader-limits-panel" aria-labelledby="leader-limits-title">
        <div className="leader-panel-heading"><span className="leader-panel-icon leader-panel-icon-muted"><ShieldCheck size={17} /></span><div><small>ACCESS BOUNDARIES</small><h2 id="leader-limits-title">Tools and account safety</h2></div></div>
        <ul className="leader-tool-list">
          <li><span><CalendarDays size={15} />Publish club events for assigned clubs</span><small>Available</small></li>
          <li><span><UsersRound size={15} />Manage club membership requests</span><small>Not included</small></li>
        </ul>
        <p>Event publishing is restricted to the verified assignments above. Ownership invitations require a confirmed account and recipient acceptance; a pending invitation does not move access.</p>
      </section>
    </div>
  );
}
