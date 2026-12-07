import { SpotlightTourStep, TabManualData } from './types';

export const MINDMAP_MANUAL: TabManualData = {
  key: 'mindmap',
  title: {
    ko: '프로젝트 마인드맵 · 타임라인',
    ja: 'プロジェクトマインドマップ・タイムライン',
    en: 'Project Mindmap & Timeline',
  },
  subtitle: {
    ko: '프로젝트의 최초 의도·대화 맥락·턴(차례)·아이디어를 타임라인과 마인드맵으로 한눈에 추적합니다.',
    ja: 'プロジェクトの最初の意図・やり取りの文脈・ターン（順番）・アイデアをタイムラインとマインドマップで一覧管理します。',
    en: 'Track project intent, conversation context, turns, and ideas across timeline and mindmap views.',
  },
  overview: {
    ko: '개인(SOLO) 또는 협업(COLLAB) 프로젝트를 만들어 "지금 누구 차례(턴)인지", "왜 시작했는지(최초 의도)", "다음에 할 일과 마감일"을 잊지 않도록 관리하는 핵심 작업 공간입니다. 프로젝트 안에 기록한 내용과 아이디어는 타임라인, 관계 마인드맵, 자유 마인드맵 3가지 시점으로 즉시 전환해 볼 수 있습니다.',
    ja: '個人(SOLO)または共同(COLLAB)プロジェクトを作成し、「今だれのターンか」「なぜ始めたか（最初の意図）」「次のアクションと締切」を忘れずに管理する中心ワークスペースです。記録やアイデアはタイムライン・関係マインドマップ・自由マインドマップの3視点で即座に切り替えられます。',
    en: 'Create Solo or Collaborative projects so you never lose track of whose turn it is, why you started (Pinned Intent), or upcoming deadlines. Switch seamlessly between Timeline, Structured Mindmap, and Free Mindmap views.',
  },
  overviewNotes: [
    {
      ko: '상단 3초 빠른 메모(인박스)에 떠오른 생각을 먼저 던져두고, 나중에 원하는 프로젝트의 기록이나 아이디어로 바로 배치할 수 있습니다.',
      ja: '上部の3秒クイックメモ（インボックス）に思いつきを先に保存し、後から任意のプロジェクトの記録やアイデアへ配置できます。',
      en: 'Capture fleeting thoughts in the 3-second Quick Inbox at the top and assign them to any project as an entry or idea later.',
    },
    {
      ko: '협업 프로젝트를 공유 스페이스와 연동하면 프로젝트 마감일·다음 할 일이 공유 캘린더에 자동 동기화되고, 기록을 공유 메모장·캘린더로 바로 보낼 수 있습니다.',
      ja: '共同プロジェクトを共有スペースと連携すると、プロジェクト締切や次のアクションが共有カレンダーへ自動同期され、記録をメモ帳やカレンダーへ直接送れます。',
      en: 'Linking a collaborative project to a Shared Space automatically syncs project deadlines to the Shared Calendar and lets you send entries to Thought Pad or Calendar.',
    },
  ],
  features: [
    {
      title: {
        ko: '3초 빠른 메모 (미분류 인박스)',
        ja: '3秒クイックメモ（未分類インボックス）',
        en: '3-Second Quick Capture Inbox',
      },
      badge: { ko: '개인 전용', ja: '個人専用', en: 'Private' },
      tone: 'amber',
      description: {
        ko: '프로젝트를 고르기 전에 급한 메모나 아이디어를 즉시 던져두는 비공개 임시 보관함입니다.',
        ja: 'プロジェクトを選ぶ前に急ぎのメモやアイデアを即座に保存できる非公開の一時保管ボックスです。',
        en: 'A private scratchpad to capture quick notes before deciding which project they belong to.',
      },
      steps: [
        {
          ko: '입력창에 내용을 적고 [던져두기]를 누르면 미분류 인박스에 저장됩니다.',
          ja: '内容を入力して［保存］を押すと未分類インボックスに蓄積されます。',
          en: 'Type a note and click Drop to save it to your unassigned inbox.',
        },
        {
          ko: '인박스 항목에서 [배치]를 누르면 원하는 프로젝트의 의도·메모 / 대화(나·상대방) / 진행 완료 / 아이디어 노트로 바로 이동합니다.',
          ja: 'インボックス項目で［配置］を押すと、対象プロジェクトの意図メモ・会話（自分／相手）・完了記録・アイデアノートへ移動できます。',
          en: 'Click Assign on any inbox item to move it into a project as an Intent/Note, Dialogue (Me/Them), Progress, or Idea node.',
        },
      ],
    },
    {
      title: {
        ko: '망각 방지 4대 턴 대시보드 & 보기 모드 전환',
        ja: '忘れ防止4大ターンダッシュボード＆表示切替',
        en: '4-Card Turn Dashboard & View Modes',
      },
      badge: { ko: '목록 화면', ja: '一覧画面', en: 'List View' },
      tone: 'emerald',
      description: {
        ko: '내 턴, 상대 대기, 방치·미정, 완료·보류 4개 카드로 지금 챙겨야 할 프로젝트를 즉시 필터링하고, 3가지 보기로 전환합니다.',
        ja: '自分のターン・相手待ち・放置／未定・完了／保留の4カードで今対応すべき案件を絞り込み、3つの表示へ切り替えられます。',
        en: 'Filter projects instantly with 4 live status cards (My Turn, Waiting, Stale, Done/Hold) and switch between 3 views.',
      },
      steps: [
        {
          ko: '모드 필터(전체 / 개인 / 협업)와 제목·의도·상대방 검색으로 원하는 프로젝트를 빠르게 찾습니다.',
          ja: 'モードフィルタ（すべて／個人／共同）とタイトル・意図・相手名検索で素早く絞り込めます。',
          en: 'Use the mode filter (All / Solo / Collab) and search bar (title, intent, partner) to locate projects quickly.',
        },
        {
          ko: '[턴 보드]는 상태별 컬럼으로, [방치·목록]은 오래 멈춘 프로젝트 우선 목록으로, [시각화]는 가로 날짜 타임라인·관계 마인드맵·자유 마인드맵으로 보여줍니다.',
          ja: '［ターンボード］は状態別カラム、［放置・一覧］は更新が止まった順の一覧、［視覚化］は横型タイムライン・関係マップ・自由マップで表示します。',
          en: 'Switch between Turn Board (columns), Priority/Stale List, and Visual Mode (Horizontal Timeline, Tree Mindmap, Free Mindmap).',
        },
      ],
    },
    {
      title: {
        ko: '프로젝트 상세: 최초 의도 · 1탭 턴 전환 · 응답 대기 알림',
        ja: 'プロジェクト詳細：最初の意図・1タップターン切替・返信待ち通知',
        en: 'Project Detail: Pinned Intent, 1-Tap Turn & Wait Alert',
      },
      badge: { ko: '핵심 워크플로', ja: 'コア機能', en: 'Core Workflow' },
      tone: 'sky',
      description: {
        ko: '프로젝트 상단에서 최초 의도와 현재 방향을 비교하고, 턴 상태를 1탭으로 전환하며 나만의 응답 대기 기간 알림을 설정할 수 있습니다.',
        ja: 'プロジェクト上部で最初の意図と現在の方向を比較し、ターンを1タップで切り替え、自分専用の返信待ちリマインダーを設定できます。',
        en: 'Compare your initial intent with current focus, toggle turn status in one tap, and set private overdue wait alerts.',
      },
      steps: [
        {
          ko: '의도 박스를 클릭해 현재 방향을 수정(Ctrl/Cmd+Enter 저장)하고, [최초 의도·왜 시작했나 보기]로 원래 목적을 언제든 되돌아볼 수 있습니다.',
          ja: '意図ボックスをクリックして現在の方向を編集（Ctrl/Cmd+Enter保存）でき、［最初の意図を見る］で原点を確認できます。',
          en: 'Edit Current Focus inline (Ctrl/Cmd+Enter to save) and toggle View Initial Intent anytime to stay aligned.',
        },
        {
          ko: '[상대 턴]으로 전환하면 비공개 응답 대기 패널이 열립니다. 1~90일 대기 기간을 설정하면 기한이 지났을 때 나에게만 확인 푸시가 도착합니다.',
          ja: '［相手のターン］へ切り替えると非公開の待機パネルが開きます。1〜90日を設定すると期限超過時に自分だけへ通知が届きます。',
          en: 'Switching to Their Turn opens a private Wait Panel (1–90 days); if overdue, only you receive a check-in push notification.',
        },
      ],
    },
    {
      title: {
        ko: '타임라인 기록 · 첨부파일 · 수정 요청',
        ja: 'タイムライン記録・添付ファイル・修正リクエスト',
        en: 'Timeline Entries, Attachments & Revision Requests',
      },
      badge: { ko: '협업 안전장치', ja: '共同安全設計', en: 'Safe Collab' },
      tone: 'violet',
      description: {
        ko: '나·상대방 대화, 아이디어, 의도·결정, 완료 기록을 발생 일시·마감 일시·첨부파일과 함께 시간순으로 쌓아갑니다.',
        ja: '自分／相手の会話・アイデア・決定事項・完了記録を、発生日時・締切日時・添付ファイルと一緒に時系列で記録します。',
        en: 'Log dialogues (Me/Them), ideas, decisions, and progress entries chronologically with occurrence time, due date/time, and attachments.',
      },
      steps: [
        {
          ko: '기록 작성 시 마인드맵 연결 위치(현재 토픽 꼬리에 연결 또는 루트에서 새 서브토픽 시작)와 자동 턴 전환 여부를 함께 지정할 수 있습니다.',
          ja: '記録作成時にマインドマップの接続先（現在のトピック末尾またはルートから新規ブランチ）や自動ターン切替を指定できます。',
          en: 'Choose where the entry attaches in the mindmap (current topic tail or new root branch) and whether to auto-switch turns.',
        },
        {
          ko: '협업 프로젝트에서 다른 멤버의 기록은 작성자 본인만 직접 수정할 수 있습니다. 수정이 필요하면 카드 메뉴에서 [수정 요청]을 보내 작성자에게 알림을 보냅니다.',
          ja: '共同プロジェクトでは他メンバーの記録は作成者本人のみ直接編集できます。修正が必要な場合はカードメニューから［修正リクエスト］を送ります。',
          en: 'In collaborative projects, only an entry’s author can edit it directly; teammates can send a Revision Request from the card menu.',
        },
      ],
    },
    {
      title: {
        ko: '관계 마인드맵 & 자유 마인드맵',
        ja: '関係マインドマップ＆自由マインドマップ',
        en: 'Structured Tree & Free Mindmap',
      },
      badge: { ko: '시각화', ja: '視覚化', en: 'Visual Canvas' },
      tone: 'rose',
      description: {
        ko: '타임라인 기록과 아이디어를 계층 트리(관계 마인드맵) 또는 자유 배치 캔버스(자유 마인드맵)로 연결하고 정리합니다.',
        ja: 'タイムライン記録とアイデアを階層ツリー（関係マップ）または自由配置キャンバス（自由マップ）で整理・接続します。',
        en: 'Organize entries and ideas as a structured tree or a free-form radial canvas with custom relationship links.',
      },
      steps: [
        {
          ko: '노드 끝의 점선 [+] 버튼으로 하위 기록/아이디어를 즉시 추가하고, 툴바 메뉴에서 [노드 연결](원인/참고/블로커/파생 라벨·색상)과 [노드 종속]을 사용할 수 있습니다.',
          ja: 'ノード端の点線［+］で子ノードを即追加でき、ツールバーから［ノード接続］（原因・参考・ブロッカー・派生ラベル）や［階層移動］が可能です。',
          en: 'Click dashed [+] buttons to add child nodes, or use Connect Nodes (cause/ref/blocker/derived labels) and Nest Nodes from the toolbar.',
        },
        {
          ko: '자유 마인드맵에서는 하위 함께 이동, 전체 보기, 중앙 이동, 방사형 재정렬, 마크다운 복사 및 PNG 이미지 저장까지 지원합니다.',
          ja: '自由マインドマップでは子ノード一括移動・全体表示・中央移動・放射状整列・Markdownコピー・PNG画像保存に対応しています。',
          en: 'Free Mindmap also supports Move Subtree with Parent, Fit All, Center View, Radial Reset, Markdown copy, and PNG export.',
        },
      ],
    },
    {
      title: {
        ko: '공유 스페이스 연동 & 3방향 브릿지',
        ja: '共有スペース連携＆3方向ブリッジ',
        en: 'Shared Space Linking & 3-Way Bridge',
      },
      badge: { ko: '캘린더 · 메모장 연동', ja: 'カレンダー・メモ連携', en: 'Cross-Tab Sync' },
      tone: 'slate',
      description: {
        ko: '협업 프로젝트를 공유 스페이스와 연결해 멤버를 함께 관리하고, 기록을 공유 메모장이나 공유 캘린더 일정으로 즉시 보낼 수 있습니다.',
        ja: '共同プロジェクトを共有スペースと連携し、記録を共有メモ帳や共有カレンダー予定へワンクリックで送れます。',
        en: 'Link a collaborative project to a Shared Space to sync deadlines and send entries directly to Thought Pad or Shared Calendar.',
      },
      steps: [
        {
          ko: '프로젝트 상단 브릿지 바에서 [공유 메모로 보내기] 또는 [공유 캘린더 등록]을 누르면 원본과 상호 연결된 항목이 생성됩니다.',
          ja: 'プロジェクト上部のブリッジバーから［共有メモへ送る］または［共有カレンダー登録］を実行すると相互リンクが作成されます。',
          en: 'Use Send to Thought Pad or Add to Shared Calendar in the bridge bar to create bidirectionally linked items.',
        },
        {
          ko: '연동된 프로젝트의 다음 할 일 마감일과 타임라인 마감 일시는 공유 캘린더에도 자동 표시되며, 캘린더에서 바로 수정하거나 완료 처리할 수 있습니다.',
          ja: '連携プロジェクトの次のアクション期限や記録の締切日時は共有カレンダーにも自動表示され、カレンダー側から完了処理も可能です。',
          en: 'Linked project deadlines automatically appear on the Shared Calendar, where they can also be inspected or marked complete.',
        },
      ],
    },
  ],
  deviceControls: [
    {
      platform: 'PC',
      title: {
        ko: '상단 버튼 · 인라인 노드 상세 · 단축키',
        ja: '上部ボタン・インライン詳細・ショートカット',
        en: 'Top Buttons, Inline Inspector & Shortcuts',
      },
      description: {
        ko: '우측 상단 [새 프로젝트] 버튼으로 프로젝트를 만들고, 마인드맵 노드를 클릭하면 캔버스 아래 인라인 패널에 상세 정보가 펼쳐집니다. 의도 편집과 노드 입력창에서 Ctrl/Cmd+Enter로 바로 저장할 수 있습니다.',
        ja: '右上の［新規プロジェクト］ボタンから作成でき、マインドマップのノードをクリックするとキャンバス下部に詳細パネルが表示されます。意図編集やノード入力はCtrl/Cmd+Enterで即保存できます。',
        en: 'Create projects from the top-right button, view mindmap node details inline below the canvas, and press Ctrl/Cmd+Enter to save intent edits or inline node drafts.',
      },
    },
    {
      platform: 'MOBILE',
      title: {
        ko: '드래그 가능 플로팅 + 버튼 · 가장자리 스와이프 · 바텀시트',
        ja: '移動できるフローティング+・端スワイプ・ボトムシート',
        en: 'Draggable + FAB, Edge Swipe & Bottom Sheet',
      },
      description: {
        ko: '스마트폰 목록 화면에서는 우측 하단 플로팅 [+] 버튼(원하는 위치로 드래그 이동 가능)으로 새 프로젝트를 만듭니다. 프로젝트 상세에서는 화면 왼쪽 끝에서 오른쪽으로 스와이프해 목록으로 돌아갈 수 있으며, 마인드맵 노드를 탭하면 끌어올려 확장 가능한 하단 시트가 열립니다.',
        ja: 'スマホ一覧では右下のフローティング［+］（ドラッグ移動可能）から新規作成できます。詳細画面は左端から右スワイプで一覧へ戻れ、ノードをタップすると引き上げ拡張できるボトムシートが開きます。',
        en: 'On smartphones, use the draggable floating [+] button on the list view to create a project. Swipe right from the left edge in project detail to go back, and tap mindmap nodes to open an expandable bottom sheet.',
      },
    },
    {
      platform: 'ALL',
      title: {
        ko: '가로 날짜 타임라인 & 마인드맵 줌/이동',
        ja: '横型タイムライン＆マインドマップ拡大縮小',
        en: 'Timeline Zoom & Mindmap Pan/Zoom',
      },
      description: {
        ko: '시각화 탭의 가로 날짜 타임라인에서는 프로젝트 목록 접기/펼치기, 줌 확대·축소, [오늘] 이동 버튼을 지원하며, 마인드맵 캔버스는 드래그 이동과 확대/축소, 노드 접기를 모두 지원합니다.',
        ja: '視覚化タブの横型タイムラインではプロジェクト一覧の開閉・拡大縮小・［今日］ジャンプが可能で、マインドマップもドラッグ移動・ズーム・枝の折りたたみに対応しています。',
        en: 'Horizontal Timeline supports collapsible project lists, zoom steps, and a Today jump button; mindmap canvases support pan, zoom, and branch folding on all devices.',
      },
    },
  ],
  pushRules: [
    {
      trigger: {
        ko: '협업 프로젝트 변경 · 턴 전환 · 기록/아이디어 추가·수정·삭제 · 마인드맵 구조(연결/종속) 변경',
        ja: '共同プロジェクトの更新・ターン切替・記録／アイデアの追加・編集・削除・マップ構造変更',
        en: 'Collab project updates, turn switch, entry/idea create/edit/delete, mindmap link/nest changes',
      },
      recipients: {
        ko: '해당 협업 프로젝트의 방장 및 참여 멤버 (작업한 본인 제외)',
        ja: '共同プロジェクトのオーナーおよび参加メンバー（操作した本人を除く）',
        en: 'Project owner and members (excluding the actor)',
      },
      condition: {
        ko: '협업(COLLAB) 프로젝트에서만 발송됩니다. 자유 마인드맵의 단순 위치 드래그는 알림을 보내지 않습니다.',
        ja: '共同(COLLAB)プロジェクトのみで送信。自由マップの位置移動だけでは通知されません。',
        en: 'Collaborative projects only. Position-only drags in Free Mindmap do not trigger pushes.',
      },
    },
    {
      trigger: {
        ko: '타임라인 기록 수정 요청 생성 / 해결',
        ja: 'タイムライン記録の修正リクエスト作成／解決',
        en: 'Timeline entry revision request created / resolved',
      },
      recipients: {
        ko: '요청 생성 시: 해당 기록 작성자 / 해결·수정 시: 수정 요청자',
        ja: '作成時：記録の作成者 ／ 解決・修正時：リクエスト送信者',
        en: 'On create: entry author; on resolve/edit: requester(s)',
      },
      condition: {
        ko: '작성자가 해당 기록을 수정하면 열려 있던 수정 요청이 자동 해결되며 요청자에게 알림이 전송됩니다. 요청자가 직접 취소할 때는 발송되지 않습니다.',
        ja: '作成者が記録を編集すると未解決リクエストが自動解決され通知されます。リクエスト者自身の取消時は送信されません。',
        en: 'Editing the entry auto-resolves open requests and notifies requesters. Cancelling your own request sends no push.',
      },
    },
    {
      trigger: {
        ko: '마감일 전날 저녁(20:00) · 당일 아침(08:00) · 시간 지정 마감 1시간 전 / 정각',
        ja: '締切前日20:00・当日朝08:00・時刻指定締切の1時間前／定刻',
        en: 'Deadline eve (20:00), morning (08:00), timed entry 1h before & at due time (JST)',
      },
      recipients: {
        ko: '개인 프로젝트: 본인 / 협업 프로젝트: 방장 및 모든 멤버',
        ja: '個人プロジェクト：本人 ／ 共同プロジェクト：オーナーと全メンバー',
        en: 'Solo: owner; Collab: owner and all project members',
      },
      condition: {
        ko: '완료(DONE)·보류(HOLD) 프로젝트 및 이미 완료 기록이 연결된 항목은 제외됩니다. 같은 날짜/항목은 중복 발송되지 않습니다.',
        ja: '完了(DONE)・保留(HOLD)プロジェクトおよび完了済み項目は除外。重複送信は防止されます。',
        en: 'Excludes Done/Hold projects and already-completed entries. Deduplicated per date/item.',
      },
    },
    {
      trigger: {
        ko: '방치 프로젝트 알림 (매일 09:00 JST 이후)',
        ja: '放置プロジェクト通知（毎日09:00 JST以降）',
        en: 'Stale project alert (after 09:00 JST daily)',
      },
      recipients: {
        ko: '현재 턴 담당자 (개인: 본인 / 협업: 지정된 턴 담당자 또는 상대 턴 멤버)',
        ja: '現在のターン担当者（個人：本人 ／ 共同：指定ターン担当者または相手メンバー）',
        en: 'Current turn holder (Solo: owner; Collab: active turn user or waiting-turn members)',
      },
      condition: {
        ko: '마지막 활동일로부터 방치 기준일(기본 7일, 프로젝트별 설정 가능) 이상 경과한 진행 중 프로젝트에 하루 1회 발송됩니다.',
        ja: '最終更新から放置基準日数（既定7日・設定可）以上経過した進行中案件へ1日1回送信されます。',
        en: 'Sent once per day for active projects idle for at least stale_threshold_days (default 7 days).',
      },
    },
    {
      trigger: {
        ko: '비공개 응답 대기 기한 경과 알림 (07:00~21:00 JST)',
        ja: '非公開の返信待ち期限超過通知（07:00〜21:00 JST）',
        en: 'Private turn-wait overdue alert (07:00–21:00 JST)',
      },
      recipients: {
        ko: '대기 알림을 설정한 본인에게만 발송 (상대방에게는 노출되지 않음)',
        ja: '待機通知を設定した本人のみ（相手には通知・表示されません）',
        en: 'Only the user who set the wait timer (completely private)',
      },
      condition: {
        ko: '상대 턴 상태가 유지된 채 설정한 대기 일수(1~90일)에 도달하면 1회 발송됩니다. 내 턴으로 돌아오거나 완료·보류되면 자동 해제됩니다.',
        ja: '相手ターン状態のまま設定日数（1〜90日）に達すると1回送信。自分のターンへ戻るか完了・保留で自動解除されます。',
        en: 'Fires once when the target date is reached while still waiting. Auto-clears when your turn returns or project closes.',
      },
    },
  ],
  permissions: [
    {
      roleLabel: { ko: '프로젝트 방장 (생성자)', ja: 'プロジェクトオーナー（作成者）', en: 'Project Owner (Creator)' },
      roleTone: 'owner',
      summary: {
        ko: '프로젝트의 모드·연동·초대 링크·삭제를 총괄합니다.',
        ja: 'モード切替・スペース連携・招待リンク・削除を管理します。',
        en: 'Controls project mode, space linking, invite links, approvals, and deletion.',
      },
      canDo: [
        {
          ko: '개인(SOLO) ↔ 협업(COLLAB) 모드 전환 및 프로젝트 삭제 (단독 연동 스페이스 동시 삭제 옵션 포함)',
          ja: '個人(SOLO)↔共同(COLLAB)のモード切替とプロジェクト削除',
          en: 'Switch between Solo and Collab mode and delete the project',
        },
        {
          ko: '방장용 즉시 합류 초대 링크 확인·재발급 및 멤버용 초대 링크 재발급',
          ja: 'オーナー用即時参加リンクの確認・再発行およびメンバー用リンクの再発行',
          en: 'View/regenerate the Owner instant-join invite link and regenerate the Member invite link',
        },
        {
          ko: '공유 스페이스 새로 만들기·연결·연동 해제 및 프로젝트 참여 요청 승인/거절',
          ja: '共有スペースの新規作成・連携・解除および参加申請の承認／却下',
          en: 'Create, link, or unlink a Shared Space and approve/reject project join requests',
        },
        {
          ko: '멤버 내보내기, 프로젝트 내 모든 기록·아이디어 삭제 및 모든 수정 요청 해결',
          ja: 'メンバー削除、プロジェクト内の全記録・アイデア削除および全修正リクエストの解決',
          en: 'Remove members, delete any entry or idea in the project, and resolve any revision request',
        },
      ],
      cannotDo: [
        {
          ko: '다른 멤버가 작성한 타임라인 기록 본문은 방장도 직접 수정할 수 없으며(작성자 본인만 수정 가능), 수정 요청을 보내야 합니다.',
          ja: '他メンバーが書いたタイムライン記録本文はオーナーでも直接編集できず（作成者本人のみ）、修正リクエストを送る必要があります。',
          en: 'Even the Owner cannot directly edit another member’s timeline entry (author-only); send a Revision Request instead.',
        },
        {
          ko: '방장 본인은 프로젝트에서 나가기할 수 없으며, 필요 시 프로젝트를 삭제해야 합니다.',
          ja: 'オーナー自身は退出できず、不要な場合はプロジェクト削除を行います。',
          en: 'The Owner cannot leave the project; delete the project instead if no longer needed.',
        },
      ],
    },
    {
      roleLabel: { ko: '협업 멤버', ja: '共同メンバー', en: 'Project Member' },
      roleTone: 'member',
      summary: {
        ko: '프로젝트 진행·기록·아이디어·마인드맵 편집에 동등하게 참여합니다.',
        ja: '進行・記録・アイデア・マインドマップ編集に同等に参画します。',
        en: 'Collaborates freely on turns, timeline entries, ideas, and mindmap structure.',
      },
      canDo: [
        {
          ko: '프로젝트 제목·의도·턴 상태·다음 할 일·마감일·첨부파일 수정 및 마인드맵 연결·배치 편집',
          ja: 'タイトル・意図・ターン・次のアクション・締切・添付・マインドマップ構造の編集',
          en: 'Edit project title, intent, turn state, next action, deadlines, attachments, and mindmap layout',
        },
        {
          ko: '새 타임라인 기록·아이디어 작성, 본인 기록 수정·삭제, 다른 멤버 기록에 수정 요청 보내기',
          ja: '記録・アイデア作成、自分の記録の編集・削除、他メンバー記録への修正リクエスト送信',
          en: 'Create entries/ideas, edit or delete own entries, and request revisions on teammates’ entries',
        },
        {
          ko: '멤버용 초대 링크 공유 또는 이메일 초대 요청 보내기 (방장 승인 후 합류) 및 스스로 프로젝트 나가기',
          ja: 'メンバー用招待リンク共有やメール招待申請（オーナー承認後に参加）、および自身の退出',
          en: 'Share the member invite link or request email invites (owner approval required), and leave the project anytime',
        },
      ],
      cannotDo: [
        {
          ko: '방장용 즉시 합류 초대 링크 열람·재발급, SOLO/COLLAB 모드 변경, 공유 스페이스 신규 연결, 다른 멤버 내보내기, 프로젝트 삭제는 제한됩니다.',
          ja: 'オーナー用即時招待リンク閲覧・再発行、モード切替、スペース新規連携、他メンバー除外、プロジェクト削除は不可です。',
          en: 'Cannot view/regenerate owner invite links, switch Solo/Collab mode, link new spaces, remove others, or delete the project.',
        },
        {
          ko: '다른 멤버가 작성한 타임라인 기록이나 아이디어는 직접 수정·삭제할 수 없습니다.',
          ja: '他メンバーが作成したタイムライン記録やアイデアの直接編集・削除はできません。',
          en: 'Cannot directly edit or delete another member’s timeline entries or delete others’ ideas.',
        },
      ],
    },
  ],
  tips: [
    {
      tone: 'tip',
      text: {
        ko: '협업(COLLAB) 프로젝트에 외부 상대방만 적혀 있던 상태에서 첫 앱 멤버가 합류하면 공유 스페이스가 자동으로 생성·연동되어 캘린더와 메모장을 바로 함께 쓸 수 있습니다.',
        ja: '外部相手のみだった共同プロジェクトに最初のアプリメンバーが参加すると、共有スペースが自動作成・連携され、カレンダーとメモ帳をすぐ一緒に使えます。',
        en: 'When the first app teammate joins an external collaborative project, a Shared Space is automatically created and linked for calendar and memo collaboration.',
      },
    },
    {
      tone: 'tip',
      text: {
        ko: '공유 스페이스와 이미 연결된 프로젝트에 새 멤버를 초대할 때 내가 스페이스 방장이 아니라면, 보안을 위해 스페이스 방장 승인 요청이 자동으로 생성됩니다.',
        ja: '共有スペース連携済みプロジェクトへスペース外メンバーを招待する際、自分がスペースオーナーでない場合は自動的にスペースオーナー承認申請が作成されます。',
        en: 'Inviting a non-space member to a space-linked project automatically creates a Space Owner approval request if you are not the Space Owner.',
      },
    },
    {
      tone: 'caution',
      text: {
        ko: '협업(COLLAB) 프로젝트를 개인(SOLO) 모드로 전환하면 연동되어 있던 공유 스페이스와의 연결이 자동으로 해제됩니다.',
        ja: '共同(COLLAB)プロジェクトを個人(SOLO)へ切り替えると、連携中の共有スペースとのリンクは自動解除されます。',
        en: 'Switching a Collaborative project back to Solo mode automatically unlinks it from any connected Shared Space.',
      },
    },
  ],
};

export const MINDMAP_TOUR_STEPS: SpotlightTourStep[] = [
  {
    id: 'mindmap-quick-inbox',
    selectors: ['[data-tour="mindmap-quick-inbox"]'],
    placement: 'bottom',
    title: {
      ko: '3초 빠른 메모 (인박스)',
      ja: '3秒クイックメモ（インボックス）',
      en: '3-Second Quick Inbox',
    },
    description: {
      ko: '프로젝트를 고르기 전에 떠오른 생각이나 할 일을 먼저 던져두세요. 나중에 [배치] 버튼으로 원하는 프로젝트의 타임라인이나 아이디어로 바로 옮길 수 있습니다.',
      ja: 'プロジェクトを選ぶ前に思いついたメモを素早く保存できます。後から［配置］ボタンで任意のプロジェクトの記録やアイデアへ移動できます。',
      en: 'Drop fleeting thoughts here before picking a project. Later, click Assign to move them into any project’s timeline or ideas.',
    },
  },
  {
    id: 'mindmap-new-project',
    selectors: ['[data-tour="mindmap-new-project"]', '[data-tour="mindmap-new-project-fab"]'],
    placement: 'bottom',
    title: {
      ko: '새 프로젝트 만들기 · 초대 코드 합류',
      ja: '新規プロジェクト作成・招待参加',
      en: 'Create Project or Join via Invite',
    },
    description: {
      ko: '여기서 개인(SOLO) 또는 협업(COLLAB) 프로젝트를 시작하거나, 팀원에게 받은 초대 코드/링크로 기존 협업 프로젝트에 바로 합류할 수 있습니다.',
      ja: 'ここから個人(SOLO)／共同(COLLAB)プロジェクトを作成したり、招待コード・リンクで既存プロジェクトへ参加できます。',
      en: 'Start a new Solo or Collaborative project here, or join a teammate’s project using an invite code or link.',
    },
  },
  {
    id: 'mindmap-turn-dashboard',
    selectors: ['[data-tour="mindmap-turn-dashboard"]'],
    placement: 'bottom',
    title: {
      ko: '망각 방지 4대 턴 대시보드',
      ja: '忘れ防止4大ターンダッシュボード',
      en: '4-Card Turn Dashboard',
    },
    description: {
      ko: '지금 내가 움직여야 할 [내 턴], 답을 기다리는 [상대 대기], 오래 멈춘 [방치·미정], [완료·보류] 프로젝트를 한눈에 집계하고 클릭해 바로 필터링할 수 있습니다.',
      ja: '今自分が動くべき［自分のターン］、返答待ちの［相手待ち］、更新が止まった［放置・未定］、［完了・保留］を一目で集計しクリックで絞り込めます。',
      en: 'See live counts for My Turn, Waiting, Stale, and Done/Hold projects, and click any card to filter immediately.',
    },
  },
  {
    id: 'mindmap-view-switcher',
    selectors: ['[data-tour="mindmap-view-switcher"]'],
    placement: 'bottom',
    title: {
      ko: '턴 보드 · 방치 목록 · 시각화 전환',
      ja: 'ターンボード・放置一覧・視覚化切替',
      en: 'Switch Board, Priority & Visual Views',
    },
    description: {
      ko: '같은 프로젝트를 [턴 보드], [방치·목록], 그리고 [시각화](가로 날짜 타임라인·관계 마인드맵·자유 마인드맵) 3가지 방식으로 전환해 살펴볼 수 있습니다.',
      ja: '同じプロジェクト群を［ターンボード］［放置・一覧］［視覚化］（横型タイムライン・関係マップ・自由マップ）の3形式で切り替えられます。',
      en: 'Toggle between Turn Board, Stale Priority List, and Visual Mode (Horizontal Timeline, Tree Mindmap, and Free Mindmap).',
    },
  },
  {
    id: 'mindmap-detail-guide',
    selectors: ['[data-tour="mindmap-detail-turn-switcher"]', '[data-tour="mindmap-detail-subtabs"]'],
    placement: 'bottom',
    title: {
      ko: '프로젝트 상세 · 1탭 턴 전환 & 마인드맵',
      ja: 'プロジェクト詳細・1タップターン＆マップ',
      en: 'Project Detail, 1-Tap Turn & Mindmap',
    },
    description: {
      ko: '프로젝트 카드를 열면 상단에서 1탭으로 턴을 전환(상대 턴 시 비공개 응답 대기 알림 설정)하고, 타임라인·관계 마인드맵·자유 마인드맵을 오가며 기록과 아이디어를 확장할 수 있습니다.',
      ja: 'プロジェクトを開くと1タップでターンを切り替え（相手ターン時は非公開の待機通知を設定可）、タイムライン・関係マップ・自由マップを行き来しながら整理できます。',
      en: 'Inside any project, switch turns in one tap (with private wait alerts), and jump between Timeline, Tree Mindmap, and Free Mindmap.',
    },
    tip: {
      ko: '프로젝트 상단 브릿지 바에서 기록을 공유 메모장이나 공유 캘린더 일정으로 바로 보낼 수도 있습니다.',
      ja: 'プロジェクト上部のブリッジバーから共有メモ帳や共有カレンダー予定へ直接送ることもできます。',
      en: 'You can also send entries straight to Shared Thought Pad or Shared Calendar from the project bridge bar.',
    },
  },
];
