import { SpotlightTourStep, TabManualData } from './types';

export const COMMON_MANUAL: TabManualData = {
  key: 'common',
  title: {
    ko: '공통 기본 사용법',
    ja: '共通の基本操作',
    en: 'Common Workspace Guide',
  },
  subtitle: {
    ko: '상단 헤더, 3개 메인 탭 이동, 공유 스페이스 전환, 활동 피드, 프로필·글자 크기·웹 푸시·PWA 설치를 안내합니다.',
    ja: '上部ヘッダー、3つのメインタブ切替、共有スペース切替、新着フィード、プロフィール・文字サイズ・プッシュ通知・PWA導入を案内します。',
    en: 'Covers the top bar, 3 main tabs, Shared Space switching, Activity Feed, profile preferences, font scaling, push notifications, and PWA install.',
  },
  overview: {
    ko: '이 앱은 [프로젝트 마인드맵], [공유 캘린더], [공유 메모장] 3개 탭이 하나로 연결된 협업 워크스페이스입니다. 각 스페이스는 캘린더와 메모장을 함께 공유하며, 실시간(SSE)으로 변경 사항이 자동 반영됩니다.',
    ja: '本アプリは［プロジェクトマインドマップ］［共有カレンダー］［共有メモ帳］の3タブが連動するワークスペースです。各スペースでカレンダーとメモ帳を共有でき、変更はリアルタイム(SSE)に反映されます。',
    en: 'This workspace connects three core tabs—Project Mindmap, Shared Calendar, and Shared Thought Pad—with live realtime sync (SSE) across your shared spaces.',
  },
  overviewNotes: [
    {
      ko: '언어(한국어 / 日本語 / English)와 글자 크기(PC·모바일 개별 설정, 80%~150%)는 계정에 저장되어 다른 기기에서도 그대로 유지됩니다.',
      ja: '言語（韓国語／日本語／英語）と文字サイズ（PC・モバイル個別、80%〜150%）はアカウントに保存され、別端末でも維持されます。',
      en: 'Language (Korean / Japanese / English) and separate PC & Mobile font scales (80%–150%) sync to your account across devices.',
    },
    {
      ko: '상단 헤더의 [사용법] 버튼에서 언제든 현재 탭과 공통 설명서를 다시 보거나 스포트라이트 투어를 재실행할 수 있습니다.',
      ja: '上部ヘッダーの［使い方］ボタンから、いつでもガイドの閲覧やスポットライトツアーの再実行が可能です。',
      en: 'Click the Guide button in the top header anytime to reopen this manual or replay the interactive spotlight tour.',
    },
  ],
  features: [
    {
      title: {
        ko: '3개 메인 탭 전환 & 실시간 배지',
        ja: '3つのメインタブ切替＆リアルタイムバッジ',
        en: '3 Main Tabs & Live Badges',
      },
      badge: { ko: '네비게이션', ja: 'ナビゲーション', en: 'Navigation' },
      tone: 'emerald',
      description: {
        ko: 'PC 좌측 사이드바 또는 모바일 하단 바에서 마인드맵·공유 캘린더·공유 메모장을 즉시 오갑니다.',
        ja: 'PCの左サイドバーまたはモバイル下部バーから3つのメインタブを即座に切り替えられます。',
        en: 'Jump between Mindmap, Shared Calendar, and Shared Thought Pad via the desktop sidebar or mobile bottom bar.',
      },
      steps: [
        {
          ko: '공유 캘린더 탭 배지에는 현재 조율 중인 [제안 일정] 건수가, 공유 메모장 탭 배지에는 읽지 않은 [새 소식] 건수가 실시간으로 표시됩니다.',
          ja: '共有カレンダーのバッジには調整中の［提案予定］件数、共有メモ帳には未読の［新着］件数が表示されます。',
          en: 'The Calendar badge shows pending proposed events, and the Thought Pad badge shows unread space activities.',
        },
      ],
    },
    {
      title: {
        ko: '공유 스페이스 관리 · 전체 보기 · 초대 링크 & 승인',
        ja: '共有スペース管理・すべて表示・招待リンク＆承認',
        en: 'Shared Spaces, All-Spaces Mode, Invites & Approvals',
      },
      badge: { ko: '협업 그룹', ja: '共有グループ', en: 'Shared Spaces' },
      tone: 'sky',
      description: {
        ko: '가족·팀·스터디 등 그룹별로 공유 스페이스를 만들고, 2개 이상이면 [전체] 보기로 모든 일정과 메모를 합쳐 볼 수 있습니다.',
        ja: '家族・チーム・グループごとに共有スペースを作成でき、2つ以上ある場合は［すべて］表示で統合閲覧できます。',
        en: 'Create separate spaces for family, teams, or groups—and combine 2+ spaces using All Spaces mode.',
      },
      steps: [
        {
          ko: '스페이스 설정(⚙️)에서 이름·테마 색상·설명·캘린더 카테고리 6종을 편집하고, 초대 링크 복사 또는 아이디/이메일 초대로 멤버를 합류시킵니다.',
          ja: 'スペース設定（⚙️）から名称・テーマ色・説明・6種のカテゴリ編集、招待リンクコピーやメール招待ができます。',
          en: 'In Space Settings, customize name, color, description, and 6 calendar category labels, and invite members via link or email/ID.',
        },
        {
          ko: '마인드맵 프로젝트가 연동된 스페이스에서는 보안을 위해 방장용 즉시 초대 링크와 멤버용 승인 대기 초대 링크가 구분됩니다.',
          ja: 'マインドマップ連携済みスペースではセキュリティのため、オーナー用即時リンクとメンバー用承認待ちリンクが分かれています。',
          en: 'For project-linked spaces, Owner instant-join links and Member approval-required links are separated for security.',
        },
      ],
    },
    {
      title: {
        ko: '활동 피드 (새 소식) & 즉시 점프',
        ja: 'アクティビティフィード（新着）＆即ジャンプ',
        en: 'Activity Feed & Direct Jump',
      },
      badge: { ko: '변경 이력', ja: '更新履歴', en: 'Live Feed' },
      tone: 'amber',
      description: {
        ko: '캘린더·메모장 상단의 [새 소식] 버튼을 누르면 최근 일정·메모·체크리스트·댓글·기념일 변경 내역을 한눈에 보고 자동 읽음 처리됩니다.',
        ja: 'カレンダーやメモ帳上部の［新着］ボタンから最近の予定・メモ・チェックリスト・コメント・記念日の更新を確認でき、開くと自動既読になります。',
        en: 'Open Activity Feed from Calendar or Thought Pad to review recent updates across your space; opening automatically marks items read.',
      },
      steps: [
        {
          ko: '활동 피드 항목을 클릭하면 해당 일정 상세 창이나 메모 상세 창으로 즉시 이동합니다.',
          ja: 'フィード項目をクリックすると、該当する予定やメモの詳細画面へ直接ジャンプします。',
          en: 'Click any event or thought activity item to jump directly to its detail modal.',
        },
      ],
    },
    {
      title: {
        ko: '프로필 · 글자 크기(PC/모바일 개별) · 웹 푸시 & PWA 앱 설치',
        ja: 'プロフィール・文字サイズ（PC／モバイル別）・プッシュ通知＆PWA導入',
        en: 'Profile, Separate PC/Mobile Font Size, Web Push & PWA',
      },
      badge: { ko: '계정 설정', ja: 'アカウント設定', en: 'Preferences' },
      tone: 'violet',
      description: {
        ko: '상단 우측 사용자 이름 버튼(또는 종 아이콘)을 눌러 표시 이름, 언어, 기기별 글자 크기, 웹 푸시 알림, PWA 설치를 한곳에서 설정합니다.',
        ja: '右上のユーザー名ボタン（またはベルアイコン）から表示名・言語・端末別文字サイズ・プッシュ通知・PWA導入を一括設定できます。',
        en: 'Click your profile pill (or bell icon) in the top bar to manage display name, language, font scaling, push notifications, and PWA installation.',
      },
      steps: [
        {
          ko: '글자 크기는 PC(1024px 이상)와 모바일(1024px 미만)을 80%~150%(5% 단위)로 각각 따로 저장할 수 있습니다.',
          ja: '文字サイズはPC（1024px以上）とモバイル（1024px未満）を80%〜150%（5%刻み）で別々に保存できます。',
          en: 'Adjust font size from 80% to 150% in 5% steps independently for PC (1024px+) and Mobile (<1024px).',
        },
        {
          ko: '웹 푸시 섹션에서 브라우저 알림 권한을 켜고 [테스트 푸시 알림 보내기]로 현재 기기 수신 여부를 바로 확인할 수 있습니다.',
          ja: 'プッシュ通知セクションで通知をオンにし、［テスト通知を送信］で現在端末の受信を確認できます。',
          en: 'Enable browser notifications and send a Test Push to verify delivery on your current device.',
        },
        {
          ko: 'PWA 앱으로 홈 화면에 설치하면 전체 화면 앱처럼 빠르게 실행하고 모바일 푸시 알림도 안정적으로 받을 수 있습니다.',
          ja: 'PWAとしてホーム画面に追加するとアプリ感覚で起動でき、モバイルのプッシュ通知も安定して受信できます。',
          en: 'Install as a PWA to launch full-screen from your home screen and receive reliable mobile push notifications.',
        },
      ],
    },
  ],
  deviceControls: [
    {
      platform: 'PC',
      title: {
        ko: '접이식 좌측 사이드바 & 헤더 언어 전환기',
        ja: '折りたたみサイドバー＆ヘッダー言語切替',
        en: 'Collapsible Left Sidebar & Header Language Switcher',
      },
      description: {
        ko: '1024px 이상 화면에서는 좌측 사이드바에서 3개 탭과 공유 스페이스 목록을 한 번에 전환할 수 있으며, 상단 아이콘으로 사이드바를 접거나 펼칠 수 있습니다. 스페이스 항목에 마우스를 올리면 설정(⚙️) 아이콘이 나타납니다. 상단 헤더에서 한국어/日本語/EN을 즉시 전환합니다.',
        ja: '1024px以上では左サイドバーで3タブと共有スペース一覧を切り替えられ、上部ボタンで開閉できます。スペースにカーソルを合わせると設定（⚙️）が現れ、ヘッダーで言語を即切替できます。',
        en: 'On desktop (1024px+), switch tabs and spaces from the collapsible left sidebar (hover a space for its Settings gear) and switch languages directly in the top header.',
      },
    },
    {
      platform: 'MOBILE',
      title: {
        ko: '하단 고정 네비게이션 바 & 인페이지 스페이스 선택기',
        ja: '下部固定ナビゲーション＆ページ内スペース切替',
        en: 'Fixed Bottom Navigation & In-Page Space Switcher',
      },
      description: {
        ko: '모바일·태블릿(1024px 미만)에서는 화면 하단 고정 바에서 3개 메인 탭을 엄지로 빠르게 전환합니다. 스페이스 전환은 캘린더·메모장 상단 드롭다운에서, 스마트폰 언어 변경은 프로필 설정 창에서 이용합니다.',
        ja: 'モバイル・タブレット（1024px未満）では下部固定バーで3タブを素早く切り替えられます。スペース切替はカレンダー／メモ帳上部のプルダウン、スマホでの言語変更はプロフィール画面から行えます。',
        en: 'On mobile/tablet (<1024px), use the fixed bottom bar to switch tabs, the in-page dropdown in Calendar/Thought Pad to switch spaces, and Profile Settings to change language on phones.',
      },
    },
  ],
  pushRules: [
    {
      trigger: {
        ko: '전역 푸시 마스터 스위치 및 언어 적용',
        ja: '全体プッシュ通知スイッチと言語適用',
        en: 'Global Push Master Toggle & Language Delivery',
      },
      recipients: {
        ko: '알림을 켠 사용자의 모든 등록 기기(PC·모바일 다중 기기 동시 수신)',
        ja: '通知をオンにしているユーザーの全登録端末（PC・スマホ同時受信）',
        en: 'All registered devices of a user with push enabled',
      },
      condition: {
        ko: '프로필 설정에서 푸시 알림을 끄면 모든 탭의 푸시가 일괄 차단됩니다. 알림 문구는 계정 설정 언어(한국어/일본어/영어)에 맞춰 자동 발송됩니다.',
        ja: 'プロフィール設定で通知をオフにすると全タブのプッシュが停止します。通知文はアカウント言語（韓／日／英）で自動送信されます。',
        en: 'Turning off push in Profile Settings pauses all pushes across tabs. Notifications are delivered in your account language (ko/ja/en).',
      },
    },
    {
      trigger: {
        ko: '스페이스 초대 · 링크 합류 · 방장 참여 승인 요청 · 승인/거절 · 내보내기',
        ja: 'スペース招待・リンク参加・参加承認申請・承認／却下・メンバー除外',
        en: 'Space invite, link join, join request created, approved/rejected, or member removed',
      },
      recipients: {
        ko: '초대/승인 대상자, 기존 멤버(합류 시), 승인권자(방장), 또는 내보내진 멤버',
        ja: '招待・承認対象者、既存メンバー（参加時）、承認オーナー、または除外されたメンバー',
        en: 'Invited/target user, existing peers on join, owner on approval request, or removed member',
      },
      condition: {
        ko: '같은 대상에 대한 대기 중인 참여 요청은 중복 푸시가 방지됩니다. 연동 프로젝트가 없는 스페이스에서 멤버가 스스로 나갈 때는 푸시가 발송되지 않습니다.',
        ja: '同一対象の承認待ち申請は重複通知されません。連携案件のないスペースからの自主退出時は通知されません。',
        en: 'Duplicate pending join requests do not re-notify. Voluntarily leaving an unlinked space sends no push.',
      },
    },
    {
      trigger: {
        ko: '테스트 푸시 알림 보내기 (프로필 설정)',
        ja: 'テストプッシュ通知送信（プロフィール設定）',
        en: 'Send Test Push (Profile Settings)',
      },
      recipients: {
        ko: '요청한 본인 계정의 등록 기기',
        ja: '操作した本人の登録端末',
        en: 'Your own registered device(s)',
      },
      condition: {
        ko: '브라우저 알림 권한이 허용되고 푸시 알림이 켜져 있어야 정상 수신됩니다.',
        ja: 'ブラウザの通知許可とアプリのプッシュ通知設定がオンである必要があります。',
        en: 'Requires browser notification permission and push enabled in Profile Settings.',
      },
    },
  ],
  permissions: [
    {
      roleLabel: { ko: '스페이스 방장 (OWNER)', ja: 'スペースオーナー (OWNER)', en: 'Space Owner' },
      roleTone: 'owner',
      summary: {
        ko: '스페이스의 멤버십·보안 초대·프로젝트 연동 해제·삭제를 관리합니다.',
        ja: 'スペースのメンバー・招待リンク・プロジェクト連携解除・削除を管理します。',
        en: 'Manages space membership, invite link security, unlinking projects, and space deletion.',
      },
      canDo: [
        {
          ko: '방장용 즉시 초대 링크 확인·재발급, 멤버용 초대 링크 재발급, 이메일 즉시 초대',
          ja: 'オーナー用即時招待リンクの確認・再発行、メンバー用リンク再発行、メール即時招待',
          en: 'View/regenerate owner instant invite link, regenerate member link, and invite directly by email',
        },
        {
          ko: '스페이스 참여 요청 승인/거절, 멤버 내보내기(연동 프로젝트 동시 정리), 스페이스 삭제',
          ja: '参加申請の承認／却下、メンバー除外（連携案件も整理）、スペース削除',
          en: 'Approve/reject space join requests, remove members (cascading linked projects), and delete the space',
        },
      ],
      cannotDo: [
        {
          ko: '스페이스 방장은 본인 스스로 스페이스를 나갈 수 없으며, 필요 시 스페이스를 삭제해야 합니다.',
          ja: 'オーナー自身はスペースから退出できず、不要な場合はスペース削除を行います。',
          en: 'The Space Owner cannot leave the space; delete the space instead if no longer needed.',
        },
      ],
    },
    {
      roleLabel: { ko: '스페이스 멤버 (MEMBER)', ja: 'スペースメンバー (MEMBER)', en: 'Space Member' },
      roleTone: 'member',
      summary: {
        ko: '스페이스 내 캘린더·메모장·활동 피드와 기본 설정을 함께 사용합니다.',
        ja: 'スペース内のカレンダー・メモ帳・新着フィード・基本設定を共同利用します。',
        en: 'Uses Calendar, Thought Pad, Activity Feed, and basic space settings collaboratively.',
      },
      canDo: [
        {
          ko: '스페이스 이름·설명·색상·카테고리 라벨 편집, 미연동 스페이스 즉시 초대, 연동 스페이스 초대 요청',
          ja: 'スペース名・説明・色・カテゴリ編集、未連携スペースの即時招待、連携スペースの招待申請',
          en: 'Edit space name/color/description/labels, invite directly in unlinked spaces, or request invites in linked spaces',
        },
        {
          ko: '스스로 스페이스 나가기 및 본인이 소유한 협업 프로젝트를 스페이스에 연결/연동 해제',
          ja: 'スペースからの自主退出、および自分が所有する共同プロジェクトの連携／解除',
          en: 'Leave the space anytime and link/unlink collaborative projects that you own',
        },
      ],
      cannotDo: [
        {
          ko: '다른 멤버 내보내기, 스페이스 삭제, 초대 링크 재발급, 방장 승인 요청 처리는 방장만 가능합니다.',
          ja: '他メンバー除外、スペース削除、招待リンク再発行、オーナー承認処理はオーナー専用です。',
          en: 'Cannot remove other members, delete the space, regenerate invite links, or approve owner join requests.',
        },
      ],
    },
  ],
  tips: [
    {
      tone: 'tip',
      text: {
        ko: 'iPhone / iPad(iOS Safari)에서 웹 푸시 알림을 받으려면 먼저 Safari 하단 공유 버튼 → [홈 화면에 추가]로 앱을 설치한 뒤, 홈 화면 아이콘으로 실행해 프로필에서 푸시 알림을 켜 주세요.',
        ja: 'iPhone / iPad（iOS Safari）でプッシュ通知を受け取るには、Safariの共有ボタン→［ホーム画面に追加］でインストール後、ホーム画面アイコンから開いて通知をオンにしてください。',
        en: 'On iOS Safari, first add the app to your Home Screen via Share → Add to Home Screen, then launch it from the home icon to enable Web Push notifications.',
      },
    },
    {
      tone: 'tip',
      text: {
        ko: '푸시 알림을 탭하면 앱이 열리면서 해당 마인드맵 프로젝트, 캘린더 일정, 또는 공유 메모 상세 화면으로 바로 이동합니다.',
        ja: '届いたプッシュ通知をタップするとアプリが開き、該当するプロジェクト・カレンダー予定・メモの詳細へ直接ジャンプします。',
        en: 'Tapping any push notification opens the app directly to the relevant Mindmap project, Calendar event, or Shared Thought.',
      },
    },
  ],
};

export const COMMON_TOUR_STEPS: SpotlightTourStep[] = [
  {
    id: 'common-main-nav',
    selectors: ['[data-tour="common-main-nav-desktop"]', '[data-tour="common-main-nav-mobile"]'],
    placement: 'right',
    title: {
      ko: '3개 메인 워크스페이스 탭',
      ja: '3つのメインワークスペースタブ',
      en: '3 Main Workspace Tabs',
    },
    description: {
      ko: '[프로젝트 마인드맵], [공유 캘린더], [공유 메모장] 3개 탭을 자유롭게 오갈 수 있습니다. 제안 일정이나 읽지 않은 새 소식이 있으면 빨간/노란 배지로 바로 알려줍니다.',
      ja: '［プロジェクトマインドマップ］［共有カレンダー］［共有メモ帳］を自在に切り替えられます。提案予定や未読があるとバッジで知らせます。',
      en: 'Switch freely between Project Mindmap, Shared Calendar, and Shared Thought Pad, with live badges for proposals and unread updates.',
    },
  },
  {
    id: 'common-spaces-sidebar',
    selectors: ['[data-tour="common-spaces-sidebar"]', '[data-tour="calendar-space-month-bar"]', '[data-tour="thoughts-space-bar"]'],
    placement: 'right',
    title: {
      ko: '공유 스페이스 전환 & 새 스페이스 만들기',
      ja: '共有スペース切替＆新規作成',
      en: 'Switch & Create Shared Spaces',
    },
    description: {
      ko: '가족·팀·스터디 등 그룹별로 공유 스페이스를 만들고 전환할 수 있습니다. 2개 이상 참여 중이면 [전체] 보기로 모든 일정과 메모를 한 번에 모아 볼 수 있습니다.',
      ja: '家族・チーム・グループごとに共有スペースを作成・切替できます。2つ以上ある場合は［すべて］表示でまとめて確認できます。',
      en: 'Create and switch between shared spaces for each group, or use All Spaces mode when you belong to 2 or more spaces.',
    },
  },
  {
    id: 'common-lang-switcher',
    selectors: ['[data-tour="common-lang-switcher"]', '[data-tour="common-profile-btn"]'],
    placement: 'bottom',
    title: {
      ko: '한국어 · 日本語 · English 즉시 전환',
      ja: '韓国語・日本語・English 即時切替',
      en: 'Instant Language Switcher',
    },
    description: {
      ko: '상단 헤더(모바일에서는 프로필 설정)에서 언어를 바꾸면 화면 UI와 서버 푸시 알림 문구가 모두 선택한 언어로 자동 전환됩니다.',
      ja: 'ヘッダー（スマホはプロフィール設定）で言語を切り替えると、画面表示もプッシュ通知も選んだ言語へ自動で切り替わります。',
      en: 'Switch between Korean, Japanese, and English here (or in Profile Settings on phones) to update both the UI and push notifications.',
    },
  },
  {
    id: 'common-profile-btn',
    selectors: ['[data-tour="common-profile-btn"]'],
    placement: 'bottom',
    title: {
      ko: '프로필 · 글자 크기(PC/모바일) · 푸시 & PWA 설치',
      ja: 'プロフィール・文字サイズ・プッシュ通知＆PWA',
      en: 'Profile, Font Size, Push & PWA Install',
    },
    description: {
      ko: '표시 이름, PC·모바일 개별 글자 크기(80%~150%), 웹 푸시 알림 켜기/테스트, PWA 앱 설치 가이드를 한곳에서 설정할 수 있습니다.',
      ja: '表示名、PC／モバイル別の文字サイズ（80%〜150%）、プッシュ通知オン／テスト、PWA導入ガイドを一括設定できます。',
      en: 'Customize your display name, separate PC & mobile font scales (80%–150%), Web Push notifications, and PWA installation.',
    },
  },
  {
    id: 'common-help-btn',
    selectors: ['[data-tour="common-help-btn"]'],
    placement: 'bottom',
    title: {
      ko: '언제든 다시 여는 사용 설명서 & 투어',
      ja: 'いつでも開ける使い方ガイド＆ツアー',
      en: 'Reopen User Guide & Tours Anytime',
    },
    description: {
      ko: '기능이 헷갈리거나 푸시 알림 기준·방장/멤버 권한이 궁금할 때 상단 [사용법] 버튼을 눌러 상세 설명서를 확인하거나 이 스포트라이트 투어를 다시 실행할 수 있습니다.',
      ja: '操作やプッシュ通知基準・権限が気になるときは、上部の［使い方］ボタンからいつでもガイド閲覧やツアー再実行ができます。',
      en: 'Click Guide in the top bar anytime to review push rules, Owner vs Member permissions, or replay any spotlight tour.',
    },
  },
];
