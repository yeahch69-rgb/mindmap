import React, { useState } from 'react';
import {
  BookMarked,
  CalendarDays,
  KeyRound,
  Lightbulb,
  LogIn,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { Button } from '../common/Button';

interface AuthScreenProps {
  pendingInviteToken?: string | null;
  pendingSpaceInviteToken?: string | null;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  pendingInviteToken,
  pendingSpaceInviteToken,
}) => {
  const { login, register, loginDemo } = useAuth();
  const { L, language, setLanguage } = useLanguage();

  const [mode, setMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      setIsSubmitting(true);
      if (mode === 'LOGIN') {
        await login(email, password);
      } else {
        await register(email, password, name);
      }
    } catch (err: any) {
      setError(err.message || L('요청에 실패했습니다.', 'リクエストに失敗しました。', 'Authentication failed.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDemo = async () => {
    setError('');
    try {
      setIsSubmitting(true);
      await loginDemo();
    } catch (err: any) {
      setError(err.message || L('데모 시작에 실패했습니다.', 'デモ開始に失敗しました。', 'Demo failed.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const deskIndex = [
    {
      icon: BookMarked,
      name: L('마인드맵', 'マインドマップ', 'Mindmap'),
      detail: L(
        '초기 의도, 대화 턴, 다음 행동을 한 줄기로 보존합니다.',
        '初期の意図、対話のターン、次の一手を一本の流れで残します。',
        'Keep project intent, dialogue turns, and next actions intact.'
      ),
    },
    {
      icon: CalendarDays,
      name: L('공유 캘린더', '共有カレンダー', 'Calendar'),
      detail: L(
        '다일 일정, 음력·양력 기념일, 할 일 알람을 실시간으로 맞춥니다.',
        '複数日予定、旧暦・新暦の記念日、ToDoアラームをリアルタイム共有。',
        'Sync multi-day schedules, lunar/solar D-Days, and todo alarms.'
      ),
    },
    {
      icon: Lightbulb,
      name: L('공유 메모장', '共有メモ帳', 'Thought Pad'),
      detail: L(
        '메모, 안건 투표, 체크리스트를 캘린더와 프로젝트로 바로 연결합니다.',
        'メモや賛否投票、チェックリストを予定やプロジェクトへ直結します。',
        'Turn notes, votes, and checklists directly into dates or projects.'
      ),
    },
  ];

  return (
    <div className="min-h-dvh bg-ivory-100 grid grid-cols-1 lg:grid-cols-[1.12fr_0.88fr]">
      {/* Left Architectural Desk Showcase (Desktop) */}
      <section className="hidden lg:flex flex-col justify-between p-10 xl:p-14 bg-forest-900 text-white relative overflow-hidden">
        <div
          aria-hidden="true"
          className="ms-drafting-grid-dark absolute inset-0 opacity-35 pointer-events-none"
        />

        {/* Brand Wordmark */}
        <div className="relative z-10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 text-white flex items-center justify-center shrink-0">
            <BookMarked className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-base tracking-[-0.025em] text-white leading-tight" translate="no">
              MindSync
            </div>
            <div className="text-[11px] text-forest-200">
              {L('개인·협업 통합 워크스페이스', '個人・協業統合ワークスペース', 'Personal & Shared Workspace')}
            </div>
          </div>
        </div>

        {/* Core Statement & Hairline Desk Index (No repeated icon-boxes, no blur orbs) */}
        <div className="relative z-10 max-w-xl space-y-10 my-auto py-8">
          <div className="space-y-3.5">
            <h1 className="font-display text-3xl xl:text-4xl font-bold tracking-[-0.03em] leading-[1.18] text-white break-keep">
              {L(
                '생각의 맥락과 공유 일정을 한 책상 위에.',
                '思考の文脈と共有予定を、ひとつの机に。',
                'Project context and shared dates on one desk.'
              )}
            </h1>
            <p className="text-sm text-forest-100/85 leading-relaxed max-w-md break-keep">
              {L(
                '흩어지기 쉬운 대화와 아이디어를 구조화하고, 가족·팀과 실시간으로 일정을 맞춥니다.',
                '流れやすい対話やアイデアを整理し、家族やチームと予定をリアルタイムに揃えます。',
                'Structure ongoing conversations while keeping schedules and memos synced in real time.'
              )}
            </p>
          </div>

          {/* Architectural Ledger Table */}
          <dl className="border-t border-white/15 divide-y divide-white/12">
            {deskIndex.map((row) => {
              const Icon = row.icon;
              return (
                <div
                  key={row.name}
                  className="ms-stagger-item py-4 grid grid-cols-[136px_minmax(0,1fr)] items-baseline gap-4"
                >
                  <dt className="font-display text-xs font-bold text-gold-300 inline-flex items-center gap-2 whitespace-nowrap">
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{row.name}</span>
                  </dt>
                  <dd className="text-xs text-forest-100/85 leading-relaxed break-keep m-0">
                    {row.detail}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>

        {/* Quiet Footer Line (Hairline-separated, no middle-dot chains) */}
        <div className="relative z-10 flex items-center justify-between text-[11px] text-forest-200/80 border-t border-white/12 pt-4">
          <div className="flex items-center gap-3">
            <span>한국어</span>
            <span>日本語</span>
            <span>English</span>
          </div>
          <div className="flex items-center gap-3">
            <span>Web</span>
            <span>PWA</span>
            <span>Android</span>
          </div>
        </div>
      </section>

      {/* Right Authentication Surface */}
      <section className="flex flex-col justify-between p-4 sm:p-8 lg:p-10 xl:p-14 bg-ivory-100">
        {/* Top Row: Mobile Brand + Language Switcher */}
        <div className="flex items-center justify-between gap-3 w-full max-w-md mx-auto">
          <div className="flex lg:hidden items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-forest-700 text-white flex items-center justify-center shadow-ms-brand">
              <BookMarked className="w-4 h-4" aria-hidden="true" />
            </div>
            <span className="font-display font-bold text-base tracking-[-0.025em] text-charcoal-900" translate="no">
              MindSync
            </span>
          </div>

          <div className="ml-auto flex items-center bg-ivory-200/90 rounded-lg p-0.5 text-[11px] font-semibold">
            {(['ko', 'ja', 'en'] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setLanguage(lang)}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  language === lang
                    ? 'bg-white text-charcoal-900 shadow-ms-pill'
                    : 'text-charcoal-500 hover:text-charcoal-900'
                }`}
              >
                {lang === 'ko' ? '한국어' : lang === 'ja' ? '日本語' : 'EN'}
              </button>
            ))}
          </div>
        </div>

        {/* Center Form Sheet */}
        <div className="w-full max-w-md mx-auto my-auto py-6">
          <div className="ms-enter bg-white rounded-2xl border border-ivory-300 shadow-ms-card p-6 sm:p-7 space-y-5">
            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold tracking-[-0.025em] text-charcoal-900">
                {mode === 'LOGIN'
                  ? L('워크스페이스 로그인', 'ワークスペースにログイン', 'Sign in to MindSync')
                  : L('새 계정 만들기', '新しいアカウントを作成', 'Create your account')}
              </h2>
              <p className="text-xs text-charcoal-500 leading-relaxed break-keep">
                {mode === 'LOGIN'
                  ? L(
                      '저장된 프로젝트, 공유 캘린더, 공유 메모장을 이어서 확인하세요.',
                      'プロジェクト、共有カレンダー、共有メモ帳を続けて確認できます。',
                      'Pick up right where you left off across your projects and shared spaces.'
                    )
                  : L(
                      '계정을 만들면 개인 마인드맵과 공유 스페이스가 바로 준비됩니다.',
                      'アカウントを作成すると個人マップと共有スペースがすぐ使えます。',
                      'Set up your private mindmap and shared spaces in seconds.'
                    )}
              </p>
            </div>

            {(pendingInviteToken || pendingSpaceInviteToken) && (
              <div className="p-3 rounded-xl bg-forest-50 border border-forest-200 text-xs text-forest-900 flex items-start gap-2.5 font-semibold">
                <KeyRound className="w-4 h-4 shrink-0 text-forest-700 mt-0.5" aria-hidden="true" />
                <span className="leading-relaxed">
                  {pendingSpaceInviteToken
                    ? L(
                        '공유 캘린더·메모장 스페이스 초대가 도착했습니다. 로그인 또는 가입하면 자동으로 참여됩니다.',
                        '共有カレンダー・メモ帳の招待が届いています。ログイン・登録すると自動で参加します。',
                        'You have a Shared Space invite. Sign in or register to join automatically.'
                      )
                    : L(
                        '프로젝트 협업 초대가 도착했습니다. 로그인 또는 가입하면 자동으로 참여됩니다.',
                        'プロジェクト招待が届いています。ログイン・登録すると自動で参加します。',
                        'You have a project invite. Sign in or register to join automatically.'
                      )}
                </span>
              </div>
            )}

            {/* Mode Segmented Control */}
            <div
              role="tablist"
              aria-label={L('인증 방식 선택', '認証方法を選択', 'Authentication mode')}
              className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-ivory-100 border border-ivory-200 text-xs font-semibold"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'LOGIN'}
                onClick={() => {
                  setMode('LOGIN');
                  setError('');
                }}
                className={`py-2 rounded-lg transition-colors ${
                  mode === 'LOGIN'
                    ? 'bg-white text-charcoal-900 shadow-ms-pill font-bold'
                    : 'text-charcoal-500 hover:text-charcoal-900'
                }`}
              >
                {L('로그인', 'ログイン', 'Sign In')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'REGISTER'}
                onClick={() => {
                  setMode('REGISTER');
                  setError('');
                }}
                className={`py-2 rounded-lg transition-colors ${
                  mode === 'REGISTER'
                    ? 'bg-white text-charcoal-900 shadow-ms-pill font-bold'
                    : 'text-charcoal-500 hover:text-charcoal-900'
                }`}
              >
                {L('회원가입', '新規登録', 'Create Account')}
              </button>
            </div>

            {error && (
              <div
                id="auth-form-error"
                role="alert"
                aria-live="polite"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 leading-relaxed"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              {mode === 'REGISTER' && (
                <div>
                  <label htmlFor="auth-display-name" className="block font-semibold text-charcoal-700 mb-1.5">
                    {L('이름 (표시명)', '名前（表示名）', 'Display Name')}
                  </label>
                  <input
                    id="auth-display-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'auth-form-error' : undefined}
                    placeholder={L('이름 또는 닉네임을 입력하세요…', '名前またはニックネームを入力…', 'Enter your name…')}
                    className="w-full px-3 py-2.5 bg-ivory-50 border border-ivory-300 rounded-xl font-medium text-charcoal-900 focus:bg-white focus:border-forest-600 focus:outline-none focus:ring-2 focus:ring-forest-600/20 transition-colors"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-username" className="block font-semibold text-charcoal-700 mb-1.5">
                  {L('아이디 또는 이메일', 'ID またはメールアドレス', 'ID or Email')}
                </label>
                <input
                  id="auth-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  spellCheck={false}
                  autoCapitalize="none"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'auth-form-error' : undefined}
                  placeholder={
                    mode === 'LOGIN'
                      ? L('아이디 또는 이메일 입력…', 'ID またはメールを入力…', 'Enter ID or email…')
                      : L('아이디 또는 이메일 (공백 없이 2자 이상)…', 'ID またはメール (空白なし2文字以上)…', 'ID or email (2+ chars, no spaces)…')
                  }
                  className="w-full px-3 py-2.5 bg-ivory-50 border border-ivory-300 rounded-xl text-charcoal-900 focus:bg-white focus:border-forest-600 focus:outline-none focus:ring-2 focus:ring-forest-600/20 transition-colors"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block font-semibold text-charcoal-700 mb-1.5">
                  {L('비밀번호', 'パスワード', 'Password')}
                </label>
                <input
                  id="auth-password"
                  name="password"
                  type="password"
                  autoComplete={mode === 'LOGIN' ? 'current-password' : 'new-password'}
                  required
                  minLength={mode === 'REGISTER' ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'auth-form-error' : undefined}
                  placeholder={mode === 'REGISTER' ? L('6자 이상…', '6文字以上…', 'At least 6 characters…') : L('비밀번호 입력…', 'パスワード入力…', 'Enter password…')}
                  className="w-full px-3 py-2.5 bg-ivory-50 border border-ivory-300 rounded-xl text-charcoal-900 focus:bg-white focus:border-forest-600 focus:outline-none focus:ring-2 focus:ring-forest-600/20 transition-colors"
                />
              </div>

              <div className="pt-1">
                <Button type="submit" variant="primary" size="md" className="w-full" isLoading={isSubmitting}>
                  {mode === 'LOGIN' ? <LogIn className="w-4 h-4" aria-hidden="true" /> : <UserPlus className="w-4 h-4" aria-hidden="true" />}
                  <span>
                    {mode === 'LOGIN'
                      ? L('로그인', 'ログイン', 'Sign In')
                      : L('계정 만들기', 'アカウント作成', 'Create Account')}
                  </span>
                </Button>
              </div>
            </form>

            <div className="pt-4 border-t border-ivory-200 space-y-2">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={handleDemo}
                isLoading={isSubmitting}
              >
                <Sparkles className="w-4 h-4 text-gold-600" aria-hidden="true" />
                <span>{L('샘플 워크스페이스 바로 체험하기', 'サンプルデータで体験', 'Try Demo Workspace')}</span>
              </Button>
            </div>
          </div>
        </div>

        {/* Mobile quiet footer (no middle-dot chains) */}
        <div className="lg:hidden flex items-center justify-center gap-4 text-[11px] text-charcoal-400 pb-2">
          <span>{L('마인드맵', 'マインドマップ', 'Mindmap')}</span>
          <span>{L('공유 캘린더', '共有カレンダー', 'Calendar')}</span>
          <span>{L('공유 메모장', '共有メモ帳', 'Thought Pad')}</span>
        </div>
      </section>
    </div>
  );
};
