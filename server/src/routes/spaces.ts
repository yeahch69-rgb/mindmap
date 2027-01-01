import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import {
  db,
  DEFAULT_SPACE_LABELS,
  ensureDefaultSpaceForUser,
  generateInviteToken,
  SpaceLabelPreset,
} from '../db/database.js';
import { authenticateToken, JWT_SECRET } from '../middleware/auth.js';
import { getJstDateStr, getJstDateTimeStr, getJstTimeStr } from '../utils/jstTime.js';
import {
  getDueTodoAlarmsForUser,
  getTodoActionSecret,
  getUpcomingLocalAlarmsForUser,
  PushNotificationPayload,
  sendPushToUsers,
} from '../utils/webPush.js';
import {
  parseIncomingEventReminders,
  parseReminderTimeMinutes,
  resolveStoredEventReminders,
  ymdToEpochMinutes,
} from '../utils/sharedEventReminders.js';
import {
  computeSnoozeUntilJst,
  resolveSnoozeUntilJst,
  normalizeTodoCompletionMode,
  normalizeTodoNagInterval,
  parseJstDateTimeToEpochMin,
  verifyTodoActionToken,
} from '../utils/sharedTodoAlarm.js';
import {
  broadcastSpaceUpdate,
  subscribeSpaceStream,
  subscribeUserSpacesStream,
} from '../utils/spaceRealtime.js';
import {
  addUserToSpaceOnly,
  createJoinRequest,
  getLinkedProjectCountForSpace,
  getLinkedProjectsForSpace,
  getMyPendingJoinRequests,
  getPendingJoinRequestsForSpace,
  linkExistingSpaceToProject,
  removeUserFromSpaceCascade,
  resolveJoinRequest,
  unlinkSpaceFromProject,
} from '../utils/linkedSpaceSync.js';
import {
  createCrossLink,
  CrossEntityType,
  getHydratedCrossLinks,
  removeLinksForEntity,
  syncContentAcrossLinkedEntities,
} from '../utils/crossLinkSync.js';
import {
  buildAttachmentPushSummary,
  cleanupAttachmentsForEntities,
  collectSpaceAttachmentTargets,
  copyAttachmentRefs,
  getAttachmentsForEntities,
  getAttachmentsForEntity,
  linkAttachmentsToEntity,
  sanitizeAttachmentIds,
  updateEntityAttachments,
} from '../services/sharedAttachments.js';
import {
  AnniversaryCalendarType,
  isValidGregorianYmd,
  isValidKoreanLunarYmd,
  MAX_ANNIVERSARY_REMINDER_COUNT,
  MAX_ANNIVERSARY_REMINDER_DAYS,
  MIN_ANNIVERSARY_REMINDER_DAYS,
  normalizeReminderDays,
  resolveBaseSolarDate,
  SpaceAnniversaryRecord,
} from '../utils/anniversaryLunar.js';
import { getSyncedShiftsForSpace } from '../services/nygcShiftSync.js';
import {
  buildAutoSyncedProjectEventsForSpaces,
  completeProjectCalendarSyncItem,
  getProjectCalendarSyncDetail,
  sortMergedCalendarEvents,
  updateProjectCalendarSyncItem,
} from '../utils/projectCalendarSync.js';

const router = Router();

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function diffDaysYmd(fromYmd: string, toYmd: string): number {
  const [fy, fm, fd] = String(fromYmd || '').slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = String(toYmd || '').slice(0, 10).split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function isValidYmd(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());
}

function normalizeTime(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t) return null;
  if (/^\d{2}:\d{2}$/.test(t)) return t;
  return null;
}

function getMembership(spaceId: number, userId: number): { role: string; last_read_activity_id: number } | null {
  const row = db
    .prepare('SELECT role, last_read_activity_id FROM collab_space_members WHERE space_id = ? AND user_id = ?')
    .get(spaceId, userId) as { role: string; last_read_activity_id: number } | undefined;
  return row || null;
}

function getUserMemberships(userId: number): Array<{ space_id: number; role: string; last_read_activity_id: number }> {
  return db
    .prepare('SELECT space_id, role, last_read_activity_id FROM collab_space_members WHERE user_id = ? ORDER BY space_id ASC')
    .all(userId) as Array<{ space_id: number; role: string; last_read_activity_id: number }>;
}

function getSpaceMembers(spaceId: number) {
  return db
    .prepare(`
      SELECT m.user_id, u.name, u.email, m.role, m.joined_at
      FROM collab_space_members m
      INNER JOIN users u ON u.id = m.user_id
      WHERE m.space_id = ?
      ORDER BY CASE WHEN m.role = 'OWNER' THEN 0 ELSE 1 END, m.id ASC
    `)
    .all(spaceId) as Array<{
    user_id: number;
    name: string;
    email: string;
    role: 'OWNER' | 'MEMBER';
    joined_at: string;
  }>;
}

function getSpaceById(spaceId: number) {
  return db.prepare('SELECT * FROM collab_spaces WHERE id = ?').get(spaceId) as any | undefined;
}

function notifySpacePeers(
  spaceId: number,
  actorId: number,
  payload: PushNotificationPayload
) {
  const members = db
    .prepare('SELECT user_id FROM collab_space_members WHERE space_id = ?')
    .all(spaceId) as Array<{ user_id: number }>;
  const peerIds = members.map((m) => Number(m.user_id)).filter((id) => id > 0 && id !== actorId);
  if (peerIds.length === 0) return;
  void sendPushToUsers(peerIds, payload);
}

function parseAttendeeIds(raw: unknown): number[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {}
  }
  return Array.from(new Set(list.map(Number).filter((id) => Number.isInteger(id) && id > 0)));
}

function filterValidSpaceAttendees(spaceId: number, candidateIds: number[]): number[] {
  if (candidateIds.length === 0) return [];
  const members = db
    .prepare('SELECT user_id FROM collab_space_members WHERE space_id = ?')
    .all(spaceId) as Array<{ user_id: number }>;
  const memberSet = new Set(members.map((m) => Number(m.user_id)));
  return Array.from(new Set(candidateIds.filter((id) => memberSet.has(id))));
}

function notifyEventAttendees(
  spaceId: number,
  attendeeIds: number[],
  actorId: number,
  payload: PushNotificationPayload
) {
  const valid = filterValidSpaceAttendees(spaceId, attendeeIds).filter((id) => id !== actorId);
  if (valid.length === 0) return;
  void sendPushToUsers(valid, payload);
}

function notifyThoughtParticipants(
  spaceId: number,
  thoughtId: number,
  thoughtAuthorId: number | null | undefined,
  actorId: number,
  payload: PushNotificationPayload
) {
  const commentAuthors = db
    .prepare('SELECT DISTINCT author_id FROM thought_comments WHERE thought_id = ?')
    .all(thoughtId) as Array<{ author_id: number | null }>;
  const candidates: number[] = [];
  if (thoughtAuthorId && Number(thoughtAuthorId) > 0) candidates.push(Number(thoughtAuthorId));
  for (const row of commentAuthors) {
    if (row.author_id && Number(row.author_id) > 0) candidates.push(Number(row.author_id));
  }
  const valid = filterValidSpaceAttendees(spaceId, candidates).filter((id) => id !== actorId);
  if (valid.length === 0) return;
  void sendPushToUsers(valid, payload);
}

function getMindmapProjectMemberIds(projectId: number): number[] {
  const p = db
    .prepare('SELECT id, mode, created_by FROM journal_projects WHERE id = ?')
    .get(projectId) as { id: number; mode: string; created_by: number } | undefined;
  if (!p) return [];
  const ids = new Set<number>();
  if (Number(p.created_by) > 0) ids.add(Number(p.created_by));
  if (p.mode === 'COLLAB') {
    const members = db
      .prepare('SELECT user_id FROM journal_project_members WHERE project_id = ?')
      .all(projectId) as Array<{ user_id: number }>;
    for (const m of members) {
      if (Number(m.user_id) > 0) ids.add(Number(m.user_id));
    }
  }
  return Array.from(ids);
}

function notifyMindmapProjectPeers(
  projectId: number,
  actorId: number,
  payload: PushNotificationPayload
) {
  const recipients = getMindmapProjectMemberIds(projectId).filter((id) => id > 0 && id !== actorId);
  if (recipients.length === 0) return;
  void sendPushToUsers(recipients, payload);
}

function recordActivity(
  spaceId: number,
  actorId: number,
  activityType: string,
  targetType: 'EVENT' | 'THOUGHT' | 'SPACE',
  targetId: number | null,
  summary: string,
  meta: Record<string, unknown> = {}
): number {
  const res = db
    .prepare(`
      INSERT INTO space_activities (space_id, actor_id, activity_type, target_type, target_id, summary, meta_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(spaceId, actorId, activityType, targetType, targetId, summary, JSON.stringify(meta));
  const actId = Number(res.lastInsertRowid);

  // Mark actor as having read up to their own action
  db.prepare(`
    UPDATE collab_space_members
    SET last_read_activity_id = MAX(COALESCE(last_read_activity_id, 0), ?)
    WHERE space_id = ? AND user_id = ?
  `).run(actId, spaceId, actorId);

  db.prepare('UPDATE collab_spaces SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(spaceId);
  broadcastSpaceUpdate(spaceId, activityType, { targetType, targetId, actorId });
  return actId;
}

const VALID_THOUGHT_TYPES = ['NOTE', 'IDEA', 'CHECKLIST', 'SCHEDULE'] as const;
type ThoughtType = (typeof VALID_THOUGHT_TYPES)[number];
const VALID_THOUGHT_STATUSES = ['NEW', 'DISCUSSING', 'RESOLVED', 'PROPOSED', 'SCHEDULED', 'ARCHIVED'] as const;
type ThoughtPrefEventKind = 'ASSIGNED' | 'ALL_DONE' | 'RESOLVED' | 'STATE_CHANGE';

function normalizeThoughtType(raw: unknown, fallback: ThoughtType = 'NOTE'): ThoughtType {
  return typeof raw === 'string' && (VALID_THOUGHT_TYPES as readonly string[]).includes(raw)
    ? (raw as ThoughtType)
    : fallback;
}

function getThoughtTypeLabels(type: ThoughtType) {
  switch (type) {
    case 'NOTE':
      return { icon: '📝', ko: '메모·자료', ja: 'メモ・資料', en: 'Note' };
    case 'IDEA':
      return { icon: '💡', ko: '생각·토론', ja: 'アイデア・議論', en: 'Idea' };
    case 'CHECKLIST':
      return { icon: '✅', ko: '할 일·체크리스트', ja: 'チェックリスト', en: 'Checklist' };
    case 'SCHEDULE':
      return { icon: '📅', ko: '일정 조율', ja: '日程調整', en: 'Schedule' };
  }
}

function getThoughtStatusLabels(status: string) {
  switch (status) {
    case 'NEW':
      return { ko: '새 항목', ja: '新着', en: 'New' };
    case 'DISCUSSING':
      return { ko: '논의중', ja: '議論中', en: 'Discussing' };
    case 'RESOLVED':
      return { ko: '정리됨', ja: '整理済', en: 'Resolved' };
    case 'PROPOSED':
      return { ko: '일정 제안됨', ja: '日程提案中', en: 'Date Proposed' };
    case 'SCHEDULED':
      return { ko: '일정 확정됨', ja: '予定確定', en: 'Scheduled' };
    case 'ARCHIVED':
      return { ko: '보관함', ja: 'アーカイブ', en: 'Archived' };
    default:
      return { ko: status, ja: status, en: status };
  }
}

function getThoughtLabelLocalized(
  thought: { title?: string | null; content?: string | null },
  fallbackKo = '메모',
  fallbackJa = 'メモ',
  fallbackEn = 'Note'
) {
  const raw =
    String(thought.title || '').trim() || String(thought.content || '').replace(/\s+/g, ' ').trim();
  const short = raw ? (raw.length > 36 ? `${raw.slice(0, 35)}…` : raw) : '';
  return {
    ko: short || fallbackKo,
    ja: short || fallbackJa,
    en: short || fallbackEn,
  };
}

function notifyThoughtSubscribers(
  spaceId: number,
  thoughtId: number,
  kind: ThoughtPrefEventKind,
  actorId: number,
  payload: PushNotificationPayload,
  excludeUserIds: number[] = []
): number[] {
  const col =
    kind === 'ASSIGNED'
      ? 'notify_assigned'
      : kind === 'ALL_DONE'
        ? 'notify_all_done'
        : kind === 'RESOLVED'
          ? 'notify_resolved'
          : null;

  const sql = col
    ? `
      SELECT p.user_id
      FROM thought_notification_prefs p
      INNER JOIN collab_space_members m ON m.space_id = ? AND m.user_id = p.user_id
      WHERE p.thought_id = ?
        AND (p.${col} = 1 OR p.notify_all_changes = 1)
        AND p.user_id != ?
    `
    : `
      SELECT p.user_id
      FROM thought_notification_prefs p
      INNER JOIN collab_space_members m ON m.space_id = ? AND m.user_id = p.user_id
      WHERE p.thought_id = ?
        AND p.notify_all_changes = 1
        AND p.user_id != ?
    `;

  const excludeSet = new Set(excludeUserIds);
  const rows = db.prepare(sql).all(spaceId, thoughtId, actorId) as Array<{ user_id: number }>;
  const recipients = Array.from(
    new Set(rows.map((r) => Number(r.user_id)).filter((id) => id > 0 && !excludeSet.has(id)))
  );
  if (recipients.length === 0) return [];
  void sendPushToUsers(recipients, payload);
  return recipients;
}

function syncLinkedThoughtStatus(thoughtId: number) {
  const thought = db
    .prepare('SELECT id, status, thought_type FROM shared_thoughts WHERE id = ?')
    .get(thoughtId) as any;
  if (!thought || thought.status === 'ARCHIVED') return;
  const thoughtType = normalizeThoughtType(thought.thought_type, 'IDEA');
  if (thoughtType !== 'SCHEDULE' && thoughtType !== 'IDEA') return;

  const counts = db
    .prepare(`
      SELECT
        SUM(CASE WHEN event_status = 'CONFIRMED' THEN 1 ELSE 0 END) as confirmed_cnt,
        SUM(CASE WHEN event_status = 'PROPOSED' THEN 1 ELSE 0 END) as proposed_cnt
      FROM calendar_events
      WHERE linked_thought_id = ?
    `)
    .get(thoughtId) as { confirmed_cnt: number | null; proposed_cnt: number | null };

  const confirmed = Number(counts?.confirmed_cnt || 0);
  const proposed = Number(counts?.proposed_cnt || 0);

  let nextStatus = thought.status;
  if (confirmed > 0) {
    nextStatus = 'SCHEDULED';
  } else if (proposed > 0) {
    nextStatus = 'PROPOSED';
  } else if (thought.status === 'PROPOSED' || thought.status === 'SCHEDULED') {
    nextStatus = 'DISCUSSING';
  }

  if (nextStatus !== thought.status) {
    db.prepare('UPDATE shared_thoughts SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
      nextStatus,
      thoughtId
    );
  }
}

function hydrateSubEventRows(rows: any[]) {
  if (rows.length === 0) return [];
  const subIds = rows.map((r) => Number(r.id));
  const attachmentsBySub = getAttachmentsForEntities('EVENT_SUB_EVENT', subIds);
  return rows.map((r) => {
    const sid = Number(r.id);
    return {
      id: sid,
      event_id: Number(r.event_id),
      sub_date: String(r.sub_date || '').slice(0, 10),
      start_time: r.start_time || null,
      end_time: r.end_time || null,
      title: String(r.title || ''),
      location: String(r.location || ''),
      memo: String(r.memo || ''),
      url: String(r.url || ''),
      is_done: Boolean(r.is_done),
      done_by: r.done_by ? Number(r.done_by) : null,
      done_by_name: String(r.done_by_name || ''),
      done_at: r.done_at || null,
      sort_order: Number(r.sort_order || 0),
      reminders: resolveStoredEventReminders(r.reminders_json, null),
      attachments: attachmentsBySub[sid] || [],
      created_by: r.created_by ? Number(r.created_by) : null,
      creator_name: String(r.creator_name || ''),
      updated_by: r.updated_by ? Number(r.updated_by) : null,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  });
}

function getHydratedSubEventsForEvents(eventIds: number[]): Map<number, ReturnType<typeof hydrateSubEventRows>> {
  const result = new Map<number, ReturnType<typeof hydrateSubEventRows>>();
  if (eventIds.length === 0) return result;
  const placeholders = eventIds.map(() => '?').join(',');
  const subRows = db
    .prepare(`
      SELECT se.*, u1.name as creator_name, u2.name as done_by_name
      FROM calendar_sub_events se
      LEFT JOIN users u1 ON u1.id = se.created_by
      LEFT JOIN users u2 ON u2.id = se.done_by
      WHERE se.event_id IN (${placeholders})
      ORDER BY se.sub_date ASC,
               CASE WHEN se.start_time IS NULL OR trim(se.start_time) = '' THEN 1 ELSE 0 END ASC,
               COALESCE(se.start_time, '99:99') ASC,
               se.sort_order ASC,
               se.id ASC
    `)
    .all(...eventIds) as any[];

  const hydrated = hydrateSubEventRows(subRows);
  for (const item of hydrated) {
    const arr = result.get(item.event_id) || [];
    arr.push(item);
    result.set(item.event_id, arr);
  }
  return result;
}

interface HydratedTodoChecklistItem {
  id: number;
  event_id: number;
  title: string;
  sort_order: number;
  created_by: number | null;
  updated_by: number | null;
  created_at: string;
  updated_at: string;
}

interface HydratedTodoChecklistCheck {
  item_id: number;
  occurrence_date: string;
  user_id: number;
  user_name: string;
  checked_at: string;
}

function getHydratedTodoChecklistForEvents(eventIds: number[]): {
  itemsByEvent: Map<number, HydratedTodoChecklistItem[]>;
  checksByEvent: Map<number, HydratedTodoChecklistCheck[]>;
} {
  const itemsByEvent = new Map<number, HydratedTodoChecklistItem[]>();
  const checksByEvent = new Map<number, HydratedTodoChecklistCheck[]>();
  if (eventIds.length === 0) return { itemsByEvent, checksByEvent };

  const placeholders = eventIds.map(() => '?').join(',');
  const itemRows = db
    .prepare(`
      SELECT id, event_id, title, sort_order, created_by, updated_by, created_at, updated_at
      FROM calendar_todo_checklist_items
      WHERE event_id IN (${placeholders})
      ORDER BY sort_order ASC, id ASC
    `)
    .all(...eventIds) as any[];

  for (const r of itemRows) {
    const eid = Number(r.event_id);
    const list = itemsByEvent.get(eid) || [];
    list.push({
      id: Number(r.id),
      event_id: eid,
      title: String(r.title || ''),
      sort_order: Number(r.sort_order || 0),
      created_by: r.created_by ? Number(r.created_by) : null,
      updated_by: r.updated_by ? Number(r.updated_by) : null,
      created_at: String(r.created_at || ''),
      updated_at: String(r.updated_at || ''),
    });
    itemsByEvent.set(eid, list);
  }

  const checkRows = db
    .prepare(`
      SELECT c.item_id, c.event_id, c.occurrence_date, c.user_id, c.checked_at, u.name as user_name
      FROM calendar_todo_checklist_checks c
      LEFT JOIN users u ON u.id = c.user_id
      WHERE c.event_id IN (${placeholders})
      ORDER BY c.occurrence_date DESC, c.checked_at ASC, c.id ASC
    `)
    .all(...eventIds) as any[];

  for (const r of checkRows) {
    const eid = Number(r.event_id);
    const list = checksByEvent.get(eid) || [];
    list.push({
      item_id: Number(r.item_id),
      occurrence_date: String(r.occurrence_date || '').slice(0, 10),
      user_id: Number(r.user_id),
      user_name: String(r.user_name || ''),
      checked_at: String(r.checked_at || ''),
    });
    checksByEvent.set(eid, list);
  }

  return { itemsByEvent, checksByEvent };
}

function sanitizeIncomingChecklistItems(raw: unknown): Array<{ id?: number; title: string }> | null {
  if (!Array.isArray(raw)) return null;
  const cleaned: Array<{ id?: number; title: string }> = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      const title = entry.trim().slice(0, 200);
      if (title) cleaned.push({ title });
    } else if (entry && typeof entry === 'object') {
      const title = String((entry as any).title || '').trim().slice(0, 200);
      if (!title) continue;
      const rawId = Number((entry as any).id);
      cleaned.push(Number.isInteger(rawId) && rawId > 0 ? { id: rawId, title } : { title });
    }
    if (cleaned.length >= 200) break;
  }
  return cleaned;
}

function syncTodoChecklistItemsForEvent(
  eventId: number,
  incoming: Array<{ id?: number; title: string }>,
  userId: number
): { addedCount: number; removedCount: number } {
  const existingRows = db
    .prepare('SELECT id FROM calendar_todo_checklist_items WHERE event_id = ?')
    .all(eventId) as Array<{ id: number }>;
  const existingIdSet = new Set(existingRows.map((r) => Number(r.id)));
  const keptIds = new Set<number>();

  let addedCount = 0;
  let removedCount = 0;

  const updateStmt = db.prepare(`
    UPDATE calendar_todo_checklist_items
    SET title = ?, sort_order = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND event_id = ?
  `);
  const insertStmt = db.prepare(`
    INSERT INTO calendar_todo_checklist_items (event_id, title, sort_order, created_by, updated_by)
    VALUES (?, ?, ?, ?, ?)
  `);
  const deleteStmt = db.prepare(
    'DELETE FROM calendar_todo_checklist_items WHERE id = ? AND event_id = ?'
  );

  db.transaction(() => {
    incoming.forEach((item, idx) => {
      if (item.id && existingIdSet.has(item.id) && !keptIds.has(item.id)) {
        keptIds.add(item.id);
        updateStmt.run(item.title, idx, userId, item.id, eventId);
      } else {
        insertStmt.run(eventId, item.title, idx, userId, userId);
        addedCount += 1;
      }
    });

    for (const oldId of existingIdSet) {
      if (!keptIds.has(oldId)) {
        deleteStmt.run(oldId, eventId);
        removedCount += 1;
      }
    }
  })();

  return { addedCount, removedCount };
}

type ChecklistParentTransition = 'AUTO_COMPLETED' | 'AUTO_REOPENED' | 'UNCHANGED';

function reconcileTodoCompletionFromChecklist(
  spaceId: number,
  ev: any,
  occurrenceDate: string,
  userId: number,
  actorName: string,
  trigger: 'CHECK' | 'UNCHECK' | 'ITEM_ADDED' | 'ITEM_DELETED'
): ChecklistParentTransition {
  const eventId = Number(ev.id);
  const mode = normalizeTodoCompletionMode(ev.todo_completion_mode);
  const totalRow = db
    .prepare('SELECT COUNT(*) as cnt FROM calendar_todo_checklist_items WHERE event_id = ?')
    .get(eventId) as { cnt: number };
  const totalCount = Number(totalRow?.cnt || 0);

  if (totalCount === 0) {
    broadcastSpaceUpdate(spaceId, 'TODO_CHECKLIST_UPDATED', {
      eventId,
      occurrenceDate,
      actorId: userId,
    });
    return 'UNCHANGED';
  }

  const checkedRow =
    mode === 'SHARED'
      ? (db
          .prepare(`
            SELECT COUNT(DISTINCT c.item_id) as cnt
            FROM calendar_todo_checklist_checks c
            INNER JOIN calendar_todo_checklist_items i ON i.id = c.item_id
            WHERE c.event_id = ? AND c.occurrence_date = ?
          `)
          .get(eventId, occurrenceDate) as { cnt: number })
      : (db
          .prepare(`
            SELECT COUNT(DISTINCT c.item_id) as cnt
            FROM calendar_todo_checklist_checks c
            INNER JOIN calendar_todo_checklist_items i ON i.id = c.item_id
            WHERE c.event_id = ? AND c.occurrence_date = ? AND c.user_id = ?
          `)
          .get(eventId, occurrenceDate, userId) as { cnt: number });
  const checkedCount = Number(checkedRow?.cnt || 0);

  const parentCompRow =
    mode === 'SHARED'
      ? db
          .prepare('SELECT 1 as ok FROM calendar_todo_completions WHERE event_id = ? AND occurrence_date = ? LIMIT 1')
          .get(eventId, occurrenceDate)
      : db
          .prepare(
            'SELECT 1 as ok FROM calendar_todo_completions WHERE event_id = ? AND occurrence_date = ? AND user_id = ? LIMIT 1'
          )
          .get(eventId, occurrenceDate, userId);
  const parentIsDone = Boolean(parentCompRow);
  const nowJst = getJstDateTimeStr();

  if ((trigger === 'CHECK' || trigger === 'ITEM_DELETED') && checkedCount >= totalCount && !parentIsDone) {
    db.prepare(`
      INSERT INTO calendar_todo_completions (event_id, occurrence_date, user_id, completed_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(event_id, occurrence_date, user_id) DO UPDATE SET completed_at = excluded.completed_at
    `).run(eventId, occurrenceDate, userId, nowJst);

    if (mode === 'SHARED') {
      db.prepare('DELETE FROM calendar_todo_snoozes WHERE event_id = ? AND occurrence_date = ?').run(
        eventId,
        occurrenceDate
      );
    } else {
      db.prepare(
        'DELETE FROM calendar_todo_snoozes WHERE event_id = ? AND occurrence_date = ? AND user_id = ?'
      ).run(eventId, occurrenceDate, userId);
    }

    db.prepare(`
      INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
      VALUES (?, ?, 1, ?)
    `).run(
      eventId,
      userId,
      `${actorName}님이 체크리스트를 모두 완료하여 할 일(${occurrenceDate})이 완료되었습니다.`
    );

    const summaryKo = `${actorName}님이 '${ev.title}' (${occurrenceDate}) 체크리스트를 모두 완료했습니다.`;
    const summaryJa = `${actorName}さんが「${ev.title}」(${occurrenceDate})のチェックリストをすべて完了しました。`;
    const summaryEn = `${actorName} completed all checklist items for '${ev.title}' (${occurrenceDate}).`;

    recordActivity(spaceId, userId, 'TODO_COMPLETED', 'EVENT', eventId, summaryKo, {
      startDate: occurrenceDate,
      title: ev.title,
    });

    if (mode === 'SHARED') {
      const space = getSpaceById(spaceId);
      const spaceName = space?.name || '공유 캘린더';
      notifySpacePeers(spaceId, userId, {
        titleKo: `✅ ${spaceName} · ${ev.title}`,
        bodyKo: summaryKo,
        titleJa: `✅ ${spaceName}・${ev.title}`,
        bodyJa: summaryJa,
        titleEn: `✅ ${spaceName} · ${ev.title}`,
        bodyEn: summaryEn,
        url: `/?tab=calendar&space=${spaceId}&event=${eventId}&date=${occurrenceDate}`,
        tag: `space-todo-done-${eventId}-${occurrenceDate}`,
      });
    }

    broadcastSpaceUpdate(spaceId, 'todo_completed', {
      eventId,
      occurrenceDate,
      userId,
    });
    return 'AUTO_COMPLETED';
  }

  if ((trigger === 'UNCHECK' || trigger === 'ITEM_ADDED') && checkedCount < totalCount && parentIsDone) {
    if (mode === 'SHARED') {
      db.prepare('DELETE FROM calendar_todo_completions WHERE event_id = ? AND occurrence_date = ?').run(
        eventId,
        occurrenceDate
      );
    } else {
      db.prepare(
        'DELETE FROM calendar_todo_completions WHERE event_id = ? AND occurrence_date = ? AND user_id = ?'
      ).run(eventId, occurrenceDate, userId);
    }

    const commentText =
      trigger === 'ITEM_ADDED'
        ? `${actorName}님이 체크리스트에 새 항목을 추가하여 할 일(${occurrenceDate})이 미완료로 전환되었습니다.`
        : `${actorName}님이 체크리스트 항목을 해제하여 할 일(${occurrenceDate})이 미완료로 전환되었습니다.`;
    const summaryKo =
      trigger === 'ITEM_ADDED'
        ? `${actorName}님이 '${ev.title}' (${occurrenceDate})에 체크리스트 항목을 추가해 할 일이 다시 열렸습니다.`
        : `${actorName}님이 '${ev.title}' (${occurrenceDate}) 체크리스트 항목을 해제해 할 일이 미완료로 전환되었습니다.`;

    db.prepare(`
      INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
      VALUES (?, ?, 1, ?)
    `).run(eventId, userId, commentText);

    recordActivity(spaceId, userId, 'TODO_UNCOMPLETED', 'EVENT', eventId, summaryKo, {
      startDate: occurrenceDate,
      title: ev.title,
    });

    broadcastSpaceUpdate(spaceId, 'todo_uncompleted', {
      eventId,
      occurrenceDate,
      userId,
    });
    return 'AUTO_REOPENED';
  }

  broadcastSpaceUpdate(spaceId, 'TODO_CHECKLIST_UPDATED', {
    eventId,
    occurrenceDate,
    actorId: userId,
  });
  return 'UNCHANGED';
}

function hydrateEventRows(rows: any[], currentUserId?: number) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => Number(r.id));
  const placeholders = ids.map(() => '?').join(',');

  const voteRows = db
    .prepare(`
      SELECT v.event_id, v.user_id, v.vote, u.name as user_name
      FROM calendar_event_votes v
      INNER JOIN users u ON u.id = v.user_id
      WHERE v.event_id IN (${placeholders})
      ORDER BY v.id ASC
    `)
    .all(...ids) as Array<{ event_id: number; user_id: number; vote: 'AVAILABLE' | 'UNAVAILABLE'; user_name: string }>;

  const votesByEvent = new Map<number, typeof voteRows>();
  for (const v of voteRows) {
    const arr = votesByEvent.get(Number(v.event_id)) || [];
    arr.push(v);
    votesByEvent.set(Number(v.event_id), arr);
  }

  const commentCounts = db
    .prepare(`
      SELECT event_id, COUNT(*) as total_cnt, SUM(CASE WHEN is_system = 0 THEN 1 ELSE 0 END) as chat_cnt
      FROM calendar_event_comments
      WHERE event_id IN (${placeholders})
      GROUP BY event_id
    `)
    .all(...ids) as Array<{ event_id: number; total_cnt: number; chat_cnt: number }>;

  const commentCountMap = new Map<number, { total: number; chat: number }>();
  for (const c of commentCounts) {
    commentCountMap.set(Number(c.event_id), { total: Number(c.total_cnt || 0), chat: Number(c.chat_cnt || 0) });
  }

  const thoughtIds = Array.from(
    new Set(rows.map((r) => (r.linked_thought_id ? Number(r.linked_thought_id) : 0)).filter((id) => id > 0))
  );
  const thoughtMap = new Map<number, { id: number; title: string; content: string; status: string }>();
  if (thoughtIds.length > 0) {
    const tPh = thoughtIds.map(() => '?').join(',');
    const tRows = db
      .prepare(`SELECT id, title, content, status FROM shared_thoughts WHERE id IN (${tPh})`)
      .all(...thoughtIds) as Array<{ id: number; title: string; content: string; status: string }>;
    for (const t of tRows) {
      thoughtMap.set(Number(t.id), t);
    }
  }

  const attachmentsByEvent = getAttachmentsForEntities('EVENT', ids);
  const subEventsByEvent = getHydratedSubEventsForEvents(ids);
  const { itemsByEvent: checklistItemsByEvent, checksByEvent: checklistChecksByEvent } =
    getHydratedTodoChecklistForEvents(ids);

  const todoCompletionRows = db
    .prepare(`
      SELECT tc.event_id, tc.occurrence_date, tc.user_id, tc.completed_at, u.name as user_name
      FROM calendar_todo_completions tc
      LEFT JOIN users u ON u.id = tc.user_id
      WHERE tc.event_id IN (${placeholders})
      ORDER BY tc.occurrence_date DESC, tc.completed_at ASC
    `)
    .all(...ids) as Array<{
      event_id: number;
      occurrence_date: string;
      user_id: number;
      completed_at: string;
      user_name: string | null;
    }>;

  const todoCompletionsByEvent = new Map<
    number,
    Array<{ occurrence_date: string; user_id: number; user_name: string; completed_at: string }>
  >();
  for (const row of todoCompletionRows) {
    const eid = Number(row.event_id);
    const list = todoCompletionsByEvent.get(eid) || [];
    list.push({
      occurrence_date: String(row.occurrence_date || '').slice(0, 10),
      user_id: Number(row.user_id),
      user_name: String(row.user_name || ''),
      completed_at: String(row.completed_at || ''),
    });
    todoCompletionsByEvent.set(eid, list);
  }

  const todoSnoozesByEvent = new Map<number, Array<{ occurrence_date: string; snoozed_until: string }>>();
  if (currentUserId && currentUserId > 0) {
    const snoozeRows = db
      .prepare(`
        SELECT event_id, occurrence_date, snoozed_until
        FROM calendar_todo_snoozes
        WHERE event_id IN (${placeholders}) AND user_id = ?
      `)
      .all(...ids, currentUserId) as Array<{ event_id: number; occurrence_date: string; snoozed_until: string }>;
    for (const sRow of snoozeRows) {
      const eid = Number(sRow.event_id);
      const list = todoSnoozesByEvent.get(eid) || [];
      list.push({
        occurrence_date: String(sRow.occurrence_date || '').slice(0, 10),
        snoozed_until: String(sRow.snoozed_until || ''),
      });
      todoSnoozesByEvent.set(eid, list);
    }
  }

  return rows.map((r) => {
    const eid = Number(r.id);
    const counts = commentCountMap.get(eid) || { total: 0, chat: 0 };
    const linkedThought = r.linked_thought_id ? thoughtMap.get(Number(r.linked_thought_id)) || null : null;
    const subEvents = subEventsByEvent.get(eid) || [];
    const subDoneCount = subEvents.filter((s) => s.is_done).length;
    const isTodo = Boolean(r.is_todo);
    const checklistItems = checklistItemsByEvent.get(eid) || [];
    const checklistChecks = isTodo ? checklistChecksByEvent.get(eid) || [] : [];
    return {
      id: eid,
      space_id: Number(r.space_id),
      title: r.title,
      description: r.description || '',
      start_date: r.start_date,
      end_date: r.end_date,
      start_time: r.start_time || null,
      end_time: r.end_time || null,
      is_all_day: Boolean(r.is_all_day),
      label_key: r.label_key || 'emerald',
      color: r.color || '#1B4D3E',
      text_color: r.text_color || '#FFFFFF',
      location: r.location || '',
      url: r.url || '',
      attendee_ids: safeJsonParse<number[]>(r.attendee_ids_json, []),
      recurrence_type: r.recurrence_type || 'NONE',
      recurrence_until: r.recurrence_until || null,
      reminder_minutes: r.reminder_minutes !== null && r.reminder_minutes !== undefined ? Number(r.reminder_minutes) : null,
      reminders: resolveStoredEventReminders(r.reminders_json, r.reminder_minutes),
      event_status: r.event_status || 'CONFIRMED',
      is_todo: isTodo,
      todo_completion_mode: normalizeTodoCompletionMode(r.todo_completion_mode),
      todo_nag_interval_minutes: normalizeTodoNagInterval(r.todo_nag_interval_minutes),
      todo_nag_ignore_quiet_hours: Boolean(r.todo_nag_ignore_quiet_hours),
      todo_completions: isTodo ? todoCompletionsByEvent.get(eid) || [] : [],
      todo_my_snoozes: isTodo ? todoSnoozesByEvent.get(eid) || [] : [],
      todo_checklist_items: checklistItems,
      todo_checklist_checks: checklistChecks,
      sort_order: r.sort_order !== null && r.sort_order !== undefined ? Number(r.sort_order) : null,
      linked_thought_id: r.linked_thought_id ? Number(r.linked_thought_id) : null,
      linked_thought: linkedThought,
      created_by: Number(r.created_by),
      creator_name: r.creator_name || '',
      updated_by: r.updated_by ? Number(r.updated_by) : null,
      created_at: r.created_at,
      updated_at: r.updated_at,
      votes: votesByEvent.get(eid) || [],
      comment_count: counts.chat,
      total_log_count: counts.total,
      attachments: attachmentsByEvent[eid] || [],
      sub_events: subEvents,
      sub_event_count: subEvents.length,
      sub_event_done_count: subDoneCount,
      mindmap_links: getHydratedCrossLinks('EVENT', eid, ['PROJECT', 'IDEA', 'ENTRY']),
    };
  });
}

function hydrateThoughtRows(rows: any[], currentUserId?: number) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => Number(r.id));
  const placeholders = ids.map(() => '?').join(',');

  const reactionRows = db
    .prepare(`
      SELECT r.thought_id, r.user_id, r.stance, u.name as user_name
      FROM thought_reactions r
      INNER JOIN users u ON u.id = r.user_id
      WHERE r.thought_id IN (${placeholders})
      ORDER BY r.id ASC
    `)
    .all(...ids) as Array<{ thought_id: number; user_id: number; stance: 'GOOD' | 'THINK' | 'BAD'; user_name: string }>;

  const reactionsByThought = new Map<number, typeof reactionRows>();
  for (const r of reactionRows) {
    const arr = reactionsByThought.get(Number(r.thought_id)) || [];
    arr.push(r);
    reactionsByThought.set(Number(r.thought_id), arr);
  }

  const ackRows = db
    .prepare(`
      SELECT a.thought_id, a.user_id, u.name as user_name, a.created_at
      FROM thought_acks a
      INNER JOIN users u ON u.id = a.user_id
      WHERE a.thought_id IN (${placeholders})
      ORDER BY a.id ASC
    `)
    .all(...ids) as Array<{ thought_id: number; user_id: number; user_name: string; created_at: string }>;

  const acksByThought = new Map<number, typeof ackRows>();
  for (const a of ackRows) {
    const arr = acksByThought.get(Number(a.thought_id)) || [];
    arr.push({
      thought_id: Number(a.thought_id),
      user_id: Number(a.user_id),
      user_name: a.user_name || '',
      created_at: a.created_at,
    });
    acksByThought.set(Number(a.thought_id), arr);
  }

  const checklistRows = db
    .prepare(`
      SELECT ci.*, au.name as assignee_name, du.name as done_by_name
      FROM thought_checklist_items ci
      LEFT JOIN users au ON au.id = ci.assignee_id
      LEFT JOIN users du ON du.id = ci.done_by
      WHERE ci.thought_id IN (${placeholders})
      ORDER BY ci.sort_order ASC, ci.id ASC
    `)
    .all(...ids) as any[];

  const checklistByThought = new Map<number, any[]>();
  for (const ci of checklistRows) {
    const tid = Number(ci.thought_id);
    const arr = checklistByThought.get(tid) || [];
    arr.push({
      id: Number(ci.id),
      thought_id: tid,
      content: ci.content || '',
      is_done: Boolean(ci.is_done),
      assignee_id: ci.assignee_id ? Number(ci.assignee_id) : null,
      assignee_name: ci.assignee_name || '',
      done_by: ci.done_by ? Number(ci.done_by) : null,
      done_by_name: ci.done_by_name || '',
      done_at: ci.done_at || null,
      sort_order: Number(ci.sort_order || 0),
    });
    checklistByThought.set(tid, arr);
  }

  const prefsByThought = new Map<
    number,
    { notify_assigned: boolean; notify_all_done: boolean; notify_resolved: boolean; notify_all_changes: boolean }
  >();
  if (currentUserId && currentUserId > 0) {
    const prefRows = db
      .prepare(`
        SELECT thought_id, notify_assigned, notify_all_done, notify_resolved, notify_all_changes
        FROM thought_notification_prefs
        WHERE thought_id IN (${placeholders}) AND user_id = ?
      `)
      .all(...ids, currentUserId) as Array<{
      thought_id: number;
      notify_assigned: number;
      notify_all_done: number;
      notify_resolved: number;
      notify_all_changes: number;
    }>;
    for (const p of prefRows) {
      prefsByThought.set(Number(p.thought_id), {
        notify_assigned: Boolean(p.notify_assigned),
        notify_all_done: Boolean(p.notify_all_done),
        notify_resolved: Boolean(p.notify_resolved),
        notify_all_changes: Boolean(p.notify_all_changes),
      });
    }
  }

  const resolvedByIds = Array.from(
    new Set(rows.map((r) => (r.resolved_by ? Number(r.resolved_by) : 0)).filter((id) => id > 0))
  );
  const resolvedByNameMap = new Map<number, string>();
  if (resolvedByIds.length > 0) {
    const rPh = resolvedByIds.map(() => '?').join(',');
    const uRows = db
      .prepare(`SELECT id, name FROM users WHERE id IN (${rPh})`)
      .all(...resolvedByIds) as Array<{ id: number; name: string }>;
    for (const u of uRows) {
      resolvedByNameMap.set(Number(u.id), u.name || '');
    }
  }

  const commentStats = db
    .prepare(`
      SELECT
        thought_id,
        COUNT(*) as comment_count,
        SUM(CASE WHEN comment_type IN ('EDIT_PROPOSAL', 'ADD_PROPOSAL') AND applied_at IS NULL THEN 1 ELSE 0 END) as open_proposal_count
      FROM thought_comments
      WHERE thought_id IN (${placeholders})
      GROUP BY thought_id
    `)
    .all(...ids) as Array<{ thought_id: number; comment_count: number; open_proposal_count: number }>;

  const commentStatMap = new Map<number, { comment_count: number; open_proposal_count: number }>();
  for (const c of commentStats) {
    commentStatMap.set(Number(c.thought_id), {
      comment_count: Number(c.comment_count || 0),
      open_proposal_count: Number(c.open_proposal_count || 0),
    });
  }

  const revCounts = db
    .prepare(`
      SELECT thought_id, COUNT(*) as rev_count
      FROM thought_revisions
      WHERE thought_id IN (${placeholders})
      GROUP BY thought_id
    `)
    .all(...ids) as Array<{ thought_id: number; rev_count: number }>;
  const revCountMap = new Map<number, number>();
  for (const rc of revCounts) {
    revCountMap.set(Number(rc.thought_id), Number(rc.rev_count || 0));
  }

  const linkedEventRows = db
    .prepare(`
      SELECT e.*, u.name as creator_name
      FROM calendar_events e
      LEFT JOIN users u ON u.id = e.created_by
      WHERE e.linked_thought_id IN (${placeholders})
        AND e.event_status != 'CANCELLED'
      ORDER BY e.start_date ASC, e.id ASC
    `)
    .all(...ids) as any[];

  const hydratedEvents = hydrateEventRows(linkedEventRows);
  const eventsByThought = new Map<number, any[]>();
  for (const ev of hydratedEvents) {
    if (!ev.linked_thought_id) continue;
    const arr = eventsByThought.get(ev.linked_thought_id) || [];
    arr.push(ev);
    eventsByThought.set(ev.linked_thought_id, arr);
  }

  const attachmentsByThought = getAttachmentsForEntities('THOUGHT', ids);

  return rows.map((r) => {
    const tid = Number(r.id);
    const stats = commentStatMap.get(tid) || { comment_count: 0, open_proposal_count: 0 };
    const resolvedById = r.resolved_by ? Number(r.resolved_by) : null;
    return {
      id: tid,
      space_id: Number(r.space_id),
      thought_type: normalizeThoughtType(r.thought_type, 'NOTE'),
      title: r.title || '',
      content: r.content,
      tags: safeJsonParse<string[]>(r.tags_json, []),
      status: r.status || 'NEW',
      conclusion: r.conclusion || '',
      resolved_at: r.resolved_at || null,
      resolved_by: resolvedById,
      resolved_by_name: resolvedById ? resolvedByNameMap.get(resolvedById) || '' : '',
      is_completed: Boolean(r.is_completed),
      is_pinned: Boolean(r.is_pinned),
      is_important: Boolean(r.is_important),
      author_id: Number(r.author_id),
      author_name: r.author_name || '',
      updated_by: r.updated_by ? Number(r.updated_by) : null,
      updated_by_name: r.updated_by_name || '',
      created_at: r.created_at,
      updated_at: r.updated_at,
      reactions: reactionsByThought.get(tid) || [],
      acks: acksByThought.get(tid) || [],
      checklist_items: checklistByThought.get(tid) || [],
      my_notification_prefs: prefsByThought.get(tid) || {
        notify_assigned: false,
        notify_all_done: false,
        notify_resolved: false,
        notify_all_changes: false,
      },
      comment_count: stats.comment_count,
      open_proposal_count: stats.open_proposal_count,
      revision_count: revCountMap.get(tid) || 0,
      linked_events: eventsByThought.get(tid) || [],
      attachments: attachmentsByThought[tid] || [],
      mindmap_links: getHydratedCrossLinks('THOUGHT', tid, ['PROJECT', 'IDEA', 'ENTRY']),
    };
  });
}

// ==========================================
// 1. REALTIME SSE STREAM (query token auth)
// ==========================================
router.get('/all/stream', (req: Request, res: Response) => {
  const rawToken =
    (typeof req.query.token === 'string' ? req.query.token : '') ||
    (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : '');

  if (!rawToken) {
    res.status(401).end();
    return;
  }

  let userId = 0;
  try {
    const decoded = jwt.verify(rawToken, JWT_SECRET) as any;
    userId = Number(decoded.id);
  } catch {
    res.status(401).end();
    return;
  }

  const memberships = getUserMemberships(userId);
  const spaceIds = memberships.map((m) => Number(m.space_id));

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ spaceId: 'all', spaceIds, ok: true })}\n\n`);
  const cleanup = subscribeUserSpacesStream(spaceIds, userId, res);

  req.on('close', () => {
    cleanup();
    res.end();
  });
});

router.get('/:spaceId/stream', (req: Request, res: Response) => {
  const spaceId = Number(req.params.spaceId);
  const rawToken =
    (typeof req.query.token === 'string' ? req.query.token : '') ||
    (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : '');

  if (!rawToken || !Number.isInteger(spaceId) || spaceId <= 0) {
    res.status(401).end();
    return;
  }

  let userId = 0;
  try {
    const decoded = jwt.verify(rawToken, JWT_SECRET) as any;
    userId = Number(decoded.id);
  } catch {
    res.status(401).end();
    return;
  }

  const membership = getMembership(spaceId, userId);
  if (!membership) {
    res.status(403).end();
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ spaceId, ok: true })}\n\n`);
  const cleanup = subscribeSpaceStream(spaceId, userId, res);

  req.on('close', () => {
    cleanup();
    res.end();
  });
});

// Background Service Worker quick-action endpoint (Android push notification [Done] / [Snooze 10m])
router.post('/todo-quick-action', (req: Request, res: Response) => {
  const token = String(req.body?.actionToken || '').trim();
  const action = String(req.body?.action || '').trim();
  const verified = verifyTodoActionToken(token, getTodoActionSecret());
  if (!verified) {
    res.status(401).json({ error: '유효하지 않거나 만료된 알림 토큰입니다.' });
    return;
  }

  const { uid, sid, eid, occ } = verified;
  const userRow = db
    .prepare('SELECT id, name FROM users WHERE id = ?')
    .get(uid) as { id: number; name: string } | undefined;
  if (!userRow) {
    res.status(403).json({ error: '사용자를 찾을 수 없습니다.' });
    return;
  }

  if (!getMembership(sid, uid)) {
    res.status(403).json({ error: '스페이스 접근 권한이 없습니다.' });
    return;
  }

  const ev = db
    .prepare("SELECT * FROM calendar_events WHERE id = ? AND space_id = ? AND COALESCE(is_todo, 0) = 1 AND event_status = 'CONFIRMED'")
    .get(eid, sid) as any;
  if (!ev) {
    res.status(404).json({ error: '할 일 일정을 찾을 수 없습니다.' });
    return;
  }

  const now = new Date();
  const todayJst = getJstDateStr(now);
  const nowHHMM = getJstTimeStr(now);
  const nowJst = getJstDateTimeStr(now);

  if (action === 'complete') {
    db.prepare(`
      INSERT INTO calendar_todo_completions (event_id, occurrence_date, user_id, completed_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(event_id, occurrence_date, user_id) DO UPDATE SET completed_at = excluded.completed_at
    `).run(eid, occ, uid, nowJst);

    const mode = normalizeTodoCompletionMode(ev.todo_completion_mode);
    if (mode === 'SHARED') {
      db.prepare('DELETE FROM calendar_todo_snoozes WHERE event_id = ? AND occurrence_date = ?').run(eid, occ);
    } else {
      db.prepare('DELETE FROM calendar_todo_snoozes WHERE event_id = ? AND occurrence_date = ? AND user_id = ?').run(
        eid,
        occ,
        uid
      );
    }

    db.prepare(`
      INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
      VALUES (?, ?, 1, ?)
    `).run(eid, uid, `${userRow.name}님이 할 일(${occ})을 완료했습니다.`);

    broadcastSpaceUpdate(sid, 'todo_completed', { eventId: eid, occurrenceDate: occ, userId: uid });
    res.json({ ok: true, action: 'complete' });
    return;
  }

  if (action === 'snooze_10m' || action === 'snooze_30m' || action === 'snooze_60m' || action === 'snooze_tomorrow_9am') {
    const todayBaseMin = ymdToEpochMinutes(todayJst);
    const nowMinOfDay = parseReminderTimeMinutes(nowHHMM);
    if (todayBaseMin === null || nowMinOfDay === null) {
      res.status(500).json({ error: '시각 계산 오류' });
      return;
    }
    const presetMap: Record<string, string> = {
      snooze_10m: '10m',
      snooze_30m: '30m',
      snooze_60m: '60m',
      snooze_tomorrow_9am: 'tomorrow_9am',
    };
    const preset = presetMap[action] || '10m';
    const snoozedUntil = computeSnoozeUntilJst({ preset }, todayBaseMin + nowMinOfDay, todayJst);
    db.prepare(`
      INSERT INTO calendar_todo_snoozes (event_id, occurrence_date, user_id, snoozed_until, updated_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(event_id, occurrence_date, user_id)
      DO UPDATE SET snoozed_until = excluded.snoozed_until, updated_at = CURRENT_TIMESTAMP
    `).run(eid, occ, uid, snoozedUntil);

    const snoozedEpochMin = parseJstDateTimeToEpochMin(snoozedUntil);
    const snoozedUntilMs = snoozedEpochMin !== null ? (snoozedEpochMin - 9 * 60) * 60_000 : null;

    broadcastSpaceUpdate(sid, 'todo_snoozed', { eventId: eid, occurrenceDate: occ, userId: uid, snoozedUntil });
    res.json({ ok: true, action, snoozed_until: snoozedUntil, snoozed_until_ms: snoozedUntilMs });
    return;
  }

  res.status(400).json({ error: '지원하지 않는 작업입니다.' });
});

// Protect all other routes with standard JWT middleware
router.use(authenticateToken);

const DEFAULT_LABEL_PALETTE = [
  '#1B4D3E',
  '#0369A1',
  '#BE123C',
  '#B45309',
  '#6D28D9',
  '#0F766E',
  '#334155',
  '#EC4899',
  '#FACC15',
  '#BAE6FD',
];
const DEFAULT_TEXT_PALETTE = ['#FFFFFF', '#111827', '#FEF08A', '#1E3A8A', '#7F1D1D'];

function normalizeHexPalette(raw: unknown, defaults: string[]): string[] {
  if (!Array.isArray(raw) || raw.length !== defaults.length) return [...defaults];
  return raw.map((item, idx) => {
    const s = String(item || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : defaults[idx];
  });
}

router.get('/palette', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const row = db.prepare('SELECT calendar_palette_json FROM users WHERE id = ?').get(userId) as
    | { calendar_palette_json?: string | null }
    | undefined;
  const parsed = safeJsonParse<{ labelColors?: unknown; textColors?: unknown }>(row?.calendar_palette_json, {});
  res.json({
    labelColors: normalizeHexPalette(parsed.labelColors, DEFAULT_LABEL_PALETTE),
    textColors: normalizeHexPalette(parsed.textColors, DEFAULT_TEXT_PALETTE),
  });
});

router.put('/palette', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const labelColors = normalizeHexPalette(req.body?.labelColors, DEFAULT_LABEL_PALETTE);
  const textColors = normalizeHexPalette(req.body?.textColors, DEFAULT_TEXT_PALETTE);
  db.prepare('UPDATE users SET calendar_palette_json = ? WHERE id = ?').run(
    JSON.stringify({ labelColors, textColors }),
    userId
  );
  res.json({ labelColors, textColors });
});

// ==========================================
// 2. SPACES CRUD & INVITATIONS
// ==========================================
router.get('/', (req: Request, res: Response) => {
  const userId = req.user!.id;
  ensureDefaultSpaceForUser(userId);

  const rows = db
    .prepare(`
      SELECT s.*, m.role as my_role, m.last_read_activity_id,
        (SELECT COUNT(*) FROM space_activities a WHERE a.space_id = s.id AND a.id > COALESCE(m.last_read_activity_id, 0) AND a.actor_id != ?) as unread_count,
        (SELECT COUNT(*) FROM shared_thoughts t WHERE t.space_id = s.id AND t.status != 'ARCHIVED') as thought_count,
        (SELECT COUNT(*) FROM calendar_events e WHERE e.space_id = s.id AND e.event_status = 'PROPOSED') as proposed_event_count
      FROM collab_spaces s
      INNER JOIN collab_space_members m ON m.space_id = s.id
      WHERE m.user_id = ?
      ORDER BY s.is_personal DESC, s.id ASC
    `)
    .all(userId, userId) as any[];

  const spaces = rows.map((s) => {
    const sid = Number(s.id);
    const parsedLabels = safeJsonParse<SpaceLabelPreset[]>(s.labels_json, DEFAULT_SPACE_LABELS);
    const isOwner = s.my_role === 'OWNER';
    const linkedInfo = getLinkedProjectsForSpace(sid, userId, isOwner);
    const pendingJoinRequests = getPendingJoinRequestsForSpace(sid, userId, isOwner);
    const firstLinked = linkedInfo.linked_projects[0] || null;
    const hasAnyLinkedProject = linkedInfo.total_count > 0;
    return {
      id: sid,
      name: s.name,
      description: s.description || '',
      color: s.color || '#1B4D3E',
      is_personal: Boolean(s.is_personal),
      linked_project_id: firstLinked ? firstLinked.id : null,
      linked_project: firstLinked,
      linked_projects: linkedInfo.linked_projects,
      managed_linked_projects: linkedInfo.managed_linked_projects,
      linked_project_count: linkedInfo.total_count,
      pending_join_requests: pendingJoinRequests,
      pending_join_request_count: pendingJoinRequests.length,
      invite_token: hasAnyLinkedProject && !isOwner ? null : s.invite_token,
      member_invite_token: s.member_invite_token || null,
      labels: parsedLabels.length > 0 ? parsedLabels : DEFAULT_SPACE_LABELS,
      created_by: Number(s.created_by),
      my_role: s.my_role as 'OWNER' | 'MEMBER',
      unread_count: Number(s.unread_count || 0),
      thought_count: Number(s.thought_count || 0),
      proposed_event_count: Number(s.proposed_event_count || 0),
      members: getSpaceMembers(sid),
      created_at: s.created_at,
      updated_at: s.updated_at,
    };
  });

  const my_pending_join_requests = getMyPendingJoinRequests(userId);
  res.json({ spaces, my_pending_join_requests });
});

router.post('/', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const name = String(req.body?.name || '').trim();
  const description = String(req.body?.description || '').trim();
  const color = String(req.body?.color || '#1B4D3E').trim() || '#1B4D3E';
  const isPersonal = req.body?.is_personal ? 1 : 0;

  if (!name) {
    res.status(400).json({ error: '스페이스 이름을 입력해 주세요.' });
    return;
  }

  const inviteToken = generateInviteToken();
  const memberInviteToken = generateInviteToken();
  const labels =
    Array.isArray(req.body?.labels) && req.body.labels.length > 0 ? req.body.labels : DEFAULT_SPACE_LABELS;

  const tx = db.transaction(() => {
    const result = db
      .prepare(`
        INSERT INTO collab_spaces (name, description, color, is_personal, invite_token, member_invite_token, labels_json, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(name, description, color, isPersonal, inviteToken, memberInviteToken, JSON.stringify(labels), userId);
    const spaceId = Number(result.lastInsertRowid);
    db.prepare(`
      INSERT INTO collab_space_members (space_id, user_id, role, last_read_activity_id)
      VALUES (?, ?, 'OWNER', 0)
    `).run(spaceId, userId);
    return spaceId;
  });

  const spaceId = tx();
  res.status(201).json({ id: spaceId });
});

router.patch('/:spaceId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const membership = getMembership(spaceId, userId);
  if (!membership) {
    res.status(403).json({ error: '이 스페이스에 접근 권한이 없습니다.' });
    return;
  }

  const existing = getSpaceById(spaceId);
  if (!existing) {
    res.status(404).json({ error: '스페이스를 찾을 수 없습니다.' });
    return;
  }

  const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
  const description = req.body?.description !== undefined ? String(req.body.description).trim() : existing.description;
  const color = req.body?.color !== undefined ? String(req.body.color).trim() || '#1B4D3E' : existing.color;
  const labelsJson =
    Array.isArray(req.body?.labels) && req.body.labels.length > 0
      ? JSON.stringify(req.body.labels)
      : existing.labels_json;

  if (!name) {
    res.status(400).json({ error: '스페이스 이름은 비워둘 수 없습니다.' });
    return;
  }

  db.prepare(`
    UPDATE collab_spaces
    SET name = ?, description = ?, color = ?, labels_json = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(name, description, color, labelsJson, spaceId);

  broadcastSpaceUpdate(spaceId, 'SPACE_UPDATED', { actorId: userId });
  res.json({ ok: true });
});

router.delete('/:spaceId', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const membership = getMembership(spaceId, userId);
  if (!membership || membership.role !== 'OWNER') {
    res.status(403).json({ error: '스페이스 삭제는 방장만 가능합니다.' });
    return;
  }

  const spaceAttTargets = collectSpaceAttachmentTargets(spaceId);
  db.transaction(() => {
    db.prepare("DELETE FROM collab_join_requests WHERE space_id = ? AND status = 'PENDING' AND approver_type = 'SPACE_OWNER'").run(spaceId);
    db.prepare("UPDATE collab_join_requests SET space_id = NULL, scope = 'PROJECT_ONLY', approver_type = 'PROJECT_OWNER' WHERE space_id = ? AND status = 'PENDING'").run(spaceId);
    db.prepare('DELETE FROM collab_spaces WHERE id = ?').run(spaceId);
  })();
  await cleanupAttachmentsForEntities(spaceAttTargets);
  broadcastSpaceUpdate(spaceId, 'SPACE_DELETED', { actorId: userId });
  res.json({ ok: true });
});

router.get('/:spaceId/linkable-projects', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const membership = getMembership(spaceId, userId);
  if (!membership) {
    res.status(403).json({ error: '이 스페이스에 접근 권한이 없습니다.' });
    return;
  }

  const rows = db
    .prepare(`
      SELECT id, title, color, mode, turn_state, updated_at
      FROM journal_projects
      WHERE created_by = ?
        AND mode = 'COLLAB'
        AND linked_space_id IS NULL
      ORDER BY updated_at DESC, id DESC
    `)
    .all(userId) as Array<{
      id: number;
      title: string;
      color: string;
      mode: string;
      turn_state: string;
      updated_at: string;
    }>;

  res.json({
    projects: rows.map((p) => ({
      id: Number(p.id),
      title: String(p.title || ''),
      color: String(p.color || '#1B4D3E'),
      mode: String(p.mode || 'COLLAB'),
      turn_state: String(p.turn_state || ''),
      updated_at: String(p.updated_at || ''),
    })),
  });
});

router.post('/:spaceId/linked-projects', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const projectId = Number(req.body?.projectId ?? req.body?.project_id);
  const membership = getMembership(spaceId, userId);
  if (!membership) {
    res.status(403).json({ error: '이 스페이스에 접근 권한이 없습니다.' });
    return;
  }

  if (!Number.isInteger(projectId) || projectId <= 0) {
    res.status(400).json({ error: '연결할 프로젝트를 선택해 주세요.' });
    return;
  }

  try {
    const linkRes = linkExistingSpaceToProject({
      projectId,
      spaceId,
      actorUserId: userId,
      actorName: req.user!.name || '멤버',
    });
    res.json({
      ok: true,
      project_id: projectId,
      added_to_space_users: linkRes.addedToSpaceUsers,
      pending_space_approval_requests: linkRes.pendingRequestsCreated,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '프로젝트 연동에 실패했습니다.' });
  }
});

router.delete('/:spaceId/linked-projects/:projectId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const projectId = Number(req.params.projectId);
  const membership = getMembership(spaceId, userId);
  if (!membership) {
    res.status(403).json({ error: '스페이스 접근 권한이 없습니다.' });
    return;
  }

  const proj = db
    .prepare('SELECT id, linked_space_id FROM journal_projects WHERE id = ?')
    .get(projectId) as { id: number; linked_space_id: number | null } | undefined;
  if (!proj || Number(proj.linked_space_id || 0) !== spaceId) {
    res.status(404).json({ error: '해당 스페이스에 연동된 프로젝트를 찾을 수 없습니다.' });
    return;
  }

  try {
    unlinkSpaceFromProject({
      projectId,
      actorId: userId,
      actorName: req.user!.name,
      reason: 'MANUAL',
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(403).json({ error: err.message || '연동 해제에 실패했습니다.' });
  }
});

router.post('/:spaceId/regenerate-invite', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const membership = getMembership(spaceId, userId);
  if (!membership || membership.role !== 'OWNER') {
    res.status(403).json({ error: '초대 링크 재발급은 방장만 가능합니다.' });
    return;
  }

  const kind = req.body?.kind === 'member' ? 'member' : 'owner';
  const existing = getSpaceById(spaceId);
  if (!existing) {
    res.status(404).json({ error: '스페이스를 찾을 수 없습니다.' });
    return;
  }

  if (kind === 'member') {
    const nextMemberToken = generateInviteToken();
    db.prepare('UPDATE collab_spaces SET member_invite_token = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
      nextMemberToken,
      spaceId
    );
    res.json({ invite_token: existing.invite_token, member_invite_token: nextMemberToken });
    return;
  }

  const nextToken = generateInviteToken();
  const memberToken = existing.member_invite_token || generateInviteToken();
  db.prepare(
    'UPDATE collab_spaces SET invite_token = ?, member_invite_token = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).run(nextToken, memberToken, spaceId);
  res.json({ invite_token: nextToken, member_invite_token: memberToken });
});

router.post('/:spaceId/invite-email', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const membership = getMembership(spaceId, userId);
  if (!membership) {
    res.status(403).json({ error: '스페이스 접근 권한이 없습니다.' });
    return;
  }

  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email) {
    res.status(400).json({ error: '초대할 이메일을 입력해 주세요.' });
    return;
  }

  const targetUser = db
    .prepare('SELECT id, name, email FROM users WHERE LOWER(email) = ?')
    .get(email) as { id: number; name: string; email: string } | undefined;

  if (!targetUser) {
    res.status(404).json({ error: '해당 이메일로 가입된 회원을 찾을 수 없습니다. 초대 링크를 공유해 주세요.' });
    return;
  }

  const already = getMembership(spaceId, Number(targetUser.id));
  if (already) {
    res.status(409).json({ error: '이미 이 스페이스에 참여 중인 멤버입니다.' });
    return;
  }

  const space = getSpaceById(spaceId);
  const linkedProjectCount = getLinkedProjectCountForSpace(spaceId);

  // Linked space (1:N): adding a member joins the SPACE ONLY (never auto-adds to linked projects).
  if (linkedProjectCount > 0) {
    const isOwner = membership.role === 'OWNER';
    if (isOwner) {
      addUserToSpaceOnly({
        spaceId,
        targetUserId: Number(targetUser.id),
        actorId: userId,
        actorName: req.user!.name,
      });
      res.status(201).json({
        member: targetUser,
        pendingApproval: false,
        pending_join_requests: getPendingJoinRequestsForSpace(spaceId, userId, true),
      });
      return;
    }

    const reqRes = createJoinRequest({
      projectId: null,
      spaceId,
      targetUserId: Number(targetUser.id),
      invitedByUserId: userId,
      invitedByName: req.user!.name,
      source: 'SPACE',
      scope: 'SPACE_ONLY',
      approverType: 'SPACE_OWNER',
    });
    res.status(202).json({
      member: targetUser,
      pendingApproval: true,
      alreadyPending: reqRes.alreadyPending,
      request: reqRes.request,
      pending_join_requests: getPendingJoinRequestsForSpace(spaceId, userId, false),
    });
    return;
  }

  db.prepare(`
    INSERT INTO collab_space_members (space_id, user_id, role, last_read_activity_id)
    VALUES (?, ?, 'MEMBER', 0)
  `).run(spaceId, Number(targetUser.id));

  if (space?.is_personal) {
    db.prepare('UPDATE collab_spaces SET is_personal = 0 WHERE id = ?').run(spaceId);
  }

  recordActivity(
    spaceId,
    userId,
    'MEMBER_JOINED',
    'SPACE',
    spaceId,
    `${req.user!.name}님이 ${targetUser.name}님을 스페이스에 초대했습니다.`
  );

  void sendPushToUsers([Number(targetUser.id)], {
    title: `📅 ${space?.name || '공유 스페이스'}`,
    body: `${req.user!.name}님이 공유 캘린더 · 메모장에 초대했습니다.`,
    url: `/?tab=calendar&space=${spaceId}`,
    tag: `space-invite-${spaceId}`,
  });

  res.status(201).json({ member: targetUser });
});

router.post('/join/:inviteToken', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const inviteToken = String(req.params.inviteToken || '').trim();
  if (!inviteToken) {
    res.status(400).json({ error: '유효하지 않은 초대 코드입니다.' });
    return;
  }

  const space = db
    .prepare('SELECT * FROM collab_spaces WHERE invite_token = ? OR member_invite_token = ?')
    .get(inviteToken, inviteToken) as any;
  if (!space) {
    res.status(404).json({ error: '초대 링크가 만료되었거나 스페이스를 찾을 수 없습니다.' });
    return;
  }

  const spaceId = Number(space.id);
  const existing = getMembership(spaceId, userId);
  const linkedProjectCount = getLinkedProjectCountForSpace(spaceId);

  if (linkedProjectCount > 0) {
    if (existing) {
      res.json({
        spaceId,
        name: space.name,
        alreadyMember: true,
      });
      return;
    }

    const isMemberToken = space.member_invite_token === inviteToken;
    if (isMemberToken) {
      const reqRes = createJoinRequest({
        projectId: null,
        spaceId,
        targetUserId: userId,
        invitedByUserId: null,
        invitedByName: '',
        source: 'SPACE',
        scope: 'SPACE_ONLY',
        approverType: 'SPACE_OWNER',
      });
      res.status(202).json({
        spaceId,
        name: space.name,
        pendingApproval: true,
        alreadyPending: reqRes.alreadyPending,
        requestId: reqRes.request.id,
      });
      return;
    }

    addUserToSpaceOnly({
      spaceId,
      targetUserId: userId,
      actorId: userId,
      actorName: req.user!.name,
      viaLink: true,
    });
    res.json({
      spaceId,
      name: space.name,
      alreadyMember: false,
      joined: true,
    });
    return;
  }

  if (!existing) {
    db.prepare(`
      INSERT INTO collab_space_members (space_id, user_id, role, last_read_activity_id)
      VALUES (?, ?, 'MEMBER', 0)
    `).run(spaceId, userId);

    if (space.is_personal) {
      db.prepare('UPDATE collab_spaces SET is_personal = 0 WHERE id = ?').run(spaceId);
    }

    recordActivity(
      spaceId,
      userId,
      'MEMBER_JOINED',
      'SPACE',
      spaceId,
      `${req.user!.name}님이 초대 링크로 스페이스에 참여했습니다.`
    );

    notifySpacePeers(spaceId, userId, {
      title: `📅 ${space.name}`,
      body: `${req.user!.name}님이 공유 스페이스에 참여했습니다.`,
      url: `/?tab=calendar&space=${spaceId}`,
      tag: `space-join-${spaceId}`,
    });
  }

  res.json({ spaceId, name: space.name, alreadyMember: Boolean(existing) });
});

router.delete('/:spaceId/members/:memberUserId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const targetUserId = Number(req.params.memberUserId);
  const membership = getMembership(spaceId, userId);

  if (!membership) {
    res.status(403).json({ error: '스페이스 접근 권한이 없습니다.' });
    return;
  }

  const isSelf = targetUserId === userId;
  if (!isSelf && membership.role !== 'OWNER') {
    res.status(403).json({ error: '다른 멤버 추방은 방장만 가능합니다.' });
    return;
  }

  const targetMembership = getMembership(spaceId, targetUserId);
  if (!targetMembership) {
    res.status(404).json({ error: '해당 멤버를 찾을 수 없습니다.' });
    return;
  }

  if (targetMembership.role === 'OWNER') {
    res.status(400).json({ error: '방장은 나갈 수 없습니다. 스페이스를 삭제해 주세요.' });
    return;
  }

  try {
    const cascadeRes = removeUserFromSpaceCascade({
      spaceId,
      targetUserId,
      actorId: userId,
      actorName: req.user!.name,
    });
    res.json({
      ok: true,
      removed_project_ids: cascadeRes.removedProjectIds,
      unlinked_owned_projects: cascadeRes.unlinkedOwnedProjects,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || '처리에 실패했습니다.' });
  }
});

router.get('/:spaceId/join-requests', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const membership = getMembership(spaceId, userId);
  if (!membership) {
    res.status(403).json({ error: '스페이스 접근 권한이 없습니다.' });
    return;
  }
  res.json({ requests: getPendingJoinRequestsForSpace(spaceId, userId, membership.role === 'OWNER') });
});

router.post('/:spaceId/join-requests/:requestId/approve', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const requestId = Number(req.params.requestId);
  const membership = getMembership(spaceId, userId);
  if (!membership) {
    res.status(403).json({ error: '스페이스 접근 권한이 없습니다.' });
    return;
  }
  try {
    const result = resolveJoinRequest({
      requestId,
      actorUserId: userId,
      actorName: req.user!.name,
      decision: 'APPROVED',
    });
    res.json({
      ok: true,
      request: result.request,
      members: getSpaceMembers(spaceId),
      pending_join_requests: getPendingJoinRequestsForSpace(spaceId, userId, membership.role === 'OWNER'),
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || '승인 처리에 실패했습니다.' });
  }
});

router.post('/:spaceId/join-requests/:requestId/reject', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const requestId = Number(req.params.requestId);
  const membership = getMembership(spaceId, userId);
  if (!membership) {
    res.status(403).json({ error: '스페이스 접근 권한이 없습니다.' });
    return;
  }
  try {
    const result = resolveJoinRequest({
      requestId,
      actorUserId: userId,
      actorName: req.user!.name,
      decision: 'REJECTED',
    });
    res.json({
      ok: true,
      request: result.request,
      pending_join_requests: getPendingJoinRequestsForSpace(spaceId, userId, membership.role === 'OWNER'),
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || '거절 처리에 실패했습니다.' });
  }
});

// ==========================================
// 3. ACTIVITIES (WHAT'S NEW / 새 소식)
// ==========================================
router.get('/all/activities', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const memberships = getUserMemberships(userId);
  if (memberships.length === 0) {
    res.json({ activities: [] });
    return;
  }

  const spaceIds = memberships.map((m) => Number(m.space_id));
  const lastReadBySpace = new Map<number, number>(
    memberships.map((m) => [Number(m.space_id), Number(m.last_read_activity_id || 0)])
  );
  const placeholders = spaceIds.map(() => '?').join(',');

  const rows = db
    .prepare(`
      SELECT a.*, u.name as actor_name
      FROM space_activities a
      INNER JOIN users u ON u.id = a.actor_id
      WHERE a.space_id IN (${placeholders})
      ORDER BY a.id DESC
      LIMIT 80
    `)
    .all(...spaceIds) as any[];

  const activities = rows.map((a) => {
    const sid = Number(a.space_id);
    const lastReadId = lastReadBySpace.get(sid) ?? 0;
    return {
      id: Number(a.id),
      space_id: sid,
      actor_id: Number(a.actor_id),
      actor_name: a.actor_name,
      activity_type: a.activity_type,
      target_type: a.target_type,
      target_id: a.target_id ? Number(a.target_id) : null,
      summary: a.summary,
      meta: safeJsonParse<Record<string, unknown>>(a.meta_json, {}),
      is_unread: Number(a.id) > lastReadId && Number(a.actor_id) !== userId,
      created_at: a.created_at,
    };
  });

  res.json({ activities });
});

router.post('/all/activities/read', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const memberships = getUserMemberships(userId);
  for (const m of memberships) {
    const sid = Number(m.space_id);
    const latest = db
      .prepare('SELECT MAX(id) as max_id FROM space_activities WHERE space_id = ?')
      .get(sid) as { max_id: number | null };
    const maxId = Number(latest?.max_id || 0);
    if (maxId > 0) {
      db.prepare(`
        UPDATE collab_space_members
        SET last_read_activity_id = MAX(COALESCE(last_read_activity_id, 0), ?)
        WHERE space_id = ? AND user_id = ?
      `).run(maxId, sid, userId);
    }
  }
  res.json({ ok: true });
});

router.get('/:spaceId/activities', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const membership = getMembership(spaceId, userId);
  if (!membership) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const rows = db
    .prepare(`
      SELECT a.*, u.name as actor_name
      FROM space_activities a
      INNER JOIN users u ON u.id = a.actor_id
      WHERE a.space_id = ?
      ORDER BY a.id DESC
      LIMIT 60
    `)
    .all(spaceId) as any[];

  const lastReadId = Number(membership.last_read_activity_id || 0);
  const activities = rows.map((a) => ({
    id: Number(a.id),
    space_id: Number(a.space_id),
    actor_id: Number(a.actor_id),
    actor_name: a.actor_name,
    activity_type: a.activity_type,
    target_type: a.target_type,
    target_id: a.target_id ? Number(a.target_id) : null,
    summary: a.summary,
    meta: safeJsonParse<Record<string, unknown>>(a.meta_json, {}),
    is_unread: Number(a.id) > lastReadId && Number(a.actor_id) !== userId,
    created_at: a.created_at,
  }));

  res.json({ activities, last_read_activity_id: lastReadId });
});

router.post('/:spaceId/activities/read', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const membership = getMembership(spaceId, userId);
  if (!membership) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const latest = db
    .prepare('SELECT MAX(id) as max_id FROM space_activities WHERE space_id = ?')
    .get(spaceId) as { max_id: number | null };

  const maxId = Number(latest?.max_id || 0);
  db.prepare(`
    UPDATE collab_space_members
    SET last_read_activity_id = MAX(COALESCE(last_read_activity_id, 0), ?)
    WHERE space_id = ? AND user_id = ?
  `).run(maxId, spaceId, userId);

  res.json({ ok: true, last_read_activity_id: maxId });
});

// ==========================================
// 4. CALENDAR EVENTS (TimeTree Core)
// ==========================================
router.get('/all/events', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const memberships = getUserMemberships(userId);
  if (memberships.length === 0) {
    res.json({ events: [], recentEvents: [] });
    return;
  }

  const spaceIds = memberships.map((m) => Number(m.space_id));
  const placeholders = spaceIds.map(() => '?').join(',');

  const rows = db
    .prepare(`
      SELECT e.*, u.name as creator_name
      FROM calendar_events e
      LEFT JOIN users u ON u.id = e.created_by
      WHERE e.space_id IN (${placeholders}) AND e.event_status != 'CANCELLED'
      ORDER BY e.start_date ASC, e.is_all_day DESC, COALESCE(e.start_time, '00:00') ASC, e.id ASC
    `)
    .all(...spaceIds) as any[];

  const recentRows = db
    .prepare(`
      SELECT e.*, u.name as creator_name
      FROM calendar_events e
      LEFT JOIN users u ON u.id = e.created_by
      WHERE e.space_id IN (${placeholders}) AND e.event_status != 'CANCELLED'
      ORDER BY e.id DESC
      LIMIT 10
    `)
    .all(...spaceIds) as any[];

  const regularEvents = hydrateEventRows(rows, userId);
  const projectSyncEvents = buildAutoSyncedProjectEventsForSpaces(spaceIds, userId);

  res.json({
    events: sortMergedCalendarEvents([...regularEvents, ...projectSyncEvents]),
    recentEvents: hydrateEventRows(recentRows, userId),
  });
});

router.post('/events/reorder', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
  const seenEventIds = new Set<number>();
  const items: Array<{ spaceId: number; eventId: number }> = [];

  for (const raw of rawItems) {
    const spaceId = Number(raw?.space_id ?? raw?.spaceId);
    const eventId = Number(raw?.event_id ?? raw?.eventId);
    if (!Number.isInteger(spaceId) || spaceId <= 0 || !Number.isInteger(eventId) || eventId <= 0) {
      continue;
    }
    if (seenEventIds.has(eventId)) continue;
    seenEventIds.add(eventId);
    items.push({ spaceId, eventId });
  }

  if (items.length === 0) {
    res.status(400).json({ error: '정렬할 일정 목록이 비어 있습니다.' });
    return;
  }
  if (items.length > 200) {
    res.status(400).json({ error: '한 번에 최대 200개 일정까지 정렬할 수 있습니다.' });
    return;
  }

  const uniqueSpaceIds = Array.from(new Set(items.map((it) => it.spaceId)));
  for (const sid of uniqueSpaceIds) {
    if (!getMembership(sid, userId)) {
      res.status(403).json({ error: '접근 권한이 없습니다.' });
      return;
    }
  }

  const updateStmt = db.prepare(`
    UPDATE calendar_events
    SET sort_order = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND space_id = ?
  `);

  const updated = db.transaction(() => {
    let count = 0;
    for (let i = 0; i < items.length; i++) {
      const { spaceId, eventId } = items[i];
      const info = updateStmt.run(i, userId, eventId, spaceId);
      count += Number(info.changes || 0);
    }
    return count;
  })();

  for (const sid of uniqueSpaceIds) {
    broadcastSpaceUpdate(sid, 'EVENT_REORDERED', {
      targetType: 'EVENT',
      targetId: null,
      actorId: userId,
    });
  }

  res.json({ ok: true, updated });
});

router.get('/todo-alarms/due', (req: Request, res: Response) => {
  const alarms = getDueTodoAlarmsForUser(req.user!.id);
  res.json({ alarms });
});

router.get('/todo-alarms/upcoming', (req: Request, res: Response) => {
  const rawDays = Number(req.query?.days);
  const days = Number.isFinite(rawDays) ? Math.min(30, Math.max(1, Math.round(rawDays))) : 14;
  const alarms = getUpcomingLocalAlarmsForUser(req.user!.id, days);
  res.json({ serverNowMs: Date.now(), alarms });
});

router.get('/:spaceId/events', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const rows = db
    .prepare(`
      SELECT e.*, u.name as creator_name
      FROM calendar_events e
      LEFT JOIN users u ON u.id = e.created_by
      WHERE e.space_id = ? AND e.event_status != 'CANCELLED'
      ORDER BY e.start_date ASC, e.is_all_day DESC, COALESCE(e.start_time, '00:00') ASC, e.id ASC
    `)
    .all(spaceId) as any[];

  const recentRows = db
    .prepare(`
      SELECT e.*, u.name as creator_name
      FROM calendar_events e
      LEFT JOIN users u ON u.id = e.created_by
      WHERE e.space_id = ? AND e.event_status != 'CANCELLED'
      ORDER BY e.id DESC
      LIMIT 10
    `)
    .all(spaceId) as any[];

  const regularEvents = hydrateEventRows(rows, userId);
  const projectSyncEvents = buildAutoSyncedProjectEventsForSpaces([spaceId], userId);

  res.json({
    events: sortMergedCalendarEvents([...regularEvents, ...projectSyncEvents]),
    recentEvents: hydrateEventRows(recentRows, userId),
  });
});

router.get('/:spaceId/project-deadlines/:sourceKind/:targetId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const rawKind = String(req.params.sourceKind || '').trim().toLowerCase();
  const targetId = Number(req.params.targetId);
  if ((rawKind !== 'next-action' && rawKind !== 'entry') || !Number.isInteger(targetId) || targetId <= 0) {
    res.status(400).json({ error: '잘못된 연동 마감 항목 요청입니다.' });
    return;
  }

  const result = getProjectCalendarSyncDetail(spaceId, rawKind, targetId, userId);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json({ detail: result.detail });
});

router.patch('/:spaceId/project-deadlines/:sourceKind/:targetId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const actorName = req.user!.name || '멤버';
  const spaceId = Number(req.params.spaceId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const rawKind = String(req.params.sourceKind || '').trim().toLowerCase();
  const targetId = Number(req.params.targetId);
  if ((rawKind !== 'next-action' && rawKind !== 'entry') || !Number.isInteger(targetId) || targetId <= 0) {
    res.status(400).json({ error: '잘못된 연동 마감 항목 요청입니다.' });
    return;
  }

  const result = updateProjectCalendarSyncItem({
    spaceId,
    sourceKind: rawKind,
    targetId,
    userId,
    actorName,
    content: typeof req.body?.content === 'string' ? req.body.content : '',
    dueDate: req.body?.due_date === undefined ? null : req.body.due_date,
    dueTime: req.body?.due_time === undefined ? null : req.body.due_time,
  });

  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json({
    ok: true,
    removedFromCalendar: result.removedFromCalendar,
    detail: result.detail,
  });
});

router.post('/:spaceId/project-deadlines/:sourceKind/:targetId/complete', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const actorName = req.user!.name || '멤버';
  const spaceId = Number(req.params.spaceId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const rawKind = String(req.params.sourceKind || '').trim().toLowerCase();
  const targetId = Number(req.params.targetId);
  if ((rawKind !== 'next-action' && rawKind !== 'entry') || !Number.isInteger(targetId) || targetId <= 0) {
    res.status(400).json({ error: '잘못된 연동 마감 항목 요청입니다.' });
    return;
  }

  const result = completeProjectCalendarSyncItem({
    spaceId,
    sourceKind: rawKind,
    targetId,
    userId,
    actorName,
    note: typeof req.body?.note === 'string' ? req.body.note : undefined,
  });

  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json({ ok: true, completedEntryId: result.completedEntryId });
});

router.post('/:spaceId/events', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const title = String(req.body?.title || '').trim();
  const startDate = String(req.body?.start_date || '').trim();
  const endDate = isValidYmd(req.body?.end_date) ? String(req.body.end_date).trim() : startDate;

  if (!title) {
    res.status(400).json({ error: '일정 제목을 입력해 주세요.' });
    return;
  }
  if (!isValidYmd(startDate)) {
    res.status(400).json({ error: '유효한 시작 날짜(YYYY-MM-DD)가 필요합니다.' });
    return;
  }

  const finalEndDate = endDate < startDate ? startDate : endDate;
  const isAllDay = req.body?.is_all_day !== false ? 1 : 0;
  const startTime = isAllDay ? null : normalizeTime(req.body?.start_time) || '09:00';
  const endTime = isAllDay ? null : normalizeTime(req.body?.end_time) || startTime;
  const labelKey = String(req.body?.label_key || 'emerald').trim();
  const color = String(req.body?.color || '#1B4D3E').trim();
  const textColor = String(req.body?.text_color || '#FFFFFF').trim() || '#FFFFFF';
  const location = String(req.body?.location || '').trim();
  const url = String(req.body?.url || '').trim();
  const description = String(req.body?.description || '').trim();
  const attendeeIds = filterValidSpaceAttendees(spaceId, parseAttendeeIds(req.body?.attendee_ids));
  const recurrenceType = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(req.body?.recurrence_type)
    ? req.body.recurrence_type
    : 'NONE';
  const recurrenceUntil = isValidYmd(req.body?.recurrence_until) ? req.body.recurrence_until : null;
  const parsedReminders = parseIncomingEventReminders(req.body);
  const isTodo = req.body?.is_todo ? 1 : 0;
  const eventStatus = isTodo ? 'CONFIRMED' : (req.body?.event_status === 'PROPOSED' ? 'PROPOSED' : 'CONFIRMED');
  const todoCompletionMode = normalizeTodoCompletionMode(req.body?.todo_completion_mode);
  const todoNagIntervalMinutes = isTodo
    ? normalizeTodoNagInterval(req.body?.todo_nag_interval_minutes)
    : null;
  const todoNagIgnoreQuietHours = isTodo && req.body?.todo_nag_ignore_quiet_hours ? 1 : 0;
  const linkedThoughtId = req.body?.linked_thought_id ? Number(req.body.linked_thought_id) : null;

  const result = db
    .prepare(`
      INSERT INTO calendar_events (
        space_id, title, description, start_date, end_date, start_time, end_time,
        is_all_day, label_key, color, text_color, location, url, attendee_ids_json,
        recurrence_type, recurrence_until, reminder_minutes, reminders_json, event_status,
        is_todo, todo_completion_mode, todo_nag_interval_minutes, todo_nag_ignore_quiet_hours,
        linked_thought_id, created_by, updated_by
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      spaceId,
      title,
      description,
      startDate,
      finalEndDate,
      startTime,
      endTime,
      isAllDay,
      labelKey,
      color,
      textColor,
      location,
      url,
      JSON.stringify(attendeeIds),
      recurrenceType,
      recurrenceUntil,
      parsedReminders.legacyMinutes,
      parsedReminders.remindersJson,
      eventStatus,
      isTodo,
      todoCompletionMode,
      todoNagIntervalMinutes,
      todoNagIgnoreQuietHours,
      linkedThoughtId,
      userId,
      userId
    );

  const eventId = Number(result.lastInsertRowid);
  const attachmentIds = sanitizeAttachmentIds(req.body?.attachment_ids);
  if (attachmentIds.length > 0) {
    linkAttachmentsToEntity('EVENT', eventId, attachmentIds, userId);
  }
  const incomingChecklist = sanitizeIncomingChecklistItems(req.body?.todo_checklist_items);
  if (isTodo && incomingChecklist && incomingChecklist.length > 0) {
    syncTodoChecklistItemsForEvent(eventId, incomingChecklist, userId);
  }

  db.prepare(`
    INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
    VALUES (?, ?, 1, ?)
  `).run(
    eventId,
    userId,
    eventStatus === 'PROPOSED'
      ? `${req.user!.name}님이 이 날짜로 일정을 제안했습니다.`
      : `${req.user!.name}님이 일정을 생성했습니다.`
  );

  if (eventStatus === 'PROPOSED') {
    db.prepare(`
      INSERT OR REPLACE INTO calendar_event_votes (event_id, user_id, vote)
      VALUES (?, ?, 'AVAILABLE')
    `).run(eventId, userId);
  }

  if (linkedThoughtId) {
    syncLinkedThoughtStatus(linkedThoughtId);
  }

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 캘린더';
  const actorName = req.user!.name;
  const summary =
    eventStatus === 'PROPOSED'
      ? `${actorName}님이 '${title}' (${startDate}) 일정을 제안했습니다.`
      : `${actorName}님이 '${title}' (${startDate}) 일정을 추가했습니다.`;
  const summaryJa =
    eventStatus === 'PROPOSED'
      ? `${actorName}さんが「${title}」(${startDate})の日程を提案しました。`
      : `${actorName}さんが「${title}」(${startDate})の予定を追加しました。`;
  const summaryEn =
    eventStatus === 'PROPOSED'
      ? `${actorName} proposed '${title}' (${startDate}).`
      : `${actorName} added event '${title}' (${startDate}).`;

  recordActivity(
    spaceId,
    userId,
    eventStatus === 'PROPOSED' ? 'EVENT_PROPOSED' : 'EVENT_CREATED',
    'EVENT',
    eventId,
    summary,
    { startDate, title }
  );

  notifyEventAttendees(spaceId, attendeeIds, userId, {
    titleKo: `📅 ${spaceName}`,
    bodyKo: summary,
    titleJa: `📅 ${spaceName}`,
    bodyJa: summaryJa,
    titleEn: `📅 ${spaceName}`,
    bodyEn: summaryEn,
    url: `/?tab=calendar&space=${spaceId}&event=${eventId}`,
    tag: `space-ev-${eventId}`,
  });

  const created = db
    .prepare(`SELECT e.*, u.name as creator_name FROM calendar_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?`)
    .get(eventId);

  res.status(201).json({ event: hydrateEventRows([created])[0] });
});

router.get('/:spaceId/events/:eventId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const row = db
    .prepare(`
      SELECT e.*, u.name as creator_name
      FROM calendar_events e
      LEFT JOIN users u ON u.id = e.created_by
      WHERE e.id = ? AND e.space_id = ?
    `)
    .get(eventId, spaceId) as any;

  if (!row) {
    res.status(404).json({ error: '일정을 찾을 수 없습니다.' });
    return;
  }

  const comments = db
    .prepare(`
      SELECT c.*, u.name as author_name
      FROM calendar_event_comments c
      LEFT JOIN users u ON u.id = c.author_id
      WHERE c.event_id = ?
      ORDER BY c.id ASC
    `)
    .all(eventId) as any[];

  const siblingProposals = row.linked_thought_id
    ? (db
        .prepare(`
          SELECT id, title, start_date, end_date, start_time, is_all_day, event_status
          FROM calendar_events
          WHERE linked_thought_id = ? AND id != ? AND event_status = 'PROPOSED'
        `)
        .all(Number(row.linked_thought_id), eventId) as any[])
    : [];

  const commentIds = comments.map((c) => Number(c.id));
  const attachmentsByComment = getAttachmentsForEntities('EVENT_COMMENT', commentIds);

  res.json({
    event: hydrateEventRows([row], userId)[0],
    comments: comments.map((c) => ({
      id: Number(c.id),
      event_id: Number(c.event_id),
      author_id: c.author_id ? Number(c.author_id) : null,
      author_name: c.author_name || '',
      is_system: Boolean(c.is_system),
      content: c.content,
      attachments: attachmentsByComment[Number(c.id)] || [],
      created_at: c.created_at,
    })),
    sibling_proposals: siblingProposals,
  });
});

router.patch('/:spaceId/events/:eventId', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM calendar_events WHERE id = ? AND space_id = ?')
    .get(eventId, spaceId) as any;
  if (!existing) {
    res.status(404).json({ error: '일정을 찾을 수 없습니다.' });
    return;
  }

  const title = req.body?.title !== undefined ? String(req.body.title).trim() : existing.title;
  const startDate = isValidYmd(req.body?.start_date) ? String(req.body.start_date).trim() : existing.start_date;
  const rawEnd = isValidYmd(req.body?.end_date) ? String(req.body.end_date).trim() : existing.end_date;
  const endDate = rawEnd < startDate ? startDate : rawEnd;
  const isAllDay = req.body?.is_all_day !== undefined ? (req.body.is_all_day ? 1 : 0) : existing.is_all_day;
  const startTime = isAllDay
    ? null
    : req.body?.start_time !== undefined
      ? normalizeTime(req.body.start_time) || '09:00'
      : existing.start_time || '09:00';
  const endTime = isAllDay
    ? null
    : req.body?.end_time !== undefined
      ? normalizeTime(req.body.end_time) || startTime
      : existing.end_time || startTime;
  const labelKey = req.body?.label_key !== undefined ? String(req.body.label_key) : existing.label_key;
  const color = req.body?.color !== undefined ? String(req.body.color) : existing.color;
  const textColor =
    req.body?.text_color !== undefined ? String(req.body.text_color).trim() || '#FFFFFF' : existing.text_color || '#FFFFFF';
  const location = req.body?.location !== undefined ? String(req.body.location).trim() : existing.location;
  const url = req.body?.url !== undefined ? String(req.body.url).trim() : existing.url;
  const description = req.body?.description !== undefined ? String(req.body.description).trim() : existing.description;
  const prevAttendeeIds = parseAttendeeIds(existing.attendee_ids_json);
  const nextAttendeeIds = Array.isArray(req.body?.attendee_ids)
    ? filterValidSpaceAttendees(spaceId, parseAttendeeIds(req.body.attendee_ids))
    : prevAttendeeIds;
  const attendeeIdsJson = Array.isArray(req.body?.attendee_ids)
    ? JSON.stringify(nextAttendeeIds)
    : existing.attendee_ids_json;
  const recurrenceType =
    req.body?.recurrence_type !== undefined &&
    ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(req.body.recurrence_type)
      ? req.body.recurrence_type
      : existing.recurrence_type;
  const recurrenceUntil =
    req.body?.recurrence_until !== undefined
      ? isValidYmd(req.body.recurrence_until)
        ? req.body.recurrence_until
        : null
      : existing.recurrence_until;
  const parsedReminders = parseIncomingEventReminders(req.body, existing);
  const isTodo =
    req.body?.is_todo !== undefined
      ? existing.event_status === 'PROPOSED'
        ? 0
        : req.body.is_todo
          ? 1
          : 0
      : Number(existing.is_todo || 0);
  const todoCompletionMode =
    req.body?.todo_completion_mode !== undefined
      ? normalizeTodoCompletionMode(req.body.todo_completion_mode)
      : normalizeTodoCompletionMode(existing.todo_completion_mode);
  const todoNagIntervalMinutes = !isTodo
    ? null
    : req.body?.todo_nag_interval_minutes !== undefined
      ? normalizeTodoNagInterval(req.body.todo_nag_interval_minutes)
      : normalizeTodoNagInterval(existing.todo_nag_interval_minutes);
  const todoNagIgnoreQuietHours = !isTodo
    ? 0
    : req.body?.todo_nag_ignore_quiet_hours !== undefined
      ? req.body.todo_nag_ignore_quiet_hours
        ? 1
        : 0
      : Number(existing.todo_nag_ignore_quiet_hours || 0);

  if (!title) {
    res.status(400).json({ error: '일정 제목은 비워둘 수 없습니다.' });
    return;
  }

  db.prepare(`
    UPDATE calendar_events
    SET title = ?, description = ?, start_date = ?, end_date = ?, start_time = ?, end_time = ?,
        is_all_day = ?, label_key = ?, color = ?, text_color = ?, location = ?, url = ?, attendee_ids_json = ?,
        recurrence_type = ?, recurrence_until = ?, reminder_minutes = ?, reminders_json = ?,
        is_todo = ?, todo_completion_mode = ?, todo_nag_interval_minutes = ?, todo_nag_ignore_quiet_hours = ?,
        updated_by = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    title,
    description,
    startDate,
    endDate,
    startTime,
    endTime,
    isAllDay,
    labelKey,
    color,
    textColor,
    location,
    url,
    attendeeIdsJson,
    recurrenceType,
    recurrenceUntil,
    parsedReminders.legacyMinutes,
    parsedReminders.remindersJson,
    isTodo,
    todoCompletionMode,
    todoNagIntervalMinutes,
    todoNagIgnoreQuietHours,
    userId,
    eventId
  );

  const incomingChecklist =
    isTodo && req.body?.todo_checklist_items !== undefined
      ? sanitizeIncomingChecklistItems(req.body.todo_checklist_items)
      : null;
  if (incomingChecklist !== null) {
    const { addedCount, removedCount } = syncTodoChecklistItemsForEvent(eventId, incomingChecklist, userId);
    const targetOcc = isValidYmd(req.body?.occurrence_date)
      ? String(req.body.occurrence_date).trim()
      : recurrenceType === 'NONE'
        ? startDate
        : null;
    if (targetOcc) {
      const updatedRowForCheck = {
        id: eventId,
        title,
        todo_completion_mode: todoCompletionMode,
      };
      if (addedCount > 0) {
        reconcileTodoCompletionFromChecklist(
          spaceId,
          updatedRowForCheck,
          targetOcc,
          userId,
          req.user!.name,
          'ITEM_ADDED'
        );
      } else if (removedCount > 0) {
        reconcileTodoCompletionFromChecklist(
          spaceId,
          updatedRowForCheck,
          targetOcc,
          userId,
          req.user!.name,
          'ITEM_DELETED'
        );
      }
    }
  }

  const changesKo: string[] = [];
  const changesJa: string[] = [];
  const changesEn: string[] = [];
  if (title !== existing.title) {
    changesKo.push(`제목 '${title}'`);
    changesJa.push(`タイトル「${title}」`);
    changesEn.push(`title '${title}'`);
  }
  if (startDate !== existing.start_date || endDate !== existing.end_date) {
    const rangeStr = `${startDate}${endDate !== startDate ? `~${endDate}` : ''}`;
    changesKo.push(`날짜 ${rangeStr}`);
    changesJa.push(`日付 ${rangeStr}`);
    changesEn.push(`date ${rangeStr}`);
  }
  if (Boolean(isAllDay) !== Boolean(existing.is_all_day) || startTime !== existing.start_time || endTime !== existing.end_time) {
    changesKo.push(isAllDay ? '시간 종일' : `시간 ${startTime}~${endTime}`);
    changesJa.push(isAllDay ? '時間 終日' : `時間 ${startTime}~${endTime}`);
    changesEn.push(isAllDay ? 'All Day' : `time ${startTime}~${endTime}`);
  }
  if (location !== (existing.location || '')) {
    changesKo.push(`장소 '${location || '없음'}'`);
    changesJa.push(`場所「${location || 'なし'}」`);
    changesEn.push(`location '${location || 'none'}'`);
  }

  const actorName = req.user!.name;
  const changeLog =
    changesKo.length > 0
      ? `${actorName}님이 일정을 수정했습니다 (${changesKo.join(', ')}).`
      : `${actorName}님이 일정 정보를 업데이트했습니다.`;
  const changeLogJa =
    changesJa.length > 0
      ? `${actorName}さんが予定を更新しました（${changesJa.join('、')}）。`
      : `${actorName}さんが予定情報を更新しました。`;
  const changeLogEn =
    changesEn.length > 0
      ? `${actorName} updated the event (${changesEn.join(', ')}).`
      : `${actorName} updated the event details.`;

  db.prepare(`
    INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
    VALUES (?, ?, 1, ?)
  `).run(eventId, userId, changeLog);

  if (title !== existing.title || description !== (existing.description || '')) {
    syncContentAcrossLinkedEntities('EVENT', eventId, { title, content: description }, userId);
  }

  if (Array.isArray(req.body?.attachment_ids)) {
    await updateEntityAttachments('EVENT', eventId, req.body.attachment_ids, userId);
  }

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 캘린더';
  recordActivity(spaceId, userId, 'EVENT_UPDATED', 'EVENT', eventId, `${actorName}님이 '${title}' 일정을 수정했습니다.`, {
    startDate,
  });

  const prevAttendeeSet = new Set(prevAttendeeIds);
  const newlyAddedAttendees = nextAttendeeIds.filter((id) => !prevAttendeeSet.has(id));
  const continuingAttendees = nextAttendeeIds.filter((id) => prevAttendeeSet.has(id));

  if (newlyAddedAttendees.length > 0) {
    notifyEventAttendees(spaceId, newlyAddedAttendees, userId, {
      titleKo: `📅 ${spaceName}`,
      bodyKo: `${actorName}님이 '${title}' (${startDate}) 일정 참여자로 추가했습니다.`,
      titleJa: `📅 ${spaceName}`,
      bodyJa: `${actorName}さんが「${title}」(${startDate})の参加者に追加しました。`,
      titleEn: `📅 ${spaceName}`,
      bodyEn: `${actorName} added you to event '${title}' (${startDate}).`,
      url: `/?tab=calendar&space=${spaceId}&event=${eventId}`,
      tag: `space-ev-add-${eventId}`,
    });
  }

  if (continuingAttendees.length > 0) {
    notifyEventAttendees(spaceId, continuingAttendees, userId, {
      titleKo: `📅 ${spaceName}`,
      bodyKo: changeLog,
      titleJa: `📅 ${spaceName}`,
      bodyJa: changeLogJa,
      titleEn: `📅 ${spaceName}`,
      bodyEn: changeLogEn,
      url: `/?tab=calendar&space=${spaceId}&event=${eventId}`,
      tag: `space-ev-upd-${eventId}`,
    });
  }

  const updated = db
    .prepare(`SELECT e.*, u.name as creator_name FROM calendar_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?`)
    .get(eventId);
  res.json({ event: hydrateEventRows([updated], userId)[0] });
});

router.post('/:spaceId/events/:eventId/todo/complete', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const actorName = req.user!.name;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const ev = db
    .prepare("SELECT * FROM calendar_events WHERE id = ? AND space_id = ? AND event_status != 'CANCELLED'")
    .get(eventId, spaceId) as any;
  if (!ev || !ev.is_todo) {
    res.status(404).json({ error: '할 일 일정을 찾을 수 없습니다.' });
    return;
  }

  const occurrenceDate = isValidYmd(req.body?.occurrenceDate)
    ? String(req.body.occurrenceDate).trim()
    : String(ev.start_date || '').slice(0, 10);
  const completed = Boolean(req.body?.completed);
  const mode = normalizeTodoCompletionMode(ev.todo_completion_mode);
  const nowJst = getJstDateTimeStr();

  if (completed) {
    db.prepare(`
      INSERT INTO calendar_todo_completions (event_id, occurrence_date, user_id, completed_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(event_id, occurrence_date, user_id) DO UPDATE SET completed_at = excluded.completed_at
    `).run(eventId, occurrenceDate, userId, nowJst);

    if (mode === 'SHARED') {
      db.prepare('DELETE FROM calendar_todo_snoozes WHERE event_id = ? AND occurrence_date = ?').run(
        eventId,
        occurrenceDate
      );
    } else {
      db.prepare(
        'DELETE FROM calendar_todo_snoozes WHERE event_id = ? AND occurrence_date = ? AND user_id = ?'
      ).run(eventId, occurrenceDate, userId);
    }

    db.prepare(`
      INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
      VALUES (?, ?, 1, ?)
    `).run(eventId, userId, `${actorName}님이 할 일(${occurrenceDate})을 완료했습니다.`);

    recordActivity(
      spaceId,
      userId,
      'TODO_COMPLETED',
      'EVENT',
      eventId,
      `${actorName}님이 '${ev.title}' (${occurrenceDate}) 할 일을 완료했습니다.`,
      { startDate: occurrenceDate, title: ev.title }
    );
  } else {
    if (mode === 'SHARED') {
      db.prepare('DELETE FROM calendar_todo_completions WHERE event_id = ? AND occurrence_date = ?').run(
        eventId,
        occurrenceDate
      );
    } else {
      db.prepare(
        'DELETE FROM calendar_todo_completions WHERE event_id = ? AND occurrence_date = ? AND user_id = ?'
      ).run(eventId, occurrenceDate, userId);
    }

    db.prepare(`
      INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
      VALUES (?, ?, 1, ?)
    `).run(eventId, userId, `${actorName}님이 할 일(${occurrenceDate}) 완료를 취소했습니다.`);

    recordActivity(
      spaceId,
      userId,
      'TODO_UNCOMPLETED',
      'EVENT',
      eventId,
      `${actorName}님이 '${ev.title}' (${occurrenceDate}) 할 일 완료를 취소했습니다.`,
      { startDate: occurrenceDate, title: ev.title }
    );
  }

  broadcastSpaceUpdate(spaceId, completed ? 'todo_completed' : 'todo_uncompleted', {
    eventId,
    occurrenceDate,
    userId,
  });

  const updated = db
    .prepare(`SELECT e.*, u.name as creator_name FROM calendar_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?`)
    .get(eventId);
  res.json({ event: hydrateEventRows([updated], userId)[0] });
});

router.post('/:spaceId/events/:eventId/todo/snooze', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const ev = db
    .prepare("SELECT * FROM calendar_events WHERE id = ? AND space_id = ? AND event_status != 'CANCELLED'")
    .get(eventId, spaceId) as any;
  if (!ev || !ev.is_todo) {
    res.status(404).json({ error: '할 일 일정을 찾을 수 없습니다.' });
    return;
  }

  const occurrenceDate = isValidYmd(req.body?.occurrenceDate)
    ? String(req.body.occurrenceDate).trim()
    : String(ev.start_date || '').slice(0, 10);

  const now = new Date();
  const todayJst = getJstDateStr(now);
  const nowHHMM = getJstTimeStr(now);
  const todayBaseMin = ymdToEpochMinutes(todayJst);
  const nowMinOfDay = parseReminderTimeMinutes(nowHHMM);
  if (todayBaseMin === null || nowMinOfDay === null) {
    res.status(500).json({ error: '시각 계산 오류' });
    return;
  }

  const resolved = resolveSnoozeUntilJst(
    {
      preset: req.body?.preset,
      minutes: req.body?.minutes,
      until: req.body?.until,
    },
    todayBaseMin + nowMinOfDay,
    todayJst
  );
  if (!resolved.ok) {
    res.status(400).json({ error: resolved.error });
    return;
  }
  const snoozedUntil = resolved.snoozedUntil;

  db.prepare(`
    INSERT INTO calendar_todo_snoozes (event_id, occurrence_date, user_id, snoozed_until, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(event_id, occurrence_date, user_id)
    DO UPDATE SET snoozed_until = excluded.snoozed_until, updated_at = CURRENT_TIMESTAMP
  `).run(eventId, occurrenceDate, userId, snoozedUntil);

  broadcastSpaceUpdate(spaceId, 'todo_snoozed', { eventId, occurrenceDate, userId, snoozedUntil });

  const updated = db
    .prepare(`SELECT e.*, u.name as creator_name FROM calendar_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?`)
    .get(eventId);
  res.json({ snoozed_until: snoozedUntil, event: hydrateEventRows([updated], userId)[0] });
});

router.post('/:spaceId/events/:eventId/move', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const targetDate = String(req.body?.targetDate || '').trim();
  if (!isValidYmd(targetDate)) {
    res.status(400).json({ error: '이동할 날짜(YYYY-MM-DD)가 올바르지 않습니다.' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM calendar_events WHERE id = ? AND space_id = ?')
    .get(eventId, spaceId) as any;
  if (!existing) {
    res.status(404).json({ error: '일정을 찾을 수 없습니다.' });
    return;
  }

  const spanDays = Math.max(0, diffDaysYmd(existing.start_date, existing.end_date));
  const deltaDays = diffDaysYmd(existing.start_date, targetDate);
  const nextEndDate = addDaysYmd(targetDate, spanDays);

  db.transaction(() => {
    db.prepare(`
      UPDATE calendar_events
      SET start_date = ?, end_date = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(targetDate, nextEndDate, userId, eventId);

    if (deltaDays !== 0) {
      const subRows = db
        .prepare('SELECT id, sub_date, reminders_json FROM calendar_sub_events WHERE event_id = ?')
        .all(eventId) as Array<{ id: number; sub_date: string; reminders_json: string }>;
      const updateSubStmt = db.prepare(`
        UPDATE calendar_sub_events
        SET sub_date = ?, reminders_json = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `);
      for (const sub of subRows) {
        const nextSubDate = addDaysYmd(sub.sub_date, deltaDays);
        const rems = resolveStoredEventReminders(sub.reminders_json, null).map((rem) =>
          rem.type === 'ABSOLUTE' ? { ...rem, date: addDaysYmd(rem.date, deltaDays) } : rem
        );
        updateSubStmt.run(nextSubDate, JSON.stringify(rems), userId, Number(sub.id));
      }
    }
  })();

  const logMsg = `${req.user!.name}님이 일정을 ${existing.start_date} → ${targetDate}로 이동했습니다.`;
  db.prepare(`
    INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
    VALUES (?, ?, 1, ?)
  `).run(eventId, userId, logMsg);

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 캘린더';
  const actorName = req.user!.name;
  recordActivity(
    spaceId,
    userId,
    'EVENT_MOVED',
    'EVENT',
    eventId,
    `${actorName}님이 '${existing.title}' 일정을 ${targetDate}로 이동했습니다.`,
    { startDate: targetDate }
  );

  notifyEventAttendees(spaceId, parseAttendeeIds(existing.attendee_ids_json), userId, {
    titleKo: `📅 ${spaceName}`,
    bodyKo: `${actorName}님이 '${existing.title}' 일정을 ${targetDate}로 이동했습니다.`,
    titleJa: `📅 ${spaceName}`,
    bodyJa: `${actorName}さんが「${existing.title}」を ${targetDate} に移動しました。`,
    titleEn: `📅 ${spaceName}`,
    bodyEn: `${actorName} moved '${existing.title}' to ${targetDate}.`,
    url: `/?tab=calendar&space=${spaceId}&event=${eventId}`,
    tag: `space-ev-mv-${eventId}`,
  });

  const updated = db
    .prepare(`SELECT e.*, u.name as creator_name FROM calendar_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?`)
    .get(eventId);
  res.json({ event: hydrateEventRows([updated])[0] });
});

router.post('/:spaceId/events/:eventId/copy', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  let targetDates: string[];
  if (Array.isArray(req.body?.targetDates)) {
    const unique = Array.from(
      new Set(req.body.targetDates.map((d: unknown) => String(d || '').trim()).filter(Boolean))
    ) as string[];
    if (unique.length === 0) {
      res.status(400).json({ error: '복사할 날짜를 1개 이상 선택해 주세요.' });
      return;
    }
    if (unique.length > 120) {
      res.status(400).json({ error: '한 번에 최대 120개 날짜까지 복사할 수 있습니다.' });
      return;
    }
    if (!unique.every((d) => isValidYmd(d))) {
      res.status(400).json({ error: '복사할 날짜(YYYY-MM-DD)가 올바르지 않습니다.' });
      return;
    }
    targetDates = unique.sort();
  } else {
    const singleDate = String(req.body?.targetDate || '').trim();
    if (!isValidYmd(singleDate)) {
      res.status(400).json({ error: '복사할 날짜(YYYY-MM-DD)가 올바르지 않습니다.' });
      return;
    }
    targetDates = [singleDate];
  }

  const source = db
    .prepare('SELECT * FROM calendar_events WHERE id = ? AND space_id = ?')
    .get(eventId, spaceId) as any;
  if (!source) {
    res.status(404).json({ error: '원본 일정을 찾을 수 없습니다.' });
    return;
  }

  const spanDays = Math.max(0, diffDaysYmd(source.start_date, source.end_date));

  const copiedReminders = resolveStoredEventReminders(source.reminders_json, source.reminder_minutes).filter(
    (r) => r.type === 'RELATIVE' || r.type === 'OFFSET_TIME'
  );
  const copiedFirstRel = copiedReminders.find(
    (r): r is { type: 'RELATIVE'; minutes: number } => r.type === 'RELATIVE'
  );
  const remindersJsonStr = JSON.stringify(copiedReminders);
  const firstRelMinutes = copiedFirstRel && copiedFirstRel.type === 'RELATIVE' ? copiedFirstRel.minutes : null;
  const todoCompletionMode = normalizeTodoCompletionMode(source.todo_completion_mode);
  const todoNagInterval = normalizeTodoNagInterval(source.todo_nag_interval_minutes);

  const srcSubEvents = db
    .prepare('SELECT * FROM calendar_sub_events WHERE event_id = ? ORDER BY sub_date ASC, sort_order ASC, id ASC')
    .all(eventId) as any[];
  const srcChecklistItems = db
    .prepare('SELECT * FROM calendar_todo_checklist_items WHERE event_id = ? ORDER BY sort_order ASC, id ASC')
    .all(eventId) as any[];

  const insertEventStmt = db.prepare(`
    INSERT INTO calendar_events (
      space_id, title, description, start_date, end_date, start_time, end_time,
      is_all_day, label_key, color, text_color, location, url, attendee_ids_json,
      recurrence_type, recurrence_until, reminder_minutes, reminders_json, event_status,
      is_todo, todo_completion_mode, todo_nag_interval_minutes, todo_nag_ignore_quiet_hours,
      linked_thought_id, created_by, updated_by
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NONE', NULL, ?, ?, 'CONFIRMED', ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertSubStmt = db.prepare(`
    INSERT INTO calendar_sub_events (
      event_id, sub_date, start_time, end_time, title, location, memo, url,
      is_done, done_by, done_at, sort_order, reminders_json, created_by, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?, ?, ?)
  `);
  const insertChecklistStmt = db.prepare(`
    INSERT INTO calendar_todo_checklist_items (
      event_id, title, sort_order, created_by, updated_by
    ) VALUES (?, ?, ?, ?, ?)
  `);
  const insertCommentStmt = db.prepare(`
    INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
    VALUES (?, ?, 1, ?)
  `);

  const actorName = req.user!.name;

  const createdIds = db.transaction(() => {
    const ids: number[] = [];
    for (const targetDate of targetDates) {
      const nextEndDate = addDaysYmd(targetDate, spanDays);
      const result = insertEventStmt.run(
        spaceId,
        source.title,
        source.description || '',
        targetDate,
        nextEndDate,
        source.start_time,
        source.end_time,
        source.is_all_day,
        source.label_key,
        source.color,
        source.text_color || '#FFFFFF',
        source.location || '',
        source.url || '',
        source.attendee_ids_json || '[]',
        firstRelMinutes,
        remindersJsonStr,
        Number(source.is_todo || 0),
        todoCompletionMode,
        todoNagInterval,
        Number(source.todo_nag_ignore_quiet_hours || 0),
        source.linked_thought_id || null,
        userId,
        userId
      );

      const newEventId = Number(result.lastInsertRowid);
      ids.push(newEventId);
      copyAttachmentRefs('EVENT', eventId, 'EVENT', newEventId, userId);

      if (srcSubEvents.length > 0) {
        const deltaDays = diffDaysYmd(source.start_date, targetDate);
        for (const sub of srcSubEvents) {
          const shiftedDate = addDaysYmd(sub.sub_date, deltaDays);
          const copiedSubReminders = resolveStoredEventReminders(sub.reminders_json, null).filter(
            (r) => r.type === 'RELATIVE' || r.type === 'OFFSET_TIME'
          );
          const subRes = insertSubStmt.run(
            newEventId,
            shiftedDate,
            sub.start_time || null,
            sub.end_time || null,
            sub.title,
            sub.location || '',
            sub.memo || '',
            sub.url || '',
            Number(sub.sort_order || 0),
            JSON.stringify(copiedSubReminders),
            userId,
            userId
          );
          const newSubId = Number(subRes.lastInsertRowid);
          copyAttachmentRefs('EVENT_SUB_EVENT', Number(sub.id), 'EVENT_SUB_EVENT', newSubId, userId);
        }
      }

      if (srcChecklistItems.length > 0) {
        srcChecklistItems.forEach((item, idx) => {
          insertChecklistStmt.run(newEventId, item.title, idx, userId, userId);
        });
      }

      insertCommentStmt.run(newEventId, userId, `${actorName}님이 기존 일정을 복사해 ${targetDate}에 추가했습니다.`);
    }
    return ids;
  })();

  if (source.linked_thought_id) {
    syncLinkedThoughtStatus(Number(source.linked_thought_id));
  }

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 캘린더';
  const primaryEventId = createdIds[0];
  const primaryTargetDate = targetDates[0];

  if (targetDates.length === 1) {
    const summary = `${actorName}님이 '${source.title}' 일정을 ${primaryTargetDate}에 복사했습니다.`;
    recordActivity(spaceId, userId, 'EVENT_COPIED', 'EVENT', primaryEventId, summary, {
      startDate: primaryTargetDate,
    });

    notifyEventAttendees(spaceId, parseAttendeeIds(source.attendee_ids_json), userId, {
      titleKo: `📅 ${spaceName}`,
      bodyKo: summary,
      titleJa: `📅 ${spaceName}`,
      bodyJa: `${actorName}さんが「${source.title}」を ${primaryTargetDate} にコピーしました。`,
      titleEn: `📅 ${spaceName}`,
      bodyEn: `${actorName} copied '${source.title}' to ${primaryTargetDate}.`,
      url: `/?tab=calendar&space=${spaceId}&event=${primaryEventId}`,
      tag: `space-ev-cp-${primaryEventId}`,
    });
  } else {
    const count = targetDates.length;
    const dateSummaryKo = count <= 3 ? targetDates.join(', ') : `${primaryTargetDate} 외 ${count - 1}일`;
    const dateSummaryJa = count <= 3 ? targetDates.join('・') : `${primaryTargetDate} 他${count - 1}日`;
    const dateSummaryEn = count <= 3 ? targetDates.join(', ') : `${primaryTargetDate} +${count - 1} more`;
    const summary = `${actorName}님이 '${source.title}' 일정을 ${count}개 날짜(${dateSummaryKo})에 복사했습니다.`;
    recordActivity(spaceId, userId, 'EVENT_COPIED', 'EVENT', primaryEventId, summary, {
      startDate: primaryTargetDate,
      targetDates,
      count,
    });

    notifyEventAttendees(spaceId, parseAttendeeIds(source.attendee_ids_json), userId, {
      titleKo: `📅 ${spaceName}`,
      bodyKo: summary,
      titleJa: `📅 ${spaceName}`,
      bodyJa: `${actorName}さんが「${source.title}」を ${count} 日分（${dateSummaryJa}）にコピーしました。`,
      titleEn: `📅 ${spaceName}`,
      bodyEn: `${actorName} copied '${source.title}' to ${count} dates (${dateSummaryEn}).`,
      url: `/?tab=calendar&space=${spaceId}&event=${primaryEventId}`,
      tag: `space-ev-cp-${primaryEventId}`,
    });
  }

  const placeholders = createdIds.map(() => '?').join(', ');
  const createdRows = db
    .prepare(
      `SELECT e.*, u.name as creator_name FROM calendar_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.id IN (${placeholders}) ORDER BY e.id ASC`
    )
    .all(...createdIds);
  const hydrated = hydrateEventRows(createdRows);
  res.status(201).json({ event: hydrated[0], events: hydrated, count: hydrated.length });
});

router.post('/:spaceId/events/:eventId/vote', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const ev = db
    .prepare('SELECT id, title, linked_thought_id FROM calendar_events WHERE id = ? AND space_id = ?')
    .get(eventId, spaceId) as any;
  if (!ev) {
    res.status(404).json({ error: '일정을 찾을 수 없습니다.' });
    return;
  }

  const vote = req.body?.vote;
  if (vote === null || vote === '') {
    db.prepare('DELETE FROM calendar_event_votes WHERE event_id = ? AND user_id = ?').run(eventId, userId);
  } else if (vote === 'AVAILABLE' || vote === 'UNAVAILABLE') {
    const existing = db
      .prepare('SELECT vote FROM calendar_event_votes WHERE event_id = ? AND user_id = ?')
      .get(eventId, userId) as { vote: string } | undefined;
    if (existing?.vote === vote) {
      db.prepare('DELETE FROM calendar_event_votes WHERE event_id = ? AND user_id = ?').run(eventId, userId);
    } else {
      db.prepare(`
        INSERT INTO calendar_event_votes (event_id, user_id, vote, updated_at)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(event_id, user_id) DO UPDATE SET vote = excluded.vote, updated_at = CURRENT_TIMESTAMP
      `).run(eventId, userId, vote);
    }
  } else {
    res.status(400).json({ error: '올바른 응답 유형이 아닙니다.' });
    return;
  }

  broadcastSpaceUpdate(spaceId, 'EVENT_VOTED', { eventId, actorId: userId });
  const updated = db
    .prepare(`SELECT e.*, u.name as creator_name FROM calendar_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?`)
    .get(eventId);
  res.json({ event: hydrateEventRows([updated])[0] });
});

router.post('/:spaceId/events/:eventId/confirm', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const ev = db
    .prepare('SELECT * FROM calendar_events WHERE id = ? AND space_id = ?')
    .get(eventId, spaceId) as any;
  if (!ev) {
    res.status(404).json({ error: '일정을 찾을 수 없습니다.' });
    return;
  }

  const cancelOtherProposals = Boolean(req.body?.cancelOtherProposals);

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE calendar_events
      SET event_status = 'CONFIRMED', updated_by = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(userId, eventId);

    if (cancelOtherProposals && ev.linked_thought_id) {
      db.prepare(`
        UPDATE calendar_events
        SET event_status = 'CANCELLED', updated_by = ?, updated_at = CURRENT_TIMESTAMP
        WHERE linked_thought_id = ? AND id != ? AND event_status = 'PROPOSED'
      `).run(userId, Number(ev.linked_thought_id), eventId);
    }

    db.prepare(`
      INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
      VALUES (?, ?, 1, ?)
    `).run(eventId, userId, `${req.user!.name}님이 이 제안 일정을 정식 일정으로 확정했습니다!`);

    if (ev.linked_thought_id) {
      syncLinkedThoughtStatus(Number(ev.linked_thought_id));
    }
  });
  tx();

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 캘린더';
  const actorName = req.user!.name;
  const summary = `${actorName}님이 '${ev.title}' (${ev.start_date}) 일정을 확정했습니다!`;
  recordActivity(spaceId, userId, 'EVENT_CONFIRMED', 'EVENT', eventId, summary, { startDate: ev.start_date });

  notifyEventAttendees(spaceId, parseAttendeeIds(ev.attendee_ids_json), userId, {
    titleKo: `✅ ${spaceName}`,
    bodyKo: summary,
    titleJa: `✅ ${spaceName}`,
    bodyJa: `${actorName}さんが「${ev.title}」(${ev.start_date})の予定を確定しました！`,
    titleEn: `✅ ${spaceName}`,
    bodyEn: `${actorName} confirmed '${ev.title}' (${ev.start_date})!`,
    url: `/?tab=calendar&space=${spaceId}&event=${eventId}`,
    tag: `space-ev-confirm-${eventId}`,
  });

  const updated = db
    .prepare(`SELECT e.*, u.name as creator_name FROM calendar_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?`)
    .get(eventId);
  res.json({ event: hydrateEventRows([updated])[0] });
});

router.delete('/:spaceId/events/:eventId', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const ev = db
    .prepare('SELECT id, title, start_date, linked_thought_id FROM calendar_events WHERE id = ? AND space_id = ?')
    .get(eventId, spaceId) as any;
  if (!ev) {
    res.status(404).json({ error: '일정을 찾을 수 없습니다.' });
    return;
  }

  const eventCommentIds = (
    db.prepare('SELECT id FROM calendar_event_comments WHERE event_id = ?').all(eventId) as Array<{ id: number }>
  ).map((r) => Number(r.id));
  const subEventIds = (
    db.prepare('SELECT id FROM calendar_sub_events WHERE event_id = ?').all(eventId) as Array<{ id: number }>
  ).map((r) => Number(r.id));

  removeLinksForEntity('EVENT', eventId);
  db.prepare('DELETE FROM calendar_events WHERE id = ?').run(eventId);
  await cleanupAttachmentsForEntities([
    { entityType: 'EVENT', entityIds: [eventId] },
    { entityType: 'EVENT_COMMENT', entityIds: eventCommentIds },
    { entityType: 'EVENT_SUB_EVENT', entityIds: subEventIds },
  ]);
  if (ev.linked_thought_id) {
    syncLinkedThoughtStatus(Number(ev.linked_thought_id));
  }

  recordActivity(
    spaceId,
    userId,
    'EVENT_DELETED',
    'SPACE',
    null,
    `${req.user!.name}님이 '${ev.title}' (${ev.start_date}) 일정을 삭제했습니다.`
  );
  res.json({ ok: true });
});

router.post('/:spaceId/events/:eventId/comments', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const ev = db
    .prepare('SELECT id, title, start_date, attendee_ids_json FROM calendar_events WHERE id = ? AND space_id = ?')
    .get(eventId, spaceId) as any;
  if (!ev) {
    res.status(404).json({ error: '일정을 찾을 수 없습니다.' });
    return;
  }

  const content = String(req.body?.content || '').trim();
  const attachmentIds = sanitizeAttachmentIds(req.body?.attachment_ids);
  if (!content && attachmentIds.length === 0) {
    res.status(400).json({ error: '메시지 내용 또는 첨부파일을 입력해 주세요.' });
    return;
  }

  const result = db
    .prepare(`
      INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
      VALUES (?, ?, 0, ?)
    `)
    .run(eventId, userId, content);

  const commentId = Number(result.lastInsertRowid);
  const linkedAttachments =
    attachmentIds.length > 0 ? linkAttachmentsToEntity('EVENT_COMMENT', commentId, attachmentIds, userId) : [];

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 캘린더';
  const actorName = req.user!.name;
  const attSummary = buildAttachmentPushSummary(linkedAttachments);
  const snippetKo = content ? (content.length > 42 ? `${content.slice(0, 41)}…` : content) : attSummary.ko;
  const snippetJa = content ? (content.length > 42 ? `${content.slice(0, 41)}…` : content) : attSummary.ja;
  const snippetEn = content ? (content.length > 42 ? `${content.slice(0, 41)}…` : content) : attSummary.en;
  const summary = `${actorName}님이 '${ev.title}' 채팅에 남김: "${snippetKo}"`;

  recordActivity(spaceId, userId, 'EVENT_COMMENT', 'EVENT', eventId, summary, { startDate: ev.start_date });
  notifyEventAttendees(spaceId, parseAttendeeIds(ev.attendee_ids_json), userId, {
    titleKo: `💬 ${ev.title} (${spaceName})`,
    bodyKo: `${actorName}: ${snippetKo}`,
    titleJa: `💬 ${ev.title} (${spaceName})`,
    bodyJa: `${actorName}: ${snippetJa}`,
    titleEn: `💬 ${ev.title} (${spaceName})`,
    bodyEn: `${actorName}: ${snippetEn}`,
    url: `/?tab=calendar&space=${spaceId}&event=${eventId}`,
    tag: `space-ev-chat-${eventId}`,
  });

  const created = db
    .prepare(`
      SELECT c.*, u.name as author_name
      FROM calendar_event_comments c
      LEFT JOIN users u ON u.id = c.author_id
      WHERE c.id = ?
    `)
    .get(commentId) as any;

  res.status(201).json({
    comment: {
      id: Number(created.id),
      event_id: Number(created.event_id),
      author_id: Number(created.author_id),
      author_name: created.author_name || '',
      is_system: false,
      content: created.content,
      attachments: linkedAttachments,
      created_at: created.created_at,
    },
  });
});

router.delete('/:spaceId/events/:eventId/comments/:commentId', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  const commentId = Number(req.params.commentId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const comment = db
    .prepare('SELECT id, author_id, is_system FROM calendar_event_comments WHERE id = ? AND event_id = ?')
    .get(commentId, eventId) as any;
  if (!comment || comment.is_system) {
    res.status(404).json({ error: '삭제할 댓글을 찾을 수 없습니다.' });
    return;
  }
  if (Number(comment.author_id) !== userId) {
    res.status(403).json({ error: '본인이 작성한 메시지만 삭제할 수 있습니다.' });
    return;
  }

  db.prepare('DELETE FROM calendar_event_comments WHERE id = ?').run(commentId);
  await cleanupAttachmentsForEntities([{ entityType: 'EVENT_COMMENT', entityIds: [commentId] }]);
  broadcastSpaceUpdate(spaceId, 'EVENT_COMMENT_DELETED', { eventId, actorId: userId });
  res.json({ ok: true });
});

// ==========================================
// 4-B. SHARED CALENDAR SUB-EVENTS (TIMELINE)
// ==========================================
router.post('/:spaceId/events/:eventId/sub-events', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const actorName = req.user!.name;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const parent = db
    .prepare('SELECT id, title, start_date, end_date FROM calendar_events WHERE id = ? AND space_id = ?')
    .get(eventId, spaceId) as any;
  if (!parent) {
    res.status(404).json({ error: '일정을 찾을 수 없습니다.' });
    return;
  }

  const title = String(req.body?.title || '').trim();
  const subDate = isValidYmd(req.body?.sub_date) ? String(req.body.sub_date).trim() : String(parent.start_date);
  const startTime = normalizeTime(req.body?.start_time);
  const endTime = startTime ? normalizeTime(req.body?.end_time) : null;
  const location = String(req.body?.location || '').trim();
  const memo = String(req.body?.memo || '').trim();
  const url = String(req.body?.url || '').trim();
  const parsedReminders = parseIncomingEventReminders(req.body);
  const attachmentIds = sanitizeAttachmentIds(req.body?.attachment_ids);

  if (!title) {
    res.status(400).json({ error: '소일정 제목을 입력해 주세요.' });
    return;
  }

  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM calendar_sub_events WHERE event_id = ? AND sub_date = ?')
    .get(eventId, subDate) as { m: number };
  const nextSortOrder = Number(maxOrderRow?.m ?? -1) + 1;

  const insertRes = db
    .prepare(`
      INSERT INTO calendar_sub_events (
        event_id, sub_date, start_time, end_time, title, location, memo, url,
        is_done, sort_order, reminders_json, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `)
    .run(
      eventId,
      subDate,
      startTime,
      endTime,
      title,
      location,
      memo,
      url,
      nextSortOrder,
      parsedReminders.remindersJson,
      userId,
      userId
    );

  const subEventId = Number(insertRes.lastInsertRowid);
  if (attachmentIds.length > 0) {
    linkAttachmentsToEntity('EVENT_SUB_EVENT', subEventId, attachmentIds, userId);
  }

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 캘린더';
  const timeSuffix = startTime ? ` ${startTime}` : '';
  const summaryKo = `${actorName}님이 '${parent.title}'에 소일정 '${title}' (${subDate}${timeSuffix})을 추가했습니다.`;
  const summaryJa = `${actorName}さんが「${parent.title}」に詳細予定「${title}」(${subDate}${timeSuffix})を追加しました。`;
  const summaryEn = `${actorName} added sub-event '${title}' (${subDate}${timeSuffix}) to '${parent.title}'.`;

  recordActivity(spaceId, userId, 'SUB_EVENT_CREATED', 'EVENT', eventId, summaryKo, {
    actorName,
    title: parent.title,
    subTitle: title,
    startDate: subDate,
    startTime: startTime || '',
  });

  notifySpacePeers(spaceId, userId, {
    titleKo: `📅 ${spaceName} · ${parent.title}`,
    bodyKo: summaryKo,
    titleJa: `📅 ${spaceName}・${parent.title}`,
    bodyJa: summaryJa,
    titleEn: `📅 ${spaceName} · ${parent.title}`,
    bodyEn: summaryEn,
    url: `/?tab=calendar&space=${spaceId}&event=${eventId}`,
    tag: `space-sub-add-${eventId}-${subEventId}`,
  });

  const subEvents = getHydratedSubEventsForEvents([eventId]).get(eventId) || [];
  const created = subEvents.find((s) => s.id === subEventId) || null;
  res.status(201).json({ sub_event: created, sub_events: subEvents });
});

router.patch('/:spaceId/events/:eventId/sub-events/:subEventId', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const actorName = req.user!.name;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  const subEventId = Number(req.params.subEventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const parent = db
    .prepare('SELECT id, title FROM calendar_events WHERE id = ? AND space_id = ?')
    .get(eventId, spaceId) as any;
  if (!parent) {
    res.status(404).json({ error: '일정을 찾을 수 없습니다.' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM calendar_sub_events WHERE id = ? AND event_id = ?')
    .get(subEventId, eventId) as any;
  if (!existing) {
    res.status(404).json({ error: '소일정을 찾을 수 없습니다.' });
    return;
  }

  const nextTitle = req.body?.title !== undefined ? String(req.body.title).trim() : String(existing.title);
  if (!nextTitle) {
    res.status(400).json({ error: '소일정 제목은 비워둘 수 없습니다.' });
    return;
  }

  const nextSubDate =
    req.body?.sub_date !== undefined && isValidYmd(req.body.sub_date)
      ? String(req.body.sub_date).trim()
      : String(existing.sub_date);
  const nextStartTime =
    req.body?.start_time !== undefined ? normalizeTime(req.body.start_time) : existing.start_time || null;
  const nextEndTime = nextStartTime
    ? req.body?.end_time !== undefined
      ? normalizeTime(req.body.end_time)
      : existing.end_time || null
    : null;
  const nextLocation = req.body?.location !== undefined ? String(req.body.location).trim() : String(existing.location || '');
  const nextMemo = req.body?.memo !== undefined ? String(req.body.memo).trim() : String(existing.memo || '');
  const nextUrl = req.body?.url !== undefined ? String(req.body.url).trim() : String(existing.url || '');
  const parsedReminders = parseIncomingEventReminders(req.body, { reminders_json: existing.reminders_json });

  const prevDone = Boolean(existing.is_done);
  const nextDone = req.body?.is_done !== undefined ? Boolean(req.body.is_done) : prevDone;
  const nextDoneBy =
    nextDone === prevDone ? existing.done_by : nextDone ? userId : null;
  const nextDoneAt =
    nextDone === prevDone ? existing.done_at : nextDone ? getJstDateTimeStr() : null;

  const hasAttachmentsField = Array.isArray(req.body?.attachment_ids);
  const contentEdited =
    nextTitle !== String(existing.title) ||
    nextSubDate !== String(existing.sub_date) ||
    (nextStartTime || null) !== (existing.start_time || null) ||
    (nextEndTime || null) !== (existing.end_time || null) ||
    nextLocation !== String(existing.location || '') ||
    nextMemo !== String(existing.memo || '') ||
    nextUrl !== String(existing.url || '') ||
    parsedReminders.remindersJson !== JSON.stringify(resolveStoredEventReminders(existing.reminders_json, null)) ||
    hasAttachmentsField;

  db.prepare(`
    UPDATE calendar_sub_events
    SET sub_date = ?, start_time = ?, end_time = ?, title = ?, location = ?, memo = ?, url = ?,
        is_done = ?, done_by = ?, done_at = ?, reminders_json = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    nextSubDate,
    nextStartTime,
    nextEndTime,
    nextTitle,
    nextLocation,
    nextMemo,
    nextUrl,
    nextDone ? 1 : 0,
    nextDoneBy,
    nextDoneAt,
    parsedReminders.remindersJson,
    userId,
    subEventId
  );

  if (hasAttachmentsField) {
    await updateEntityAttachments('EVENT_SUB_EVENT', subEventId, req.body.attachment_ids, userId);
  }

  if (contentEdited) {
    const space = getSpaceById(spaceId);
    const spaceName = space?.name || '공유 캘린더';
    const timeSuffix = nextStartTime ? ` ${nextStartTime}` : '';
    const summaryKo = `${actorName}님이 '${parent.title}'의 소일정 '${nextTitle}' (${nextSubDate}${timeSuffix})을 수정했습니다.`;
    const summaryJa = `${actorName}さんが「${parent.title}」の詳細予定「${nextTitle}」(${nextSubDate}${timeSuffix})を更新しました。`;
    const summaryEn = `${actorName} updated sub-event '${nextTitle}' (${nextSubDate}${timeSuffix}) in '${parent.title}'.`;

    recordActivity(spaceId, userId, 'SUB_EVENT_UPDATED', 'EVENT', eventId, summaryKo, {
      actorName,
      title: parent.title,
      subTitle: nextTitle,
      startDate: nextSubDate,
      startTime: nextStartTime || '',
    });

    notifySpacePeers(spaceId, userId, {
      titleKo: `📅 ${spaceName} · ${parent.title}`,
      bodyKo: summaryKo,
      titleJa: `📅 ${spaceName}・${parent.title}`,
      bodyJa: summaryJa,
      titleEn: `📅 ${spaceName} · ${parent.title}`,
      bodyEn: summaryEn,
      url: `/?tab=calendar&space=${spaceId}&event=${eventId}`,
      tag: `space-sub-upd-${eventId}-${subEventId}`,
    });
  } else {
    broadcastSpaceUpdate(spaceId, 'SUB_EVENT_TOGGLED', { eventId, subEventId, isDone: nextDone, actorId: userId });
  }

  const subEvents = getHydratedSubEventsForEvents([eventId]).get(eventId) || [];
  const updated = subEvents.find((s) => s.id === subEventId) || null;
  res.json({ sub_event: updated, sub_events: subEvents });
});

router.delete('/:spaceId/events/:eventId/sub-events/:subEventId', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  const subEventId = Number(req.params.subEventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const parent = db
    .prepare('SELECT id FROM calendar_events WHERE id = ? AND space_id = ?')
    .get(eventId, spaceId) as any;
  if (!parent) {
    res.status(404).json({ error: '일정을 찾을 수 없습니다.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM calendar_sub_events WHERE id = ? AND event_id = ?')
    .get(subEventId, eventId) as any;
  if (!existing) {
    res.status(404).json({ error: '소일정을 찾을 수 없습니다.' });
    return;
  }

  db.prepare('DELETE FROM calendar_sub_events WHERE id = ?').run(subEventId);
  await cleanupAttachmentsForEntities([{ entityType: 'EVENT_SUB_EVENT', entityIds: [subEventId] }]);
  broadcastSpaceUpdate(spaceId, 'SUB_EVENT_DELETED', { eventId, subEventId, actorId: userId });

  const subEvents = getHydratedSubEventsForEvents([eventId]).get(eventId) || [];
  res.json({ ok: true, sub_events: subEvents });
});

router.post('/:spaceId/events/:eventId/sub-events/reorder', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const parent = db
    .prepare('SELECT id FROM calendar_events WHERE id = ? AND space_id = ?')
    .get(eventId, spaceId) as any;
  if (!parent) {
    res.status(404).json({ error: '일정을 찾을 수 없습니다.' });
    return;
  }

  const rawIds = Array.isArray(req.body?.ordered_ids) ? req.body.ordered_ids : [];
  const orderedIds = Array.from(new Set(rawIds.map(Number).filter((id: number) => Number.isInteger(id) && id > 0)));
  if (orderedIds.length === 0) {
    res.status(400).json({ error: '정렬할 소일정 ID가 필요합니다.' });
    return;
  }

  const updateOrderStmt = db.prepare(
    'UPDATE calendar_sub_events SET sort_order = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND event_id = ?'
  );
  db.transaction(() => {
    orderedIds.forEach((id, idx) => {
      updateOrderStmt.run(idx, userId, id, eventId);
    });
  })();

  broadcastSpaceUpdate(spaceId, 'SUB_EVENT_REORDERED', { eventId, actorId: userId });
  const subEvents = getHydratedSubEventsForEvents([eventId]).get(eventId) || [];
  res.json({ ok: true, sub_events: subEvents });
});

// ==========================================
// 4b. TODO CHECKLIST (할 일 일정 전용 체크리스트)
// ==========================================
function loadHydratedSingleEvent(eventId: number, userId: number) {
  const row = db
    .prepare(`SELECT e.*, u.name as creator_name FROM calendar_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?`)
    .get(eventId);
  return row ? hydrateEventRows([row], userId)[0] : null;
}

router.post('/:spaceId/events/:eventId/todo-checklist', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const actorName = req.user!.name;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const parent = db
    .prepare("SELECT * FROM calendar_events WHERE id = ? AND space_id = ? AND event_status != 'CANCELLED'")
    .get(eventId, spaceId) as any;
  if (!parent || !parent.is_todo) {
    res.status(404).json({ error: '할 일 일정을 찾을 수 없습니다.' });
    return;
  }

  const title = String(req.body?.title || '').trim().slice(0, 200);
  if (!title) {
    res.status(400).json({ error: '체크리스트 항목 내용을 입력해 주세요.' });
    return;
  }

  const occurrenceDate = isValidYmd(req.body?.occurrenceDate)
    ? String(req.body.occurrenceDate).trim()
    : String(parent.start_date || '').slice(0, 10);

  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM calendar_todo_checklist_items WHERE event_id = ?')
    .get(eventId) as { m: number };
  const nextSortOrder = Number(maxOrderRow?.m ?? -1) + 1;

  const insertRes = db
    .prepare(`
      INSERT INTO calendar_todo_checklist_items (event_id, title, sort_order, created_by, updated_by)
      VALUES (?, ?, ?, ?, ?)
    `)
    .run(eventId, title, nextSortOrder, userId, userId);
  const itemId = Number(insertRes.lastInsertRowid);

  const parentTransition = reconcileTodoCompletionFromChecklist(
    spaceId,
    parent,
    occurrenceDate,
    userId,
    actorName,
    'ITEM_ADDED'
  );

  const event = loadHydratedSingleEvent(eventId, userId);
  const item = event?.todo_checklist_items?.find((i) => i.id === itemId) || null;
  res.status(201).json({ item, event, parentTransition });
});

router.patch('/:spaceId/events/:eventId/todo-checklist/:itemId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  const itemId = Number(req.params.itemId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const parent = db
    .prepare("SELECT * FROM calendar_events WHERE id = ? AND space_id = ? AND event_status != 'CANCELLED'")
    .get(eventId, spaceId) as any;
  if (!parent || !parent.is_todo) {
    res.status(404).json({ error: '할 일 일정을 찾을 수 없습니다.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM calendar_todo_checklist_items WHERE id = ? AND event_id = ?')
    .get(itemId, eventId) as any;
  if (!existing) {
    res.status(404).json({ error: '체크리스트 항목을 찾을 수 없습니다.' });
    return;
  }

  const title = String(req.body?.title || '').trim().slice(0, 200);
  if (!title) {
    res.status(400).json({ error: '체크리스트 항목 내용은 비워둘 수 없습니다.' });
    return;
  }

  db.prepare(`
    UPDATE calendar_todo_checklist_items
    SET title = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND event_id = ?
  `).run(title, userId, itemId, eventId);

  broadcastSpaceUpdate(spaceId, 'TODO_CHECKLIST_UPDATED', { eventId, itemId, actorId: userId });
  const event = loadHydratedSingleEvent(eventId, userId);
  const item = event?.todo_checklist_items?.find((i) => i.id === itemId) || null;
  res.json({ item, event });
});

router.delete('/:spaceId/events/:eventId/todo-checklist/:itemId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const actorName = req.user!.name;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  const itemId = Number(req.params.itemId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const parent = db
    .prepare("SELECT * FROM calendar_events WHERE id = ? AND space_id = ? AND event_status != 'CANCELLED'")
    .get(eventId, spaceId) as any;
  if (!parent || !parent.is_todo) {
    res.status(404).json({ error: '할 일 일정을 찾을 수 없습니다.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM calendar_todo_checklist_items WHERE id = ? AND event_id = ?')
    .get(itemId, eventId) as any;
  if (!existing) {
    res.status(404).json({ error: '체크리스트 항목을 찾을 수 없습니다.' });
    return;
  }

  const rawOcc = req.query?.occurrenceDate || req.body?.occurrenceDate;
  const occurrenceDate = isValidYmd(rawOcc)
    ? String(rawOcc).trim()
    : String(parent.start_date || '').slice(0, 10);

  db.prepare('DELETE FROM calendar_todo_checklist_items WHERE id = ? AND event_id = ?').run(itemId, eventId);

  const parentTransition = reconcileTodoCompletionFromChecklist(
    spaceId,
    parent,
    occurrenceDate,
    userId,
    actorName,
    'ITEM_DELETED'
  );

  const event = loadHydratedSingleEvent(eventId, userId);
  res.json({ ok: true, event, parentTransition });
});

router.post('/:spaceId/events/:eventId/todo-checklist/reorder', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const parent = db
    .prepare("SELECT id, is_todo FROM calendar_events WHERE id = ? AND space_id = ? AND event_status != 'CANCELLED'")
    .get(eventId, spaceId) as any;
  if (!parent || !parent.is_todo) {
    res.status(404).json({ error: '할 일 일정을 찾을 수 없습니다.' });
    return;
  }

  const rawIds = Array.isArray(req.body?.ordered_ids) ? req.body.ordered_ids : [];
  const orderedIds = Array.from(new Set(rawIds.map(Number).filter((id: number) => Number.isInteger(id) && id > 0)));
  if (orderedIds.length === 0) {
    res.status(400).json({ error: '정렬할 항목 ID가 필요합니다.' });
    return;
  }

  const updateOrderStmt = db.prepare(
    'UPDATE calendar_todo_checklist_items SET sort_order = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND event_id = ?'
  );
  db.transaction(() => {
    orderedIds.forEach((id, idx) => {
      updateOrderStmt.run(idx, userId, id, eventId);
    });
  })();

  broadcastSpaceUpdate(spaceId, 'TODO_CHECKLIST_UPDATED', { eventId, actorId: userId });
  const event = loadHydratedSingleEvent(eventId, userId);
  res.json({ ok: true, event });
});

router.post('/:spaceId/events/:eventId/todo-checklist/:itemId/toggle', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const actorName = req.user!.name;
  const spaceId = Number(req.params.spaceId);
  const eventId = Number(req.params.eventId);
  const itemId = Number(req.params.itemId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const parent = db
    .prepare("SELECT * FROM calendar_events WHERE id = ? AND space_id = ? AND event_status != 'CANCELLED'")
    .get(eventId, spaceId) as any;
  if (!parent || !parent.is_todo) {
    res.status(404).json({ error: '할 일 일정을 찾을 수 없습니다.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM calendar_todo_checklist_items WHERE id = ? AND event_id = ?')
    .get(itemId, eventId) as any;
  if (!existing) {
    res.status(404).json({ error: '체크리스트 항목을 찾을 수 없습니다.' });
    return;
  }

  const occurrenceDate = isValidYmd(req.body?.occurrenceDate)
    ? String(req.body.occurrenceDate).trim()
    : String(parent.start_date || '').slice(0, 10);
  const checked = Boolean(req.body?.checked);
  const mode = normalizeTodoCompletionMode(parent.todo_completion_mode);
  const nowJst = getJstDateTimeStr();

  if (checked) {
    if (mode === 'SHARED') {
      db.prepare('DELETE FROM calendar_todo_checklist_checks WHERE item_id = ? AND occurrence_date = ?').run(
        itemId,
        occurrenceDate
      );
    }
    db.prepare(`
      INSERT INTO calendar_todo_checklist_checks (item_id, event_id, occurrence_date, user_id, checked_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(item_id, occurrence_date, user_id) DO UPDATE SET checked_at = excluded.checked_at
    `).run(itemId, eventId, occurrenceDate, userId, nowJst);
  } else {
    if (mode === 'SHARED') {
      db.prepare('DELETE FROM calendar_todo_checklist_checks WHERE item_id = ? AND occurrence_date = ?').run(
        itemId,
        occurrenceDate
      );
    } else {
      db.prepare(
        'DELETE FROM calendar_todo_checklist_checks WHERE item_id = ? AND occurrence_date = ? AND user_id = ?'
      ).run(itemId, occurrenceDate, userId);
    }
  }

  const parentTransition = reconcileTodoCompletionFromChecklist(
    spaceId,
    parent,
    occurrenceDate,
    userId,
    actorName,
    checked ? 'CHECK' : 'UNCHECK'
  );

  const event = loadHydratedSingleEvent(eventId, userId);
  res.json({ event, parentTransition });
});

// ==========================================
// 5. SHARED THOUGHT PAD ("하나의 의식체")
// ==========================================
router.get('/all/thoughts', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const memberships = getUserMemberships(userId);
  if (memberships.length === 0) {
    res.json({ thoughts: [] });
    return;
  }

  const spaceIds = memberships.map((m) => Number(m.space_id));
  const placeholders = spaceIds.map(() => '?').join(',');

  const rows = db
    .prepare(`
      SELECT t.*, au.name as author_name, uu.name as updated_by_name
      FROM shared_thoughts t
      INNER JOIN users au ON au.id = t.author_id
      LEFT JOIN users uu ON uu.id = t.updated_by
      WHERE t.space_id IN (${placeholders})
      ORDER BY t.is_pinned DESC, t.updated_at DESC, t.id DESC
    `)
    .all(...spaceIds) as any[];

  res.json({ thoughts: hydrateThoughtRows(rows, userId) });
});

router.get('/:spaceId/thoughts', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const rows = db
    .prepare(`
      SELECT t.*, au.name as author_name, uu.name as updated_by_name
      FROM shared_thoughts t
      INNER JOIN users au ON au.id = t.author_id
      LEFT JOIN users uu ON uu.id = t.updated_by
      WHERE t.space_id = ?
      ORDER BY t.is_pinned DESC, t.updated_at DESC, t.id DESC
    `)
    .all(spaceId) as any[];

  res.json({ thoughts: hydrateThoughtRows(rows, userId) });
});

router.post('/:spaceId/thoughts', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const thoughtType = normalizeThoughtType(req.body?.thought_type, 'NOTE');
  const title = String(req.body?.title || '').trim();
  const content = String(req.body?.content || '').trim();
  const conclusion = String(req.body?.conclusion || '').trim();
  const isImportant = Boolean(req.body?.is_important);
  const attachmentIds = sanitizeAttachmentIds(req.body?.attachment_ids);
  const tags = Array.isArray(req.body?.tags)
    ? Array.from(new Set(req.body.tags.map((t: unknown) => String(t || '').trim().replace(/^#/, '')).filter(Boolean))).slice(0, 8)
    : [];

  const rawChecklist = Array.isArray(req.body?.checklist_items) ? req.body.checklist_items : [];
  const validMemberIds = new Set(
    (db.prepare('SELECT user_id FROM collab_space_members WHERE space_id = ?').all(spaceId) as Array<{ user_id: number }>).map(
      (m) => Number(m.user_id)
    )
  );
  const sanitizedChecklistItems: Array<{ content: string; assignee_id: number | null }> = [];
  for (const item of rawChecklist.slice(0, 50)) {
    const itemText = typeof item === 'string' ? item.trim() : String((item as any)?.content || '').trim();
    if (!itemText) continue;
    const rawAssignee = typeof item === 'object' && item !== null ? Number((item as any).assignee_id) : 0;
    const assigneeId = Number.isInteger(rawAssignee) && rawAssignee > 0 && validMemberIds.has(rawAssignee)
      ? rawAssignee
      : null;
    sanitizedChecklistItems.push({ content: itemText, assignee_id: assigneeId });
  }

  if (!content && attachmentIds.length === 0 && sanitizedChecklistItems.length === 0) {
    res.status(400).json({ error: '공유할 내용, 첨부파일, 또는 체크리스트 항목을 입력해 주세요.' });
    return;
  }

  const thoughtId = db.transaction(() => {
    const result = db
      .prepare(`
        INSERT INTO shared_thoughts (
          space_id, thought_type, title, content, tags_json, status, conclusion, is_important, author_id, updated_by
        )
        VALUES (?, ?, ?, ?, ?, 'NEW', ?, ?, ?, ?)
      `)
      .run(
        spaceId,
        thoughtType,
        title,
        content,
        JSON.stringify(tags),
        conclusion,
        isImportant ? 1 : 0,
        userId,
        userId
      );
    const tid = Number(result.lastInsertRowid);
    if (sanitizedChecklistItems.length > 0) {
      const ins = db.prepare(`
        INSERT INTO thought_checklist_items (thought_id, content, is_done, assignee_id, sort_order, created_by)
        VALUES (?, ?, 0, ?, ?, ?)
      `);
      sanitizedChecklistItems.forEach((ci, idx) => {
        ins.run(tid, ci.content, ci.assignee_id, idx, userId);
      });
    }
    return tid;
  })();

  const linkedAttachments =
    attachmentIds.length > 0 ? linkAttachmentsToEntity('THOUGHT', thoughtId, attachmentIds, userId) : [];
  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 메모장';
  const actorName = req.user!.name;
  const typeMeta = getThoughtTypeLabels(thoughtType);
  const attSummary = buildAttachmentPushSummary(linkedAttachments);
  const firstCheck = sanitizedChecklistItems[0]?.content || '';
  const fallbackText = content || firstCheck;
  const labelKo = title || (fallbackText ? (fallbackText.length > 36 ? `${fallbackText.slice(0, 35)}…` : fallbackText) : attSummary.ko);
  const labelJa = title || (fallbackText ? (fallbackText.length > 36 ? `${fallbackText.slice(0, 35)}…` : fallbackText) : attSummary.ja);
  const labelEn = title || (fallbackText ? (fallbackText.length > 36 ? `${fallbackText.slice(0, 35)}…` : fallbackText) : attSummary.en);
  const summary = isImportant
    ? `${actorName}님이 중요 메모를 등록했습니다: "${labelKo}"`
    : `${actorName}님이 새 ${typeMeta.ko}을(를) 등록했습니다: "${labelKo}"`;

  recordActivity(spaceId, userId, 'THOUGHT_CREATED', 'THOUGHT', thoughtId, summary, {
    actorName,
    title: labelKo,
    isImportant,
    thoughtType,
  });
  notifySpacePeers(
    spaceId,
    userId,
    isImportant
      ? {
          titleKo: `📌 [중요 메모] ${spaceName}`,
          bodyKo: `${actorName}님이 중요 메모를 등록했습니다: "${labelKo}"`,
          titleJa: `📌 [重要メモ] ${spaceName}`,
          bodyJa: `${actorName}さんが重要メモを投稿しました：「${labelJa}」`,
          titleEn: `📌 [Important] ${spaceName}`,
          bodyEn: `${actorName} posted an important note: "${labelEn}"`,
          url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
          tag: `space-thought-${thoughtId}`,
        }
      : {
          titleKo: `${typeMeta.icon} ${spaceName}`,
          bodyKo: summary,
          titleJa: `${typeMeta.icon} ${spaceName}`,
          bodyJa: `${actorName}さんが新しい${typeMeta.ja}を投稿しました：「${labelJa}」`,
          titleEn: `${typeMeta.icon} ${spaceName}`,
          bodyEn: `${actorName} posted a new ${typeMeta.en.toLowerCase()}: "${labelEn}"`,
          url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
          tag: `space-thought-${thoughtId}`,
        }
  );

  const created = db
    .prepare(`
      SELECT t.*, au.name as author_name, uu.name as updated_by_name
      FROM shared_thoughts t
      INNER JOIN users au ON au.id = t.author_id
      LEFT JOIN users uu ON uu.id = t.updated_by
      WHERE t.id = ?
    `)
    .get(thoughtId);

  res.status(201).json({ thought: hydrateThoughtRows([created], userId)[0] });
});

router.get('/:spaceId/thoughts/:thoughtId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const row = db
    .prepare(`
      SELECT t.*, au.name as author_name, uu.name as updated_by_name
      FROM shared_thoughts t
      INNER JOIN users au ON au.id = t.author_id
      LEFT JOIN users uu ON uu.id = t.updated_by
      WHERE t.id = ? AND t.space_id = ?
    `)
    .get(thoughtId, spaceId) as any;

  if (!row) {
    res.status(404).json({ error: '생각을 찾을 수 없습니다.' });
    return;
  }

  const comments = db
    .prepare(`
      SELECT c.*, au.name as author_name, ap.name as applied_by_name
      FROM thought_comments c
      INNER JOIN users au ON au.id = c.author_id
      LEFT JOIN users ap ON ap.id = c.applied_by
      WHERE c.thought_id = ?
      ORDER BY c.id ASC
    `)
    .all(thoughtId) as any[];

  const revisions = db
    .prepare(`
      SELECT r.*, eu.name as editor_name
      FROM thought_revisions r
      INNER JOIN users eu ON eu.id = r.editor_id
      WHERE r.thought_id = ?
      ORDER BY r.id DESC
    `)
    .all(thoughtId) as any[];

  const commentIds = comments.map((c) => Number(c.id));
  const attachmentsByComment = getAttachmentsForEntities('THOUGHT_COMMENT', commentIds);

  res.json({
    thought: hydrateThoughtRows([row], userId)[0],
    comments: comments.map((c) => ({
      id: Number(c.id),
      thought_id: Number(c.thought_id),
      author_id: Number(c.author_id),
      author_name: c.author_name,
      comment_type: c.comment_type as 'COMMENT' | 'EDIT_PROPOSAL' | 'ADD_PROPOSAL',
      content: c.content,
      applied_at: c.applied_at || null,
      applied_by: c.applied_by ? Number(c.applied_by) : null,
      applied_by_name: c.applied_by_name || null,
      attachments: attachmentsByComment[Number(c.id)] || [],
      created_at: c.created_at,
    })),
    revisions: revisions.map((r) => ({
      id: Number(r.id),
      thought_id: Number(r.thought_id),
      editor_id: Number(r.editor_id),
      editor_name: r.editor_name,
      source_comment_id: r.source_comment_id ? Number(r.source_comment_id) : null,
      change_type: r.change_type,
      previous_content: r.previous_content,
      new_content: r.new_content,
      note: r.note || '',
      created_at: r.created_at,
    })),
  });
});

router.patch('/:spaceId/thoughts/:thoughtId', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM shared_thoughts WHERE id = ? AND space_id = ?')
    .get(thoughtId, spaceId) as any;
  if (!existing) {
    res.status(404).json({ error: '생각을 찾을 수 없습니다.' });
    return;
  }

  const actorName = req.user!.name;
  const existingType = normalizeThoughtType(existing.thought_type, 'NOTE');
  const nextThoughtType =
    req.body?.thought_type !== undefined
      ? normalizeThoughtType(req.body.thought_type, existingType)
      : existingType;
  const title = req.body?.title !== undefined ? String(req.body.title).trim() : existing.title;
  const content = req.body?.content !== undefined ? String(req.body.content).trim() : existing.content;
  const conclusion =
    req.body?.conclusion !== undefined ? String(req.body.conclusion).trim() : String(existing.conclusion || '');
  const tagsJson = Array.isArray(req.body?.tags)
    ? JSON.stringify(
        Array.from(new Set(req.body.tags.map((t: unknown) => String(t || '').trim().replace(/^#/, '')).filter(Boolean))).slice(0, 8)
      )
    : existing.tags_json;
  let nextStatus =
    req.body?.status !== undefined && (VALID_THOUGHT_STATUSES as readonly string[]).includes(req.body.status)
      ? String(req.body.status)
      : String(existing.status || 'NEW');
  const isPinned = req.body?.is_pinned !== undefined ? (req.body.is_pinned ? 1 : 0) : existing.is_pinned;
  const isImportant = req.body?.is_important !== undefined ? (req.body.is_important ? 1 : 0) : existing.is_important;

  const existingChecklistCount = Number(
    (
      db.prepare('SELECT COUNT(*) as cnt FROM thought_checklist_items WHERE thought_id = ?').get(thoughtId) as {
        cnt: number;
      }
    )?.cnt || 0
  );

  if (nextThoughtType !== existingType && nextThoughtType !== 'IDEA' && nextStatus === 'RESOLVED') {
    nextStatus = 'NEW';
  }

  let nextIsCompleted = Number(existing.is_completed ? 1 : 0);
  let autoArchived = false;
  if (req.body?.is_completed !== undefined) {
    if (Boolean(req.body.is_completed) && nextThoughtType === 'CHECKLIST' && existingChecklistCount === 0) {
      nextIsCompleted = 1;
      if (existing.status !== 'ARCHIVED') {
        nextStatus = 'ARCHIVED';
        autoArchived = true;
      }
    } else if (!Boolean(req.body.is_completed)) {
      nextIsCompleted = 0;
      if (existing.status === 'ARCHIVED' && req.body?.status === undefined) {
        nextStatus = 'NEW';
      }
    }
  } else if (req.body?.status !== undefined && req.body.status !== 'ARCHIVED' && existing.status === 'ARCHIVED') {
    nextIsCompleted = 0;
  }

  let resolvedAt: string | null = existing.resolved_at || null;
  let resolvedBy: number | null = existing.resolved_by ? Number(existing.resolved_by) : null;
  if (nextStatus === 'RESOLVED' && existing.status !== 'RESOLVED') {
    resolvedAt = getJstDateTimeStr();
    resolvedBy = userId;
  } else if (nextStatus !== 'RESOLVED' && existing.status === 'RESOLVED') {
    resolvedAt = null;
    resolvedBy = null;
  }

  const hasIncomingAttachmentIds = Array.isArray(req.body?.attachment_ids);
  const incomingAttachmentIds = hasIncomingAttachmentIds ? sanitizeAttachmentIds(req.body.attachment_ids) : null;
  const effectiveAttachmentCount = hasIncomingAttachmentIds
    ? incomingAttachmentIds!.length
    : getAttachmentsForEntity('THOUGHT', thoughtId).length;

  if (!content && effectiveAttachmentCount === 0 && existingChecklistCount === 0) {
    res.status(400).json({ error: '내용, 첨부파일, 또는 체크리스트 항목이 필요합니다.' });
    return;
  }

  const tx = db.transaction(() => {
    if (content !== existing.content) {
      db.prepare(`
        INSERT INTO thought_revisions (thought_id, editor_id, change_type, previous_content, new_content, note)
        VALUES (?, ?, 'MANUAL_EDIT', ?, ?, ?)
      `).run(thoughtId, userId, existing.content, content, `${actorName}님이 직접 수정함`);
    }

    db.prepare(`
      UPDATE shared_thoughts
      SET thought_type = ?, title = ?, content = ?, tags_json = ?, status = ?, conclusion = ?,
          resolved_at = ?, resolved_by = ?, is_completed = ?, is_pinned = ?, is_important = ?,
          updated_by = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      nextThoughtType,
      title,
      content,
      tagsJson,
      nextStatus,
      conclusion,
      resolvedAt,
      resolvedBy,
      nextIsCompleted,
      isPinned,
      isImportant,
      userId,
      thoughtId
    );
  });
  tx();

  if (nextThoughtType === 'SCHEDULE' && nextThoughtType !== existingType) {
    syncLinkedThoughtStatus(thoughtId);
  }

  if (title !== existing.title || content !== existing.content) {
    syncContentAcrossLinkedEntities('THOUGHT', thoughtId, { title, content }, userId);
  }

  if (hasIncomingAttachmentIds) {
    await updateEntityAttachments('THOUGHT', thoughtId, incomingAttachmentIds!, userId);
  }

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 메모장';
  const label = getThoughtLabelLocalized({ title, content });
  const justResolved = nextStatus === 'RESOLVED' && existing.status !== 'RESOLVED';
  const conclusionUpdatedWhileResolved =
    nextStatus === 'RESOLVED' && conclusion !== String(existing.conclusion || '') && conclusion.length > 0;

  if (justResolved || conclusionUpdatedWhileResolved) {
    const conclusionSnippet = conclusion.length > 50 ? `${conclusion.slice(0, 49)}…` : conclusion;
    const summaryKo = conclusionSnippet
      ? `${actorName}님이 '${label.ko}'을(를) 정리 완료했습니다: "${conclusionSnippet}"`
      : `${actorName}님이 '${label.ko}'을(를) 정리 완료했습니다.`;
    recordActivity(spaceId, userId, 'THOUGHT_RESOLVED', 'THOUGHT', thoughtId, summaryKo, {
      actorName,
      title: label.ko,
      conclusion: conclusionSnippet,
    });
    notifyThoughtSubscribers(spaceId, thoughtId, 'RESOLVED', userId, {
      titleKo: `💡 [정리됨] ${spaceName}`,
      bodyKo: summaryKo,
      titleJa: `💡 [整理済] ${spaceName}`,
      bodyJa: conclusionSnippet
        ? `${actorName}さんが「${label.ja}」を整理完了しました：「${conclusionSnippet}」`
        : `${actorName}さんが「${label.ja}」を整理完了しました。`,
      titleEn: `💡 [Resolved] ${spaceName}`,
      bodyEn: conclusionSnippet
        ? `${actorName} resolved '${label.en}': "${conclusionSnippet}"`
        : `${actorName} marked '${label.en}' as resolved.`,
      url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
      tag: `space-thought-res-${thoughtId}`,
    });
  } else if (autoArchived) {
    const summaryKo = `${actorName}님이 '${label.ko}' 할 일을 완료해 보관함으로 이동했습니다.`;
    recordActivity(spaceId, userId, 'THOUGHT_CHECKLIST_COMPLETED', 'THOUGHT', thoughtId, summaryKo, {
      actorName,
      title: label.ko,
      totalCount: 0,
    });
    notifyThoughtSubscribers(spaceId, thoughtId, 'ALL_DONE', userId, {
      titleKo: `✅ [전체 완료] ${spaceName}`,
      bodyKo: summaryKo,
      titleJa: `✅ [すべて完了] ${spaceName}`,
      bodyJa: `${actorName}さんが「${label.ja}」を完了し、アーカイブへ移動しました。`,
      titleEn: `✅ [All Done] ${spaceName}`,
      bodyEn: `${actorName} completed '${label.en}' and archived it.`,
      url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
      tag: `space-thought-done-${thoughtId}`,
    });
  } else {
    broadcastSpaceUpdate(spaceId, 'THOUGHT_UPDATED', { thoughtId, actorId: userId });
    if (nextStatus !== existing.status || nextThoughtType !== existingType) {
      const nextStLabel = getThoughtStatusLabels(nextStatus);
      const nextTypeLabel = getThoughtTypeLabels(nextThoughtType);
      const bodyKo =
        nextThoughtType !== existingType
          ? `${actorName}님이 '${label.ko}' 유형을 [${nextTypeLabel.ko}](으)로 변경했습니다.`
          : `${actorName}님이 '${label.ko}' 상태를 [${nextStLabel.ko}](으)로 변경했습니다.`;
      const bodyJa =
        nextThoughtType !== existingType
          ? `${actorName}さんが「${label.ja}」の種類を[${nextTypeLabel.ja}]に変更しました。`
          : `${actorName}さんが「${label.ja}」のステータスを[${nextStLabel.ja}]に変更しました。`;
      const bodyEn =
        nextThoughtType !== existingType
          ? `${actorName} changed '${label.en}' type to [${nextTypeLabel.en}].`
          : `${actorName} changed '${label.en}' status to [${nextStLabel.en}].`;
      notifyThoughtSubscribers(spaceId, thoughtId, 'STATE_CHANGE', userId, {
        titleKo: `🔔 ${spaceName}`,
        bodyKo,
        titleJa: `🔔 ${spaceName}`,
        bodyJa,
        titleEn: `🔔 ${spaceName}`,
        bodyEn,
        url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
        tag: `space-thought-state-${thoughtId}`,
      });
    }
  }

  const updated = db
    .prepare(`
      SELECT t.*, au.name as author_name, uu.name as updated_by_name
      FROM shared_thoughts t
      INNER JOIN users au ON au.id = t.author_id
      LEFT JOIN users uu ON uu.id = t.updated_by
      WHERE t.id = ?
    `)
    .get(thoughtId);

  res.json({ thought: hydrateThoughtRows([updated], userId)[0], auto_archived: autoArchived });
});

router.delete('/:spaceId/thoughts/:thoughtId', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM shared_thoughts WHERE id = ? AND space_id = ?')
    .get(thoughtId, spaceId);
  if (!existing) {
    res.status(404).json({ error: '생각을 찾을 수 없습니다.' });
    return;
  }

  const thoughtCommentIds = (
    db.prepare('SELECT id FROM thought_comments WHERE thought_id = ?').all(thoughtId) as Array<{ id: number }>
  ).map((r) => Number(r.id));

  removeLinksForEntity('THOUGHT', thoughtId);
  db.prepare('DELETE FROM shared_thoughts WHERE id = ?').run(thoughtId);
  await cleanupAttachmentsForEntities([
    { entityType: 'THOUGHT', entityIds: [thoughtId] },
    { entityType: 'THOUGHT_COMMENT', entityIds: thoughtCommentIds },
  ]);
  broadcastSpaceUpdate(spaceId, 'THOUGHT_DELETED', { thoughtId, actorId: userId });
  res.json({ ok: true });
});

router.post('/:spaceId/thoughts/:thoughtId/react', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const thought = db
    .prepare('SELECT id, title, content, status, thought_type FROM shared_thoughts WHERE id = ? AND space_id = ?')
    .get(thoughtId, spaceId) as any;
  if (!thought) {
    res.status(404).json({ error: '생각을 찾을 수 없습니다.' });
    return;
  }

  const stance = req.body?.stance;
  if (!['GOOD', 'THINK', 'BAD', null, ''].includes(stance)) {
    res.status(400).json({ error: '올바른 피드백 유형이 아닙니다.' });
    return;
  }

  const thoughtType = normalizeThoughtType(thought.thought_type, 'IDEA');
  let appliedStance: string | null = null;
  if (!stance) {
    db.prepare('DELETE FROM thought_reactions WHERE thought_id = ? AND user_id = ?').run(thoughtId, userId);
  } else {
    const prev = db
      .prepare('SELECT stance FROM thought_reactions WHERE thought_id = ? AND user_id = ?')
      .get(thoughtId, userId) as { stance: string } | undefined;

    if (prev?.stance === stance) {
      db.prepare('DELETE FROM thought_reactions WHERE thought_id = ? AND user_id = ?').run(thoughtId, userId);
    } else {
      db.prepare(`
        INSERT INTO thought_reactions (thought_id, user_id, stance, updated_at)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(thought_id, user_id) DO UPDATE SET stance = excluded.stance, updated_at = CURRENT_TIMESTAMP
      `).run(thoughtId, userId, stance);
      appliedStance = stance;

      if (thought.status === 'NEW' && (thoughtType === 'IDEA' || thoughtType === 'SCHEDULE')) {
        db.prepare(`UPDATE shared_thoughts SET status = 'DISCUSSING', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
          thoughtId
        );
      }
    }
  }

  if (appliedStance) {
    const stanceLabel = appliedStance === 'GOOD' ? '좋다 👍' : appliedStance === 'THINK' ? '더 생각해본다 🤔' : '별로다 👎';
    const labelText = thought.title || String(thought.content || '').slice(0, 24);
    recordActivity(
      spaceId,
      userId,
      'THOUGHT_REACTION',
      'THOUGHT',
      thoughtId,
      `${req.user!.name}님이 '${labelText}'에 [${stanceLabel}] 피드백을 남겼습니다.`
    );
  } else {
    broadcastSpaceUpdate(spaceId, 'THOUGHT_REACTION', { thoughtId, actorId: userId });
  }

  const updated = db
    .prepare(`
      SELECT t.*, au.name as author_name, uu.name as updated_by_name
      FROM shared_thoughts t
      INNER JOIN users au ON au.id = t.author_id
      LEFT JOIN users uu ON uu.id = t.updated_by
      WHERE t.id = ?
    `)
    .get(thoughtId);

  res.json({ thought: hydrateThoughtRows([updated], userId)[0] });
});

// Toggle "확인했어요" (Acknowledge) on a thought
router.post('/:spaceId/thoughts/:thoughtId/ack', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const actorName = req.user!.name;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const thought = db
    .prepare('SELECT id, title, content, thought_type FROM shared_thoughts WHERE id = ? AND space_id = ?')
    .get(thoughtId, spaceId) as any;
  if (!thought) {
    res.status(404).json({ error: '생각을 찾을 수 없습니다.' });
    return;
  }

  const existingAck = db
    .prepare('SELECT id FROM thought_acks WHERE thought_id = ? AND user_id = ?')
    .get(thoughtId, userId) as { id: number } | undefined;

  let acked = false;
  if (existingAck) {
    db.prepare('DELETE FROM thought_acks WHERE id = ?').run(existingAck.id);
    acked = false;
  } else {
    db.prepare('INSERT OR IGNORE INTO thought_acks (thought_id, user_id) VALUES (?, ?)').run(thoughtId, userId);
    acked = true;
  }

  broadcastSpaceUpdate(spaceId, 'THOUGHT_ACK', { thoughtId, actorId: userId, acked });

  if (acked) {
    const space = getSpaceById(spaceId);
    const spaceName = space?.name || '공유 메모장';
    const label = getThoughtLabelLocalized(thought);
    notifyThoughtSubscribers(spaceId, thoughtId, 'STATE_CHANGE', userId, {
      titleKo: `👀 ${spaceName}`,
      bodyKo: `${actorName}님이 '${label.ko}'을(를) 확인했습니다.`,
      titleJa: `👀 ${spaceName}`,
      bodyJa: `${actorName}さんが「${label.ja}」を確認しました。`,
      titleEn: `👀 ${spaceName}`,
      bodyEn: `${actorName} acknowledged '${label.en}'.`,
      url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
      tag: `space-thought-ack-${thoughtId}`,
    });
  }

  const updated = db
    .prepare(`
      SELECT t.*, au.name as author_name, uu.name as updated_by_name
      FROM shared_thoughts t
      INNER JOIN users au ON au.id = t.author_id
      LEFT JOIN users uu ON uu.id = t.updated_by
      WHERE t.id = ?
    `)
    .get(thoughtId);

  res.json({ thought: hydrateThoughtRows([updated], userId)[0], acked });
});

// Checklist item: Add
router.post('/:spaceId/thoughts/:thoughtId/checklist', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const actorName = req.user!.name;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const thought = db
    .prepare('SELECT * FROM shared_thoughts WHERE id = ? AND space_id = ?')
    .get(thoughtId, spaceId) as any;
  if (!thought) {
    res.status(404).json({ error: '생각을 찾을 수 없습니다.' });
    return;
  }

  const content = String(req.body?.content || '').trim();
  if (!content) {
    res.status(400).json({ error: '체크리스트 항목 내용을 입력해 주세요.' });
    return;
  }

  let assigneeId: number | null = null;
  if (req.body?.assignee_id !== undefined && req.body?.assignee_id !== null && req.body?.assignee_id !== '') {
    const candidate = Number(req.body.assignee_id);
    if (Number.isInteger(candidate) && candidate > 0) {
      const valid = filterValidSpaceAttendees(spaceId, [candidate]);
      if (valid.length > 0) assigneeId = valid[0];
    }
  }

  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) as max_order FROM thought_checklist_items WHERE thought_id = ?')
    .get(thoughtId) as { max_order: number };
  const nextOrder = Number(maxOrderRow?.max_order ?? -1) + 1;

  const itemId = db.transaction(() => {
    const ins = db
      .prepare(`
        INSERT INTO thought_checklist_items (thought_id, content, is_done, assignee_id, sort_order, created_by)
        VALUES (?, ?, 0, ?, ?, ?)
      `)
      .run(thoughtId, content, assigneeId, nextOrder, userId);

    if (thought.status === 'ARCHIVED' && normalizeThoughtType(thought.thought_type, 'NOTE') === 'CHECKLIST') {
      db.prepare(`UPDATE shared_thoughts SET status = 'NEW', is_completed = 0, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
        userId,
        thoughtId
      );
    } else {
      db.prepare('UPDATE shared_thoughts SET updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
        userId,
        thoughtId
      );
    }
    return Number(ins.lastInsertRowid);
  })();

  broadcastSpaceUpdate(spaceId, 'THOUGHT_CHECKLIST_UPDATED', { thoughtId, itemId, actorId: userId });

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 메모장';
  const label = getThoughtLabelLocalized(thought);
  const itemSnippet = content.length > 36 ? `${content.slice(0, 35)}…` : content;

  if (assigneeId) {
    const assigneeRow = db.prepare('SELECT name FROM users WHERE id = ?').get(assigneeId) as { name?: string } | undefined;
    const assigneeName = assigneeRow?.name || '';
    notifyThoughtSubscribers(spaceId, thoughtId, 'ASSIGNED', userId, {
      titleKo: `👤 [담당자 배정] ${spaceName}`,
      bodyKo: `${actorName}님이 '${label.ko}'의 "${itemSnippet}" 담당자로 ${assigneeName}님을 지정했습니다.`,
      titleJa: `👤 [担当者割当] ${spaceName}`,
      bodyJa: `${actorName}さんが「${label.ja}」の「${itemSnippet}」担当者に${assigneeName}さんを指定しました。`,
      titleEn: `👤 [Assigned] ${spaceName}`,
      bodyEn: `${actorName} assigned ${assigneeName} to "${itemSnippet}" in '${label.en}'.`,
      url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
      tag: `space-thought-assign-${thoughtId}-${itemId}`,
    });
  } else {
    notifyThoughtSubscribers(spaceId, thoughtId, 'STATE_CHANGE', userId, {
      titleKo: `✅ ${spaceName}`,
      bodyKo: `${actorName}님이 '${label.ko}'에 체크 항목을 추가했습니다: "${itemSnippet}"`,
      titleJa: `✅ ${spaceName}`,
      bodyJa: `${actorName}さんが「${label.ja}」にチェック項目を追加しました：「${itemSnippet}」`,
      titleEn: `✅ ${spaceName}`,
      bodyEn: `${actorName} added a checklist item to '${label.en}': "${itemSnippet}"`,
      url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
      tag: `space-thought-ci-add-${thoughtId}`,
    });
  }

  const updated = db
    .prepare(`
      SELECT t.*, au.name as author_name, uu.name as updated_by_name
      FROM shared_thoughts t
      INNER JOIN users au ON au.id = t.author_id
      LEFT JOIN users uu ON uu.id = t.updated_by
      WHERE t.id = ?
    `)
    .get(thoughtId);

  const hydrated = hydrateThoughtRows([updated], userId)[0];
  const createdItem = hydrated.checklist_items.find((ci: any) => ci.id === itemId) || null;
  res.status(201).json({ thought: hydrated, item: createdItem });
});

// Checklist item: Update (toggle done / edit content / change assignee)
router.patch('/:spaceId/thoughts/:thoughtId/checklist/:itemId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const actorName = req.user!.name;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  const itemId = Number(req.params.itemId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const thought = db
    .prepare('SELECT * FROM shared_thoughts WHERE id = ? AND space_id = ?')
    .get(thoughtId, spaceId) as any;
  if (!thought) {
    res.status(404).json({ error: '생각을 찾을 수 없습니다.' });
    return;
  }

  const existingItem = db
    .prepare('SELECT * FROM thought_checklist_items WHERE id = ? AND thought_id = ?')
    .get(itemId, thoughtId) as any;
  if (!existingItem) {
    res.status(404).json({ error: '체크리스트 항목을 찾을 수 없습니다.' });
    return;
  }

  const nextContent = req.body?.content !== undefined ? String(req.body.content).trim() : String(existingItem.content || '');
  if (!nextContent) {
    res.status(400).json({ error: '체크리스트 항목 내용을 입력해 주세요.' });
    return;
  }

  const prevDone = Boolean(existingItem.is_done);
  const nextDone = req.body?.is_done !== undefined ? Boolean(req.body.is_done) : prevDone;
  const doneChanged = nextDone !== prevDone;

  const prevAssigneeId = existingItem.assignee_id ? Number(existingItem.assignee_id) : null;
  let nextAssigneeId = prevAssigneeId;
  if (req.body?.assignee_id !== undefined) {
    if (req.body.assignee_id === null || req.body.assignee_id === '' || Number(req.body.assignee_id) === 0) {
      nextAssigneeId = null;
    } else {
      const candidate = Number(req.body.assignee_id);
      if (Number.isInteger(candidate) && candidate > 0) {
        const valid = filterValidSpaceAttendees(spaceId, [candidate]);
        nextAssigneeId = valid.length > 0 ? valid[0] : null;
      }
    }
  }
  const assigneeChanged = nextAssigneeId !== prevAssigneeId;

  const doneBy = doneChanged ? (nextDone ? userId : null) : (existingItem.done_by ? Number(existingItem.done_by) : null);
  const doneAt = doneChanged ? (nextDone ? getJstDateTimeStr() : null) : (existingItem.done_at || null);

  let autoArchived = false;
  let totalCount = 0;

  db.transaction(() => {
    db.prepare(`
      UPDATE thought_checklist_items
      SET content = ?, is_done = ?, assignee_id = ?, done_by = ?, done_at = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextContent, nextDone ? 1 : 0, nextAssigneeId, doneBy, doneAt, itemId);

    if (doneChanged && normalizeThoughtType(thought.thought_type, 'NOTE') === 'CHECKLIST') {
      const stats = db
        .prepare(`
          SELECT COUNT(*) as total_cnt, SUM(CASE WHEN is_done = 1 THEN 1 ELSE 0 END) as done_cnt
          FROM thought_checklist_items
          WHERE thought_id = ?
        `)
        .get(thoughtId) as { total_cnt: number; done_cnt: number | null };
      totalCount = Number(stats?.total_cnt || 0);
      const doneCount = Number(stats?.done_cnt || 0);

      if (nextDone && totalCount > 0 && doneCount === totalCount && thought.status !== 'ARCHIVED') {
        db.prepare(`
          UPDATE shared_thoughts
          SET status = 'ARCHIVED', is_completed = 1, updated_by = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(userId, thoughtId);
        autoArchived = true;
      } else if (!nextDone && thought.status === 'ARCHIVED') {
        db.prepare(`
          UPDATE shared_thoughts
          SET status = 'NEW', is_completed = 0, updated_by = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(userId, thoughtId);
      } else {
        db.prepare('UPDATE shared_thoughts SET updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
          userId,
          thoughtId
        );
      }
    } else {
      db.prepare('UPDATE shared_thoughts SET updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
        userId,
        thoughtId
      );
    }
  })();

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 메모장';
  const label = getThoughtLabelLocalized(thought);
  const itemSnippet = nextContent.length > 36 ? `${nextContent.slice(0, 35)}…` : nextContent;
  const notifiedUsers: number[] = [];

  if (autoArchived) {
    const summaryKo = `${actorName}님이 '${label.ko}' 체크리스트(${totalCount}/${totalCount})를 모두 완료해 보관함으로 이동했습니다.`;
    recordActivity(spaceId, userId, 'THOUGHT_CHECKLIST_COMPLETED', 'THOUGHT', thoughtId, summaryKo, {
      actorName,
      title: label.ko,
      totalCount,
    });
    const sent = notifyThoughtSubscribers(spaceId, thoughtId, 'ALL_DONE', userId, {
      titleKo: `🎉 [체크리스트 전체 완료] ${spaceName}`,
      bodyKo: summaryKo,
      titleJa: `🎉 [チェックリスト完了] ${spaceName}`,
      bodyJa: `${actorName}さんが「${label.ja}」(${totalCount}/${totalCount})をすべて完了し、アーカイブへ移動しました。`,
      titleEn: `🎉 [Checklist Completed] ${spaceName}`,
      bodyEn: `${actorName} completed all items (${totalCount}/${totalCount}) in '${label.en}' and archived it.`,
      url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
      tag: `space-thought-all-done-${thoughtId}`,
    });
    notifiedUsers.push(...sent);
  } else {
    broadcastSpaceUpdate(spaceId, 'THOUGHT_CHECKLIST_UPDATED', { thoughtId, itemId, actorId: userId });
  }

  if (assigneeChanged && nextAssigneeId) {
    const assigneeRow = db.prepare('SELECT name FROM users WHERE id = ?').get(nextAssigneeId) as { name?: string } | undefined;
    const assigneeName = assigneeRow?.name || '';
    const sent = notifyThoughtSubscribers(
      spaceId,
      thoughtId,
      'ASSIGNED',
      userId,
      {
        titleKo: `👤 [담당자 배정] ${spaceName}`,
        bodyKo: `${actorName}님이 '${label.ko}'의 "${itemSnippet}" 담당자로 ${assigneeName}님을 지정했습니다.`,
        titleJa: `👤 [担当者割当] ${spaceName}`,
        bodyJa: `${actorName}さんが「${label.ja}」の「${itemSnippet}」担当者に${assigneeName}さんを指定しました。`,
        titleEn: `👤 [Assigned] ${spaceName}`,
        bodyEn: `${actorName} assigned ${assigneeName} to "${itemSnippet}" in '${label.en}'.`,
        url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
        tag: `space-thought-assign-${thoughtId}-${itemId}`,
      },
      notifiedUsers
    );
    notifiedUsers.push(...sent);
  }

  if (doneChanged && !autoArchived) {
    notifyThoughtSubscribers(
      spaceId,
      thoughtId,
      'STATE_CHANGE',
      userId,
      {
        titleKo: `✅ ${spaceName}`,
        bodyKo: nextDone
          ? `${actorName}님이 '${label.ko}'의 "${itemSnippet}" 항목을 완료 체크했습니다.`
          : `${actorName}님이 '${label.ko}'의 "${itemSnippet}" 완료 체크를 해제했습니다.`,
        titleJa: `✅ ${spaceName}`,
        bodyJa: nextDone
          ? `${actorName}さんが「${label.ja}」の「${itemSnippet}」を完了チェックしました。`
          : `${actorName}さんが「${label.ja}」の「${itemSnippet}」の完了チェックを解除しました。`,
        titleEn: `✅ ${spaceName}`,
        bodyEn: nextDone
          ? `${actorName} checked off "${itemSnippet}" in '${label.en}'.`
          : `${actorName} unchecked "${itemSnippet}" in '${label.en}'.`,
        url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
        tag: `space-thought-ci-toggle-${thoughtId}-${itemId}`,
      },
      notifiedUsers
    );
  }

  const updated = db
    .prepare(`
      SELECT t.*, au.name as author_name, uu.name as updated_by_name
      FROM shared_thoughts t
      INNER JOIN users au ON au.id = t.author_id
      LEFT JOIN users uu ON uu.id = t.updated_by
      WHERE t.id = ?
    `)
    .get(thoughtId);

  const hydrated = hydrateThoughtRows([updated], userId)[0];
  const updatedItem = hydrated.checklist_items.find((ci: any) => ci.id === itemId) || null;
  res.json({ thought: hydrated, item: updatedItem, auto_archived: autoArchived });
});

// Checklist item: Delete
router.delete('/:spaceId/thoughts/:thoughtId/checklist/:itemId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  const itemId = Number(req.params.itemId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const existingItem = db
    .prepare('SELECT id FROM thought_checklist_items WHERE id = ? AND thought_id = ?')
    .get(itemId, thoughtId);
  if (!existingItem) {
    res.status(404).json({ error: '체크리스트 항목을 찾을 수 없습니다.' });
    return;
  }

  db.prepare('DELETE FROM thought_checklist_items WHERE id = ?').run(itemId);
  db.prepare('UPDATE shared_thoughts SET updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
    userId,
    thoughtId
  );
  broadcastSpaceUpdate(spaceId, 'THOUGHT_CHECKLIST_UPDATED', { thoughtId, itemId, actorId: userId });

  const updated = db
    .prepare(`
      SELECT t.*, au.name as author_name, uu.name as updated_by_name
      FROM shared_thoughts t
      INNER JOIN users au ON au.id = t.author_id
      LEFT JOIN users uu ON uu.id = t.updated_by
      WHERE t.id = ?
    `)
    .get(thoughtId);

  res.json({ thought: hydrateThoughtRows([updated], userId)[0] });
});

// Per-user x per-thought granular push notification preferences
router.put('/:spaceId/thoughts/:thoughtId/notification-prefs', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const thought = db
    .prepare('SELECT id FROM shared_thoughts WHERE id = ? AND space_id = ?')
    .get(thoughtId, spaceId);
  if (!thought) {
    res.status(404).json({ error: '생각을 찾을 수 없습니다.' });
    return;
  }

  const notifyAssigned = req.body?.notify_assigned ? 1 : 0;
  const notifyAllDone = req.body?.notify_all_done ? 1 : 0;
  const notifyResolved = req.body?.notify_resolved ? 1 : 0;
  const notifyAllChanges = req.body?.notify_all_changes ? 1 : 0;

  db.prepare(`
    INSERT INTO thought_notification_prefs (
      thought_id, user_id, notify_assigned, notify_all_done, notify_resolved, notify_all_changes, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(thought_id, user_id) DO UPDATE SET
      notify_assigned = excluded.notify_assigned,
      notify_all_done = excluded.notify_all_done,
      notify_resolved = excluded.notify_resolved,
      notify_all_changes = excluded.notify_all_changes,
      updated_at = CURRENT_TIMESTAMP
  `).run(thoughtId, userId, notifyAssigned, notifyAllDone, notifyResolved, notifyAllChanges);

  res.json({
    notification_prefs: {
      notify_assigned: Boolean(notifyAssigned),
      notify_all_done: Boolean(notifyAllDone),
      notify_resolved: Boolean(notifyResolved),
      notify_all_changes: Boolean(notifyAllChanges),
    },
  });
});

router.post('/:spaceId/thoughts/:thoughtId/comments', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const thought = db
    .prepare('SELECT id, title, content, status, thought_type, author_id FROM shared_thoughts WHERE id = ? AND space_id = ?')
    .get(thoughtId, spaceId) as any;
  if (!thought) {
    res.status(404).json({ error: '생각을 찾을 수 없습니다.' });
    return;
  }

  const commentType = ['COMMENT', 'EDIT_PROPOSAL', 'ADD_PROPOSAL'].includes(req.body?.comment_type)
    ? req.body.comment_type
    : 'COMMENT';
  const content = String(req.body?.content || '').trim();
  const attachmentIds = sanitizeAttachmentIds(req.body?.attachment_ids);
  if (!content && attachmentIds.length === 0) {
    res.status(400).json({ error: '내용 또는 첨부파일을 입력해 주세요.' });
    return;
  }

  const result = db
    .prepare(`
      INSERT INTO thought_comments (thought_id, author_id, comment_type, content)
      VALUES (?, ?, ?, ?)
    `)
    .run(thoughtId, userId, commentType, content);

  const commentId = Number(result.lastInsertRowid);
  const linkedAttachments =
    attachmentIds.length > 0 ? linkAttachmentsToEntity('THOUGHT_COMMENT', commentId, attachmentIds, userId) : [];

  const cmtThoughtType = normalizeThoughtType(thought.thought_type, 'IDEA');
  if (thought.status === 'NEW' && (cmtThoughtType === 'IDEA' || cmtThoughtType === 'SCHEDULE')) {
    db.prepare(`UPDATE shared_thoughts SET status = 'DISCUSSING', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
      thoughtId
    );
  } else {
    db.prepare('UPDATE shared_thoughts SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(thoughtId);
  }

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 메모장';
  const actorName = req.user!.name;
  const typeLabel =
    commentType === 'EDIT_PROPOSAL' ? '수정 제안' : commentType === 'ADD_PROPOSAL' ? '추가 아이디어' : '의견';
  const typeJa =
    commentType === 'EDIT_PROPOSAL' ? '修正提案' : commentType === 'ADD_PROPOSAL' ? '追加アイデア' : 'コメント';
  const typeEn =
    commentType === 'EDIT_PROPOSAL' ? 'Edit Proposal' : commentType === 'ADD_PROPOSAL' ? 'Add Idea' : 'Comment';
  const attSummary = buildAttachmentPushSummary(linkedAttachments);
  const snippetKo = content ? (content.length > 36 ? `${content.slice(0, 35)}…` : content) : attSummary.ko;
  const snippetJa = content ? (content.length > 36 ? `${content.slice(0, 35)}…` : content) : attSummary.ja;
  const snippetEn = content ? (content.length > 36 ? `${content.slice(0, 35)}…` : content) : attSummary.en;
  const titleHint = thought.title || (thought.content ? String(thought.content).slice(0, 20) : '메모');
  const titleHintJa = thought.title || (thought.content ? String(thought.content).slice(0, 20) : 'メモ');
  const titleHintEn = thought.title || (thought.content ? String(thought.content).slice(0, 20) : 'Memo');
  const summary = `${actorName}님이 '${titleHint}'에 [${typeLabel}]을 남겼습니다: "${snippetKo}"`;

  recordActivity(spaceId, userId, 'THOUGHT_COMMENT', 'THOUGHT', thoughtId, summary);
  notifyThoughtParticipants(spaceId, thoughtId, thought.author_id, userId, {
    titleKo: `💡 ${spaceName}`,
    bodyKo: summary,
    titleJa: `💡 ${spaceName}`,
    bodyJa: `${actorName}さんが「${titleHintJa}」に[${typeJa}]を投稿しました：「${snippetJa}」`,
    titleEn: `💡 ${spaceName}`,
    bodyEn: `${actorName} posted [${typeEn}] on '${titleHintEn}': "${snippetEn}"`,
    url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
    tag: `space-thought-cmt-${thoughtId}`,
  });

  const created = db
    .prepare(`
      SELECT c.*, au.name as author_name
      FROM thought_comments c
      INNER JOIN users au ON au.id = c.author_id
      WHERE c.id = ?
    `)
    .get(commentId) as any;

  res.status(201).json({
    comment: {
      id: Number(created.id),
      thought_id: Number(created.thought_id),
      author_id: Number(created.author_id),
      author_name: created.author_name,
      comment_type: created.comment_type,
      content: created.content,
      applied_at: null,
      applied_by: null,
      applied_by_name: null,
      attachments: linkedAttachments,
      created_at: created.created_at,
    },
  });
});

router.delete('/:spaceId/thoughts/:thoughtId/comments/:commentId', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  const commentId = Number(req.params.commentId);
  const membership = getMembership(spaceId, userId);
  if (!membership) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const comment = db
    .prepare('SELECT id, author_id FROM thought_comments WHERE id = ? AND thought_id = ?')
    .get(commentId, thoughtId) as any;
  if (!comment) {
    res.status(404).json({ error: '삭제할 댓글을 찾을 수 없습니다.' });
    return;
  }
  if (Number(comment.author_id) !== userId && membership.role !== 'OWNER' && req.user!.role !== 'ADMIN') {
    res.status(403).json({ error: '본인이 작성한 댓글만 삭제할 수 있습니다.' });
    return;
  }

  db.prepare('DELETE FROM thought_comments WHERE id = ?').run(commentId);
  await cleanupAttachmentsForEntities([{ entityType: 'THOUGHT_COMMENT', entityIds: [commentId] }]);
  broadcastSpaceUpdate(spaceId, 'THOUGHT_COMMENT_DELETED', { thoughtId, commentId, actorId: userId });
  res.json({ ok: true });
});

router.post('/:spaceId/thoughts/:thoughtId/comments/:commentId/apply', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  const commentId = Number(req.params.commentId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const thought = db
    .prepare('SELECT * FROM shared_thoughts WHERE id = ? AND space_id = ?')
    .get(thoughtId, spaceId) as any;
  if (!thought) {
    res.status(404).json({ error: '생각을 찾을 수 없습니다.' });
    return;
  }

  const comment = db
    .prepare(`
      SELECT c.*, u.name as author_name
      FROM thought_comments c
      INNER JOIN users u ON u.id = c.author_id
      WHERE c.id = ? AND c.thought_id = ?
    `)
    .get(commentId, thoughtId) as any;
  if (!comment) {
    res.status(404).json({ error: '제안 항목을 찾을 수 없습니다.' });
    return;
  }

  if (comment.applied_at) {
    res.status(409).json({ error: '이미 본문에 반영된 제안입니다.' });
    return;
  }

  const customMerged = typeof req.body?.mergedContent === 'string' ? req.body.mergedContent.trim() : '';
  let nextContent = customMerged;
  const changeType = comment.comment_type === 'EDIT_PROPOSAL' ? 'EDIT_MERGE' : 'ADD_MERGE';

  if (!nextContent) {
    if (comment.comment_type === 'EDIT_PROPOSAL') {
      nextContent = comment.content;
    } else {
      nextContent = `${thought.content.trim()}\n\n+ [${comment.author_name} 추가 제안] ${comment.content.trim()}`;
    }
  }

  const nowJst = getJstDateTimeStr();
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO thought_revisions (thought_id, editor_id, source_comment_id, change_type, previous_content, new_content, note)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      thoughtId,
      userId,
      commentId,
      changeType,
      thought.content,
      nextContent,
      `${comment.author_name}님의 ${changeType === 'EDIT_MERGE' ? '수정 제안' : '추가 아이디어'}을 ${req.user!.name}님이 반영`
    );

    db.prepare(`
      UPDATE shared_thoughts
      SET content = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextContent, userId, thoughtId);

    db.prepare(`
      UPDATE thought_comments
      SET applied_at = ?, applied_by = ?
      WHERE id = ?
    `).run(nowJst, userId, commentId);
  });
  tx();

  syncContentAcrossLinkedEntities('THOUGHT', thoughtId, { content: nextContent }, userId);

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 메모장';
  const actorName = req.user!.name;
  const titleHint = thought.title || String(thought.content).slice(0, 24);
  const summary = `${actorName}님이 '${titleHint}'에 ${comment.author_name}님의 제안을 본문에 반영했습니다.`;
  recordActivity(spaceId, userId, 'THOUGHT_MERGED', 'THOUGHT', thoughtId, summary);

  notifyThoughtParticipants(spaceId, thoughtId, thought.author_id, userId, {
    titleKo: `✨ ${spaceName}`,
    bodyKo: summary,
    titleJa: `✨ ${spaceName}`,
    bodyJa: `${actorName}さんが「${titleHint}」に${comment.author_name}さんの提案を反映しました。`,
    titleEn: `✨ ${spaceName}`,
    bodyEn: `${actorName} merged ${comment.author_name}'s suggestion into '${titleHint}'.`,
    url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
    tag: `space-thought-merge-${thoughtId}`,
  });

  res.json({ ok: true, content: nextContent });
});

// Direct bridge: Thought -> Calendar Date Proposal (or immediate confirm)
router.post('/:spaceId/thoughts/:thoughtId/propose-date', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const thought = db
    .prepare('SELECT * FROM shared_thoughts WHERE id = ? AND space_id = ?')
    .get(thoughtId, spaceId) as any;
  if (!thought) {
    res.status(404).json({ error: '생각을 찾을 수 없습니다.' });
    return;
  }

  const startDate = String(req.body?.start_date || '').trim();
  if (!isValidYmd(startDate)) {
    res.status(400).json({ error: '제안할 날짜(YYYY-MM-DD)를 선택해 주세요.' });
    return;
  }

  const endDateRaw = isValidYmd(req.body?.end_date) ? String(req.body.end_date).trim() : startDate;
  const endDate = endDateRaw < startDate ? startDate : endDateRaw;
  const thoughtAtts = getAttachmentsForEntity('THOUGHT', thoughtId);
  const title =
    String(req.body?.title || '').trim() ||
    thought.title ||
    String(thought.content || '').slice(0, 40) ||
    thoughtAtts[0]?.original_name ||
    '공유 일정';
  const description = String(req.body?.description ?? thought.content ?? '').trim();
  const isAllDay = req.body?.is_all_day !== false ? 1 : 0;
  const startTime = isAllDay ? null : normalizeTime(req.body?.start_time) || '10:00';
  const endTime = isAllDay ? null : normalizeTime(req.body?.end_time) || startTime;
  const labelKey = String(req.body?.label_key || 'amber').trim();
  const color = String(req.body?.color || '#B45309').trim();
  const textColor = String(req.body?.text_color || '#FFFFFF').trim() || '#FFFFFF';
  const location = String(req.body?.location || '').trim();
  const note = String(req.body?.note || '').trim();
  const isTodo = req.body?.is_todo ? 1 : 0;
  const confirmImmediately = isTodo ? true : Boolean(req.body?.confirmImmediately);
  const eventStatus = confirmImmediately ? 'CONFIRMED' : 'PROPOSED';
  const todoCompletionMode = normalizeTodoCompletionMode(req.body?.todo_completion_mode);
  const todoNagIntervalMinutes = isTodo
    ? normalizeTodoNagInterval(req.body?.todo_nag_interval_minutes)
    : null;
  const todoNagIgnoreQuietHours = isTodo && req.body?.todo_nag_ignore_quiet_hours ? 1 : 0;
  const attendeeIds = filterValidSpaceAttendees(spaceId, parseAttendeeIds(req.body?.attendee_ids));

  const thoughtEventReminders = parseIncomingEventReminders(req.body);
  const result = db
    .prepare(`
      INSERT INTO calendar_events (
        space_id, title, description, start_date, end_date, start_time, end_time,
        is_all_day, label_key, color, text_color, location, attendee_ids_json, recurrence_type,
        reminder_minutes, reminders_json, event_status,
        is_todo, todo_completion_mode, todo_nag_interval_minutes, todo_nag_ignore_quiet_hours,
        linked_thought_id, created_by, updated_by
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NONE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      spaceId,
      title,
      description,
      startDate,
      endDate,
      startTime,
      endTime,
      isAllDay,
      labelKey,
      color,
      textColor,
      location,
      JSON.stringify(attendeeIds),
      thoughtEventReminders.legacyMinutes,
      thoughtEventReminders.remindersJson,
      eventStatus,
      isTodo,
      todoCompletionMode,
      todoNagIntervalMinutes,
      todoNagIgnoreQuietHours,
      thoughtId,
      userId,
      userId
    );

  const eventId = Number(result.lastInsertRowid);
  copyAttachmentRefs('THOUGHT', thoughtId, 'EVENT', eventId, userId);
  const attachmentIds = sanitizeAttachmentIds(req.body?.attachment_ids);
  if (attachmentIds.length > 0) {
    linkAttachmentsToEntity('EVENT', eventId, attachmentIds, userId);
  }
  const incomingChecklist = sanitizeIncomingChecklistItems(req.body?.todo_checklist_items);
  if (isTodo && incomingChecklist && incomingChecklist.length > 0) {
    syncTodoChecklistItemsForEvent(eventId, incomingChecklist, userId);
  }

  db.prepare(`
    INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
    VALUES (?, ?, 1, ?)
  `).run(
    eventId,
    userId,
    isTodo
      ? `${req.user!.name}님이 공유 메모장의 생각에서 이 날짜로 할 일 일정을 등록했습니다.`
      : confirmImmediately
        ? `${req.user!.name}님이 공유 메모장의 생각에서 이 날짜로 일정을 확정 등록했습니다.`
        : `${req.user!.name}님이 공유 메모장의 생각에서 이 날짜를 제안했습니다.`
  );

  if (note) {
    db.prepare(`
      INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
      VALUES (?, ?, 0, ?)
    `).run(eventId, userId, note);
  }

  if (!confirmImmediately) {
    db.prepare(`
      INSERT OR REPLACE INTO calendar_event_votes (event_id, user_id, vote)
      VALUES (?, ?, 'AVAILABLE')
    `).run(eventId, userId);
  }

  syncLinkedThoughtStatus(thoughtId);

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 캘린더';
  const actorName = req.user!.name;
  const summary = isTodo
    ? `${actorName}님이 생각 '${title}'을 ${startDate} 할 일 일정으로 바로 등록했습니다.`
    : confirmImmediately
      ? `${actorName}님이 생각 '${title}'을 ${startDate} 일정으로 바로 등록했습니다.`
      : `${actorName}님이 생각 '${title}'에 ${startDate} 날짜를 제안했습니다!`;
  const summaryJa = isTodo
    ? `${actorName}さんがメモ「${title}」を ${startDate} のToDo予定として登録しました。`
    : confirmImmediately
      ? `${actorName}さんがメモ「${title}」を ${startDate} の予定として登録しました。`
      : `${actorName}さんがメモ「${title}」に ${startDate} の日程を提案しました！`;
  const summaryEn = isTodo
    ? `${actorName} added thought '${title}' as a Todo event on ${startDate}.`
    : confirmImmediately
      ? `${actorName} scheduled thought '${title}' on ${startDate}.`
      : `${actorName} proposed ${startDate} for thought '${title}'!`;

  recordActivity(
    spaceId,
    userId,
    confirmImmediately ? 'EVENT_CONFIRMED' : 'EVENT_PROPOSED',
    'EVENT',
    eventId,
    summary,
    { startDate, thoughtId, isTodo: Boolean(isTodo) }
  );

  notifyEventAttendees(spaceId, attendeeIds, userId, {
    titleKo: `📅 ${spaceName}`,
    bodyKo: summary,
    titleJa: `📅 ${spaceName}`,
    bodyJa: summaryJa,
    titleEn: `📅 ${spaceName}`,
    bodyEn: summaryEn,
    url: `/?tab=calendar&space=${spaceId}&event=${eventId}`,
    tag: `space-prop-${eventId}`,
  });

  const created = db
    .prepare(`SELECT e.*, u.name as creator_name FROM calendar_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?`)
    .get(eventId);

  res.status(201).json({ event: hydrateEventRows([created])[0] });
});

// ==========================================
// 6. 3-WAY BRIDGE (THOUGHTS / CALENDAR <-> MINDMAP)
// ==========================================
function userCanAccessMindmapProject(projectId: number, userId: number): boolean {
  const p = db.prepare('SELECT id, mode, created_by FROM journal_projects WHERE id = ?').get(projectId) as any;
  if (!p) return false;
  if (Number(p.created_by) === userId) return true;
  if (p.mode !== 'COLLAB') return false;
  const m = db
    .prepare('SELECT 1 FROM journal_project_members WHERE project_id = ? AND user_id = ?')
    .get(projectId, userId);
  return Boolean(m);
}

// 6A. Shared Thought -> Mindmap (New Project OR Existing Project Idea/Entry)
router.post('/:spaceId/thoughts/:thoughtId/send-to-mindmap', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const thoughtId = Number(req.params.thoughtId);
  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const thought = db
    .prepare('SELECT * FROM shared_thoughts WHERE id = ? AND space_id = ?')
    .get(thoughtId, spaceId) as any;
  if (!thought) {
    res.status(404).json({ error: '생각을 찾을 수 없습니다.' });
    return;
  }

  const mode = String(req.body?.mode || 'NEW_PROJECT');
  const nowJst = getJstDateTimeStr();
  const todayJst = getJstDateStr();
  const timeJst = getJstTimeStr();
  const space = getSpaceById(spaceId);

  if (mode === 'NEW_PROJECT') {
    const thoughtAtts = getAttachmentsForEntity('THOUGHT', thoughtId);
    const title =
      String(req.body?.title || '').trim() ||
      thought.title ||
      String(thought.content || '').slice(0, 48) ||
      thoughtAtts[0]?.original_name ||
      '새 프로젝트';
    const intent = String(req.body?.intent ?? thought.content ?? '').trim();
    const color = String(req.body?.color || space?.color || '#1B4D3E').trim();
    const spaceMembers = getSpaceMembers(spaceId);
    const otherMembers = spaceMembers.filter((m) => Number(m.user_id) !== userId);
    const hasExplicitMemberIds = Array.isArray(req.body?.memberIds);
    const requestedMemberIdSet = hasExplicitMemberIds
      ? new Set(parseAttendeeIds(req.body.memberIds))
      : null;
    const selectedOtherMembers = hasExplicitMemberIds
      ? otherMembers.filter((m) => requestedMemberIdSet!.has(Number(m.user_id)))
      : req.body?.includeSpaceMembers === true
        ? otherMembers
        : [];
    const isCollab = selectedOtherMembers.length > 0;

    const projectId = db.transaction(() => {
      const pRes = db
        .prepare(`
          INSERT INTO journal_projects (
            title, mode, is_private, partner_type, invite_token, active_turn_user_id,
            participants_json, intent_summary, initial_intent_summary, intent_modified,
            turn_state, stale_threshold_days, last_activity_at, color, created_by
          )
          VALUES (?, ?, 1, ?, ?, ?, '[]', ?, ?, 0, 'MY_TURN', 7, ?, ?, ?)
        `)
        .run(
          title,
          isCollab ? 'COLLAB' : 'SOLO',
          isCollab ? 'SHARED' : 'NONE',
          generateInviteToken(),
          userId,
          intent,
          intent,
          nowJst,
          color,
          userId
        );
      const pid = Number(pRes.lastInsertRowid);

      if (isCollab) {
        for (const m of selectedOtherMembers) {
          db.prepare(`
            INSERT OR IGNORE INTO journal_project_members (project_id, user_id, role)
            VALUES (?, ?, 'MEMBER')
          `).run(pid, Number(m.user_id));
        }
      }

      createCrossLink('THOUGHT', thoughtId, 'PROJECT', pid, {
        spaceId,
        projectId: pid,
        createdBy: userId,
      });
      copyAttachmentRefs('THOUGHT', thoughtId, 'PROJECT', pid, userId);

      if (thought.status === 'NEW') {
        db.prepare(`UPDATE shared_thoughts SET status = 'DISCUSSING', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
          thoughtId
        );
      }
      return pid;
    })();

    const actorName = req.user!.name;
    const spaceName = space?.name || '공유 메모장';
    const summary = `${actorName}님이 생각 '${title}'을(를) 새 마인드맵 프로젝트로 시작했습니다.`;
    recordActivity(spaceId, userId, 'THOUGHT_TO_MINDMAP', 'THOUGHT', thoughtId, summary, { projectId });
    const selectedPeerIds = selectedOtherMembers.map((m) => Number(m.user_id));
    if (selectedPeerIds.length > 0) {
      void sendPushToUsers(selectedPeerIds, {
        titleKo: `🧠 ${spaceName}`,
        bodyKo: summary,
        titleJa: `🧠 ${spaceName}`,
        bodyJa: `${actorName}さんがメモ「${title}」を新規マインドマッププロジェクトとして開始しました。`,
        titleEn: `🧠 ${spaceName}`,
        bodyEn: `${actorName} started a new Mindmap project from thought '${title}'.`,
        url: `/?project=${projectId}`,
        projectId,
        tag: `space-to-mm-${projectId}`,
      });
    }

    res.status(201).json({ mode: 'NEW_PROJECT', projectId });
    return;
  }

  const projectId = Number(req.body?.projectId);
  if (!Number.isInteger(projectId) || projectId <= 0 || !userCanAccessMindmapProject(projectId, userId)) {
    res.status(403).json({ error: '선택한 마인드맵 프로젝트에 접근할 수 없습니다.' });
    return;
  }

  const project = db.prepare('SELECT id, title FROM journal_projects WHERE id = ?').get(projectId) as any;

  if (mode === 'EXISTING_IDEA') {
    const thoughtAtts = getAttachmentsForEntity('THOUGHT', thoughtId);
    const ideaTitle =
      String(req.body?.title || '').trim() ||
      thought.title ||
      String(thought.content || '').slice(0, 48) ||
      thoughtAtts[0]?.original_name ||
      '아이디어';
    const ideaNote = String(req.body?.note ?? thought.content ?? '').trim();

    const ideaId = db.transaction(() => {
      const iRes = db
        .prepare(`
          INSERT INTO journal_ideas (project_id, title, note, status, author_id)
          VALUES (?, ?, ?, 'OPEN', ?)
        `)
        .run(projectId, ideaTitle, ideaNote, userId);
      const iid = Number(iRes.lastInsertRowid);
      db.prepare('UPDATE journal_projects SET last_activity_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
        nowJst,
        projectId
      );
      createCrossLink('THOUGHT', thoughtId, 'IDEA', iid, {
        spaceId,
        projectId,
        createdBy: userId,
      });
      copyAttachmentRefs('THOUGHT', thoughtId, 'IDEA', iid, userId);
      if (thought.status === 'NEW') {
        db.prepare(`UPDATE shared_thoughts SET status = 'DISCUSSING', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
          thoughtId
        );
      }
      return iid;
    })();

    const actorName = req.user!.name;
    const summary = `${actorName}님이 생각 '${ideaTitle}'을(를) 마인드맵 '${project.title}' 아이디어로 연결했습니다.`;
    recordActivity(spaceId, userId, 'THOUGHT_TO_MINDMAP', 'THOUGHT', thoughtId, summary, { projectId, ideaId });
    notifyMindmapProjectPeers(projectId, userId, {
      titleKo: `📌 ${project.title}`,
      bodyKo: `💡 ${actorName}님이 공유 메모장에서 아이디어 '${ideaTitle}'을(를) 추가했습니다.`,
      titleJa: `📌 ${project.title}`,
      bodyJa: `💡 ${actorName}さんが共有メモ帳からアイデア「${ideaTitle}」を追加しました。`,
      titleEn: `📌 ${project.title}`,
      bodyEn: `💡 ${actorName} added idea '${ideaTitle}' from Shared Thought Pad.`,
      url: `/?project=${projectId}`,
      projectId,
      tag: `space-to-mm-idea-${ideaId}`,
    });
    res.status(201).json({ mode: 'EXISTING_IDEA', projectId, ideaId });
    return;
  }

  if (mode === 'EXISTING_ENTRY') {
    const entryType = ['INTENT', 'PROGRESS', 'DIALOGUE_ME'].includes(req.body?.entryType)
      ? req.body.entryType
      : 'INTENT';
    const entryContent = String(req.body?.content ?? thought.content).trim();

    const entryId = db.transaction(() => {
      const eRes = db
        .prepare(`
          INSERT INTO journal_entries (project_id, entry_type, content, entry_date, entry_time, author_id)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(projectId, entryType, entryContent, todayJst, timeJst, userId);
      const eid = Number(eRes.lastInsertRowid);
      db.prepare('UPDATE journal_projects SET last_activity_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
        nowJst,
        projectId
      );
      createCrossLink('THOUGHT', thoughtId, 'ENTRY', eid, {
        spaceId,
        projectId,
        createdBy: userId,
      });
      copyAttachmentRefs('THOUGHT', thoughtId, 'ENTRY', eid, userId);
      if (thought.status === 'NEW') {
        db.prepare(`UPDATE shared_thoughts SET status = 'DISCUSSING', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
          thoughtId
        );
      }
      return eid;
    })();

    const actorName = req.user!.name;
    const snippet = entryContent.length > 50 ? `${entryContent.slice(0, 49)}…` : entryContent;
    const summary = `${actorName}님이 생각을 마인드맵 '${project.title}' 타임라인 기록으로 연결했습니다.`;
    recordActivity(spaceId, userId, 'THOUGHT_TO_MINDMAP', 'THOUGHT', thoughtId, summary, { projectId, entryId });
    notifyMindmapProjectPeers(projectId, userId, {
      titleKo: `📌 ${project.title}`,
      bodyKo: `📝 ${actorName}님이 공유 메모장에서 기록을 추가했습니다: ${snippet}`,
      titleJa: `📌 ${project.title}`,
      bodyJa: `📝 ${actorName}さんが共有メモ帳から記録を追加しました：${snippet}`,
      titleEn: `📌 ${project.title}`,
      bodyEn: `📝 ${actorName} added a timeline entry from Shared Thought Pad: ${snippet}`,
      url: `/?project=${projectId}`,
      projectId,
      tag: `space-to-mm-entry-${entryId}`,
    });
    res.status(201).json({ mode: 'EXISTING_ENTRY', projectId, entryId });
    return;
  }

  res.status(400).json({ error: '지원하지 않는 마인드맵 연동 방식입니다.' });
});

// 6B. Mindmap (Project / Idea / Entry) -> Shared Thought Pad
router.post('/from-mindmap/thought', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.body?.spaceId);
  const projectId = Number(req.body?.projectId);
  const sourceType = req.body?.sourceType as CrossEntityType;
  const sourceId = Number(req.body?.sourceId);

  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '선택한 공유 스페이스에 접근 권한이 없습니다.' });
    return;
  }
  if (!['PROJECT', 'IDEA', 'ENTRY'].includes(sourceType) || !Number.isInteger(sourceId) || sourceId <= 0) {
    res.status(400).json({ error: '원본 마인드맵 항목 정보가 올바르지 않습니다.' });
    return;
  }
  if (!userCanAccessMindmapProject(projectId, userId)) {
    res.status(403).json({ error: '원본 마인드맵 프로젝트에 접근 권한이 없습니다.' });
    return;
  }

  const title = String(req.body?.title || '').trim();
  const content = String(req.body?.content || '').trim();
  const sourceAttachments = getAttachmentsForEntity(sourceType, sourceId);
  const tags = Array.isArray(req.body?.tags)
    ? Array.from(new Set(req.body.tags.map((t: unknown) => String(t || '').trim().replace(/^#/, '')).filter(Boolean))).slice(0, 8)
    : [];

  if (!content && sourceAttachments.length === 0) {
    res.status(400).json({ error: '공유 메모장에 보낼 내용 또는 첨부파일이 필요합니다.' });
    return;
  }

  const incomingType = normalizeThoughtType(req.body?.thought_type, sourceType === 'IDEA' ? 'IDEA' : 'NOTE');
  const thoughtId = db.transaction(() => {
    const tRes = db
      .prepare(`
        INSERT INTO shared_thoughts (space_id, thought_type, title, content, tags_json, status, author_id, updated_by)
        VALUES (?, ?, ?, ?, ?, 'NEW', ?, ?)
      `)
      .run(spaceId, incomingType, title, content, JSON.stringify(tags), userId, userId);
    const tid = Number(tRes.lastInsertRowid);
    createCrossLink(sourceType, sourceId, 'THOUGHT', tid, {
      spaceId,
      projectId,
      createdBy: userId,
    });
    copyAttachmentRefs(sourceType, sourceId, 'THOUGHT', tid, userId);
    return tid;
  })();

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 메모장';
  const actorName = req.user!.name;
  const attSummary = buildAttachmentPushSummary(sourceAttachments);
  const labelKo = title || (content ? content.slice(0, 32) : attSummary.ko);
  const labelJa = title || (content ? content.slice(0, 32) : attSummary.ja);
  const labelEn = title || (content ? content.slice(0, 32) : attSummary.en);
  const summary = `${actorName}님이 마인드맵에서 생각을 공유했습니다: "${labelKo}"`;
  recordActivity(spaceId, userId, 'THOUGHT_CREATED', 'THOUGHT', thoughtId, summary, { projectId });
  notifySpacePeers(spaceId, userId, {
    titleKo: `💡 ${spaceName}`,
    bodyKo: summary,
    titleJa: `💡 ${spaceName}`,
    bodyJa: `${actorName}さんがマインドマップからメモを共有しました：「${labelJa}」`,
    titleEn: `💡 ${spaceName}`,
    bodyEn: `${actorName} shared a thought from Mindmap: "${labelEn}"`,
    url: `/?tab=thoughts&space=${spaceId}&thought=${thoughtId}`,
    tag: `mm-to-thought-${thoughtId}`,
  });

  const created = db
    .prepare(`
      SELECT t.*, au.name as author_name, uu.name as updated_by_name
      FROM shared_thoughts t
      INNER JOIN users au ON au.id = t.author_id
      LEFT JOIN users uu ON uu.id = t.updated_by
      WHERE t.id = ?
    `)
    .get(thoughtId);

  res.status(201).json({ thought: hydrateThoughtRows([created], userId)[0] });
});

// 6C. Mindmap (Project / Idea / Entry) -> Shared Calendar Event
router.post('/from-mindmap/event', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.body?.spaceId);
  const projectId = Number(req.body?.projectId);
  const sourceType = req.body?.sourceType as CrossEntityType;
  const sourceId = Number(req.body?.sourceId);

  if (!getMembership(spaceId, userId)) {
    res.status(403).json({ error: '선택한 공유 스페이스에 접근 권한이 없습니다.' });
    return;
  }
  if (!['PROJECT', 'IDEA', 'ENTRY'].includes(sourceType) || !Number.isInteger(sourceId) || sourceId <= 0) {
    res.status(400).json({ error: '원본 마인드맵 항목 정보가 올바르지 않습니다.' });
    return;
  }
  if (!userCanAccessMindmapProject(projectId, userId)) {
    res.status(403).json({ error: '원본 마인드맵 프로젝트에 접근 권한이 없습니다.' });
    return;
  }

  const title = String(req.body?.title || '').trim();
  const startDate = String(req.body?.start_date || '').trim();
  if (!title || !isValidYmd(startDate)) {
    res.status(400).json({ error: '일정 제목과 날짜(YYYY-MM-DD)를 입력해 주세요.' });
    return;
  }

  const endDateRaw = isValidYmd(req.body?.end_date) ? String(req.body.end_date).trim() : startDate;
  const endDate = endDateRaw < startDate ? startDate : endDateRaw;
  const isAllDay = req.body?.is_all_day !== false ? 1 : 0;
  const startTime = isAllDay ? null : normalizeTime(req.body?.start_time) || '10:00';
  const endTime = isAllDay ? null : normalizeTime(req.body?.end_time) || startTime;
  const labelKey = String(req.body?.label_key || 'sky').trim();
  const color = String(req.body?.color || '#0369A1').trim();
  const textColor = String(req.body?.text_color || '#FFFFFF').trim() || '#FFFFFF';
  const description = String(req.body?.description || '').trim();
  const location = String(req.body?.location || '').trim();
  const isTodo = req.body?.is_todo ? 1 : 0;
  const confirmImmediately = isTodo ? true : req.body?.confirmImmediately !== false;
  const eventStatus = confirmImmediately ? 'CONFIRMED' : 'PROPOSED';
  const todoCompletionMode = normalizeTodoCompletionMode(req.body?.todo_completion_mode);
  const todoNagIntervalMinutes = isTodo
    ? normalizeTodoNagInterval(req.body?.todo_nag_interval_minutes)
    : null;
  const todoNagIgnoreQuietHours = isTodo && req.body?.todo_nag_ignore_quiet_hours ? 1 : 0;
  const attendeeIds = Array.isArray(req.body?.attendee_ids)
    ? filterValidSpaceAttendees(spaceId, parseAttendeeIds(req.body.attendee_ids))
    : filterValidSpaceAttendees(spaceId, getMindmapProjectMemberIds(projectId));

  const mindmapEventReminders = parseIncomingEventReminders(req.body);
  const incomingChecklist = sanitizeIncomingChecklistItems(req.body?.todo_checklist_items);
  const eventId = db.transaction(() => {
    const eRes = db
      .prepare(`
        INSERT INTO calendar_events (
          space_id, title, description, start_date, end_date, start_time, end_time,
          is_all_day, label_key, color, text_color, location, attendee_ids_json, recurrence_type,
          reminder_minutes, reminders_json, event_status,
          is_todo, todo_completion_mode, todo_nag_interval_minutes, todo_nag_ignore_quiet_hours,
          created_by, updated_by
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NONE', ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        spaceId,
        title,
        description,
        startDate,
        endDate,
        startTime,
        endTime,
        isAllDay,
        labelKey,
        color,
        textColor,
        location,
        JSON.stringify(attendeeIds),
        mindmapEventReminders.legacyMinutes,
        mindmapEventReminders.remindersJson,
        eventStatus,
        isTodo,
        todoCompletionMode,
        todoNagIntervalMinutes,
        todoNagIgnoreQuietHours,
        userId,
        userId
      );
    const eid = Number(eRes.lastInsertRowid);

    if (isTodo && incomingChecklist && incomingChecklist.length > 0) {
      syncTodoChecklistItemsForEvent(eid, incomingChecklist, userId);
    }

    db.prepare(`
      INSERT INTO calendar_event_comments (event_id, author_id, is_system, content)
      VALUES (?, ?, 1, ?)
    `).run(
      eid,
      userId,
      isTodo
        ? `${req.user!.name}님이 프로젝트 마인드맵에서 할 일 일정으로 등록했습니다.`
        : confirmImmediately
          ? `${req.user!.name}님이 프로젝트 마인드맵에서 이 일정을 등록했습니다.`
          : `${req.user!.name}님이 프로젝트 마인드맵에서 이 날짜를 제안했습니다.`
    );

    if (!confirmImmediately) {
      db.prepare(`
        INSERT OR REPLACE INTO calendar_event_votes (event_id, user_id, vote)
        VALUES (?, ?, 'AVAILABLE')
      `).run(eid, userId);
    }

    createCrossLink(sourceType, sourceId, 'EVENT', eid, {
      spaceId,
      projectId,
      createdBy: userId,
    });
    copyAttachmentRefs(sourceType, sourceId, 'EVENT', eid, userId);
    return eid;
  })();

  const space = getSpaceById(spaceId);
  const spaceName = space?.name || '공유 캘린더';
  const actorName = req.user!.name;
  const summary = isTodo
    ? `${actorName}님이 마인드맵에서 '${title}' (${startDate})을 할 일 일정으로 공유 캘린더에 연결했습니다.`
    : `${actorName}님이 마인드맵에서 '${title}' (${startDate}) 일정을 공유 캘린더에 연결했습니다.`;
  recordActivity(
    spaceId,
    userId,
    confirmImmediately ? 'EVENT_CREATED' : 'EVENT_PROPOSED',
    'EVENT',
    eventId,
    summary,
    { startDate, projectId, isTodo: Boolean(isTodo) }
  );
  notifyEventAttendees(spaceId, attendeeIds, userId, {
    titleKo: `📅 ${spaceName}`,
    bodyKo: summary,
    titleJa: `📅 ${spaceName}`,
    bodyJa: isTodo
      ? `${actorName}さんがマインドマップから「${title}」(${startDate})をToDo予定として共有カレンダーに連携しました。`
      : `${actorName}さんがマインドマップから「${title}」(${startDate})を共有カレンダーに連携しました。`,
    titleEn: `📅 ${spaceName}`,
    bodyEn: isTodo
      ? `${actorName} linked '${title}' (${startDate}) from Mindmap as a Todo event.`
      : `${actorName} linked '${title}' (${startDate}) from Mindmap to Shared Calendar.`,
    url: `/?tab=calendar&space=${spaceId}&event=${eventId}`,
    tag: `mm-to-ev-${eventId}`,
  });

  const created = db
    .prepare(`SELECT e.*, u.name as creator_name FROM calendar_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?`)
    .get(eventId);

  res.status(201).json({ event: hydrateEventRows([created])[0] });
});

// 6D. Query all Space (Thought / Calendar) links for a Mindmap Project and its Ideas/Entries
router.get('/links/project/:projectId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const projectId = Number(req.params.projectId);
  if (!Number.isInteger(projectId) || projectId <= 0 || !userCanAccessMindmapProject(projectId, userId)) {
    res.status(403).json({ error: '접근 권한이 없습니다.' });
    return;
  }

  const memberSpaceIds = new Set(
    (
      db.prepare('SELECT space_id FROM collab_space_members WHERE user_id = ?').all(userId) as Array<{
        space_id: number;
      }>
    ).map((r) => Number(r.space_id))
  );

  const filterAccessible = (links: ReturnType<typeof getHydratedCrossLinks>) =>
    links.filter((l) => !l.space_id || memberSpaceIds.has(Number(l.space_id)));

  const projectLinks = filterAccessible(getHydratedCrossLinks('PROJECT', projectId, ['THOUGHT', 'EVENT']));

  const ideaRows = db.prepare('SELECT id FROM journal_ideas WHERE project_id = ?').all(projectId) as Array<{
    id: number;
  }>;
  const ideaLinksById: Record<number, ReturnType<typeof getHydratedCrossLinks>> = {};
  for (const r of ideaRows) {
    const links = filterAccessible(getHydratedCrossLinks('IDEA', Number(r.id), ['THOUGHT', 'EVENT']));
    if (links.length > 0) ideaLinksById[Number(r.id)] = links;
  }

  const entryRows = db.prepare('SELECT id FROM journal_entries WHERE project_id = ?').all(projectId) as Array<{
    id: number;
  }>;
  const entryLinksById: Record<number, ReturnType<typeof getHydratedCrossLinks>> = {};
  for (const r of entryRows) {
    const links = filterAccessible(getHydratedCrossLinks('ENTRY', Number(r.id), ['THOUGHT', 'EVENT']));
    if (links.length > 0) entryLinksById[Number(r.id)] = links;
  }

  res.json({ projectLinks, ideaLinksById, entryLinksById });
});

// ==========================================
// 7. SHARED SPACE ANNIVERSARIES (SOLAR & KOREAN LUNAR)
// ==========================================
function hydrateAnniversaryRow(row: any): SpaceAnniversaryRecord {
  return {
    id: Number(row.id),
    space_id: Number(row.space_id),
    title: String(row.title || ''),
    memo: String(row.memo || ''),
    calendar_type: row.calendar_type === 'LUNAR' ? 'LUNAR' : 'SOLAR',
    base_date: String(row.base_date || ''),
    is_leap_month: Boolean(row.is_leap_month),
    is_recurring: Boolean(row.is_recurring),
    reminder_days: normalizeReminderDays(row.reminder_days_json),
    created_by: Number(row.created_by),
    creator_name: String(row.creator_name || ''),
    updated_by: row.updated_by ? Number(row.updated_by) : null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function validateAnniversaryPayload(raw: {
  title: unknown;
  memo: unknown;
  calendar_type: unknown;
  base_date: unknown;
  is_leap_month: unknown;
  is_recurring: unknown;
  reminder_days: unknown;
}):
  | {
      ok: true;
      data: {
        title: string;
        memo: string;
        calendar_type: AnniversaryCalendarType;
        base_date: string;
        is_leap_month: boolean;
        is_recurring: boolean;
        reminder_days: number[];
      };
    }
  | { ok: false; error: string } {
  const title = String(raw.title || '').trim();
  if (!title) {
    return { ok: false, error: '기념일 제목을 입력해 주세요.' };
  }
  if (title.length > 120) {
    return { ok: false, error: '기념일 제목은 120자 이내로 입력해 주세요.' };
  }

  const memo = String(raw.memo || '').trim().slice(0, 1000);
  const calendarType: AnniversaryCalendarType =
    String(raw.calendar_type || 'SOLAR').toUpperCase() === 'LUNAR' ? 'LUNAR' : 'SOLAR';
  const baseDate = String(raw.base_date || '').trim();
  const isLeapMonth = calendarType === 'LUNAR' ? Boolean(raw.is_leap_month) : false;
  const isRecurring = raw.is_recurring === undefined ? true : Boolean(raw.is_recurring);
  if (Array.isArray(raw.reminder_days)) {
    for (const item of raw.reminder_days) {
      const n = Number(item);
      if (
        !Number.isInteger(n) ||
        n < MIN_ANNIVERSARY_REMINDER_DAYS ||
        n > MAX_ANNIVERSARY_REMINDER_DAYS
      ) {
        return {
          ok: false,
          error: `알림 시점은 ${MIN_ANNIVERSARY_REMINDER_DAYS}~${MAX_ANNIVERSARY_REMINDER_DAYS}일 범위의 정수로 입력해 주세요.`,
        };
      }
    }
    if (new Set(raw.reminder_days.map((v) => Number(v))).size > MAX_ANNIVERSARY_REMINDER_COUNT) {
      return {
        ok: false,
        error: `웹 푸시 알림 시점은 최대 ${MAX_ANNIVERSARY_REMINDER_COUNT}개까지 설정할 수 있습니다.`,
      };
    }
  }
  const reminderDays = normalizeReminderDays(raw.reminder_days);

  if (calendarType === 'SOLAR') {
    if (!isValidGregorianYmd(baseDate)) {
      return { ok: false, error: '올바른 양력 날짜(YYYY-MM-DD)를 입력해 주세요.' };
    }
  } else {
    if (!isValidKoreanLunarYmd(baseDate)) {
      return { ok: false, error: '올바른 한국 음력 날짜(1391~2050년, 1~12월, 1~30일)를 입력해 주세요.' };
    }
    const resolved = resolveBaseSolarDate({
      calendar_type: 'LUNAR',
      base_date: baseDate,
      is_leap_month: isLeapMonth,
    });
    if (!resolved) {
      return { ok: false, error: '해당 음력 날짜를 양력으로 변환할 수 없습니다. 지원 범위(1391~2050년)를 확인해 주세요.' };
    }
  }

  return {
    ok: true,
    data: {
      title,
      memo,
      calendar_type: calendarType,
      base_date: baseDate,
      is_leap_month: isLeapMonth,
      is_recurring: isRecurring,
      reminder_days: reminderDays,
    },
  };
}

router.get('/all/anniversaries', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const memberships = getUserMemberships(userId);
  if (memberships.length === 0) {
    res.json({ anniversaries: [] });
    return;
  }

  const spaceIds = memberships.map((m) => Number(m.space_id));
  const placeholders = spaceIds.map(() => '?').join(',');

  const rows = db
    .prepare(`
      SELECT a.*, u.name as creator_name
      FROM space_anniversaries a
      LEFT JOIN users u ON u.id = a.created_by
      WHERE a.space_id IN (${placeholders})
      ORDER BY a.id ASC
    `)
    .all(...spaceIds) as any[];

  res.json({ anniversaries: rows.map(hydrateAnniversaryRow) });
});

router.get('/:spaceId/anniversaries', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  if (!Number.isInteger(spaceId) || spaceId <= 0 || !getMembership(spaceId, userId)) {
    res.status(403).json({ error: '이 스페이스에 접근 권한이 없습니다.' });
    return;
  }

  const rows = db
    .prepare(`
      SELECT a.*, u.name as creator_name
      FROM space_anniversaries a
      LEFT JOIN users u ON u.id = a.created_by
      WHERE a.space_id = ?
      ORDER BY a.id ASC
    `)
    .all(spaceId) as any[];

  res.json({ anniversaries: rows.map(hydrateAnniversaryRow) });
});

router.post('/:spaceId/anniversaries', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  if (!Number.isInteger(spaceId) || spaceId <= 0 || !getMembership(spaceId, userId)) {
    res.status(403).json({ error: '이 스페이스에 접근 권한이 없습니다.' });
    return;
  }

  const validated = validateAnniversaryPayload({
    title: req.body?.title,
    memo: req.body?.memo,
    calendar_type: req.body?.calendar_type,
    base_date: req.body?.base_date,
    is_leap_month: req.body?.is_leap_month,
    is_recurring: req.body?.is_recurring,
    reminder_days: req.body?.reminder_days,
  });

  if (!validated.ok) {
    res.status(400).json({ error: validated.error });
    return;
  }

  const { title, memo, calendar_type, base_date, is_leap_month, is_recurring, reminder_days } = validated.data;

  const insertRes = db
    .prepare(`
      INSERT INTO space_anniversaries (
        space_id, title, memo, calendar_type, base_date, is_leap_month, is_recurring,
        reminder_days_json, created_by, updated_by
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      spaceId,
      title,
      memo,
      calendar_type,
      base_date,
      is_leap_month ? 1 : 0,
      is_recurring ? 1 : 0,
      JSON.stringify(reminder_days),
      userId,
      userId
    );

  const annId = Number(insertRes.lastInsertRowid);
  const actorName = req.user!.name;
  const calLabel = calendar_type === 'LUNAR' ? (is_leap_month ? '음력 윤달' : '음력') : '양력';
  recordActivity(
    spaceId,
    userId,
    'ANNIVERSARY_CREATED',
    'SPACE',
    annId,
    `${actorName}님이 기념일 '${title}' (${calLabel} ${base_date})을 등록했습니다.`,
    { actorName, title, baseDate: base_date, calendarType: calendar_type, isLeapMonth: is_leap_month, isRecurring: is_recurring }
  );

  const created = db
    .prepare(`SELECT a.*, u.name as creator_name FROM space_anniversaries a LEFT JOIN users u ON u.id = a.created_by WHERE a.id = ?`)
    .get(annId);

  res.status(201).json({ anniversary: hydrateAnniversaryRow(created) });
});

router.patch('/:spaceId/anniversaries/:anniversaryId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const anniversaryId = Number(req.params.anniversaryId);
  if (
    !Number.isInteger(spaceId) ||
    spaceId <= 0 ||
    !Number.isInteger(anniversaryId) ||
    anniversaryId <= 0 ||
    !getMembership(spaceId, userId)
  ) {
    res.status(403).json({ error: '이 스페이스에 접근 권한이 없습니다.' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM space_anniversaries WHERE id = ? AND space_id = ?')
    .get(anniversaryId, spaceId) as any;
  if (!existing) {
    res.status(404).json({ error: '기념일을 찾을 수 없습니다.' });
    return;
  }

  const validated = validateAnniversaryPayload({
    title: req.body?.title !== undefined ? req.body.title : existing.title,
    memo: req.body?.memo !== undefined ? req.body.memo : existing.memo,
    calendar_type: req.body?.calendar_type !== undefined ? req.body.calendar_type : existing.calendar_type,
    base_date: req.body?.base_date !== undefined ? req.body.base_date : existing.base_date,
    is_leap_month: req.body?.is_leap_month !== undefined ? req.body.is_leap_month : Boolean(existing.is_leap_month),
    is_recurring: req.body?.is_recurring !== undefined ? req.body.is_recurring : Boolean(existing.is_recurring),
    reminder_days:
      req.body?.reminder_days !== undefined
        ? req.body.reminder_days
        : normalizeReminderDays(existing.reminder_days_json),
  });

  if (!validated.ok) {
    res.status(400).json({ error: validated.error });
    return;
  }

  const { title, memo, calendar_type, base_date, is_leap_month, is_recurring, reminder_days } = validated.data;

  db.prepare(`
    UPDATE space_anniversaries
    SET title = ?, memo = ?, calendar_type = ?, base_date = ?, is_leap_month = ?, is_recurring = ?,
        reminder_days_json = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND space_id = ?
  `).run(
    title,
    memo,
    calendar_type,
    base_date,
    is_leap_month ? 1 : 0,
    is_recurring ? 1 : 0,
    JSON.stringify(reminder_days),
    userId,
    anniversaryId,
    spaceId
  );

  const actorName = req.user!.name;
  const calLabel = calendar_type === 'LUNAR' ? (is_leap_month ? '음력 윤달' : '음력') : '양력';
  recordActivity(
    spaceId,
    userId,
    'ANNIVERSARY_UPDATED',
    'SPACE',
    anniversaryId,
    `${actorName}님이 기념일 '${title}' (${calLabel} ${base_date})을 수정했습니다.`,
    { actorName, title, baseDate: base_date, calendarType: calendar_type, isLeapMonth: is_leap_month, isRecurring: is_recurring }
  );

  const updated = db
    .prepare(`SELECT a.*, u.name as creator_name FROM space_anniversaries a LEFT JOIN users u ON u.id = a.created_by WHERE a.id = ?`)
    .get(anniversaryId);

  res.json({ anniversary: hydrateAnniversaryRow(updated) });
});

router.delete('/:spaceId/anniversaries/:anniversaryId', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  const anniversaryId = Number(req.params.anniversaryId);
  if (
    !Number.isInteger(spaceId) ||
    spaceId <= 0 ||
    !Number.isInteger(anniversaryId) ||
    anniversaryId <= 0 ||
    !getMembership(spaceId, userId)
  ) {
    res.status(403).json({ error: '이 스페이스에 접근 권한이 없습니다.' });
    return;
  }

  const existing = db
    .prepare('SELECT id, title FROM space_anniversaries WHERE id = ? AND space_id = ?')
    .get(anniversaryId, spaceId) as { id: number; title: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: '기념일을 찾을 수 없습니다.' });
    return;
  }

  db.prepare('DELETE FROM space_anniversaries WHERE id = ? AND space_id = ?').run(anniversaryId, spaceId);

  const actorName = req.user!.name;
  recordActivity(
    spaceId,
    userId,
    'ANNIVERSARY_DELETED',
    'SPACE',
    anniversaryId,
    `${actorName}님이 기념일 '${existing.title}'을 삭제했습니다.`,
    { actorName, title: existing.title }
  );

  res.json({ ok: true });
});

// Read-only NYGC synced shifts across all member spaces where shift sync is enabled
router.get('/all/synced-shifts', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const memberships = getUserMemberships(userId);
  const byDate = new Map<string, { work_date: string; shift_type: string; secondary_shift_type?: string | null }>();
  let anyEnabled = false;

  for (const m of memberships) {
    const data = getSyncedShiftsForSpace(Number(m.space_id), req.query.startDate, req.query.endDate);
    if (data?.enabled) {
      anyEnabled = true;
      for (const row of data.shifts || []) {
        if (row?.work_date && !byDate.has(row.work_date)) {
          byDate.set(row.work_date, row);
        }
      }
    }
  }

  res.json({
    enabled: anyEnabled,
    shifts: Array.from(byDate.values()).sort((a, b) => a.work_date.localeCompare(b.work_date)),
  });
});

// Read-only NYGC synced shifts for members of an enabled shared space (returns ONLY work_date, shift_type, secondary_shift_type)
router.get('/:spaceId/synced-shifts', (req: Request, res: Response) => {
  const userId = req.user!.id;
  const spaceId = Number(req.params.spaceId);
  if (!Number.isInteger(spaceId) || spaceId <= 0 || !getMembership(spaceId, userId)) {
    res.status(403).json({ error: '이 스페이스에 접근 권한이 없습니다.' });
    return;
  }

  const data = getSyncedShiftsForSpace(spaceId, req.query.startDate, req.query.endDate);
  res.json(data);
});

export default router;
