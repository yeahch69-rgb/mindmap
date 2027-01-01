import type { SharedAttachment } from '../utils/sharedAttachments';
export type { SharedAttachment };

export type MainNavTab = 'mindmap' | 'calendar' | 'thoughts';
export type SpaceSelection = number | 'all';

export interface SpaceLabelPreset {
  key: string;
  color: string;
  name: string;
}

export interface SpaceMember {
  user_id: number;
  name: string;
  email: string;
  role: 'OWNER' | 'MEMBER';
  joined_at: string;
}

export type JoinRequestScope = 'PROJECT_ONLY' | 'SPACE_ONLY' | 'SPACE_AND_PROJECT';
export type JoinRequestApproverType = 'PROJECT_OWNER' | 'SPACE_OWNER';

export interface LinkedProjectSummary {
  id: number;
  title: string;
  color: string;
  emoji?: string;
  mode: string;
  created_by: number;
  owner_name?: string;
  is_member?: boolean;
}

export interface LinkableSpaceOption {
  id: number;
  name: string;
  color: string;
  is_personal: boolean;
  is_owner: boolean;
  member_count: number;
  linked_project_count: number;
}

export interface LinkableSpaceMemberItem {
  user_id: number;
  name: string;
  email: string;
  role: 'OWNER' | 'MEMBER';
  already_pending: boolean;
}

export interface CollabJoinRequest {
  id: number;
  project_id: number | null;
  project_title?: string | null;
  space_id: number | null;
  space_name?: string | null;
  target_user_id: number;
  target_user_name: string;
  target_user_email: string;
  invited_by_user_id: number | null;
  invited_by_name: string;
  source: 'PROJECT' | 'SPACE';
  scope: JoinRequestScope;
  approver_type: JoinRequestApproverType;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  can_resolve?: boolean;
  created_at: string;
}

export interface MyPendingJoinRequest {
  id: number;
  project_id: number | null;
  project_title: string | null;
  space_id: number | null;
  space_name: string | null;
  invited_by_name: string;
  source: 'PROJECT' | 'SPACE';
  scope?: JoinRequestScope;
  approver_type?: JoinRequestApproverType;
  created_at: string;
}

export interface CollabSpace {
  id: number;
  name: string;
  description: string;
  color: string;
  is_personal: boolean;
  linked_project_id?: number | null;
  linked_project?: LinkedProjectSummary | null;
  linked_projects?: LinkedProjectSummary[];
  managed_linked_projects?: LinkedProjectSummary[];
  linked_project_count?: number;
  pending_join_requests?: CollabJoinRequest[];
  pending_join_request_count?: number;
  invite_token: string | null;
  member_invite_token?: string | null;
  labels: SpaceLabelPreset[];
  created_by: number;
  my_role: 'OWNER' | 'MEMBER';
  unread_count: number;
  thought_count: number;
  proposed_event_count: number;
  members: SpaceMember[];
  created_at: string;
  updated_at: string;
}

export interface EventVote {
  event_id: number;
  user_id: number;
  vote: 'AVAILABLE' | 'UNAVAILABLE';
  user_name: string;
}

export interface LinkedThoughtSnippet {
  id: number;
  title: string;
  content: string;
  status: string;
}

export type CrossEntityType = 'THOUGHT' | 'EVENT' | 'PROJECT' | 'IDEA' | 'ENTRY';

export interface CrossLinkBadge {
  entity_type: CrossEntityType;
  entity_id: number;
  title: string;
  preview: string;
  space_id?: number;
  space_name?: string;
  project_id?: number;
  project_title?: string;
  start_date?: string;
  event_status?: string;
}

export type RecurrenceType = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type EventStatus = 'PROPOSED' | 'CONFIRMED' | 'CANCELLED';
export type TodoCompletionMode = 'SHARED' | 'INDIVIDUAL';
export type TodoSnoozePreset = '10m' | '30m' | '60m' | 'tomorrow_9am';

export interface TodoSnoozeRequest {
  preset?: TodoSnoozePreset;
  minutes?: number;
  until?: string; // "YYYY-MM-DD HH:mm" (JST)
}

export interface TodoCompletionRecord {
  occurrence_date: string;
  user_id: number;
  user_name: string;
  completed_at: string;
}

export interface TodoSnoozeRecord {
  occurrence_date: string;
  snoozed_until: string;
}

export interface DueTodoAlarmItem {
  event_id: number;
  space_id: number;
  space_name: string;
  space_color: string;
  title: string;
  description: string;
  color: string;
  occurrence_date: string;
  deadline_date: string;
  deadline_time: string;
  overdue_minutes: number;
  recurrence_type: RecurrenceType;
  todo_completion_mode: TodoCompletionMode;
  todo_nag_interval_minutes: number;
  todo_nag_ignore_quiet_hours: boolean;
  nag_count: number;
  last_nag_at: string | null;
}

export type AnniversaryCalendarType = 'SOLAR' | 'LUNAR';

export interface SpaceAnniversary {
  id: number;
  space_id: number;
  title: string;
  memo: string;
  calendar_type: AnniversaryCalendarType;
  base_date: string; // YYYY-MM-DD (Gregorian if SOLAR, Korean Lunar if LUNAR)
  is_leap_month: boolean;
  is_recurring: boolean;
  reminder_days: number[]; // e.g. [] | [0] | [0, 1, 3, 7]
  created_by: number;
  creator_name: string;
  updated_by: number | null;
  created_at: string;
  updated_at: string;
}

export type SharedEventReminder =
  | { type: 'RELATIVE'; minutes: number }
  | { type: 'OFFSET_TIME'; daysBefore: number; time: string }
  | { type: 'ABSOLUTE'; date: string; time: string };

export interface CalendarSubEventItem {
  id: number;
  event_id: number;
  sub_date: string;
  start_time: string | null;
  end_time: string | null;
  title: string;
  location: string;
  memo: string;
  url: string;
  is_done: boolean;
  done_by: number | null;
  done_by_name: string;
  done_at: string | null;
  sort_order: number;
  reminders?: SharedEventReminder[];
  attachments?: SharedAttachment[];
  created_by: number | null;
  creator_name: string;
  updated_by: number | null;
  created_at: string;
  updated_at: string;
}

export interface TodoChecklistItem {
  id: number;
  event_id: number;
  title: string;
  sort_order: number;
  created_by: number | null;
  updated_by: number | null;
  created_at: string;
  updated_at: string;
}

export interface TodoChecklistCheckRecord {
  item_id: number;
  occurrence_date: string;
  user_id: number;
  user_name: string;
  checked_at: string;
}

export interface CalendarEventItem {
  id: number;
  space_id: number;
  title: string;
  description: string;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
  is_all_day: boolean;
  label_key: string;
  color: string;
  text_color?: string;
  location: string;
  url: string;
  attendee_ids: number[];
  recurrence_type: RecurrenceType;
  recurrence_until: string | null;
  reminder_minutes: number | null;
  reminders?: SharedEventReminder[];
  event_status: EventStatus;
  is_todo?: boolean;
  todo_completion_mode?: TodoCompletionMode;
  todo_nag_interval_minutes?: number | null;
  todo_nag_ignore_quiet_hours?: boolean;
  todo_completions?: TodoCompletionRecord[];
  todo_my_snoozes?: TodoSnoozeRecord[];
  todo_checklist_items?: TodoChecklistItem[];
  todo_checklist_checks?: TodoChecklistCheckRecord[];
  sort_order?: number | null;
  linked_thought_id: number | null;
  linked_thought: LinkedThoughtSnippet | null;
  created_by: number;
  creator_name: string;
  updated_by: number | null;
  created_at: string;
  updated_at: string;
  votes: EventVote[];
  comment_count: number;
  total_log_count: number;
  attachments?: SharedAttachment[];
  sub_events?: CalendarSubEventItem[];
  sub_event_count?: number;
  sub_event_done_count?: number;
  mindmap_links?: CrossLinkBadge[];
  is_project_sync?: boolean;
  project_sync?: ProjectCalendarSyncMeta | null;
}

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
  attachments: SharedAttachment[];
  can_edit?: boolean;
  can_complete?: boolean;
}

export interface ProjectJumpFocusTarget {
  sourceKind: 'NEXT_ACTION' | 'ENTRY';
  entryId?: number | null;
}

export interface CalendarEventComment {
  id: number;
  event_id: number;
  author_id: number | null;
  author_name: string;
  is_system: boolean;
  content: string;
  attachments?: SharedAttachment[];
  created_at: string;
}

export type ThoughtType = 'NOTE' | 'IDEA' | 'CHECKLIST' | 'SCHEDULE';
export type ThoughtStatus = 'NEW' | 'DISCUSSING' | 'RESOLVED' | 'PROPOSED' | 'SCHEDULED' | 'ARCHIVED';
export type ThoughtStance = 'GOOD' | 'THINK' | 'BAD';
export type ThoughtCommentType = 'COMMENT' | 'EDIT_PROPOSAL' | 'ADD_PROPOSAL';

export interface ThoughtReaction {
  thought_id: number;
  user_id: number;
  stance: ThoughtStance;
  user_name: string;
}

export interface ThoughtAck {
  thought_id: number;
  user_id: number;
  user_name: string;
  created_at: string;
}

export interface ThoughtChecklistItem {
  id: number;
  thought_id: number;
  content: string;
  is_done: boolean;
  assignee_id: number | null;
  assignee_name: string;
  done_by: number | null;
  done_by_name: string;
  done_at: string | null;
  sort_order: number;
}

export interface ThoughtNotificationPrefs {
  notify_assigned: boolean;
  notify_all_done: boolean;
  notify_resolved: boolean;
  notify_all_changes: boolean;
}

export interface SharedThought {
  id: number;
  space_id: number;
  thought_type: ThoughtType;
  title: string;
  content: string;
  tags: string[];
  status: ThoughtStatus;
  conclusion: string;
  resolved_at: string | null;
  resolved_by: number | null;
  resolved_by_name: string;
  is_completed: boolean;
  is_pinned: boolean;
  is_important: boolean;
  author_id: number;
  author_name: string;
  updated_by: number | null;
  updated_by_name: string;
  created_at: string;
  updated_at: string;
  reactions: ThoughtReaction[];
  acks: ThoughtAck[];
  checklist_items: ThoughtChecklistItem[];
  my_notification_prefs: ThoughtNotificationPrefs;
  comment_count: number;
  open_proposal_count: number;
  revision_count: number;
  linked_events: CalendarEventItem[];
  attachments?: SharedAttachment[];
  mindmap_links?: CrossLinkBadge[];
}

export interface ThoughtComment {
  id: number;
  thought_id: number;
  author_id: number;
  author_name: string;
  comment_type: ThoughtCommentType;
  content: string;
  applied_at: string | null;
  applied_by: number | null;
  applied_by_name: string | null;
  attachments?: SharedAttachment[];
  created_at: string;
}

export interface ThoughtRevision {
  id: number;
  thought_id: number;
  editor_id: number;
  editor_name: string;
  source_comment_id: number | null;
  change_type: 'EDIT_MERGE' | 'ADD_MERGE' | 'MANUAL_EDIT';
  previous_content: string;
  new_content: string;
  note: string;
  created_at: string;
}

export interface SpaceActivity {
  id: number;
  space_id: number;
  actor_id: number;
  actor_name: string;
  activity_type: string;
  target_type: 'EVENT' | 'THOUGHT' | 'SPACE';
  target_id: number | null;
  summary: string;
  meta: Record<string, unknown>;
  is_unread: boolean;
  created_at: string;
}

export const SPACE_COLOR_PRESETS = [
  '#1B4D3E',
  '#0369A1',
  '#BE123C',
  '#B45309',
  '#6D28D9',
  '#0F766E',
  '#475569',
];
