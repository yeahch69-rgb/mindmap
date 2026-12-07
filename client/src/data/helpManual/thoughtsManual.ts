import { SpotlightTourStep, TabManualData } from './types';

export const THOUGHTS_MANUAL: TabManualData = {
  key: 'thoughts',
  title: {
    ko: '공유 메모장 (생각 보드)',
    ja: '共有メモ帳（思考ボード）',
    en: 'Shared Thought Pad',
  },
  subtitle: {
    ko: '메모·토론 아이디어·체크리스트·일정 조율을 가볍게 올리고, 투표·수정 제안·캘린더/마인드맵 전송까지 한 번에 이어갑니다.',
    ja: 'メモ・議論アイデア・チェックリスト・日程相談を気軽に投稿し、投票・修正提案・カレンダー／マインドマップ連携までシームレスにつなげます。',
    en: 'Capture notes, ideas, checklists, and date proposals together—then vote, merge suggestions, or send to Calendar and Mindmap.',
  },
  overview: {
    ko: '공유 스페이스 멤버들과 실시간으로 자료·생각·할 일을 주고받는 협업 보드입니다. 작성 시 4가지 유형(메모·자료 / 생각·토론 / 할 일·체크리스트 / 일정 조율)을 선택할 수 있으며, 논의가 무르익은 항목은 버튼 한 번으로 공유 캘린더 일정이나 마인드맵 프로젝트로 발전시킬 수 있습니다.',
    ja: '共有スペースのメンバーと資料・アイデア・タスクをリアルタイムに共有するボードです。4タイプ（メモ・資料／思考・議論／チェックリスト／日程調整）を使い分け、まとまった内容はワンクリックで共有カレンダーやマインドマップへ発展させられます。',
    en: 'A realtime collaborative board for your shared spaces. Choose from 4 post types (Note, Idea, Checklist, Schedule), and promote matured thoughts straight into Shared Calendar events or Mindmap projects.',
  },
  overviewNotes: [
    {
      ko: '체크리스트 유형 메모의 모든 항목을 완료하면 자동으로 보관함으로 정리되며, 바로 나타나는 [되돌리기] 토스트로 언제든 복구할 수 있습니다.',
      ja: 'チェックリスト型メモの項目をすべて完了すると自動でアーカイブされ、直後の［元に戻す］トーストからいつでも復元できます。',
      en: 'Completing every item in a Checklist thought automatically archives it, with an immediate Undo toast if you want it back.',
    },
    {
      ko: '새 메모 등록과 댓글/수정 제안은 자동으로 푸시가 발송되지만, 체크리스트 배정·완료·상태 변화 알림은 각 메모 카드의 [종(알림)] 버튼에서 원하는 항목만 선택해 켜는 방식입니다.',
      ja: '新規投稿やコメント／提案は自動通知されますが、担当割当・完了・ステータス変更通知は各カードのベルボタンから必要な項目だけオンにするオプトイン方式です。',
      en: 'New thoughts and comments/proposals push automatically, while checklist assignments, completions, and status changes are opt-in per thought via the card bell button.',
    },
  ],
  features: [
    {
      title: {
        ko: '1초 빠른 등록 작성기 (4가지 메모 유형)',
        ja: '1秒クイック投稿フォーム（4タイプ対応）',
        en: 'Quick Drop Composer (4 Thought Types)',
      },
      badge: { ko: '상단 작성기', ja: '上部フォーム', en: 'Quick Composer' },
      tone: 'emerald',
      description: {
        ko: '목적에 맞는 유형을 골라 제목·본문·첨부파일·#태그·중요 표시와 함께 바로 등록합니다.',
        ja: '目的に合わせたタイプを選び、タイトル・本文・添付・#タグ・重要フラグ付きで即投稿できます。',
        en: 'Pick a type and post with optional title, content, attachments, comma-separated #tags, and an Important flag.',
      },
      steps: [
        {
          ko: '📝 메모·자료: 공지·참고 링크·파일 공유에 적합하며, 멤버들이 [👀 확인했어요]로 읽음 확인을 남길 수 있습니다.',
          ja: '📝 メモ・資料：共有資料や連絡に最適で、メンバーは［👀 確認しました］で既読を残せます。',
          en: 'Note: Best for references and announcements; teammates can tap Acknowledged to confirm they read it.',
        },
        {
          ko: '💡 생각·토론 / 📅 일정 조율: 카드 하단에서 3단계 입장 투표(👍 좋다 / 🤔 고민 / 👎 별로)를 바로 집계하고, 상세 창에서 한 줄 결론(정리됨)을 기록할 수 있습니다.',
          ja: '💡 思考・議論／📅 日程調整：カード下部で3択投票（👍 賛成／🤔 保留／👎 反対）ができ、詳細画面で結論（整理済み）を残せます。',
          en: 'Idea / Schedule: Collect 3-way stance votes directly on the card and record a one-line Conclusion when resolved.',
        },
        {
          ko: '✅ 할 일·체크리스트: 작성 시 Enter로 항목을 연속 추가하고 항목마다 담당 멤버를 지정할 수 있습니다.',
          ja: '✅ チェックリスト：作成時にEnterで項目を連続追加し、項目ごとに担当メンバーを指定できます。',
          en: 'Checklist: Press Enter to rapidly add items and assign a space member to each item.',
        },
      ],
    },
    {
      title: {
        ko: '필터 바 · 세부 상태 칩 · #태그 & 검색',
        ja: 'フィルタバー・ステータスチップ・#タグ＆検索',
        en: 'Filters, Sub-Status Chips, #Tags & Search',
      },
      badge: { ko: '빠른 탐색', ja: '高速検索', en: 'Fast Filtering' },
      tone: 'sky',
      description: {
        ko: '전체·중요·유형별·보관함 필터와 실시간 키워드 검색, 동적 #태그 스트립으로 원하는 메모를 즉시 찾습니다.',
        ja: 'すべて・重要・タイプ別・アーカイブのフィルタとキーワード検索、#タグ一覧から目的のメモをすぐ見つけられます。',
        en: 'Narrow down thoughts by All, Important, Type, Archive, live keyword search, and dynamic #tag pills.',
      },
      steps: [
        {
          ko: '[생각·토론] 필터를 선택하면 [새 생각 / 논의중 / 정리됨] 세부 상태 칩이, [일정] 필터를 선택하면 [제안됨 / 확정됨] 세부 상태 칩이 추가로 표시됩니다.',
          ja: '［思考・議論］選択時は［新着／議論中／整理済み］、［日程］選択時は［提案中／確定］のサブフィルタが表示されます。',
          en: 'Selecting Idea reveals New/Discussing/Resolved sub-chips; selecting Schedule reveals Proposed/Scheduled sub-chips.',
        },
      ],
    },
    {
      title: {
        ko: '카드 인라인 관리 & 상세 모달 (수정 제안 병합 · 수정 이력)',
        ja: 'カード直接操作＆詳細モーダル（修正提案マージ・履歴）',
        en: 'Inline Card Actions & Detail Modal (Proposal Merge & History)',
      },
      badge: { ko: '협업 편집', ja: '共同編集', en: 'Co-Editing' },
      tone: 'violet',
      description: {
        ko: '카드에서 고정(Pin)·중요·보관/복구·체크리스트 토글을 바로 실행하고, 상세 창에서 의견 댓글·문구 수정 제안·이전 수정 이력을 관리합니다.',
        ja: 'カード上でピン留め・重要・アーカイブ・チェック切替ができ、詳細モーダルでコメント・修正提案のマージ・編集履歴を管理できます。',
        en: 'Pin, star, archive, and check off items right on the card; open the detail modal for comments, mergeable edit proposals, and revision history.',
      },
      steps: [
        {
          ko: '상세 모달 댓글에서 [수정 제안] 모드로 대안 문구를 남기면, 다른 멤버가 병합 미리보기를 확인하고 버튼 한 번으로 본문에 바로 반영할 수 있습니다.',
          ja: '詳細コメントで［修正提案］を送ると、マージプレビューを確認してワンクリックで本文へ反映できます。',
          en: 'Submit an Edit Proposal in comments so teammates can preview and apply the suggested text directly into the thought.',
        },
      ],
    },
    {
      title: {
        ko: '공유 캘린더 · 마인드맵으로 보내기 (양방향 연동)',
        ja: '共有カレンダー・マインドマップへ送る（相互リンク）',
        en: 'Send to Shared Calendar & Mindmap (Bidirectional)',
      },
      badge: { ko: '3방향 브릿지', ja: '3方向ブリッジ', en: '3-Way Bridge' },
      tone: 'amber',
      description: {
        ko: '메모 카드 하단의 [📅 날짜 제안]과 [📘 마인드맵] 버튼으로 아이디어를 곧바로 일정이나 프로젝트로 전환합니다.',
        ja: 'カード下部の［📅 日程提案］や［📘 マインドマップ］ボタンから、メモをそのまま予定やプロジェクトへ展開できます。',
        en: 'Turn any thought into a calendar event or mindmap item using the Propose Date and Mindmap buttons on the card footer.',
      },
      steps: [
        {
          ko: '[📅 날짜 제안]에서는 캘린더에 투표용 [제안 일정]으로 올리거나 즉시 [확정 일정]으로 등록할 수 있으며, 색상과 참석자도 함께 고릅니다.',
          ja: '［📅 日程提案］では投票用の［提案予定］または即時の［確定予定］として色・参加者付きで登録できます。',
          en: 'Propose Date lets you create either a tentative Proposed event or an immediately Confirmed event with colors and attendees.',
        },
        {
          ko: '[📘 마인드맵]에서는 새 프로젝트 시작, 기존 프로젝트의 아이디어 추가, 또는 기존 프로젝트의 타임라인 기록 추가 중 선택할 수 있습니다.',
          ja: '［📘 マインドマップ］では新規プロジェクト作成、既存プロジェクトへのアイデア追加、タイムライン記録追加から選べます。',
          en: 'Send to Mindmap lets you start a new project, add an idea to an existing project, or log a timeline entry.',
        },
      ],
    },
    {
      title: {
        ko: '메모별 맞춤 푸시 알림 설정',
        ja: 'メモ別のプッシュ通知カスタマイズ',
        en: 'Per-Thought Push Notification Preferences',
      },
      badge: { ko: '옵트인 알림', ja: 'オプトイン通知', en: 'Opt-In Alerts' },
      tone: 'rose',
      description: {
        ko: '불필요한 알림 피로를 줄이기 위해 각 메모 카드의 종(🔔) 버튼에서 내가 받고 싶은 변화 알림만 4가지 항목별로 켤 수 있습니다.',
        ja: '通知疲れを防ぐため、各カードのベル（🔔）ボタンから受け取りたい変化通知だけを4項目ごとにオンにできます。',
        en: 'Avoid notification noise by toggling up to 4 granular change alerts per thought from each card’s bell icon.',
      },
      steps: [
        {
          ko: '선택 가능 항목: ① 담당자 배정 시 ② 체크리스트 전체 완료 시 ③ 결론·정리됨 시 ④ 개별 체크 포함 모든 상태 변화 (기본값은 모두 꺼짐).',
          ja: '選択項目：①担当割当時 ②チェック全完了時 ③結論・整理時 ④個別チェック含む全変化（初期値はすべてオフ）。',
          en: 'Options: Assigned to item, All checklist items done, Thought resolved, or All state changes (all default OFF).',
        },
      ],
    },
  ],
  deviceControls: [
    {
      platform: 'PC',
      title: {
        ko: '다단 카드 그리드 & 빠른 키보드 단축키',
        ja: 'マルチカラムグリッド＆キーボード操作',
        en: 'Multi-Column Grid & Keyboard Shortcuts',
      },
      description: {
        ko: '화면 너비에 따라 2열~4열 카드 그리드로 많은 메모를 한눈에 봅니다. 상단 작성기에서 Ctrl/Cmd+Enter로 바로 등록하고, 체크리스트 입력창에서는 Enter로 항목을 연속 추가할 수 있습니다.',
        ja: '画面幅に応じて2〜4列のカードグリッドで一覧表示します。投稿欄ではCtrl/Cmd+Enterで即投稿、チェックリスト欄ではEnterで項目を連続追加できます。',
        en: 'Cards expand up to 4 columns on wide screens. Press Ctrl/Cmd+Enter in the composer to post immediately, or Enter to add checklist items.',
      },
    },
    {
      platform: 'MOBILE',
      title: {
        ko: '단일 컬럼 카드 · 아이콘 컴팩트 툴바 · 뒤로가기 모달 닫기',
        ja: '1列カード・コンパクトツールバー・戻るキー対応',
        en: 'Single-Column Cards, Compact Toolbar & Back Gesture',
      },
      description: {
        ko: '모바일에서는 1열 카드로 깔끔하게 정렬되며 상단 툴바가 아이콘 중심으로 압축됩니다. 상세 모달이나 날짜 제안 창이 열려 있을 때 기기 뒤로가기 버튼으로 자연스럽게 닫을 수 있습니다.',
        ja: 'モバイルでは1列カードで見やすく表示され、上部バーはアイコン中心に最適化されます。詳細モーダルは端末の戻る操作で閉じられます。',
        en: 'Cards stack cleanly in a single column with compact icon controls, and open modals respond to your device’s back button.',
      },
    },
  ],
  pushRules: [
    {
      trigger: {
        ko: '새 메모 등록 (또는 마인드맵에서 공유 메모로 전송)',
        ja: '新規メモ投稿（またはマインドマップから共有メモへ送信）',
        en: 'New thought posted (or sent from Mindmap)',
      },
      recipients: {
        ko: '해당 스페이스의 모든 멤버 (작성한 본인 제외)',
        ja: '対象スペースの全メンバー（投稿した本人を除く）',
        en: 'All space members (excluding the author)',
      },
      condition: {
        ko: '항상 자동 발송됩니다. [❗ 중요 메모]로 등록하면 중요 표시가 포함된 제목으로 전송됩니다.',
        ja: '常に自動送信されます。［❗重要メモ］の場合は重要マーク付きのタイトルで届きます。',
        en: 'Always sent automatically, with highlighted copy when marked as Important.',
      },
    },
    {
      trigger: {
        ko: '메모 댓글 · 문구 수정/추가 제안 작성 및 제안 반영(병합)',
        ja: 'メモコメント・修正／追加提案の投稿および提案マージ',
        en: 'Thought comment, edit/add proposal, or proposal applied',
      },
      recipients: {
        ko: '해당 메모 작성자 및 기존에 댓글을 남긴 참여자 (작업한 본인 제외)',
        ja: 'メモ作成者および過去にコメントした参加者（操作した本人を除く）',
        en: 'Thought author and prior commenters in the space (excluding the actor)',
      },
      condition: {
        ko: '메모별 알림 설정과 무관하게 대화 참여자에게 자동 발송됩니다.',
        ja: 'メモ別通知設定に関係なく、議論参加者へ自動送信されます。',
        en: 'Sent automatically to discussion participants regardless of per-thought opt-in toggles.',
      },
    },
    {
      trigger: {
        ko: '체크리스트 담당자 배정 / 전체 완료 자동 보관 / 결론·정리됨 / 상태·유형 변경 / 확인했어요',
        ja: 'チェック担当割当／全完了アーカイブ／結論・整理／状態変更／確認しました',
        en: 'Checklist assigned, all-done archive, resolved, status/type change, or acknowledged',
      },
      recipients: {
        ko: '해당 메모의 종(🔔) 설정에서 해당 알림을 켜 둔 스페이스 멤버 (본인 제외)',
        ja: '該当メモのベル（🔔）設定で対象通知をオンにしているメンバー（本人除く）',
        en: 'Space members who opted in for that alert on this thought (excluding the actor)',
      },
      condition: {
        ko: '기본값은 모두 꺼짐(OFF)입니다. 담당자로 배정되더라도 본인이 해당 메모의 [담당자 배정] 또는 [모든 상태 변화] 알림을 켜 두었을 때만 푸시가 도착합니다. 제목/본문/태그/고정/중요만 수정하거나 이모지 반응·삭제할 때는 발송되지 않습니다.',
        ja: '初期値はすべてオフです。担当割当でも対象メモの通知をオンにしている場合のみ届きます。本文やタグの編集・スタンプ反応・削除では送信されません。',
        en: 'All 4 toggles default OFF. Even assignees receive a push only if they enabled Assigned or All Changes on that thought. Content/tag edits, reactions, and deletes send no push.',
      },
    },
  ],
  permissions: [
    {
      roleLabel: { ko: '스페이스 방장 (OWNER)', ja: 'スペースオーナー (OWNER)', en: 'Space Owner' },
      roleTone: 'owner',
      summary: {
        ko: '모든 메모 협업 기능에 더해 다른 멤버의 댓글도 정리(삭제)할 수 있습니다.',
        ja: 'すべてのメモ共同編集に加え、他メンバーのコメント削除も可能です。',
        en: 'Full thought collaboration access plus moderation ability to delete any comment.',
      },
      canDo: [
        {
          ko: '메모·체크리스트 작성/수정/보관/삭제, 수정 제안 반영, 캘린더·마인드맵 전송',
          ja: 'メモ・チェックリストの作成／編集／保管／削除、提案マージ、カレンダー／マップ連携',
          en: 'Create, edit, archive, delete thoughts/checklists, apply proposals, and send to Calendar/Mindmap',
        },
        {
          ko: '스페이스 내 모든 메모 댓글 삭제 및 스페이스 설정·멤버·승인 관리',
          ja: 'スペース内の全メモコメント削除、およびスペース設定・メンバー・承認管理',
          en: 'Delete any thought comment in the space and manage space settings, members, and approvals',
        },
      ],
      cannotDo: [
        {
          ko: '다른 사람의 개인별 메모 알림 설정(🔔)은 대신 변경할 수 없습니다(각 사용자 계정에 개별 저장).',
          ja: '他メンバーのメモ別通知設定（🔔）は変更できません（各ユーザーごとに保存されます）。',
          en: 'Cannot modify another member’s per-thought notification preferences (stored per user).',
        },
      ],
    },
    {
      roleLabel: { ko: '스페이스 멤버 (MEMBER)', ja: 'スペースメンバー (MEMBER)', en: 'Space Member' },
      roleTone: 'member',
      summary: {
        ko: '메모·체크리스트·투표·제안·연동 기능을 방장과 동등하게 사용합니다.',
        ja: 'メモ・チェックリスト・投票・提案・連携機能をオーナーと同等に使えます。',
        en: 'Equal collaboration access to create, edit, vote, propose, and bridge thoughts.',
      },
      canDo: [
        {
          ko: '메모·체크리스트 작성/수정/고정/중요/보관/삭제, 확인·투표·이모지 반응, 수정 제안 작성 및 병합 반영',
          ja: 'メモ・チェックリストの作成／編集／ピン留め／重要／保管／削除、投票・反応、修正提案と反映',
          en: 'Create, edit, pin, star, archive, delete thoughts/checklists, vote, react, and apply proposals',
        },
        {
          ko: '캘린더 날짜 제안·확정, 마인드맵 전송, 본인이 작성한 메모 댓글 삭제',
          ja: 'カレンダー日程提案・確定、マインドマップ送信、自分のコメント削除',
          en: 'Propose/confirm calendar dates, send to Mindmap, and delete own thought comments',
        },
      ],
      cannotDo: [
        {
          ko: '다른 멤버가 작성한 메모 댓글 삭제 및 스페이스 삭제·방장 승인 권한은 제한됩니다.',
          ja: '他メンバーのコメント削除、スペース削除、オーナー承認権限は制限されます。',
          en: 'Cannot delete another member’s comments, delete the space, or approve owner-only join requests.',
        },
      ],
    },
  ],
  tips: [
    {
      tone: 'tip',
      text: {
        ko: '장보기 목록이나 행사 준비물처럼 여러 사람이 함께 지워나가는 목록은 [✅ 할 일·체크리스트] 유형으로 올리고, 완료 알림이 필요할 때 카드의 종(🔔)에서 [체크리스트 전체 완료 시]를 켜 두면 편리합니다.',
        ja: '買い物リストや準備リストは［✅ チェックリスト］で投稿し、カードのベル（🔔）から［全完了時］をオンにしておくと完了を見逃しません。',
        en: 'For shared packing or prep lists, use Checklist type and turn on "All items done" in the card’s bell icon so you know the moment everything is checked off.',
      },
    },
    {
      tone: 'tip',
      text: {
        ko: '메모 본문을 직접 덮어쓰기 조심스러울 때는 상세 창 댓글에서 [수정 제안]을 남겨 보세요. 작성자나 팀원이 병합 미리보기를 보고 안전하게 반영할 수 있습니다.',
        ja: '本文を直接書き換えるのが気になるときは、詳細コメントで［修正提案］を使うと安全にプレビュー確認してから反映できます。',
        en: 'When hesitant to overwrite someone’s wording directly, post an Edit Proposal in the detail modal so teammates can preview and merge it safely.',
      },
    },
  ],
};

export const THOUGHTS_TOUR_STEPS: SpotlightTourStep[] = [
  {
    id: 'thoughts-type-selector',
    selectors: ['[data-tour="thoughts-type-selector"]'],
    placement: 'bottom',
    title: {
      ko: '4가지 메모 유형 선택',
      ja: '4タイプのメモ切替',
      en: 'Choose from 4 Thought Types',
    },
    description: {
      ko: '단순 공유용 [메모·자료], 투표·결론을 모으는 [생각·토론], 담당자 지정이 가능한 [할 일·체크리스트], 날짜를 잡는 [일정 조율] 중 목적에 맞게 고르세요.',
      ja: '資料共有の［メモ・資料］、投票・結論をまとめる［思考・議論］、担当割当できる［チェックリスト］、［日程調整］から選べます。',
      en: 'Pick Note (with read acknowledgements), Idea (with voting & conclusion), Checklist (with assignees), or Schedule.',
    },
  },
  {
    id: 'thoughts-composer',
    selectors: ['[data-tour="thoughts-composer"]'],
    placement: 'bottom',
    title: {
      ko: '1초 빠른 메모 등록',
      ja: '1秒クイック投稿',
      en: 'Quick Drop Composer',
    },
    description: {
      ko: '본문과 #태그, 첨부파일, 중요 표시를 넣어 바로 공유하세요. 체크리스트 유형에서는 Enter로 항목을 연속 추가하고 멤버별 담당자를 지정할 수 있습니다.',
      ja: '本文・#タグ・添付ファイル・重要フラグを付けて即共有できます。チェックリストではEnterで項目を連続追加できます。',
      en: 'Post notes with #tags, attachments, and importance flags. In Checklist mode, press Enter to add items rapidly.',
    },
  },
  {
    id: 'thoughts-filter-bar',
    selectors: ['[data-tour="thoughts-filter-bar"]'],
    placement: 'bottom',
    title: {
      ko: '유형 · 상태 · 보관함 필터 & 검색',
      ja: 'タイプ・状態・アーカイブ絞り込み＆検索',
      en: 'Filter & Search Thoughts',
    },
    description: {
      ko: '중요 메모만 모아 보거나 유형·보관함별로 걸러내고, 키워드와 #태그로 필요한 메모를 즉시 찾을 수 있습니다.',
      ja: '重要メモやタイプ・アーカイブ別に絞り込み、キーワードや#タグで必要なメモをすぐ見つけられます。',
      en: 'Filter by Important, Type, or Archive, and search across notes, checklist items, and #tags.',
    },
  },
  {
    id: 'thoughts-card-grid',
    selectors: ['[data-tour="thoughts-card-grid"]', '[data-tour="thoughts-empty-state"]'],
    placement: 'top',
    title: {
      ko: '공유 메모 카드 & 맞춤 알림(🔔)',
      ja: '共有メモカード＆個別通知（🔔）',
      en: 'Thought Cards & Per-Card Alerts',
    },
    description: {
      ko: '카드에서 바로 확인했어요·투표·체크리스트 완료를 누르고, 카드 상단의 종(🔔) 버튼으로 담당자 배정·전체 완료 등 받고 싶은 변화 알림만 켜 둘 수 있습니다.',
      ja: 'カード上で既読・投票・チェック完了を操作でき、右上のベル（🔔）から必要な変化通知だけをオンにできます。',
      en: 'Interact directly on cards (acknowledge, vote, check off items) and tap the card bell icon to opt into specific change alerts.',
    },
  },
  {
    id: 'thoughts-bridge-actions',
    selectors: ['[data-tour="thoughts-bridge-actions"]'],
    placement: 'top',
    title: {
      ko: '캘린더 · 마인드맵으로 보내기 & 수정 제안',
      ja: 'カレンダー・マインドマップ連携＆修正提案',
      en: 'Send to Calendar / Mindmap & Proposals',
    },
    description: {
      ko: '메모 카드 하단에서 [📅 날짜 제안]으로 공유 캘린더 일정을 만들거나 [📘 마인드맵]으로 프로젝트에 바로 연결하고, [💬 의견·제안]으로 문구 수정 제안을 주고받을 수 있습니다.',
      ja: 'カード下部から［📅 日程提案］でカレンダー登録、［📘 マインドマップ］で案件連携、［💬 意見・提案］で修正提案のマージができます。',
      en: 'Use Propose Date to create calendar events, Mindmap to link to a project, or Comments to exchange mergeable edit proposals.',
    },
  },
];
