import { SpotlightTourStep, TabManualData } from './types';

export const CALENDAR_MANUAL: TabManualData = {
  key: 'calendar',
  title: {
    ko: '공유 캘린더',
    ja: '共有カレンダー',
    en: 'Shared Calendar',
  },
  subtitle: {
    ko: '스페이스별 또는 전체 스페이스 일정을 한 달력에서 보고, 참석자·리마인더·하위 일정·실시간 채팅으로 조율합니다.',
    ja: 'スペース別または全スペースの予定を1つのカレンダーで管理し、参加者・リマインダー・サブ予定・リアルタイムチャットで調整します。',
    en: 'View schedules per space or across all spaces, complete with attendees, custom reminders, sub-events, and realtime chat.',
  },
  overview: {
    ko: '개인 또는 공유 스페이스의 일정을 월간 달력으로 관리하는 공간입니다. 2개 이상의 스페이스에 참여 중이면 [전체] 보기로 모든 일정을 한 화면에 합쳐 볼 수 있으며, 연동된 마인드맵 프로젝트의 마감일과 기념일(양력·음력 D-Day)도 함께 표시됩니다.',
    ja: '個人・共有スペースの予定を月間カレンダーで管理します。2つ以上のスペースに所属している場合は［すべて］表示で全予定を統合閲覧でき、連携マインドマップの締切や記念日（陽暦・陰暦D-Day）も同時に表示されます。',
    en: 'Manage personal and shared schedules on a monthly grid. Combine 2+ spaces with All Spaces mode, and see synced mindmap project deadlines alongside Solar/Lunar anniversaries.',
  },
  overviewNotes: [
    {
      ko: '일정 알림(생성·수정·댓글·리마인더)은 해당 일정의 [참석자]로 지정된 멤버에게만 발송됩니다. 알림이 필요하면 참석자를 꼭 선택해 두세요.',
      ja: '予定のプッシュ通知（作成・編集・チャット・リマインダー）は［参加者］に選ばれたメンバーにのみ届きます。通知を受け取るには参加者を選択してください。',
      en: 'Event push notifications (updates, chat, reminders) are sent only to selected Attendees — be sure to select attendees when creating an event.',
    },
    {
      ko: '일정별 실시간 채팅, 다일 일정용 하위 일정(Day 1..N), 투표 후 확정하는 제안 일정, 그리고 공유 메모장·마인드맵 양방향 점프를 지원합니다.',
      ja: '予定ごとのリアルタイムチャット、複数日予定のサブ予定（Day 1..N）、投票後に確定する提案予定、メモ帳・マインドマップへの相互ジャンプに対応しています。',
      en: 'Supports per-event realtime chat, multi-day sub-events (Day 1..N), proposed events with voting, and bidirectional links to Thought Pad and Mindmap.',
    },
  ],
  features: [
    {
      title: {
        ko: '전체 / 개별 스페이스 전환 & 연동 프로젝트 바로가기',
        ja: 'すべて／個別スペース切替＆連携プロジェクト移動',
        en: 'All / Individual Space Switcher & Linked Projects',
      },
      badge: { ko: '상단 툴바', ja: '上部ツールバー', en: 'Toolbar' },
      tone: 'emerald',
      description: {
        ko: '상단 드롭다운에서 특정 스페이스만 보거나 [전체]로 모든 스페이스 일정을 한 번에 모아 볼 수 있습니다.',
        ja: '上部ドロップダウンから個別スペースまたは［すべて］へ切り替え、全スペースの予定をまとめて確認できます。',
        en: 'Switch between an individual space or All Spaces mode from the top dropdown to view everything in one calendar.',
      },
      steps: [
        {
          ko: '스페이스에 연동된 마인드맵 프로젝트가 있으면 툴바의 연동 프로젝트 버튼에서 바로 마인드맵으로 점프할 수 있습니다.',
          ja: '連携中のマインドマップ案件がある場合は、ツールバーの連携ボタンから即座にマインドマップへ移動できます。',
          en: 'When a space is linked to mindmap projects, jump straight to them from the linked-project control in the toolbar.',
        },
        {
          ko: '툴바의 [새 소식] 벨 아이콘으로 활동 피드를 확인하고, 톱니바퀴 버튼으로 스페이스 설정·멤버 초대·승인을 관리합니다.',
          ja: '［新着］ベルアイコンでアクティビティフィードを確認し、歯車ボタンからスペース設定・招待・承認を行えます。',
          en: 'Open the Activity Feed from the bell button or manage space settings, invites, and approvals via the gear button.',
        },
      ],
    },
    {
      title: {
        ko: '기념일 · D-Day 바 (양력 & 음력 지원)',
        ja: '記念日・D-Dayバー（陽暦・陰暦対応）',
        en: 'Anniversary & D-Day Bar (Solar & Lunar)',
      },
      badge: { ko: '자동 리마인더', ja: '自動通知', en: 'Auto Alerts' },
      tone: 'rose',
      description: {
        ko: '생일·결혼기념일·창립일 등 스페이스 기념일을 달력 상단 D-Day 바로 고정해 두고 매년 반복·경과일(+N일)을 자동 계산합니다.',
        ja: '誕生日や記念日をカレンダー上部のD-Dayバーに固定し、毎年繰り返しや経過日数（+N日）を自動計算します。',
        en: 'Pin birthdays and milestones in the collapsible D-Day bar with automatic yearly recurrence and elapsed day counts.',
      },
      steps: [
        {
          ko: '[관리] 버튼에서 양력 또는 음력(윤달/30일 보정 지원) 기념일을 등록하고, 당일/1일/3일/7일/14일/30일 전 푸시 알림을 원하는 대로 복수 선택할 수 있습니다.',
          ja: '［管理］から陽暦・陰暦（閏月補正対応）の記念日を登録し、当日・1/3/7/14/30日前のプッシュ通知を複数選択できます。',
          en: 'Click Manage to add Solar or Lunar anniversaries and choose multiple reminder days (0, 1, 3, 7, 14, or 30 days before).',
        },
        {
          ko: '기념일 칩을 클릭하면 상세 정보와 함께 해당 날짜로 달력이 바로 이동합니다.',
          ja: '記念日チップをクリックすると詳細が表示され、該当日のカレンダーへ移動します。',
          en: 'Click any anniversary chip to view details and jump the calendar to that date.',
        },
      ],
    },
    {
      title: {
        ko: '채팅형 빠른 일정 추가 & 드래그 가능한 플로팅(+) 버튼',
        ja: 'チャット式クイック予定追加＆ドラッグ可能な＋ボタン',
        en: 'Chat-Style Quick Add & Draggable Floating (+) Button',
      },
      badge: { ko: '1초 등록', ja: '1秒登録', en: '1-Sec Add' },
      tone: 'emerald',
      description: {
        ko: '우측 하단의 드래그 가능한 (+) 버튼이나 날짜 상세 시트·우측 패널 하단의 입력창에서 텍스트 한 줄로 일정과 할 일을 바로 등록합니다.',
        ja: '右下のドラッグ移動できる（＋）ボタンや日付詳細シート・右パネル下部の入力欄から、1行テキストで予定やToDoをすぐ登録できます。',
        en: 'Tap the draggable bottom-right (+) button or use the bottom bar in the Day Sheet / right panel to add events or todos in one line.',
      },
      steps: [
        {
          ko: '자연어로 날짜·기간·시간·반복·알림·#라벨·@참석자를 입력하면 실시간으로 하이라이트됩니다. 예: "1월15일 오후3시 치과", "매주 월 10시 30분전 #업무 @이름 회의"',
          ja: '自然文で日付・期間・時刻・繰り返し・通知・#ラベル・@参加者を入力するとリアルタイムに強調表示されます。例:「1月15日 午後3時 歯医者」',
          en: 'Type natural dates, ranges, times, recurrence, reminders, #labels, or @members for instant highlighting, e.g. "Jan 15 3pm Dentist #work".',
        },
        {
          ko: '입력창 왼쪽 끝의 📅/☑️ 토글로 일반 일정과 할 일(Todo)을 전환할 수 있으며, 내용이 비어 있을 때 우측 + 버튼을 누르면 상세 모달이 열립니다(메인 달력은 오늘 날짜, 날짜 상세는 해당 날짜).',
          ja: '入力欄左端の📅/☑️で予定とToDoを切り替え可能。空欄のまま右の＋を押すと詳細モーダルが開きます（メインは今日、日付詳細はその日）。',
          en: 'Switch between Event and Todo via the far-left 📅/☑️ toggle. Tap + while empty to open the full editor (Today on main calendar, selected date inside Day Sheet).',
        },
      ],
    },
    {
      title: {
        ko: '일정 등록 · 반복 일정 · 복수 커스텀 리마인더 & 색상 팔레트',
        ja: '予定作成・繰り返し・複数カスタム通知＆カラーパレット',
        en: 'Event Editor, Recurrence, Custom Reminders & Colors',
      },
      badge: { ko: '최대 20개 알림', ja: '最大20件通知', en: 'Up to 20 Alerts' },
      tone: 'sky',
      description: {
        ko: '종일/시간 지정, 반복(매일·매주·매월·매년 + 종료일), 복수 리마인더, 참석자, 장소·URL·첨부파일을 세밀하게 설정할 수 있습니다.',
        ja: '終日／時刻指定、繰り返し（毎日・毎週・毎月・毎年＋終了日）、複数リマインダー、参加者、場所・URL・添付を設定できます。',
        en: 'Configure all-day or timed events, recurrence with end dates, multiple reminders, attendees, location, URL, and attachments.',
      },
      steps: [
        {
          ko: '리마인더는 상대 알림(정각/10분/30분/1시간/1일/3일/7일 전 또는 분·시간·일 직접 입력)과 절대 날짜·시각 지정 알림을 최대 20개까지 조합할 수 있습니다.',
          ja: 'リマインダーは相対指定（定刻・10分・30分・1時間・1/3/7日前や自由入力）と絶対日時指定を最大20件まで組み合わせられます。',
          en: 'Combine relative reminders (presets or custom min/hour/day up to 365 days) and absolute date-time alerts (up to 20 per event).',
        },
        {
          ko: '스페이스 카테고리 라벨 외에도 나만의 배경색 10칸·글자색 5칸 팔레트를 커스터마이징해 계정에 저장할 수 있습니다.',
          ja: 'スペースカテゴリ以外に、自分専用の背景色10色・文字色5色パレットをカスタマイズ保存できます。',
          en: 'Customize your own 10 background and 5 text color slots in addition to space category presets.',
        },
      ],
    },
    {
      title: {
        ko: '제안 일정 투표 · 일정 내 실시간 채팅 · 하위 일정(Sub-Events)',
        ja: '提案予定の投票・予定内チャット・サブ予定',
        en: 'Proposed Event Voting, Event Chat & Sub-Events',
      },
      badge: { ko: '협업 조율', ja: 'スケジュール調整', en: 'Group Planning' },
      tone: 'violet',
      description: {
        ko: '아직 확정되지 않은 날짜는 [제안 일정]으로 올려 멤버 투표를 받은 뒤 확정하고, 확정된 여행·행사는 일자별 하위 일정과 채팅으로 꼼꼼히 관리합니다.',
        ja: '未確定の日程は［提案予定］として投票を集めて確定し、旅行やイベントは日別サブ予定とリアルタイムチャットで詳細管理できます。',
        en: 'Float tentative dates as Proposed events for voting, then manage details with per-event chat and Day 1..N sub-events.',
      },
      steps: [
        {
          ko: '제안 일정이 있으면 달력 상단에 [조율 중인 제안 일정] 바가 나타납니다. 상세 창에서 가능(👍)/불가(👎) 투표 후 [확정]을 누르면 나머지 후보 제안을 한 번에 정리할 수도 있습니다.',
          ja: '提案予定があると上部に［調整中の提案予定］バーが表示されます。投票後に［確定］すると他の候補提案をまとめて取り消すことも可能です。',
          en: 'Open proposed events from the top quick strip to vote (Available/Unavailable) and confirm (optionally cancelling sibling proposals).',
        },
        {
          ko: '여러 날에 걸친 일정은 상세 모달 안의 [하위 일정]에서 Day 1..N 탭별로 세부 일정·완료 체크·순서 변경·개별 리마인더를 관리할 수 있습니다.',
          ja: '複数日にわたる予定は詳細モーダル内の［サブ予定］でDay 1..Nタブ別に細分化・完了チェック・並び替え・個別通知が可能です。',
          en: 'For multi-day events, use Sub-Events inside the detail modal to organize Day 1..N itineraries with checklists, reordering, and per-item reminders.',
        },
      ],
    },
    {
      title: {
        ko: '일정 빠른 이동 · 복사 & 최근 10개 일정에서 바로 복사',
        ja: '予定の移動・コピー＆最近の予定10件から即コピー',
        en: 'Quick Move, Copy & Recent-10 Copy Sheet',
      },
      badge: { ko: '빠른 편집', ja: '時短操作', en: 'Fast Editing' },
      tone: 'amber',
      description: {
        ko: '자주 반복되는 일정이나 날짜가 바뀐 일정을 드래그, 우클릭/길게 누르기, 또는 최근 추가한 10개 목록에서 1초 만에 복사·이동합니다.',
        ja: '日付変更やよくある予定を、ドラッグ・右クリック／長押し・最近の予定10件リストから素早く移動・コピーできます。',
        en: 'Move or duplicate events via drag-and-drop, context menu / long-press, or the Recent 10 Quick Copy sheet.',
      },
      steps: [
        {
          ko: '이동/복사 모드가 켜지면 달력 상단에 안내 배너가 표시되며, 다른 달로 넘겨서 원하는 날짜를 탭해도 그대로 이동·복사됩니다.',
          ja: '移動／コピーモード中は案内バナーが表示され、別の月へ移動してから日付をタップしてもそのまま移動・コピーできます。',
          en: 'When Move/Copy mode is active, navigate to any month and tap the destination date to drop or duplicate the event.',
        },
      ],
    },
  ],
  deviceControls: [
    {
      platform: 'PC',
      title: {
        ko: '우측 일별 일정 패널 · 드래그 이동 · 마우스 우클릭',
        ja: '右側の日別パネル・ドラッグ移動・右クリックメニュー',
        en: 'Right Agenda Sidebar, Drag-and-Drop & Right-Click',
      },
      description: {
        ko: '넓은 화면(1280px 이상)에서는 달력 오른쪽에 선택한 날짜의 일정 패널이 항상 표시됩니다. 일정 막대를 다른 날짜 칸으로 드래그해 이동할 수 있고, 일정 우클릭으로 이동·복사·수정·삭제를, 빈 날짜 칸 우클릭으로 빠른 추가/최근 10개 복사 창을 열 수 있습니다.',
        ja: '大画面（1280px以上）では右側に選択日の予定パネルが常時表示されます。予定バーを別の日へドラッグ移動でき、予定の右クリックで編集メニュー、日付セルの右クリックでクイック追加／最近10件コピーが開きます。',
        en: 'On wide screens (1280px+), the Selected Day Agenda stays visible on the right. Drag event bars to another date, right-click an event for actions, or right-click a date cell for Quick Add / Recent 10 Copy.',
      },
    },
    {
      platform: 'MOBILE',
      title: {
        ko: '좌우 스와이프 월 이동 · 하단 일별 시트 · 길게 눌러 드래그',
        ja: '左右スワイプで月切替・下部シート・長押しドラッグ',
        en: 'Swipe Months, Day Bottom Sheet & Long-Press Drag',
      },
      description: {
        ko: '달력을 좌우로 스와이프해 이전/다음 달로 부드럽게 넘길 수 있습니다. 날짜를 탭하면 하단 일별 시트가 열리고, 날짜 칸이나 일정 막대를 길게 누르면 빠른 추가/액션 메뉴가 열립니다. 하단 시트 안의 일정 카드를 길게 누르면 시트가 접히며 달력 날짜 칸으로 직접 드래그 이동할 수 있습니다.',
        ja: 'カレンダーを左右スワイプして滑らかに月を切り替えられます。日付タップで下部シートが開き、日付や予定の長押しでクイック追加／操作メニューが開きます。下部シート内の予定カードを長押しするとシートが閉じてカレンダー上へ直接ドラッグ移動できます。',
        en: 'Swipe left/right to switch months smoothly. Tap a date for the Day Bottom Sheet, long-press a date/event for quick actions, or long-press an event card inside the sheet to drag it straight onto a calendar cell.',
      },
    },
  ],
  pushRules: [
    {
      trigger: {
        ko: '일정 생성·제안 / 수정 / 이동 / 복사 / 제안 확정 / 일정 댓글(채팅)',
        ja: '予定の作成・提案／編集／移動／コピー／提案確定／予定チャット',
        en: 'Event created/proposed, edited, moved, copied, confirmed, or commented',
      },
      recipients: {
        ko: '해당 일정의 [참석자]로 지정된 스페이스 멤버 (작업한 본인 제외)',
        ja: '予定の［参加者］に指定されたスペースメンバー（操作した本人を除く）',
        en: 'Selected event attendees in the space (excluding the actor)',
      },
      condition: {
        ko: '참석자가 1명도 선택되지 않은 일정은 푸시 알림이 발송되지 않습니다. 일정 수정 시 새로 추가된 참석자와 기존 참석자에게 각각 맞춤 안내가 전송됩니다.',
        ja: '参加者が未選択の予定はプッシュ通知されません。編集時は新規追加参加者と既存参加者へそれぞれ案内が届きます。',
        en: 'No push is sent if no attendees are selected. On edit, newly added and existing attendees receive tailored notifications.',
      },
    },
    {
      trigger: {
        ko: '일정 커스텀 리마인더 (상대 알림 & 절대 날짜·시각 알림)',
        ja: '予定カスタムリマインダー（相対・絶対日時）',
        en: 'Event custom reminders (relative & absolute)',
      },
      recipients: {
        ko: '해당 일정의 [참석자]로 지정된 스페이스 멤버 (참석자 미지정 시 발송 안 됨)',
        ja: '予定の［参加者］に指定されたスペースメンバー（未指定時は送信なし）',
        en: 'Selected event attendees (not sent if attendee list is empty)',
      },
      condition: {
        ko: '확정(CONFIRMED)된 일정에서만 동작하며, 종일 일정은 09:00 JST를 기준으로 계산됩니다. 일정 복사 시 상대 알림만 복사되고 절대 날짜 알림은 제외됩니다.',
        ja: '確定(CONFIRMED)予定のみ対象。終日予定は09:00 JST基準。予定コピー時は相対通知のみ引き継がれます。',
        en: 'Confirmed events only. All-day events use 09:00 JST as base time. Copying an event copies relative reminders only.',
      },
    },
    {
      trigger: {
        ko: '하위 일정(Sub-Event) 생성 · 내용 수정 및 하위 일정 리마인더',
        ja: 'サブ予定の作成・内容編集およびサブ予定リマインダー',
        en: 'Sub-event created/edited & sub-event reminders',
      },
      recipients: {
        ko: '생성·수정: 스페이스 전체 멤버(본인 제외) / 리마인더: 상위 일정 참석자 (참석자 없을 시 스페이스 전체 멤버)',
        ja: '作成・編集：スペース全メンバー（本人除く）／ 通知：親予定の参加者（未指定時は全メンバー）',
        en: 'Create/edit: all space peers; reminders: parent attendees (falls back to all space members if none)',
      },
      condition: {
        ko: '하위 일정의 완료 체크 토글만 변경할 때는 푸시를 보내지 않습니다. 하위 일정 리마인더는 미완료 상태이고 상위 일정이 확정된 경우에만 발송됩니다.',
        ja: '完了チェック切替のみではプッシュ通知されません。サブ予定リマインダーは未完了かつ親予定が確定時のみ送信されます。',
        en: 'Toggling sub-event done status sends no push. Sub-event reminders fire only when undone and parent event is confirmed.',
      },
    },
    {
      trigger: {
        ko: '스페이스 기념일 D-Day 리마인더 (매일 09:00 JST 이후)',
        ja: 'スペース記念日D-Dayリマインダー（毎日09:00 JST以降）',
        en: 'Space anniversary D-Day reminder (after 09:00 JST)',
      },
      recipients: {
        ko: '해당 스페이스의 모든 멤버',
        ja: '対象スペースの全メンバー',
        en: 'All members of the space',
      },
      condition: {
        ko: '기념일에 설정된 알림일(당일/1일/3일/7일/14일/30일 전)에 양력·음력 계산 기준으로 하루 1회 발송됩니다.',
        ja: '記念日に設定された通知日（当日・1/3/7/14/30日前）に陽暦・陰暦基準で1日1回送信されます。',
        en: 'Fires once per configured reminder day (0, 1, 3, 7, 14, or 30 days before) for both Solar and Lunar dates.',
      },
    },
    {
      trigger: {
        ko: '일정 삭제 · 투표(👍/👎) · 댓글 삭제 · 기념일 등록/수정/삭제',
        ja: '予定削除・投票・コメント削除・記念日の登録／編集／削除',
        en: 'Event delete, voting, comment delete, anniversary edits',
      },
      recipients: {
        ko: '즉시 푸시 발송 없음',
        ja: '即時プッシュ通知なし',
        en: 'No immediate push',
      },
      condition: {
        ko: '실시간 화면(SSE)과 활동 피드에는 반영되지만 별도의 푸시 알림은 울리지 않습니다.',
        ja: 'リアルタイム画面(SSE)やアクティビティには反映されますがプッシュ通知は送信されません。',
        en: 'Updates in real time via SSE without sending push notifications.',
      },
    },
  ],
  permissions: [
    {
      roleLabel: { ko: '스페이스 방장 (OWNER)', ja: 'スペースオーナー (OWNER)', en: 'Space Owner' },
      roleTone: 'owner',
      summary: {
        ko: '일정·기념일 관리와 함께 스페이스 초대·승인·삭제 권한을 가집니다.',
        ja: '予定・記念日管理に加え、スペースの招待・承認・削除権限を持ちます。',
        en: 'Manages events and anniversaries plus space invites, approvals, and deletion.',
      },
      canDo: [
        {
          ko: '일정·하위 일정·기념일 생성/수정/삭제 및 스페이스 이름·색상·카테고리 라벨 수정',
          ja: '予定・サブ予定・記念日の作成／編集／削除、スペース名・色・カテゴリ編集',
          en: 'Create/edit/delete events, sub-events, anniversaries, and edit space name, color, and labels',
        },
        {
          ko: '초대 링크 재발급, 이메일 즉시 초대, 참여 승인 요청 수락/거절, 멤버 내보내기, 스페이스 삭제',
          ja: '招待リンク再発行、メール即時招待、参加申請の承認／却下、メンバー除外、スペース削除',
          en: 'Regenerate invite links, invite directly by email, approve/reject join requests, remove members, and delete the space',
        },
        {
          ko: '스페이스에 연동된 모든 마인드맵 프로젝트 목록 확인 및 연동 해제',
          ja: 'スペースに連携された全マインドマップ案件の閲覧および連携解除',
          en: 'View all projects linked to the space and unlink any linked project',
        },
      ],
      cannotDo: [
        {
          ko: '다른 멤버가 작성한 일정 채팅 댓글은 방장도 삭제할 수 없으며(작성자 본인만 삭제 가능), 시스템 자동 로그는 삭제할 수 없습니다.',
          ja: '他メンバーが投稿した予定チャットコメントはオーナーでも削除できません（投稿者本人のみ）。システムログも削除不可です。',
          en: 'Cannot delete another member’s event chat comment (author-only) or system log messages.',
        },
      ],
    },
    {
      roleLabel: { ko: '스페이스 멤버 (MEMBER)', ja: 'スペースメンバー (MEMBER)', en: 'Space Member' },
      roleTone: 'member',
      summary: {
        ko: '일정·하위 일정·기념일·채팅을 방장과 동등하게 생성하고 편집할 수 있습니다.',
        ja: '予定・サブ予定・記念日・チャットをオーナーと同等に作成・編集できます。',
        en: 'Equal collaboration access for creating and editing events, sub-events, anniversaries, and chat.',
      },
      canDo: [
        {
          ko: '일정·하위 일정·기념일 생성/수정/이동/복사/투표/확정/삭제 및 스페이스 기본 설정·카테고리 라벨 수정',
          ja: '予定・サブ予定・記念日の作成／編集／移動／コピー／投票／確定／削除、スペース基本設定の編集',
          en: 'Create, edit, move, copy, vote, confirm, and delete events, sub-events, and anniversaries',
        },
        {
          ko: '본인이 작성한 일정 채팅 댓글 삭제 및 스스로 스페이스 나가기',
          ja: '自分が投稿した予定チャットコメントの削除、およびスペースからの自主退出',
          en: 'Delete own event chat comments and leave the space anytime',
        },
      ],
      cannotDo: [
        {
          ko: '스페이스 삭제, 초대 링크 재발급, 다른 멤버 내보내기, 참여 요청 승인/거절은 방장만 가능합니다.',
          ja: 'スペース削除、招待リンク再発行、他メンバー除外、参加申請の承認／却下はオーナー専用です。',
          en: 'Cannot delete the space, regenerate invite links, remove other members, or approve/reject join requests.',
        },
        {
          ko: '마인드맵 프로젝트가 연동된 스페이스에서는 멤버가 초대 링크를 공유하거나 이메일 초대를 보내면 방장 승인 대기 상태로 등록됩니다.',
          ja: 'マインドマップ連携済みスペースでは、メンバーによる招待はオーナー承認待ちとして登録されます。',
          en: 'In project-linked spaces, member invites require Space Owner approval before joining.',
        },
      ],
    },
  ],
  tips: [
    {
      tone: 'tip',
      text: {
        ko: '스페이스가 2개 이상일 때 [전체] 보기에서 일정을 추가하면 에디터 상단에서 어느 스페이스에 저장할지 바로 고를 수 있습니다.',
        ja: 'スペースが2つ以上あり［すべて］表示から予定を追加する場合、エディタ上部で保存先スペースをそのまま選べます。',
        en: 'When adding an event in All Spaces mode, pick the target space right at the top of the Event Editor.',
      },
    },
    {
      tone: 'caution',
      text: {
        ko: '일정 리마인더와 채팅 푸시를 받고 싶다면 [참석자]에 본인과 팀원을 반드시 체크해 두세요. 참석자가 비어 있으면 리마인더 푸시가 발송되지 않습니다.',
        ja: 'リマインダーやチャット通知を受け取るには、必ず［参加者］に自分やメンバーを選択してください。未選択だと通知されません。',
        en: 'Always select yourself and teammates under Attendees if you want reminders and chat pushes — empty attendee lists send no pushes.',
      },
    },
  ],
};

export const CALENDAR_TOUR_STEPS: SpotlightTourStep[] = [
  {
    id: 'calendar-space-month-bar',
    selectors: ['[data-tour="calendar-space-month-bar"]'],
    placement: 'bottom',
    title: {
      ko: '스페이스 전환 & 월 이동 바',
      ja: 'スペース切替＆月移動バー',
      en: 'Space Switcher & Month Navigation',
    },
    description: {
      ko: '개별 스페이스 또는 [전체] 스페이스 모드로 전환하고, 이전/다음 달 및 [오늘] 버튼으로 날짜를 빠르게 이동할 수 있습니다. 우측에서 새 소식과 스페이스 설정도 바로 엽니다.',
      ja: '個別スペースや［すべて］表示へ切り替え、前月・翌月・［今日］ボタンで移動できます。右側には新着フィードやスペース設定もあります。',
      en: 'Switch between individual spaces or All Spaces, navigate months or jump to Today, and open Activity Feed or Space Settings.',
    },
  },
  {
    id: 'calendar-add-event-btn',
    selectors: ['[data-tour="calendar-add-event-btn"]'],
    placement: 'top',
    title: {
      ko: '드래그 가능한 빠른 일정 추가 (+) 버튼',
      ja: 'ドラッグ移動できるクイック予定追加（＋）ボタン',
      en: 'Draggable Quick-Add (+) Button',
    },
    description: {
      ko: '원하는 위치로 드래그해 둘 수 있는 (+) 버튼을 누르면 채팅형 빠른 입력창이 열립니다. "1월15일 오후3시 치과"처럼 자연어로 바로 등록하거나, 빈 상태에서 우측 +로 오늘의 상세 일정 모달을 열 수 있습니다.',
      ja: '好きな位置にドラッグできる（＋）ボタンをタップするとチャット式入力欄が開きます。「1月15日 午後3時 歯医者」のように自然文ですぐ登録でき、空欄で右の＋を押すと今日の詳細モーダルが開きます。',
      en: 'Drag this (+) button anywhere you like and tap to open the chat-style Quick Add bar. Type natural text like "Jan 15 3pm Dentist" or tap + while empty to open today’s full editor.',
    },
    tip: {
      ko: '입력창 왼쪽 끝 📅/☑️ 버튼으로 할 일(Todo)을 바로 만들 수 있고, PC에서는 `/` 또는 `Q` 단축키로도 열립니다.',
      ja: '左端の📅/☑️ボタンでToDoに切替でき、PCでは「/」や「Q」キーでもすぐ開けます。',
      en: 'Use the far-left 📅/☑️ toggle for Todos, or press `/` or `Q` on desktop to open Quick Add.',
    },
  },
  {
    id: 'calendar-anniversary-bar',
    selectors: ['[data-tour="calendar-anniversary-bar"]'],
    placement: 'bottom',
    title: {
      ko: '기념일 · D-Day 바 (양력 & 음력)',
      ja: '記念日・D-Dayバー（陽暦・陰暦）',
      en: 'Anniversary & D-Day Bar',
    },
    description: {
      ko: '생일이나 중요한 기념일을 양력·음력으로 등록해 두면 다가오는 D-Day가 상단에 표시되고, 설정한 며칠 전 아침 9시에 스페이스 멤버 모두에게 알림이 도착합니다.',
      ja: '誕生日や記念日を陽暦・陰暦で登録すると上部にD-Dayが表示され、指定日前の朝9時にスペース全員へ通知が届きます。',
      en: 'Register Solar or Lunar anniversaries to track D-Days at the top and notify all space members at 09:00 JST on your chosen reminder days.',
    },
  },
  {
    id: 'calendar-month-grid',
    selectors: ['[data-tour="calendar-month-grid"]'],
    placement: 'top',
    title: {
      ko: '월간 달력 그리드 & 빠른 조작',
      ja: '月間カレンダーグリッド＆クイック操作',
      en: 'Monthly Grid & Quick Gestures',
    },
    description: {
      ko: '일정을 클릭하면 실시간 채팅·하위 일정(Day 1..N)·투표 창이 열립니다. PC에서는 드래그 이동과 우클릭 메뉴를, 모바일에서는 좌우 월 스와이프와 길게 누르기를 활용해 보세요.',
      ja: '予定をクリックするとチャット・サブ予定・投票が開きます。PCはドラッグ移動や右クリック、モバイルは左右スワイプや長押しが使えます。',
      en: 'Click an event for realtime chat, Day 1..N sub-events, and voting. Use drag/right-click on PC, or swipe/long-press on mobile.',
    },
  },
  {
    id: 'calendar-day-agenda',
    selectors: ['[data-tour="calendar-day-agenda"]'],
    placement: 'left',
    title: {
      ko: '선택한 날짜 상세 일정 패널',
      ja: '選択日の詳細スケジュールパネル',
      en: 'Selected Day Agenda',
    },
    description: {
      ko: 'PC 넓은 화면에서는 우측 패널에, 모바일·태블릿에서는 날짜를 탭할 때 열리는 하단 시트에 선택한 날의 일정·기념일·연동 프로젝트 마감일이 깔끔하게 정리됩니다.',
      ja: 'PCでは右パネルに、モバイル・タブレットでは日付タップ時の下部シートに、選択日の予定・記念日・連携プロジェクト締切がまとまります。',
      en: 'On desktop, the right sidebar shows the selected day’s agenda; on mobile/tablet, tap any date to open the Day Bottom Sheet.',
    },
  },
];
