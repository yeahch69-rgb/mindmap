import { db } from '../db/database.js';
import { getAttachmentsForEntities, getAttachmentsForEntity, SharedAttachmentDto } from '../services/sharedAttachments.js';
import { isProjectMemberOrOwner } from './linkedSpaceSync.js';
import { broadcastSpaceUpdate } from './spaceRealtime.js';

export const DEFAULT_PROJECT_EMOJI = '📌';
const NEXT_STEP_TOPIC_MARKER = '__NEXT_STEP_TOPIC__';

export interface ProjectCalendarSyncMeta {
  source_kind: 'NEXT_ACTION' | 'ENTRY';
  project_id: number;
  project_title: string;
  project_emoji: string;
  project_color: string;
  entry_id: number | null;
  entry_type: 'DIALOGUE_ME' | 'DIALOGUE_THEM' | 'INTENT' | 'PROGRESS' | null;
  speaker_name: string | null;
  author_id: number | null;
  author_name: string;
  due_date: string;
  due_time: string | null;
  entry_date: string | null;
  entry_time: string | null;
  turn_state: string;
  intent_summary: string;
}

export interface ProjectCalendarSyncDetail extends ProjectCalendarSyncMeta {
  space_id: number;
  space_name: string;
  space_color: string;
  content: string;
  creator_name: string;
  created_at: string | null;
  attachments: SharedAttachmentDto[];
}

export function normalizeProjectEmoji(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_PROJECT_EMOJI;
  const cleaned = raw.replace(/[\r\n\t\u0000-\u001F\u007F]/g, '').trim();
  if (!cleaned) return DEFAULT_PROJECT_EMOJI;

  try {
    if (typeof Intl !== 'undefined' && typeof (Intl as any).Segmenter === 'function') {
      const seg = new (Intl as any).Segmenter('en', { granularity: 'grapheme' });
      for (const part of seg.segment(cleaned)) {
        const g = String(part?.segment || '').trim();
        if (g) {
          return g.length <= 16 ? g : DEFAULT_PROJECT_EMOJI;
        }
      }
    }
  } catch {
    // Fallback below
  }

  const firstChar = Array.from(cleaned).find((ch) => ch.trim().length > 0);
  return firstChar && firstChar.length <= 16 ? firstChar : DEFAULT_PROJECT_EMOJI;
}

function isValidYmd(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

function normalizeTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d{2}:\d{2}$/.test(trimmed)) return null;
  const [h, m] = trimmed.split(':').map(Number);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return trimmed;
}

function cleanTopicTitle(raw: unknown): string {
  return String(raw || '')
    .replace(/^💡\s*→\s*Next Step:\s*/i, '')
    .replace(/^🎯\s*(?:\[[^\]]+\]\s*)?/, '')
    .trim();
}

function splitBarTitleAndDescription(rawContent: string): { title: string; description: string } {
  const normalized = String(rawContent || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return { title: '', description: '' };
  const lines = normalized.split('\n');
  const firstNonEmptyIdx = lines.findIndex((line) => line.trim().length > 0);
  if (firstNonEmptyIdx === -1) return { title: normalized, description: '' };
  const title = lines[firstNonEmptyIdx].trim();
  const rest = lines
    .slice(firstNonEmptyIdx + 1)
    .join('\n')
    .trim();
  return { title, description: rest };
}

function computeContrastTextColor(hexColor: string): string {
  const match = String(hexColor || '')
    .trim()
    .match(/^#([0-9a-fA-F]{6})$/);
  if (!match) return '#FFFFFF';
  const hex = match[1];
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.72 ? '#111827' : '#FFFFFF';
}

function mergeUniqueAttachments(
  ...lists: Array<SharedAttachmentDto[] | undefined>
): SharedAttachmentDto[] {
  const seen = new Set<number>();
  const merged: SharedAttachmentDto[] = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const att of list) {
      if (!att || seen.has(att.id)) continue;
      seen.add(att.id);
      merged.push(att);
    }
  }
  return merged;
}

export function broadcastLinkedSpaceProjectUpdate(
  spaceId: number | null | undefined,
  payload: Record<string, unknown> = {}
): void {
  const sid = Number(spaceId || 0);
  if (!Number.isInteger(sid) || sid <= 0) return;
  broadcastSpaceUpdate(sid, 'PROJECT_DEADLINE_UPDATED', payload);
}

export function broadcastLinkedSpaceForProjectId(
  projectId: number | null | undefined,
  payload: Record<string, unknown> = {}
): void {
  const pid = Number(projectId || 0);
  if (!Number.isInteger(pid) || pid <= 0) return;
  const row = db
    .prepare('SELECT linked_space_id FROM journal_projects WHERE id = ?')
    .get(pid) as { linked_space_id: number | null } | undefined;
  if (row?.linked_space_id) {
    broadcastLinkedSpaceProjectUpdate(Number(row.linked_space_id), { projectId: pid, ...payload });
  }
}

/**
 * Builds virtual Shared Calendar event items for active COLLAB projects linked to `spaceIds`
 * that `userId` strictly has project membership/ownership for.
 */
export function buildAutoSyncedProjectEventsForSpaces(spaceIds: number[], userId: number): any[] {
  const cleanSpaceIds = Array.from(
    new Set(spaceIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))
  );
  if (cleanSpaceIds.length === 0) return [];

  const spacePh = cleanSpaceIds.map(() => '?').join(',');
  const candidateProjects = db
    .prepare(`
      SELECT p.*, u.name as creator_name
      FROM journal_projects p
      LEFT JOIN users u ON u.id = p.created_by
      WHERE p.linked_space_id IN (${spacePh})
        AND p.mode = 'COLLAB'
        AND p.turn_state NOT IN ('DONE', 'HOLD')
      ORDER BY p.id ASC
    `)
    .all(...cleanSpaceIds) as any[];

  const eligibleProjects = candidateProjects.filter((p) =>
    isProjectMemberOrOwner(Number(p.id), Number(p.created_by), userId)
  );
  if (eligibleProjects.length === 0) return [];

  const projectIds = eligibleProjects.map((p) => Number(p.id));
  const projPh = projectIds.map(() => '?').join(',');

  const openDueEntries = db
    .prepare(`
      SELECT e.*, u.name as author_name
      FROM journal_entries e
      LEFT JOIN users u ON u.id = e.author_id
      WHERE e.project_id IN (${projPh})
        AND e.due_date IS NOT NULL
        AND TRIM(e.due_date) != ''
        AND e.entry_type != 'PROGRESS'
        AND NOT EXISTS (
          SELECT 1 FROM journal_entries comp
          WHERE comp.project_id = e.project_id
            AND comp.entry_type = 'PROGRESS'
            AND comp.completed_target_type = 'ENTRY'
            AND comp.completed_target_id = e.id
        )
      ORDER BY e.due_date ASC, COALESCE(e.due_time, '00:00') ASC, e.id ASC
    `)
    .all(...projectIds) as any[];

  const topicRows = db
    .prepare(`
      SELECT e.id, e.project_id, e.content, e.due_date, e.entry_date, e.entry_time, e.author_id, e.created_at,
             u.name as author_name,
             EXISTS (
               SELECT 1 FROM journal_entries comp
               WHERE comp.project_id = e.project_id
                 AND comp.entry_type = 'PROGRESS'
                 AND comp.completed_target_type = 'ENTRY'
                 AND comp.completed_target_id = e.id
             ) as is_completed
      FROM journal_entries e
      LEFT JOIN users u ON u.id = e.author_id
      WHERE e.project_id IN (${projPh})
        AND (e.speaker_name = ? OR e.content LIKE '💡 → Next Step:%')
      ORDER BY e.id DESC
    `)
    .all(...projectIds, NEXT_STEP_TOPIC_MARKER) as any[];

  const topicsByProject = new Map<number, any[]>();
  for (const row of topicRows) {
    const pid = Number(row.project_id);
    const list = topicsByProject.get(pid) || [];
    list.push(row);
    topicsByProject.set(pid, list);
  }

  // Manual cross-links to non-cancelled calendar events in the same spaces (mindmap uses calendar_events)
  const manualEntryLinks = db
    .prepare(`
      SELECT DISTINCT
        CASE WHEN l.source_type = 'ENTRY' THEN l.source_id ELSE l.target_id END as entry_id,
        ev.space_id as space_id
      FROM cross_entity_links l
      INNER JOIN calendar_events ev
        ON ev.id = CASE WHEN l.source_type = 'EVENT' THEN l.source_id ELSE l.target_id END
      WHERE (
        (l.source_type = 'ENTRY' AND l.target_type = 'EVENT')
        OR (l.source_type = 'EVENT' AND l.target_type = 'ENTRY')
      )
        AND ev.event_status != 'CANCELLED'
        AND ev.space_id IN (${spacePh})
    `)
    .all(...cleanSpaceIds) as Array<{ entry_id: number; space_id: number }>;

  const manuallyLinkedEntrySpacePairs = new Set<string>(
    manualEntryLinks.map((r) => `${Number(r.entry_id)}:${Number(r.space_id)}`)
  );

  const manualProjectLinks = db
    .prepare(`
      SELECT DISTINCT
        CASE WHEN l.source_type = 'PROJECT' THEN l.source_id ELSE l.target_id END as project_id,
        ev.space_id as space_id,
        ev.start_date as start_date,
        ev.title as title
      FROM cross_entity_links l
      INNER JOIN calendar_events ev
        ON ev.id = CASE WHEN l.source_type = 'EVENT' THEN l.source_id ELSE l.target_id END
      WHERE (
        (l.source_type = 'PROJECT' AND l.target_type = 'EVENT')
        OR (l.source_type = 'EVENT' AND l.target_type = 'PROJECT')
      )
        AND ev.event_status != 'CANCELLED'
        AND ev.space_id IN (${spacePh})
    `)
    .all(...cleanSpaceIds) as Array<{
    project_id: number;
    space_id: number;
    start_date: string;
    title: string;
  }>;

  const manualProjectEventsByProjectSpace = new Map<string, Array<{ start_date: string; title: string }>>();
  for (const r of manualProjectLinks) {
    const key = `${Number(r.project_id)}:${Number(r.space_id)}`;
    const list = manualProjectEventsByProjectSpace.get(key) || [];
    list.push({ start_date: String(r.start_date || ''), title: String(r.title || '').trim() });
    manualProjectEventsByProjectSpace.set(key, list);
  }

  const entryIdsForAttachments = Array.from(
    new Set([
      ...openDueEntries.map((e) => Number(e.id)),
      ...topicRows.map((t) => Number(t.id)),
    ])
  ).filter((id) => id > 0);
  const attachmentsByEntry = getAttachmentsForEntities('ENTRY', entryIdsForAttachments);
  const attachmentsByProject = getAttachmentsForEntities('PROJECT', projectIds);

  const entriesByProject = new Map<number, any[]>();
  for (const e of openDueEntries) {
    const pid = Number(e.project_id);
    const list = entriesByProject.get(pid) || [];
    list.push(e);
    entriesByProject.set(pid, list);
  }

  const results: any[] = [];

  for (const p of eligibleProjects) {
    const projectId = Number(p.id);
    const spaceId = Number(p.linked_space_id);
    const projectEmoji = normalizeProjectEmoji(p.emoji);
    const projectColor = String(p.color || '#1B4D3E').trim() || '#1B4D3E';
    const textColor = computeContrastTextColor(projectColor);
    const projectTitle = String(p.title || '').trim();
    const projectIntent = String(p.intent_summary || '').trim();

    const pTopics = topicsByProject.get(projectId) || [];
    const nextActionClean = cleanTopicTitle(p.next_action);
    const nextActionDate = isValidYmd(p.next_action_date) ? p.next_action_date.trim() : null;

    const matchingTopicEntry = nextActionClean
      ? pTopics.find((t) => cleanTopicTitle(t.content) === nextActionClean) || null
      : null;

    // 1) Next Action
    if (nextActionClean && nextActionDate) {
      const topicCompleted = Boolean(matchingTopicEntry && Number(matchingTopicEntry.is_completed) === 1);
      const topicManuallyLinked = Boolean(
        matchingTopicEntry && manuallyLinkedEntrySpacePairs.has(`${Number(matchingTopicEntry.id)}:${spaceId}`)
      );
      const manualProjEvents = manualProjectEventsByProjectSpace.get(`${projectId}:${spaceId}`) || [];
      const projectManuallyLinkedSameDeadline = manualProjEvents.some(
        (me) =>
          me.start_date === nextActionDate &&
          (cleanTopicTitle(me.title) === nextActionClean || me.title === projectTitle)
      );

      if (!topicCompleted && !topicManuallyLinked && !projectManuallyLinkedSameDeadline) {
        const { title, description } = splitBarTitleAndDescription(nextActionClean);
        const mergedAttachments = mergeUniqueAttachments(
          matchingTopicEntry ? attachmentsByEntry[Number(matchingTopicEntry.id)] : undefined,
          attachmentsByProject[projectId]
        );
        const syncMeta: ProjectCalendarSyncMeta = {
          source_kind: 'NEXT_ACTION',
          project_id: projectId,
          project_title: projectTitle,
          project_emoji: projectEmoji,
          project_color: projectColor,
          entry_id: matchingTopicEntry ? Number(matchingTopicEntry.id) : null,
          entry_type: null,
          speaker_name: null,
          author_id: matchingTopicEntry?.author_id
            ? Number(matchingTopicEntry.author_id)
            : Number(p.created_by || 0) || null,
          author_name: matchingTopicEntry?.author_name || p.creator_name || '',
          due_date: nextActionDate,
          due_time: null,
          entry_date: matchingTopicEntry?.entry_date || null,
          entry_time: matchingTopicEntry?.entry_time || null,
          turn_state: p.turn_state || 'MY_TURN',
          intent_summary: projectIntent,
        };

        results.push({
          id: -(projectId * 2 - 1),
          space_id: spaceId,
          title,
          description,
          start_date: nextActionDate,
          end_date: nextActionDate,
          start_time: null,
          end_time: null,
          is_all_day: true,
          label_key: 'project_sync',
          color: projectColor,
          text_color: textColor,
          location: '',
          url: '',
          attendee_ids: [],
          recurrence_type: 'NONE',
          recurrence_until: null,
          reminder_minutes: null,
          reminders: [],
          event_status: 'CONFIRMED',
          linked_thought_id: null,
          linked_thought: null,
          created_by: Number(p.created_by || 0),
          creator_name: p.creator_name || '',
          updated_by: null,
          created_at: p.created_at || '',
          updated_at: p.updated_at || '',
          votes: [],
          comment_count: 0,
          total_log_count: 0,
          attachments: mergedAttachments,
          sub_events: [],
          sub_event_count: 0,
          sub_event_done_count: 0,
          mindmap_links: [],
          is_project_sync: true,
          project_sync: syncMeta,
        });
      }
    }

    // 2) Timeline Deadline Entries
    const pEntries = entriesByProject.get(projectId) || [];
    for (const e of pEntries) {
      const entryId = Number(e.id);
      if (matchingTopicEntry && Number(matchingTopicEntry.id) === entryId) {
        continue;
      }
      if (manuallyLinkedEntrySpacePairs.has(`${entryId}:${spaceId}`)) {
        continue;
      }
      const dueDate = isValidYmd(e.due_date) ? e.due_date.trim() : null;
      if (!dueDate) continue;

      const cleanContent = cleanTopicTitle(e.content);
      if (!cleanContent) continue;
      const { title, description } = splitBarTitleAndDescription(cleanContent);
      const dueTime = normalizeTime(e.due_time);
      const isAllDay = !dueTime;

      const syncMeta: ProjectCalendarSyncMeta = {
        source_kind: 'ENTRY',
        project_id: projectId,
        project_title: projectTitle,
        project_emoji: projectEmoji,
        project_color: projectColor,
        entry_id: entryId,
        entry_type: e.entry_type || 'INTENT',
        speaker_name:
          e.speaker_name && e.speaker_name !== NEXT_STEP_TOPIC_MARKER ? String(e.speaker_name) : null,
        author_id: e.author_id ? Number(e.author_id) : null,
        author_name: e.author_name || '',
        due_date: dueDate,
        due_time: dueTime,
        entry_date: e.entry_date || null,
        entry_time: e.entry_time || null,
        turn_state: p.turn_state || 'MY_TURN',
        intent_summary: projectIntent,
      };

      results.push({
        id: -(entryId * 2),
        space_id: spaceId,
        title,
        description,
        start_date: dueDate,
        end_date: dueDate,
        start_time: dueTime,
        end_time: null,
        is_all_day: isAllDay,
        label_key: 'project_sync',
        color: projectColor,
        text_color: textColor,
        location: '',
        url: '',
        attendee_ids: [],
        recurrence_type: 'NONE',
        recurrence_until: null,
        reminder_minutes: null,
        reminders: [],
        event_status: 'CONFIRMED',
        linked_thought_id: null,
        linked_thought: null,
        created_by: e.author_id ? Number(e.author_id) : 0,
        creator_name: e.author_name || '',
        updated_by: null,
        created_at: e.created_at || '',
        updated_at: e.created_at || '',
        votes: [],
        comment_count: 0,
        total_log_count: 0,
        attachments: attachmentsByEntry[entryId] || [],
        sub_events: [],
        sub_event_count: 0,
        sub_event_done_count: 0,
        mindmap_links: [],
        is_project_sync: true,
        project_sync: syncMeta,
      });
    }
  }

  return results;
}

export function sortMergedCalendarEvents(events: any[]): any[] {
  return [...events].sort((a, b) => {
    const dateCmp = String(a.start_date || '').localeCompare(String(b.start_date || ''));
    if (dateCmp !== 0) return dateCmp;
    const allDayA = a.is_all_day ? 0 : 1;
    const allDayB = b.is_all_day ? 0 : 1;
    if (allDayA !== allDayB) return allDayA - allDayB;
    const timeCmp = String(a.start_time || '00:00').localeCompare(String(b.start_time || '00:00'));
    if (timeCmp !== 0) return timeCmp;
    return Number(a.id) - Number(b.id);
  });
}

/**
 * Strictly permission-checked detail lookup for a single auto-synced project deadline item.
 */
export function getProjectCalendarSyncDetail(
  spaceId: number,
  sourceKind: 'next-action' | 'entry',
  targetId: number,
  userId: number
):
  | { ok: true; detail: ProjectCalendarSyncDetail }
  | { ok: false; status: number; error: string } {
  const space = db
    .prepare('SELECT id, name, color FROM collab_spaces WHERE id = ?')
    .get(spaceId) as { id: number; name: string; color: string } | undefined;
  if (!space) {
    return { ok: false, status: 404, error: '공유 스페이스를 찾을 수 없습니다.' };
  }

  if (sourceKind === 'next-action') {
    const project = db
      .prepare(`
        SELECT p.*, u.name as creator_name
        FROM journal_projects p
        LEFT JOIN users u ON u.id = p.created_by
        WHERE p.id = ?
      `)
      .get(targetId) as any;

    if (!project) {
      return { ok: false, status: 404, error: '연동된 마감 항목을 찾을 수 없습니다.' };
    }
    if (!isProjectMemberOrOwner(Number(project.id), Number(project.created_by), userId)) {
      return { ok: false, status: 403, error: '프로젝트 접근 권한이 없습니다.' };
    }
    if (
      Number(project.linked_space_id) !== spaceId ||
      project.mode !== 'COLLAB' ||
      project.turn_state === 'DONE' ||
      project.turn_state === 'HOLD'
    ) {
      return { ok: false, status: 404, error: '더 이상 공유 캘린더에 연동되지 않는 항목입니다.' };
    }

    const nextActionClean = cleanTopicTitle(project.next_action);
    const nextActionDate = isValidYmd(project.next_action_date) ? project.next_action_date.trim() : null;
    if (!nextActionClean || !nextActionDate) {
      return { ok: false, status: 404, error: '마감일이 지정된 다음 할 일이 없습니다.' };
    }

    const topicRows = db
      .prepare(`
        SELECT e.id, e.content, e.entry_date, e.entry_time, e.author_id, e.created_at,
               u.name as author_name,
               EXISTS (
                 SELECT 1 FROM journal_entries comp
                 WHERE comp.project_id = e.project_id
                   AND comp.entry_type = 'PROGRESS'
                   AND comp.completed_target_type = 'ENTRY'
                   AND comp.completed_target_id = e.id
               ) as is_completed
        FROM journal_entries e
        LEFT JOIN users u ON u.id = e.author_id
        WHERE e.project_id = ?
          AND (e.speaker_name = ? OR e.content LIKE '💡 → Next Step:%')
        ORDER BY e.id DESC
      `)
      .all(targetId, NEXT_STEP_TOPIC_MARKER) as any[];

    const matchingTopic = topicRows.find((t) => cleanTopicTitle(t.content) === nextActionClean) || null;
    if (matchingTopic && Number(matchingTopic.is_completed) === 1) {
      return { ok: false, status: 404, error: '이미 완료된 항목입니다.' };
    }

    const mergedAttachments = mergeUniqueAttachments(
      matchingTopic ? getAttachmentsForEntity('ENTRY', Number(matchingTopic.id)) : undefined,
      getAttachmentsForEntity('PROJECT', targetId)
    );

    return {
      ok: true,
      detail: {
        source_kind: 'NEXT_ACTION',
        space_id: spaceId,
        space_name: space.name || '',
        space_color: space.color || '#1B4D3E',
        project_id: Number(project.id),
        project_title: String(project.title || '').trim(),
        project_emoji: normalizeProjectEmoji(project.emoji),
        project_color: String(project.color || '#1B4D3E').trim() || '#1B4D3E',
        entry_id: matchingTopic ? Number(matchingTopic.id) : null,
        entry_type: null,
        speaker_name: null,
        author_id: matchingTopic?.author_id
          ? Number(matchingTopic.author_id)
          : Number(project.created_by || 0) || null,
        author_name: matchingTopic?.author_name || project.creator_name || '',
        creator_name: project.creator_name || '',
        content: nextActionClean,
        due_date: nextActionDate,
        due_time: null,
        entry_date: matchingTopic?.entry_date || null,
        entry_time: matchingTopic?.entry_time || null,
        created_at: matchingTopic?.created_at || project.updated_at || project.created_at || null,
        turn_state: project.turn_state || 'MY_TURN',
        intent_summary: String(project.intent_summary || '').trim(),
        attachments: mergedAttachments,
      },
    };
  }

  // sourceKind === 'entry'
  const entry = db
    .prepare(`
      SELECT e.*, u.name as author_name
      FROM journal_entries e
      LEFT JOIN users u ON u.id = e.author_id
      WHERE e.id = ?
    `)
    .get(targetId) as any;

  if (!entry) {
    return { ok: false, status: 404, error: '연동된 마감 기록을 찾을 수 없습니다.' };
  }

  const project = db
    .prepare(`
      SELECT p.*, u.name as creator_name
      FROM journal_projects p
      LEFT JOIN users u ON u.id = p.created_by
      WHERE p.id = ?
    `)
    .get(Number(entry.project_id)) as any;

  if (!project) {
    return { ok: false, status: 404, error: '연동된 프로젝트를 찾을 수 없습니다.' };
  }
  if (!isProjectMemberOrOwner(Number(project.id), Number(project.created_by), userId)) {
    return { ok: false, status: 403, error: '프로젝트 접근 권한이 없습니다.' };
  }
  if (
    Number(project.linked_space_id) !== spaceId ||
    project.mode !== 'COLLAB' ||
    project.turn_state === 'DONE' ||
    project.turn_state === 'HOLD'
  ) {
    return { ok: false, status: 404, error: '더 이상 공유 캘린더에 연동되지 않는 항목입니다.' };
  }

  const dueDate = isValidYmd(entry.due_date) ? entry.due_date.trim() : null;
  if (!dueDate || entry.entry_type === 'PROGRESS') {
    return { ok: false, status: 404, error: '마감일이 지정된 미완료 기록이 아닙니다.' };
  }

  const isCompleted = Boolean(
    db
      .prepare(`
        SELECT 1 FROM journal_entries
        WHERE project_id = ? AND entry_type = 'PROGRESS'
          AND completed_target_type = 'ENTRY' AND completed_target_id = ?
        LIMIT 1
      `)
      .get(Number(project.id), targetId)
  );
  if (isCompleted) {
    return { ok: false, status: 404, error: '이미 완료된 마감 기록입니다.' };
  }

  const attachments = getAttachmentsForEntity('ENTRY', targetId);

  return {
    ok: true,
    detail: {
      source_kind: 'ENTRY',
      space_id: spaceId,
      space_name: space.name || '',
      space_color: space.color || '#1B4D3E',
      project_id: Number(project.id),
      project_title: String(project.title || '').trim(),
      project_emoji: normalizeProjectEmoji(project.emoji),
      project_color: String(project.color || '#1B4D3E').trim() || '#1B4D3E',
      entry_id: Number(entry.id),
      entry_type: entry.entry_type || 'INTENT',
      speaker_name:
        entry.speaker_name && entry.speaker_name !== NEXT_STEP_TOPIC_MARKER
          ? String(entry.speaker_name)
          : null,
      author_id: entry.author_id ? Number(entry.author_id) : null,
      author_name: entry.author_name || '',
      creator_name: project.creator_name || '',
      content: cleanTopicTitle(entry.content),
      due_date: dueDate,
      due_time: normalizeTime(entry.due_time),
      entry_date: entry.entry_date || null,
      entry_time: entry.entry_time || null,
      created_at: entry.created_at || null,
      turn_state: project.turn_state || 'MY_TURN',
      intent_summary: String(project.intent_summary || '').trim(),
      attachments,
    },
  };
}
