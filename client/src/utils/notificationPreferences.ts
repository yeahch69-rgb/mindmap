export const NOTIFICATION_CATEGORY_IDS = [
  'todo_alarm',
  'calendar_reminder',
  'calendar_activity',
  'thoughts_activity',
  'mindmap_deadline',
  'mindmap_activity',
  'membership_sync',
] as const;

export type NotificationCategoryId = (typeof NOTIFICATION_CATEGORY_IDS)[number];

export const NOTIFICATION_ITEM_IDS = [
  // 1. Todo Overdue Alarm
  'todo_alarm',
  // 2. Calendar & Anniversary Reminders
  'cal_rem_event',
  'cal_rem_sub_event',
  'cal_rem_anniversary',
  // 3. Shared Calendar Activity & Chat
  'cal_act_event_create',
  'cal_act_event_change',
  'cal_act_proposal',
  'cal_act_chat',
  'cal_act_todo_done',
  'cal_act_sub_event',
  // 4. Shared Notes & Checklists
  'thought_create',
  'thought_comment',
  'thought_checklist_assign',
  'thought_checklist_progress',
  'thought_complete_resolved',
  'thought_state_ack',
  // 5. Mindmap Deadlines & Idle Alerts
  'mm_due_eve',
  'mm_due_morning',
  'mm_due_timed',
  'mm_stale',
  'mm_turn_wait',
  // 6. Mindmap Collaboration & Turns
  'mm_project_turn',
  'mm_entry',
  'mm_revision',
  'mm_idea',
  'mm_structure',
  'mm_project_delete',
  // 7. Invites, Members & Shift Sync
  'member_invite_join',
  'member_approval',
  'member_leave_unlink',
  'shift_sync',
] as const;

export type NotificationItemId = (typeof NOTIFICATION_ITEM_IDS)[number];

export const NOTIFICATION_SOUND_PRESETS = [
  'default',
  'chime',
  'classic',
  'digital',
  'marimba',
  'urgent',
  'os_custom',
  'silent',
] as const;

export type NotificationSoundPreset = (typeof NOTIFICATION_SOUND_PRESETS)[number];

export const VIBRATION_STRENGTHS = ['weak', 'medium', 'strong'] as const;
export type VibrationStrength = (typeof VIBRATION_STRENGTHS)[number];

export interface NotificationCategoryPreference {
  enabled: boolean;
  soundPreset: NotificationSoundPreset;
  volume: number; // 0.1 .. 1.0
  vibrate: boolean;
  vibrationStrength: VibrationStrength;
}

export interface NotificationItemOverride {
  enabled?: boolean;
  customMode?: boolean;
  soundPreset?: NotificationSoundPreset;
  volume?: number;
  vibrate?: boolean;
  vibrationStrength?: VibrationStrength;
}

export type NotificationPreferencesMap = Record<
  NotificationCategoryId,
  NotificationCategoryPreference
> & {
  items?: Partial<Record<NotificationItemId, NotificationItemOverride>>;
};

export const DEFAULT_NOTIFICATION_PREFS: Record<
  NotificationCategoryId,
  NotificationCategoryPreference
> = {
  todo_alarm: {
    enabled: true,
    soundPreset: 'chime',
    volume: 0.85,
    vibrate: true,
    vibrationStrength: 'strong',
  },
  calendar_reminder: {
    enabled: true,
    soundPreset: 'default',
    volume: 0.8,
    vibrate: true,
    vibrationStrength: 'medium',
  },
  calendar_activity: {
    enabled: true,
    soundPreset: 'default',
    volume: 0.75,
    vibrate: true,
    vibrationStrength: 'medium',
  },
  thoughts_activity: {
    enabled: true,
    soundPreset: 'default',
    volume: 0.75,
    vibrate: true,
    vibrationStrength: 'medium',
  },
  mindmap_deadline: {
    enabled: true,
    soundPreset: 'default',
    volume: 0.8,
    vibrate: true,
    vibrationStrength: 'medium',
  },
  mindmap_activity: {
    enabled: true,
    soundPreset: 'default',
    volume: 0.75,
    vibrate: true,
    vibrationStrength: 'weak',
  },
  membership_sync: {
    enabled: true,
    soundPreset: 'default',
    volume: 0.75,
    vibrate: true,
    vibrationStrength: 'weak',
  },
};

export interface NotificationItemMeta {
  id: NotificationItemId;
  categoryId: NotificationCategoryId;
  titleKo: string;
  titleJa: string;
  titleEn: string;
  descKo: string;
  descJa: string;
  descEn: string;
}

export const NOTIFICATION_ITEM_META: NotificationItemMeta[] = [
  // 2. Calendar & Anniversary Reminders
  {
    id: 'cal_rem_event',
    categoryId: 'calendar_reminder',
    titleKo: '일정 리마인더',
    titleJa: '予定リマインダー',
    titleEn: 'Event Reminders',
    descKo: '확정 일정의 N분 전 · N일 전 · 지정 시각 알림 (로컬 예약 포함)',
    descJa: '確定予定のN分前・N日前・指定時刻通知（ローカル予約含む）',
    descEn: 'Relative, offset-day, and exact-time alerts for confirmed events',
  },
  {
    id: 'cal_rem_sub_event',
    categoryId: 'calendar_reminder',
    titleKo: '소일정 리마인더',
    titleJa: '小予定リマインダー',
    titleEn: 'Sub-Event Reminders',
    descKo: '일정 안의 미완료 소일정에 설정된 리마인더 알림',
    descJa: '未完了の小予定に設定されたリマインダー通知',
    descEn: 'Scheduled reminders for incomplete sub-events',
  },
  {
    id: 'cal_rem_anniversary',
    categoryId: 'calendar_reminder',
    titleKo: '기념일 D-N · D-Day 알림',
    titleJa: '記念日 D-N・当日通知',
    titleEn: 'Anniversary Alerts',
    descKo: '양력·음력 기념일의 09:00 JST 당일 및 사전 알림',
    descJa: '新暦・旧暦記念日の09:00 JST当日・事前通知',
    descEn: 'Solar & Korean lunar anniversary morning reminders (09:00 JST)',
  },

  // 3. Shared Calendar Activity & Chat
  {
    id: 'cal_act_event_create',
    categoryId: 'calendar_activity',
    titleKo: '새 일정 등록 · 마인드맵 연동 생성',
    titleJa: '新規予定登録・マインドマップ連携',
    titleEn: 'New Events & Mindmap Links',
    descKo: '새 일정이 등록되거나 참여자로 초대되었을 때',
    descJa: '新しい予定が登録・招待されたとき',
    descEn: 'When a new event is created or linked from a mindmap',
  },
  {
    id: 'cal_act_event_change',
    categoryId: 'calendar_activity',
    titleKo: '일정 수정 · 이동 · 복사',
    titleJa: '予定の変更・移動・コピー',
    titleEn: 'Event Edits, Moves & Copies',
    descKo: '참여 중인 일정의 내용 수정, 날짜 이동, 날짜 복사 시',
    descJa: '参加中の予定の内容変更・日付移動・コピー時',
    descEn: 'When an event is edited, dragged to a new date, or copied',
  },
  {
    id: 'cal_act_proposal',
    categoryId: 'calendar_activity',
    titleKo: '일정 제안 · 확정',
    titleJa: '日程提案・確定',
    titleEn: 'Proposals & Confirmations',
    descKo: '공유 메모에서 일정이 제안되거나 제안 일정이 확정될 때',
    descJa: '共有メモからの日程提案や提案予定の確定時',
    descEn: 'When a date is proposed or a proposed event is confirmed',
  },
  {
    id: 'cal_act_chat',
    categoryId: 'calendar_activity',
    titleKo: '일정 상세 대화(댓글)',
    titleJa: '予定チャット・コメント',
    titleEn: 'Event Chat & Comments',
    descKo: '일정 상세 화면에 새 메시지나 첨부파일이 올라올 때',
    descJa: '予定の詳細画面に新しいメッセージや添付が投稿されたとき',
    descEn: 'New messages or attachments inside an event thread',
  },
  {
    id: 'cal_act_todo_done',
    categoryId: 'calendar_activity',
    titleKo: '공동 완료 할 일 완료 처리',
    titleJa: '共同ToDoの完了通知',
    titleEn: 'Shared Todo Completed',
    descKo: '스페이스 동료가 공동 완료 할 일을 완료했을 때',
    descJa: 'メンバーが共同完了ToDoを完了したとき',
    descEn: 'When a teammate completes a shared todo item',
  },
  {
    id: 'cal_act_sub_event',
    categoryId: 'calendar_activity',
    titleKo: '소일정 추가 · 수정',
    titleJa: '小予定の追加・変更',
    titleEn: 'Sub-Event Added / Edited',
    descKo: '일정 안의 소일정이 새로 추가되거나 변경될 때',
    descJa: '予定内の小予定が追加・更新されたとき',
    descEn: 'When sub-events are added or updated',
  },

  // 4. Shared Notes & Checklists
  {
    id: 'thought_create',
    categoryId: 'thoughts_activity',
    titleKo: '새 메모 등록 · 마인드맵 공유',
    titleJa: '新規メモ登録・マインドマップ共有',
    titleEn: 'New Notes & Shares',
    descKo: '스페이스에 새 메모·중요 메모가 등록되거나 마인드맵에서 공유될 때',
    descJa: '新規メモ・重要メモの登録やマインドマップからの共有時',
    descEn: 'New shared notes, important notes, or shares from mindmap',
  },
  {
    id: 'thought_comment',
    categoryId: 'thoughts_activity',
    titleKo: '메모 댓글 · 제안 본문 반영',
    titleJa: 'メモコメント・提案反映',
    titleEn: 'Note Comments & Merges',
    descKo: '참여 중인 메모에 댓글이 달리거나 제안이 본문에 반영될 때',
    descJa: '参加中のメモへのコメントや提案の本文反映時',
    descEn: 'Comments or merged suggestions on notes you participate in',
  },
  {
    id: 'thought_checklist_assign',
    categoryId: 'thoughts_activity',
    titleKo: '체크리스트 담당자 배정',
    titleJa: 'チェックリスト担当者割当',
    titleEn: 'Checklist Assignments',
    descKo: '체크리스트 항목에 담당자가 배정되거나 변경될 때',
    descJa: 'チェックリスト項目に担当者が割り当て・変更されたとき',
    descEn: 'When someone is assigned to a checklist item',
  },
  {
    id: 'thought_checklist_progress',
    categoryId: 'thoughts_activity',
    titleKo: '체크리스트 항목 추가 · 개별 완료',
    titleJa: 'チェックリスト追加・個別完了',
    titleEn: 'Checklist Item Updates',
    descKo: '체크리스트 항목이 추가되거나 개별 체크 상태가 바뀔 때',
    descJa: 'チェックリスト項目の追加や個別チェック切替時',
    descEn: 'When checklist items are added or toggled individually',
  },
  {
    id: 'thought_complete_resolved',
    categoryId: 'thoughts_activity',
    titleKo: '메모 정리됨 · 전체 완료 보관',
    titleJa: 'メモ整理済・全完了アーカイブ',
    titleEn: 'Note Resolved / All Done',
    descKo: '메모가 정리 완료되거나 체크리스트 전체 완료로 보관될 때',
    descJa: 'メモが整理済になったり、全完了でアーカイブされたとき',
    descEn: 'When a note is resolved or archived upon full completion',
  },
  {
    id: 'thought_state_ack',
    categoryId: 'thoughts_activity',
    titleKo: '메모 상태 변경 · 확인했어요(읽음)',
    titleJa: 'メモ状態変更・確認済み',
    titleEn: 'Status Changes & Acknowledgements',
    descKo: '메모 유형/상태가 바뀌거나 동료가 확인했어요를 누를 때',
    descJa: 'メモの種類/状態変更や「確認しました」押下時',
    descEn: 'Note type/status edits or "acknowledged" taps',
  },

  // 5. Mindmap Deadlines & Idle Alerts
  {
    id: 'mm_due_eve',
    categoryId: 'mindmap_deadline',
    titleKo: '마감 전날 저녁 요약 (20:00)',
    titleJa: '期限前日の夕方まとめ (20:00)',
    titleEn: 'Due Tomorrow Summary (20:00)',
    descKo: '내일 마감인 다음 할 일·기록을 전날 20시에 묶어 알림',
    descJa: '明日締切のタスク・記録を前日20時にまとめて通知',
    descEn: 'Evening digest at 20:00 JST for items due tomorrow',
  },
  {
    id: 'mm_due_morning',
    categoryId: 'mindmap_deadline',
    titleKo: '마감 당일 아침 요약 (08:00)',
    titleJa: '期限当日の朝まとめ (08:00)',
    titleEn: 'Due Today Summary (08:00)',
    descKo: '오늘 마감인 다음 할 일·기록을 당일 08시에 묶어 알림',
    descJa: '今日締切のタスク・記録を当日08時にまとめて通知',
    descEn: 'Morning digest at 08:00 JST for items due today',
  },
  {
    id: 'mm_due_timed',
    categoryId: 'mindmap_deadline',
    titleKo: '시간 지정 마감 (1시간 전 · 정시)',
    titleJa: '時刻指定の締切（1時間前・定時）',
    titleEn: 'Timed Deadlines (1h Before & Due)',
    descKo: '시각이 지정된 기록의 마감 1시간 전 및 마감 정시 알림',
    descJa: '時刻指定された記録の1時間前および締切時刻の通知',
    descEn: '1 hour before and at the exact due time of timed entries',
  },
  {
    id: 'mm_stale',
    categoryId: 'mindmap_deadline',
    titleKo: '장기 미업데이트(방치 D+N)',
    titleJa: '長期未更新アラート (D+N)',
    titleEn: 'Stale Project Alerts',
    descKo: '설정 일수 이상 활동이 없을 때 현재 턴 보유자에게 09:00 알림',
    descJa: '設定日数以上更新がない場合、現在のターン担当者に09:00通知',
    descEn: '09:00 JST reminder when a project has been idle past threshold',
  },
  {
    id: 'mm_turn_wait',
    categoryId: 'mindmap_deadline',
    titleKo: '상대 턴 대기 기간 초과',
    titleJa: '相手のターン待機超過',
    titleEn: 'Turn Wait Overdue',
    descKo: '내가 설정한 상대 응답 대기 기한이 지났을 때 (07:00~21:00)',
    descJa: '設定した相手の返信待機期限を過ぎたとき（07:00〜21:00）',
    descEn: 'Alert when your configured waiting period for another turn expires',
  },

  // 6. Mindmap Collaboration & Turns
  {
    id: 'mm_project_turn',
    categoryId: 'mindmap_activity',
    titleKo: '턴 넘김 · 프로젝트 정보 수정',
    titleJa: 'ターン引継ぎ・プロジェクト更新',
    titleEn: 'Turn Passes & Project Edits',
    descKo: '턴 전환, 다음 할 일·관계자·보류/재개/완료 변경 및 메모→프로젝트 시작',
    descJa: 'ターン切替、次のタスク・状態変更、メモからの新規開始',
    descEn: 'Turn handoffs, next-action/status updates, and new shared projects',
  },
  {
    id: 'mm_entry',
    categoryId: 'mindmap_activity',
    titleKo: '타임라인 기록 추가 · 수정 · 삭제',
    titleJa: 'タイムライン記録の追加・編集・削除',
    titleEn: 'Timeline Entries (Add / Edit / Delete)',
    descKo: '협업 프로젝트에 대화·의도·완료 기록이 추가·수정·삭제될 때',
    descJa: '共同プロジェクトで記録が追加・編集・削除されたとき',
    descEn: 'Logs, progress updates, or calendar-synced deadline edits',
  },
  {
    id: 'mm_revision',
    categoryId: 'mindmap_activity',
    titleKo: '기록 수정 요청 · 반영 · 확인 완료',
    titleJa: '記録の修正依頼・反映・確認完了',
    titleEn: 'Revision Requests & Resolutions',
    descKo: '내 기록에 수정 요청이 오거나 요청한 수정이 반영·확인될 때',
    descJa: '自分の記録への修正依頼や、依頼した修正の完了時',
    descEn: 'Revision requests on your logs and confirmation updates',
  },
  {
    id: 'mm_idea',
    categoryId: 'mindmap_activity',
    titleKo: '아이디어 추가 · 수정 · 승격 · 삭제',
    titleJa: 'アイデア追加・編集・昇格・削除',
    titleEn: 'Ideas (Add / Edit / Promote / Delete)',
    descKo: '아이디어 등록·수정, 다음 할 일 승격, 삭제 시',
    descJa: 'アイデアの追加・編集・次タスク昇格・削除時',
    descEn: 'When ideas are added, edited, promoted, or removed',
  },
  {
    id: 'mm_structure',
    categoryId: 'mindmap_activity',
    titleKo: '자유 마인드맵 구조 수정 · 인박스 분류',
    titleJa: 'マインドマップ構造変更・インボックス分類',
    titleEn: 'Mindmap Structure & Inbox Triage',
    descKo: '자유 마인드맵 연결선 편집 또는 3초 인박스 항목이 프로젝트로 분류될 때',
    descJa: '自由マインドマップの接続編集やインボックスからの移動時',
    descEn: 'Freeform mindmap graph edits or items triaged from 3s inbox',
  },
  {
    id: 'mm_project_delete',
    categoryId: 'mindmap_activity',
    titleKo: '프로젝트 삭제',
    titleJa: 'プロジェクト削除',
    titleEn: 'Project Deleted',
    descKo: '참여 중인 협업 프로젝트가 삭제되었을 때',
    descJa: '参加中の共同プロジェクトが削除されたとき',
    descEn: 'When a collaborative project is deleted',
  },

  // 7. Invites, Members & Shift Sync
  {
    id: 'member_invite_join',
    categoryId: 'membership_sync',
    titleKo: '스페이스·프로젝트 초대 · 합류',
    titleJa: 'スペース・プロジェクト招待・参加',
    titleEn: 'Invitations & New Joins',
    descKo: '직접 초대, 링크 참여, 승인 합류, 프로젝트-스페이스 자동 연동 합류',
    descJa: '直接招待、リンク参加、承認合流、自動連携参加',
    descEn: 'Direct invites, link joins, approved joins, and auto-linked joins',
  },
  {
    id: 'member_approval',
    categoryId: 'membership_sync',
    titleKo: '초대 승인 요청 · 거절',
    titleJa: '招待承認リクエスト・却下',
    titleEn: 'Join Requests & Rejections',
    descKo: '방장에게 들어오는 참여 승인 요청 및 신청 거절 알림',
    descJa: 'オーナーへの承認リクエストおよび申請却下の通知',
    descEn: 'Owner approval requests and join-request rejection alerts',
  },
  {
    id: 'member_leave_unlink',
    categoryId: 'membership_sync',
    titleKo: '멤버 탈퇴 · 제외 · 연동 해제',
    titleJa: 'メンバー退室・除外・連携解除',
    titleEn: 'Leaves, Removals & Unlinks',
    descKo: '스페이스·프로젝트 멤버 탈퇴/제외 또는 프로젝트-스페이스 연동 해제 시',
    descJa: 'メンバーの退室・除外やプロジェクト連携解除時',
    descEn: 'Member departures, removals, or project-space unlink notices',
  },
  {
    id: 'shift_sync',
    categoryId: 'membership_sync',
    titleKo: 'NYGC 시프트 자동 변동 감지',
    titleJa: 'NYGCシフト自動変動通知',
    titleEn: 'NYGC Shift Sync Changes',
    descKo: '연동된 스페이스에서 시프트 추가·변경·삭제가 감지되었을 때',
    descJa: '連携スペースでシフトの追加・変更・削除を検知したとき',
    descEn: 'Detected shift additions, updates, or removals during sync',
  },
];

export const NOTIFICATION_ITEM_TO_CATEGORY: Record<NotificationItemId, NotificationCategoryId> = {
  todo_alarm: 'todo_alarm',
  cal_rem_event: 'calendar_reminder',
  cal_rem_sub_event: 'calendar_reminder',
  cal_rem_anniversary: 'calendar_reminder',
  cal_act_event_create: 'calendar_activity',
  cal_act_event_change: 'calendar_activity',
  cal_act_proposal: 'calendar_activity',
  cal_act_chat: 'calendar_activity',
  cal_act_todo_done: 'calendar_activity',
  cal_act_sub_event: 'calendar_activity',
  thought_create: 'thoughts_activity',
  thought_comment: 'thoughts_activity',
  thought_checklist_assign: 'thoughts_activity',
  thought_checklist_progress: 'thoughts_activity',
  thought_complete_resolved: 'thoughts_activity',
  thought_state_ack: 'thoughts_activity',
  mm_due_eve: 'mindmap_deadline',
  mm_due_morning: 'mindmap_deadline',
  mm_due_timed: 'mindmap_deadline',
  mm_stale: 'mindmap_deadline',
  mm_turn_wait: 'mindmap_deadline',
  mm_project_turn: 'mindmap_activity',
  mm_entry: 'mindmap_activity',
  mm_revision: 'mindmap_activity',
  mm_idea: 'mindmap_activity',
  mm_structure: 'mindmap_activity',
  mm_project_delete: 'mindmap_activity',
  member_invite_join: 'membership_sync',
  member_approval: 'membership_sync',
  member_leave_unlink: 'membership_sync',
  shift_sync: 'membership_sync',
};

export interface NotificationCategoryMeta {
  id: NotificationCategoryId;
  titleKo: string;
  titleJa: string;
  titleEn: string;
  descKo: string;
  descJa: string;
  descEn: string;
  accent: 'rose' | 'forest' | 'amber' | 'sky' | 'violet';
}

export const NOTIFICATION_CATEGORY_META: NotificationCategoryMeta[] = [
  {
    id: 'todo_alarm',
    titleKo: '할 일 마감 재촉 알람',
    titleJa: 'ToDo期限リマインド',
    titleEn: 'Todo Overdue Alarm',
    descKo: '마감 초과 할 일의 백그라운드·잠금화면 반복 재촉 알람 (앱 실행 중엔 무음 팝업)',
    descJa: '期限超過ToDoのバックグラウンド・ロック画面反復アラーム（アプリ起動中は無音）',
    descEn: 'Background & lockscreen repeating alarms for overdue todos (silent while in-app)',
    accent: 'rose',
  },
  {
    id: 'calendar_reminder',
    titleKo: '일정 · 소일정 · 기념일 리마인더',
    titleJa: '予定・小予定・記念日リマインダー',
    titleEn: 'Calendar & Anniversary Reminders',
    descKo: '일정 사전/지정 알림, 소일정 리마인더, 기념일 D-N / D-Day 오전 알림',
    descJa: '予定の事前/指定通知、小予定リマインダー、記念日 D-N / 当日通知',
    descEn: 'Scheduled event alerts, sub-event reminders, and anniversary D-Day notices',
    accent: 'amber',
  },
  {
    id: 'calendar_activity',
    titleKo: '공유 캘린더 활동 · 대화',
    titleJa: '共有カレンダーの活動・チャット',
    titleEn: 'Shared Calendar Activity & Chat',
    descKo: '일정·소일정 등록/수정/이동/복사/확정, 할 일 완료, 일정 대화, 일정 제안',
    descJa: '予定・小予定の追加/変更/確定、ToDo完了、予定チャット、日程提案',
    descEn: 'Event & sub-event updates, todo completions, event chat, and proposals',
    accent: 'forest',
  },
  {
    id: 'thoughts_activity',
    titleKo: '공유 메모장 · 체크리스트',
    titleJa: '共有メモ・チェックリスト',
    titleEn: 'Shared Notes & Checklists',
    descKo: '새 메모, 댓글, 확인했어요, 체크리스트 담당 배정·완료, 상태 변경·병합',
    descJa: '新規メモ、コメント、確認済み、チェックリスト担当・完了、状態変更・統合',
    descEn: 'New notes, comments, acknowledgements, checklist assignments & completions',
    accent: 'sky',
  },
  {
    id: 'mindmap_deadline',
    titleKo: '마인드맵 마감 · 방치 · 대기 알림',
    titleJa: 'マインドマップ期限・放置・待機通知',
    titleEn: 'Mindmap Deadlines & Idle Alerts',
    descKo: '마감 전날(20시)/당일(08시)/1시간 전/정시, 장기 방치(D+N), 턴 대기 기한 초과',
    descJa: '期限前日(20時)/当日(08時)/1時間前/定時、長期放置、ターン待機超過',
    descEn: 'Eve/morning/1h/exact due dates, stale project alerts, and turn-wait expiry',
    accent: 'amber',
  },
  {
    id: 'mindmap_activity',
    titleKo: '마인드맵 협업 · 턴 · 기록',
    titleJa: 'マインドマップ共同作業・ターン',
    titleEn: 'Mindmap Collaboration & Turns',
    descKo: '턴 넘김, 기록·진행상황·아이디어 추가, 수정 요청/해결, 보류·재개·완료·삭제',
    descJa: 'ターン引継ぎ、記録・進捗・アイデア追加、修正依頼/解決、保留・再開・完了',
    descEn: 'Turn passes, new logs/ideas, revision requests, and project status changes',
    accent: 'violet',
  },
  {
    id: 'membership_sync',
    titleKo: '초대 · 멤버 변동 · 시프트 연동',
    titleJa: '招待・メンバー変更・シフト連携',
    titleEn: 'Invites, Members & Shift Sync',
    descKo: '스페이스·프로젝트 초대/승인/거절/합류/탈퇴·연결 해제, NYGC 시프트 자동 동기화',
    descJa: 'スペース・プロジェクト招待/承認/拒否/参加/退室、NYGCシフト自動同期',
    descEn: 'Space & project invitations, join approvals, removals, and NYGC shift sync',
    accent: 'forest',
  },
];

export function getItemsForCategory(categoryId: NotificationCategoryId): NotificationItemMeta[] {
  return NOTIFICATION_ITEM_META.filter((item) => item.categoryId === categoryId);
}

export interface SoundPresetOption {
  id: NotificationSoundPreset;
  labelKo: string;
  labelJa: string;
  labelEn: string;
  androidOnly?: boolean;
}

export const NOTIFICATION_SOUND_PRESET_OPTIONS: SoundPresetOption[] = [
  { id: 'default', labelKo: '기본 알림음', labelJa: '標準通知音', labelEn: 'Default Chime' },
  { id: 'chime', labelKo: '부드러운 차임', labelJa: 'ソフトチャイム', labelEn: 'Soft Chime' },
  { id: 'classic', labelKo: '클래식 벨', labelJa: 'クラシックベル', labelEn: 'Classic Bell' },
  { id: 'digital', labelKo: '디지털 비프', labelJa: 'デジタルビープ', labelEn: 'Digital Beep' },
  { id: 'marimba', labelKo: '경쾌한 마림바', labelJa: 'マリンバ', labelEn: 'Marimba' },
  { id: 'urgent', labelKo: '강한 재촉음', labelJa: '強調アラーム', labelEn: 'Urgent Alert' },
  {
    id: 'os_custom',
    labelKo: '기기 커스텀음(MP3)',
    labelJa: '端末カスタム音',
    labelEn: 'Device Custom',
    androidOnly: true,
  },
  { id: 'silent', labelKo: '무음', labelJa: '無音', labelEn: 'Silent' },
];

export const VIBRATION_STRENGTH_OPTIONS: Array<{
  id: VibrationStrength;
  labelKo: string;
  labelJa: string;
  labelEn: string;
}> = [
  { id: 'weak', labelKo: '약', labelJa: '弱', labelEn: 'Weak' },
  { id: 'medium', labelKo: '중', labelJa: '中', labelEn: 'Medium' },
  { id: 'strong', labelKo: '강', labelJa: '強', labelEn: 'Strong' },
];

const VALID_PRESET_SET = new Set<string>(NOTIFICATION_SOUND_PRESETS);
const VALID_STRENGTH_SET = new Set<string>(VIBRATION_STRENGTHS);

export function cloneDefaultNotificationPrefs(): NotificationPreferencesMap {
  return {
    todo_alarm: { ...DEFAULT_NOTIFICATION_PREFS.todo_alarm },
    calendar_reminder: { ...DEFAULT_NOTIFICATION_PREFS.calendar_reminder },
    calendar_activity: { ...DEFAULT_NOTIFICATION_PREFS.calendar_activity },
    thoughts_activity: { ...DEFAULT_NOTIFICATION_PREFS.thoughts_activity },
    mindmap_deadline: { ...DEFAULT_NOTIFICATION_PREFS.mindmap_deadline },
    mindmap_activity: { ...DEFAULT_NOTIFICATION_PREFS.mindmap_activity },
    membership_sync: { ...DEFAULT_NOTIFICATION_PREFS.membership_sync },
    items: {},
  };
}

export function sanitizeNotificationPrefs(input?: unknown): NotificationPreferencesMap {
  const out = cloneDefaultNotificationPrefs();
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return out;
  }
  const obj = input as Record<string, unknown>;
  for (const id of NOTIFICATION_CATEGORY_IDS) {
    const raw = obj[id];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const rec = raw as Record<string, unknown>;
    const def = out[id];
    const numVol = Number(rec.volume);
    out[id] = {
      enabled: typeof rec.enabled === 'boolean' ? rec.enabled : def.enabled,
      soundPreset:
        typeof rec.soundPreset === 'string' && VALID_PRESET_SET.has(rec.soundPreset)
          ? (rec.soundPreset as NotificationSoundPreset)
          : def.soundPreset,
      volume: Number.isFinite(numVol)
        ? Math.round(Math.min(1, Math.max(0.1, numVol)) * 100) / 100
        : def.volume,
      vibrate: typeof rec.vibrate === 'boolean' ? rec.vibrate : def.vibrate,
      vibrationStrength:
        typeof rec.vibrationStrength === 'string' && VALID_STRENGTH_SET.has(rec.vibrationStrength)
          ? (rec.vibrationStrength as VibrationStrength)
          : def.vibrationStrength,
    };
  }

  const nextItems: Partial<Record<NotificationItemId, NotificationItemOverride>> = {};
  if (obj.items && typeof obj.items === 'object' && !Array.isArray(obj.items)) {
    const rawItems = obj.items as Record<string, unknown>;
    for (const itemId of NOTIFICATION_ITEM_IDS) {
      if (itemId === 'todo_alarm') continue;
      const rawItem = rawItems[itemId];
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
      const rec = rawItem as Record<string, unknown>;
      const parentCat = NOTIFICATION_ITEM_TO_CATEGORY[itemId];
      const parentPref = out[parentCat];
      const enabled = typeof rec.enabled === 'boolean' ? rec.enabled : true;
      const customMode = Boolean(rec.customMode);
      if (!customMode && enabled) continue;
      const entry: NotificationItemOverride = {};
      if (!enabled) entry.enabled = false;
      if (customMode) {
        const numVol = Number(rec.volume);
        entry.customMode = true;
        entry.soundPreset =
          typeof rec.soundPreset === 'string' && VALID_PRESET_SET.has(rec.soundPreset)
            ? (rec.soundPreset as NotificationSoundPreset)
            : parentPref.soundPreset;
        entry.volume = Number.isFinite(numVol)
          ? Math.round(Math.min(1, Math.max(0.1, numVol)) * 100) / 100
          : parentPref.volume;
        entry.vibrate = typeof rec.vibrate === 'boolean' ? rec.vibrate : parentPref.vibrate;
        entry.vibrationStrength =
          typeof rec.vibrationStrength === 'string' && VALID_STRENGTH_SET.has(rec.vibrationStrength)
            ? (rec.vibrationStrength as VibrationStrength)
            : parentPref.vibrationStrength;
      }
      nextItems[itemId] = entry;
    }
  }
  out.items = nextItems;
  return out;
}

export function resolveEffectiveNotificationPref(
  prefs: NotificationPreferencesMap,
  itemId: NotificationItemId
): NotificationCategoryPreference {
  const catId = NOTIFICATION_ITEM_TO_CATEGORY[itemId] || 'calendar_activity';
  const catPref = prefs[catId] || DEFAULT_NOTIFICATION_PREFS[catId];
  if (itemId === 'todo_alarm') {
    return { ...catPref };
  }
  const override = prefs.items?.[itemId];
  const enabled = catPref.enabled && override?.enabled !== false;
  if (!override?.customMode) {
    return { ...catPref, enabled };
  }
  return {
    enabled,
    soundPreset: override.soundPreset ?? catPref.soundPreset,
    volume: override.volume ?? catPref.volume,
    vibrate: override.vibrate ?? catPref.vibrate,
    vibrationStrength: override.vibrationStrength ?? catPref.vibrationStrength,
  };
}

/**
 * Builds the flat key -> effective preference map consumed by Android MindSync v1.3+
 * AlarmAudioPlayer (which looks up any key sent in FCM `data.category` directly).
 */
export function buildNativeNotificationPrefsPayload(
  prefs: NotificationPreferencesMap
): Record<string, NotificationCategoryPreference> {
  const flat: Record<string, NotificationCategoryPreference> = {};
  for (const catId of NOTIFICATION_CATEGORY_IDS) {
    flat[catId] = { ...prefs[catId] };
  }
  for (const itemId of NOTIFICATION_ITEM_IDS) {
    if (itemId === 'todo_alarm') continue;
    flat[itemId] = resolveEffectiveNotificationPref(prefs, itemId);
  }
  return flat;
}

export function getSoundPresetLabel(
  preset: NotificationSoundPreset,
  L: (ko: string, ja: string, en: string) => string
): string {
  const found = NOTIFICATION_SOUND_PRESET_OPTIONS.find((o) => o.id === preset);
  if (!found) return preset;
  return L(found.labelKo, found.labelJa, found.labelEn);
}

export function getVibrationStrengthLabel(
  strength: VibrationStrength,
  L: (ko: string, ja: string, en: string) => string
): string {
  const found = VIBRATION_STRENGTH_OPTIONS.find((o) => o.id === strength);
  if (!found) return strength;
  return L(found.labelKo, found.labelJa, found.labelEn);
}
