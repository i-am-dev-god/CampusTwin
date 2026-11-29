const PREVIEW_ADMIN_ID = 'campustwin-developer-preview';

function ago(minutes) {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export function createAdminPreviewState() {
  const userSummaries = {
    'preview-student-01': { user_id: 'preview-student-01', display_name: 'Mira Shah', email: 'mira@preview.example' },
    'preview-student-02': { user_id: 'preview-student-02', display_name: 'Ayaan Rao', email: 'ayaan@preview.example' },
    'preview-student-03': { user_id: 'preview-student-03', display_name: 'Leah Nair', email: 'leah@preview.example' },
  };

  return {
    contentRecords: [],
    leaderRequests: [
      {
        id: 'preview-leader-request-open-canvas', requester_id: 'preview-student-01', club_id: 'open-canvas',
        club_name: 'Open Canvas', leadership_role: 'club-leader',
        verification_note: 'I coordinate the weekly open studio and would like to keep the club details current.',
        reviewer_message: '', verified_club_id: null, status: 'pending', created_at: ago(95),
      },
      {
        id: 'preview-leader-request-sustainability', requester_id: 'preview-student-03', club_id: 'new-club',
        club_name: 'Campus Sustainability Circle', leadership_role: 'core-team',
        verification_note: 'Our team is preparing a campus-wide repair and reuse week.',
        reviewer_message: 'Preview example: first allocation confirmed in person.', verified_club_id: 'campus-sustainability',
        status: 'approved', created_at: ago(24 * 60), reviewed_at: ago(20 * 60),
      },
    ],
    leaderAssignments: [
      {
        club_id: 'byte-society', club_name: 'Byte Society', request_id: 'preview-verified-byte-society',
        leader_user_id: 'preview-student-02', first_verified_at: ago(60 * 24 * 8),
        verified_by: PREVIEW_ADMIN_ID, updated_at: ago(60 * 24 * 2), is_active: true,
      },
      {
        club_id: 'campus-sustainability', club_name: 'Campus Sustainability Circle', request_id: 'preview-leader-request-sustainability',
        leader_user_id: 'preview-student-03', first_verified_at: ago(20 * 60),
        verified_by: PREVIEW_ADMIN_ID, updated_at: ago(20 * 60), is_active: true,
      },
    ],
    leaderTransfers: [
      {
        id: 'preview-transfer-byte-society', club_id: 'byte-society', club_name: 'Byte Society',
        from_user_id: 'preview-student-02', to_user_id: 'preview-student-01',
        recipient_email: userSummaries['preview-student-01'].email, status: 'pending', created_at: ago(42),
      },
    ],
    leaderEvents: [
      {
        id: 'preview-event-build-night', club_id: 'byte-society', club_name: 'Byte Society',
        title: 'Open-source build night', venue: 'Digital Futures Lab',
        starts_at: new Date(Date.now() + 3_600_000).toISOString(),
        ends_at: new Date(Date.now() + 7_200_000).toISOString(),
        created_by: 'preview-student-02', created_at: ago(30), is_published: true,
      },
      {
        id: 'preview-event-studio-walkthrough', club_id: 'campus-sustainability', club_name: 'Campus Sustainability Circle',
        title: 'Repair café planning walkthrough', venue: 'The Commons · Level 1',
        starts_at: new Date(Date.now() + 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 90_000_000).toISOString(),
        created_by: 'preview-student-03', created_at: ago(18), is_published: false,
        moderated_by: PREVIEW_ADMIN_ID, moderated_at: ago(10),
      },
    ],
    adminRequests: [
      {
        id: 'preview-admin-request', requester_id: 'preview-student-01', requester_email: userSummaries['preview-student-01'].email,
        request_note: 'Preview example: I help coordinate student communications and need to update shared campus information.',
        status: 'pending', reviewer_id: null, reviewer_message: '', created_at: ago(36), reviewed_at: null,
      },
    ],
    auditLog: [
      {
        id: 'preview-audit-content', actor_user_id: PREVIEW_ADMIN_ID, actor_email: 'Developer Mode · local only',
        action: 'content_published', resource_type: 'announcement', resource_id: 'library-hours',
        details: { preview: true }, created_at: ago(16),
      },
      {
        id: 'preview-audit-event', actor_user_id: PREVIEW_ADMIN_ID, actor_email: 'Developer Mode · local only',
        action: 'leader_event_hidden', resource_type: 'club_event', resource_id: 'preview-event-studio-walkthrough',
        details: { preview: true }, created_at: ago(10),
      },
    ],
    userSummaries,
  };
}

export function upsertPreviewContent(records, record) {
  const index = records.findIndex((item) => item.content_type === record.content_type && item.content_id === record.content_id);
  if (index < 0) return [record, ...records];
  return records.map((item, itemIndex) => itemIndex === index ? record : item);
}

export function addPreviewAuditEntry(state, action, resourceType, resourceId, details = {}, createdAt = new Date().toISOString()) {
  if (!state) return state;
  const suffix = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const item = {
    id: `preview-audit-${suffix}`,
    actor_user_id: PREVIEW_ADMIN_ID,
    actor_email: 'Developer Mode · local only',
    action,
    resource_type: resourceType,
    resource_id: resourceId,
    details: { ...details, preview: true },
    created_at: createdAt,
  };
  return { ...state, auditLog: [item, ...state.auditLog].slice(0, 50) };
}
