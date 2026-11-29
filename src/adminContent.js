import { announcements, classDeadlines, clubs, directory, events, initialClassUpdates } from './data.js';

export const ADMIN_CONTENT_SECTIONS = [
  { id: 'event', label: 'Events', singular: 'event', items: events },
  { id: 'club', label: 'Clubs', singular: 'club', items: clubs },
  { id: 'announcement', label: 'Announcements', singular: 'announcement', items: announcements },
  { id: 'directory', label: 'Directory', singular: 'listing', items: directory },
  { id: 'deadline', label: 'Class deadlines', singular: 'deadline', items: classDeadlines },
  { id: 'class_update', label: 'Class updates', singular: 'class update', items: initialClassUpdates },
];

export const ADMIN_CONTENT_FIELDS = {
  event: [
    { key: 'title', label: 'Event title', required: true },
    { key: 'category', label: 'Category', required: true },
    { key: 'summary', label: 'Summary', type: 'textarea', required: true },
    { key: 'host', label: 'Host / club', required: true },
    { key: 'venue', label: 'Venue', required: true },
    { key: 'startsAt', label: 'Starts at', type: 'datetime-local', required: true },
    { key: 'endsAt', label: 'Ends at', type: 'datetime-local', required: true },
    { key: 'seats', label: 'Availability label' },
    { key: 'color', label: 'Accent color', type: 'color-name' },
    { key: 'icon', label: 'Icon name' },
  ],
  club: [
    { key: 'name', label: 'Club name', required: true },
    { key: 'category', label: 'Category', required: true },
    { key: 'description', label: 'Description', type: 'textarea', required: true },
    { key: 'members', label: 'Member count', type: 'number' },
    { key: 'next', label: 'Next activity' },
    { key: 'icon', label: 'Icon name' },
    { key: 'color', label: 'Accent color', type: 'color-name' },
    { key: 'initials', label: 'Short label' },
  ],
  announcement: [
    { key: 'title', label: 'Headline', required: true },
    { key: 'category', label: 'Category', required: true },
    { key: 'body', label: 'Message', type: 'textarea', required: true },
    { key: 'author', label: 'Published by', required: true },
    { key: 'time', label: 'Display time' },
    { key: 'icon', label: 'Icon name' },
    { key: 'color', label: 'Accent color', type: 'color-name' },
  ],
  directory: [
    { key: 'name', label: 'Service or contact', required: true },
    { key: 'category', label: 'Category', required: true },
    { key: 'detail', label: 'Description', type: 'textarea', required: true },
    { key: 'note', label: 'Hours / guidance' },
    { key: 'contact', label: 'Contact email', type: 'email' },
    { key: 'icon', label: 'Icon name' },
    { key: 'color', label: 'Accent color', type: 'color-name' },
    { key: 'initials', label: 'Short label' },
  ],
  deadline: [
    { key: 'course', label: 'Course', required: true },
    { key: 'title', label: 'Deadline', required: true },
    { key: 'dueAt', label: 'Due date and time', type: 'datetime-local', required: true },
    { key: 'kind', label: 'Type', required: true },
  ],
  class_update: [
    { key: 'category', label: 'Update type', required: true },
    { key: 'title', label: 'Headline', required: true },
    { key: 'body', label: 'Details', type: 'textarea', required: true },
    { key: 'author', label: 'Published by', required: true },
    { key: 'time', label: 'Display time' },
    { key: 'icon', label: 'Icon name' },
    { key: 'color', label: 'Accent color', type: 'color-name' },
  ],
};

export const ADMIN_CONTENT_COLORS = ['lime', 'cyan', 'violet', 'pink', 'orange', 'blue'];

export function getAdminContentSection(type) {
  return ADMIN_CONTENT_SECTIONS.find((section) => section.id === type) || ADMIN_CONTENT_SECTIONS[0];
}

function getDayOffset(dateValue) {
  const date = new Date(dateValue);
  if (!Number.isFinite(date.getTime())) return 0;
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  date.setHours(12, 0, 0, 0);
  return Math.round((date.getTime() - today.getTime()) / 86400000);
}

function formatDuration(startValue, endValue) {
  const start = new Date(startValue);
  const end = new Date(endValue);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) return '60 minutes';
  const minutes = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000));
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return [hours ? `${hours} hour${hours === 1 ? '' : 's'}` : '', remaining ? `${remaining} minutes` : ''].filter(Boolean).join(' ');
}

function mapPayload(type, id, payload = {}) {
  const item = { ...payload, id };
  if (type === 'event') {
    const start = new Date(payload.startsAt || '');
    const end = new Date(payload.endsAt || '');
    if (Number.isFinite(start.getTime())) {
      item.startsAt = start.toISOString();
      item.dayOffset = getDayOffset(start);
      item.time = start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      item.duration = formatDuration(start, end);
    }
    item.category ||= 'Event';
    item.summary ||= '';
    item.host ||= 'CampusTwin';
    item.venue ||= 'Campus';
    item.seats ||= 'Open to all';
  } else if (type === 'deadline' && payload.dueAt) {
    const due = new Date(payload.dueAt);
    if (Number.isFinite(due.getTime())) {
      item.dayOffset = getDayOffset(due);
      item.dueTime = due.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    }
  } else if (type === 'class_update') {
    item.isLocal = false;
  }
  return item;
}

export function mergeAdminContent(defaultItems, records = [], type, allowDefaults = true) {
  const byId = new Map(records.filter((record) => record.content_type === type).map((record) => [record.content_id, record]));
  const merged = [];
  for (const baseItem of defaultItems) {
    const record = byId.get(baseItem.id);
    if (!record) {
      if (allowDefaults) merged.push(baseItem);
      continue;
    }
    byId.delete(baseItem.id);
    if (record.status !== 'published') continue;
    merged.push(mapPayload(type, baseItem.id, record.payload));
  }
  for (const record of byId.values()) {
    if (record.status === 'published') merged.push(mapPayload(type, record.content_id, record.payload));
  }
  return merged;
}

export function composeAdminContent(defaultItems, records = [], type) {
  const rowsById = new Map(records.filter((record) => record.content_type === type).map((record) => [record.content_id, record]));
  const items = defaultItems.map((item) => {
    const record = rowsById.get(item.id);
    rowsById.delete(item.id);
    return {
      id: item.id,
      content: record?.payload ? mapPayload(type, item.id, record.payload) : item,
      status: record?.status || 'published',
      isDefault: true,
      updatedAt: record?.updated_at || null,
    };
  });
  for (const record of rowsById.values()) {
    items.push({
      id: record.content_id,
      content: record.payload ? mapPayload(type, record.content_id, record.payload) : { id: record.content_id },
      status: record.status,
      isDefault: false,
      updatedAt: record.updated_at,
    });
  }
  return items;
}

export function createEmptyAdminContent(type) {
  const today = new Date();
  today.setDate(today.getDate() + 1);
  today.setHours(17, 0, 0, 0);
  const end = new Date(today.getTime() + 60 * 60 * 1000);
  const due = new Date(today);
  const common = { icon: 'Sparkles', color: 'lime' };
  const defaults = {
    event: { ...common, category: 'Campus event', summary: '', host: 'CampusTwin', venue: '', seats: 'Open to all', startsAt: today.toISOString(), endsAt: end.toISOString() },
    club: { ...common, category: 'Student group', description: '', members: 0, next: '', initials: '' },
    announcement: { ...common, category: 'Campus update', body: '', author: 'CampusTwin', time: 'Today' },
    directory: { ...common, category: 'Support', detail: '', note: '', contact: '', initials: '' },
    deadline: { course: '', title: '', dueAt: due.toISOString(), kind: 'ASSIGNMENT' },
    class_update: { ...common, category: 'CLASS NOTICE', body: '', author: 'Campus administration', time: 'Today' },
  };
  return defaults[type] || defaults.event;
}

export function toAdminDateTime(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

export function normalizeAdminPayload(type, payload) {
  const normalized = { ...payload };
  for (const field of ADMIN_CONTENT_FIELDS[type] || []) {
    if (field.type === 'number') {
      const value = Number(normalized[field.key]);
      normalized[field.key] = Number.isFinite(value) ? value : 0;
    } else if (typeof normalized[field.key] === 'string') {
      normalized[field.key] = normalized[field.key].trim();
    }
  }
  if (type === 'event') {
    normalized.category ||= 'Event';
    normalized.host ||= 'CampusTwin';
    normalized.seats ||= 'Open to all';
    for (const key of ['startsAt', 'endsAt']) {
      const date = new Date(normalized[key] || '');
      normalized[key] = Number.isFinite(date.getTime()) ? date.toISOString() : '';
    }
  }
  if (type === 'deadline') {
    normalized.kind = String(normalized.kind || 'ASSIGNMENT').toUpperCase();
    const due = new Date(normalized.dueAt || '');
    normalized.dueAt = Number.isFinite(due.getTime()) ? due.toISOString() : '';
  }
  return normalized;
}
