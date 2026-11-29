import { useState } from 'react';
import { Activity, AlertTriangle, ArrowLeftRight, ArrowRight, CheckCircle2, Clock3, Info, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react';

function formatRequestDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Date unavailable';
  return date.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function requestStatus(status) {
  if (status === 'approved') return { label: 'Control transferred', tone: 'success', icon: CheckCircle2 };
  if (status === 'rejected') return { label: 'Not approved', tone: 'muted', icon: Info };
  if (status === 'cancelled') return { label: 'Cancelled', tone: 'muted', icon: Info };
  return { label: 'In queue', tone: 'pending', icon: Clock3 };
}

export default function AdminAccessRequestPage({
  user,
  requests = [],
  isAdmin = false,
  isSecureReady = false,
  isLoading = false,
  loadError = '',
  isRefreshing = false,
  onSubmit,
  onRefresh,
  onOpenConsole,
}) {
  const [note, setNote] = useState('');
  const [understandsHandoff, setUnderstandsHandoff] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const pendingRequest = requests.find((request) => request.status === 'pending');
  const alreadyAdmin = isAdmin;

  const submit = async (event) => {
    event.preventDefault();
    if (isSubmitting || pendingRequest || !understandsHandoff || !isSecureReady) return;
    setIsSubmitting(true);
    setFeedback(null);
    const result = await onSubmit(note.trim());
    setIsSubmitting(false);
    if (result?.error) {
      setFeedback({ type: 'error', text: result.error.message || 'Your request could not be submitted.' });
      return;
    }
    setNote('');
    setUnderstandsHandoff(false);
    setFeedback({ type: 'success', text: 'Your request is in the administrator queue. Access will not change unless the current administrator confirms a full handoff.' });
  };

  return (
    <div className="page-stack admin-access-request-page">
      <section className="admin-access-hero">
        <span className="admin-access-hero-mark"><ShieldCheck size={23} /></span>
        <div><small>ACCOUNT PERMISSIONS / REQUEST ACCESS</small><h1>Request administrator access</h1><p>Requests are reviewed by the current CampusTwin administrator. Only one account can hold administrator control at a time.</p></div>
      </section>

      {loadError && <aside className="admin-access-notice admin-access-notice-error" role="alert"><AlertTriangle size={17} /><span>{loadError}</span><button type="button" onClick={onRefresh}>Retry</button></aside>}
      {!user?.id && <aside className="admin-access-notice" role="note"><LockKeyhole size={17} /><span>Sign in with an existing confirmed CampusTwin account to request access. Local previews cannot enter the administrator queue.</span></aside>}
      {alreadyAdmin && <aside className="admin-access-notice admin-access-notice-success" role="status"><ShieldCheck size={17} /><span>This account already has administrator access.</span><button type="button" onClick={onOpenConsole}>Open console <ArrowRight size={14} /></button></aside>}
      {pendingRequest && <aside className="admin-access-notice admin-access-notice-pending" role="status"><Clock3 size={17} /><span>Your request from {formatRequestDate(pendingRequest.created_at)} is waiting for the current administrator. You cannot grant yourself access.</span></aside>}

      <div className="admin-access-grid">
        <section className="admin-access-form-panel">
          <div className="admin-access-panel-heading"><span><ArrowLeftRight size={17} /></span><div><small>SOLE ADMINISTRATOR / FULL HANDOFF</small><h2>Join the review queue</h2></div></div>
          <p>Share why you need CampusTwin administrator control. If your request is accepted, control transfers to your account and the current administrator immediately loses access.</p>
          <form onSubmit={submit}>
            <label className="admin-access-field"><span>YOUR ACCOUNT</span><input value={user?.email || 'Local preview · no account'} readOnly aria-readonly="true" /></label>
            <label className="admin-access-field"><span>REASON FOR REQUEST <small>OPTIONAL</small></span><textarea value={note} onChange={(event) => setNote(event.target.value)} rows={5} maxLength={1000} placeholder="Briefly describe your role and why you need to manage campus content and access." /></label>
            <small className="admin-access-counter">{note.length}/1000</small>
            <label className="admin-access-confirm"><input type="checkbox" checked={understandsHandoff} onChange={(event) => setUnderstandsHandoff(event.target.checked)} /><span>I understand an accepted request is a <strong>full, exclusive handoff</strong>, not a second admin account.</span></label>
            {feedback && <p className={`admin-access-feedback admin-access-feedback-${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>{feedback.type === 'success' ? <CheckCircle2 size={15} /> : <Info size={15} />}{feedback.text}</p>}
            <button type="submit" className="admin-access-submit" disabled={!user?.id || !isSecureReady || isSubmitting || isLoading || Boolean(pendingRequest) || !understandsHandoff}>{isSubmitting ? 'Submitting…' : pendingRequest ? 'Request already queued' : 'Submit access request'}<ArrowRight size={16} /></button>
            {!isSecureReady && user?.id && !loadError && <small className="admin-access-form-help">Checking secure request storage…</small>}
          </form>
        </section>

        <aside className="admin-access-guidance">
          <small>HOW IT WORKS</small>
          <article><span>01</span><div><strong>Submit from your existing account</strong><p>Requests require a signed-in, confirmed CampusTwin email.</p></div></article>
          <article><span>02</span><div><strong>Current admin reviews the queue</strong><p>Your request and note are visible only to you and the active administrator.</p></div></article>
          <article><span>03</span><div><strong>Confirm the full handoff</strong><p>Approval moves the single administrator slot to you; the prior admin is removed in the same database transaction.</p></div></article>
          <div className="admin-access-security-note"><LockKeyhole size={15} /><span>Requests alone never grant permissions. The database is the authority; browser metadata and local storage cannot assign admin access.</span></div>
        </aside>
      </div>

      <section className="admin-access-history">
        <div><div><small>REQUEST HISTORY</small><h2>Your access requests</h2></div><button type="button" onClick={onRefresh} disabled={isRefreshing || isLoading}><RefreshCw size={14} className={isRefreshing ? 'admin-refresh-spin' : ''} />Refresh</button></div>
        {isLoading ? <p className="admin-access-history-empty">Loading secure request history…</p> : requests.length ? <div className="admin-access-history-list">{requests.map((request) => {
          const status = requestStatus(request.status);
          const StatusIcon = status.icon;
          return <article key={request.id}><span className={`admin-access-history-status admin-access-history-status-${status.tone}`}><StatusIcon size={15} /></span><div><strong>{status.label}</strong><small>Submitted {formatRequestDate(request.created_at)}{request.reviewed_at ? ` · reviewed ${formatRequestDate(request.reviewed_at)}` : ''}</small>{request.request_note && <p>{request.request_note}</p>}{request.reviewer_message && <p className="admin-access-reviewer-message"><Activity size={13} />Administrator message: {request.reviewer_message}</p>}</div></article>;
        })}</div> : <p className="admin-access-history-empty">No administrator access requests yet.</p>}
      </section>
    </div>
  );
}
