export const ADMINISTRATORS_TABLE = 'campustwin_administrators';
export const ADMIN_REQUESTS_TABLE = 'campustwin_admin_requests';
export const ADMIN_CONTENT_TABLE = 'campustwin_admin_content';
export const ADMIN_AUDIT_TABLE = 'campustwin_admin_audit_log';
export const CLUB_LEADER_REQUESTS_TABLE = 'campustwin_club_leader_requests';
export const CLUB_LEADER_ASSIGNMENTS_TABLE = 'campustwin_club_leader_assignments';
export const CLUB_LEADER_TRANSFERS_TABLE = 'campustwin_club_leader_transfers';
export const CLUB_EVENTS_TABLE = 'campustwin_club_events';

const EMPTY_SNAPSHOT = {
  contentRecords: [],
  leaderRequests: [],
  leaderAssignments: [],
  leaderTransfers: [],
  leaderEvents: [],
  adminRequests: [],
  auditLog: [],
  userSummaries: {},
};

export function isAdminSchemaMissing(error) {
  return ['42P01', 'PGRST202', 'PGRST205', '42883'].includes(error?.code)
    || /campustwin_(administrators|admin_requests|admin_content|admin_audit_log|admin_user_summaries|admin_transfer_control).*(not found|does not exist|could not find)|schema cache/i.test(error?.message || '');
}

export function getAdminStorageError(error) {
  if (isAdminSchemaMissing(error)) {
    return 'The secure administrator console migration is not applied yet. A trusted Supabase maintainer must apply the CampusTwin migrations in order.';
  }
  return 'Secure administrator data could not be loaded. Check the connection and retry; access stays locked until the database confirms the current role.';
}

function asRows(data) {
  return Array.isArray(data) ? data : [];
}

function collectUserIds(snapshot) {
  return [...new Set([
    ...snapshot.leaderRequests.flatMap((row) => [row.requester_id, row.reviewer_id]),
    ...snapshot.leaderAssignments.map((row) => row.leader_user_id),
    ...snapshot.leaderTransfers.flatMap((row) => [row.from_user_id, row.to_user_id]),
    ...snapshot.leaderEvents.map((row) => row.created_by),
    ...snapshot.adminRequests.flatMap((row) => [row.requester_id, row.reviewer_id]),
    ...snapshot.auditLog.map((row) => row.actor_user_id),
  ].filter(Boolean))];
}

export async function loadAdminSnapshot(client, userId) {
  const empty = { ...EMPTY_SNAPSHOT, ownRequests: [], isAdmin: false, isReady: false, error: '' };
  if (!client || !userId) return empty;

  const [administratorResult, ownRequestsResult] = await Promise.all([
    client.from(ADMINISTRATORS_TABLE)
      .select('singleton_id, user_id, assigned_at, updated_at')
      .eq('user_id', userId)
      .maybeSingle(),
    client.from(ADMIN_REQUESTS_TABLE)
      .select('id, requester_id, requester_email, request_note, status, reviewer_id, reviewer_message, created_at, reviewed_at')
      .eq('requester_id', userId)
      .order('created_at', { ascending: false })
      .limit(30),
  ]);
  const initialError = administratorResult.error || ownRequestsResult.error;
  if (initialError) {
    return {
      ...empty,
      isReady: false,
      error: getAdminStorageError(initialError),
    };
  }

  const isAdmin = Boolean(administratorResult.data?.user_id === userId);
  const ownRequests = asRows(ownRequestsResult.data);
  if (!isAdmin) return { ...empty, ownRequests, isReady: true };

  const snapshot = { ...EMPTY_SNAPSHOT, ownRequests, isAdmin: true, isReady: true, error: '' };
  const results = await Promise.all([
    client.from(ADMIN_CONTENT_TABLE)
      .select('content_type, content_id, payload, status, created_by, updated_by, created_at, updated_at')
      .order('updated_at', { ascending: false }),
    client.from(CLUB_LEADER_REQUESTS_TABLE)
      .select('id, requester_id, club_id, club_name, leadership_role, verification_note, reviewer_message, verified_club_id, status, created_at, reviewer_id, reviewed_at')
      .order('created_at', { ascending: false })
      .limit(200),
    client.from(CLUB_LEADER_ASSIGNMENTS_TABLE)
      .select('club_id, club_name, request_id, leader_user_id, first_verified_at, verified_by, updated_at, is_active')
      .order('club_name'),
    client.from(CLUB_LEADER_TRANSFERS_TABLE)
      .select('id, club_id, club_name, from_user_id, to_user_id, recipient_email, status, created_at, responded_at')
      .order('created_at', { ascending: false })
      .limit(200),
    client.from(CLUB_EVENTS_TABLE)
      .select('id, club_id, club_name, title, venue, starts_at, ends_at, created_by, created_at, is_published, moderated_at, moderated_by')
      .order('created_at', { ascending: false })
      .limit(200),
    client.from(ADMIN_REQUESTS_TABLE)
      .select('id, requester_id, requester_email, request_note, status, reviewer_id, reviewer_message, created_at, reviewed_at')
      .order('created_at', { ascending: false })
      .limit(200),
    client.from(ADMIN_AUDIT_TABLE)
      .select('id, actor_user_id, actor_email, action, resource_type, resource_id, details, created_at')
      .order('created_at', { ascending: false })
      .limit(100),
  ]);
  const snapshotError = results.find((result) => result.error)?.error;
  if (snapshotError) {
    return {
      ...snapshot,
      error: isAdminSchemaMissing(snapshotError)
        ? 'Administrator tables are not fully installed. Apply the complete CampusTwin migration sequence before using management controls.'
        : 'Some administrator data could not be loaded. Retry before making a permission change.',
    };
  }

  snapshot.contentRecords = asRows(results[0].data);
  snapshot.leaderRequests = asRows(results[1].data);
  snapshot.leaderAssignments = asRows(results[2].data);
  snapshot.leaderTransfers = asRows(results[3].data);
  snapshot.leaderEvents = asRows(results[4].data);
  snapshot.adminRequests = asRows(results[5].data);
  snapshot.auditLog = asRows(results[6].data);

  const userIds = collectUserIds(snapshot);
  if (userIds.length) {
    const summariesResult = await client.rpc('campustwin_admin_user_summaries', { p_user_ids: userIds });
    if (!summariesResult.error) {
      snapshot.userSummaries = Object.fromEntries(asRows(summariesResult.data).map((row) => [row.user_id, row]));
    } else {
      snapshot.error = 'Administrator data loaded, but account details could not be resolved. Refresh before reviewing a transfer.';
    }
  }
  return snapshot;
}

export async function loadPublicContent(client) {
  if (!client) return { data: [], error: null };
  const result = await client.rpc('campustwin_get_public_content');
  return { data: asRows(result.data), error: result.error || null };
}
