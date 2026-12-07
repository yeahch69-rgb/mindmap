import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BookMarked,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Compass,
  Crown,
  EyeOff,
  Layers,
  Lightbulb,
  Monitor,
  Play,
  Smartphone,
  Sparkles,
  Users,
} from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';
import { useLanguage } from '../../context/LanguageContext';
import { MainNavTab } from '../../types/spaces';
import {
  COMMON_MANUAL,
  DevicePlatform,
  FeatureTone,
  HelpTabKey,
  getTabManual,
  pickText,
} from '../../data/helpManual';

interface HelpManualModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentTab: MainNavTab;
  onStartTour: (tourKey: HelpTabKey) => void;
}

type HelpSubTab = 'current' | 'common';

const FEATURE_TONE_CLASSES: Record<FeatureTone, { card: string; badge: string; number: string }> = {
  emerald: {
    card: 'border-emerald-200/80 bg-emerald-50/40',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    number: 'bg-emerald-600 text-white',
  },
  sky: {
    card: 'border-sky-200/80 bg-sky-50/40',
    badge: 'bg-sky-100 text-sky-800 border-sky-200',
    number: 'bg-sky-600 text-white',
  },
  amber: {
    card: 'border-amber-200/80 bg-amber-50/45',
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
    number: 'bg-amber-600 text-white',
  },
  violet: {
    card: 'border-violet-200/80 bg-violet-50/40',
    badge: 'bg-violet-100 text-violet-800 border-violet-200',
    number: 'bg-violet-600 text-white',
  },
  rose: {
    card: 'border-rose-200/80 bg-rose-50/40',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
    number: 'bg-rose-600 text-white',
  },
  slate: {
    card: 'border-ivory-300 bg-ivory-50/80',
    badge: 'bg-ivory-200 text-charcoal-700 border-ivory-300',
    number: 'bg-charcoal-700 text-white',
  },
};

const TAB_ICONS: Record<HelpTabKey, React.FC<{ className?: string }>> = {
  mindmap: BookMarked,
  calendar: CalendarDays,
  thoughts: Lightbulb,
  common: Compass,
};

export const HelpManualModal: React.FC<HelpManualModalProps> = ({
  isOpen,
  onClose,
  currentTab,
  onStartTour,
}) => {
  const { language, L } = useLanguage();
  const [activeSubTab, setActiveSubTab] = useState<HelpSubTab>('current');
  const contentTopRef = useRef<HTMLDivElement | null>(null);

  const currentTabManual = useMemo(() => getTabManual(currentTab), [currentTab]);

  // Reset to "current tab" whenever modal opens or currentTab changes
  useEffect(() => {
    if (isOpen) {
      setActiveSubTab('current');
    }
  }, [isOpen, currentTab]);

  // Reset scroll to top whenever switching between the 2 sub-tabs
  useEffect(() => {
    if (!isOpen) return;
    const modalBody = contentTopRef.current?.closest('[data-modal-body="true"]');
    if (modalBody instanceof HTMLElement) {
      modalBody.scrollTop = 0;
    }
  }, [activeSubTab, isOpen, currentTab]);

  if (!isOpen) return null;

  const activeManual = activeSubTab === 'current' ? currentTabManual : COMMON_MANUAL;
  const activeTourKey: HelpTabKey = activeSubTab === 'common' ? 'common' : currentTab;
  const ActiveIcon = TAB_ICONS[activeManual.key] || BookOpen;

  const handleLaunchTour = () => {
    onClose();
    onStartTour(activeTourKey);
  };

  const renderPlatformChip = (platform: DevicePlatform) => {
    if (platform === 'PC') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
          <Monitor className="w-3.5 h-3.5" />
          <span>PC</span>
        </span>
      );
    }
    if (platform === 'MOBILE') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
          <Smartphone className="w-3.5 h-3.5" />
          <span>{L('모바일 · 태블릿', 'モバイル・タブレット', 'Mobile & Tablet')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-ivory-200 text-charcoal-700 border border-ivory-300 shrink-0">
        <Layers className="w-3.5 h-3.5" />
        <span>{L('공통', '共通', 'All Devices')}</span>
      </span>
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="4xl"
      title={
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-forest-800 text-white flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4" />
          </span>
          <span className="truncate">
            {L('사용 설명서', '使い方ガイド', 'User Guide')}
            <span className="text-charcoal-500 font-semibold">
              {' '}· {pickText(currentTabManual.title, language)}
            </span>
          </span>
        </div>
      }
    >
      <div ref={contentTopRef} className="space-y-6 pb-2">
        {/* Top 2-Tab Switcher: [Current Tab Guide | Common Basic Guide] */}
        <div
          role="tablist"
          aria-label={L('설명서 보기 전환', 'ガイド表示切替', 'Guide View Switcher')}
          className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-ivory-100 border border-ivory-300"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'current'}
            onClick={() => setActiveSubTab('current')}
            className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg text-sm font-bold transition-all cursor-pointer ${
              activeSubTab === 'current'
                ? 'bg-forest-800 text-white shadow-sm'
                : 'text-charcoal-700 hover:bg-white/80'
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span className="truncate">{L('현재 탭 사용법', '現在のタブの使い方', 'Current Tab Guide')}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'common'}
            onClick={() => setActiveSubTab('common')}
            className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg text-sm font-bold transition-all cursor-pointer ${
              activeSubTab === 'common'
                ? 'bg-forest-800 text-white shadow-sm'
                : 'text-charcoal-700 hover:bg-white/80'
            }`}
          >
            <Compass className="w-4 h-4 shrink-0" />
            <span className="truncate">{L('공통 기본 사용법', '共通の基本操作', 'Common Workspace Guide')}</span>
          </button>
        </div>

        {/* Full-Width Spotlight Tour CTA Button (PC & Mobile) */}
        <button
          type="button"
          onClick={handleLaunchTour}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-forest-800 hover:bg-forest-900 active:bg-forest-950 text-white text-sm font-bold shadow-sm transition cursor-pointer"
        >
          <Play className="w-4 h-4 fill-current shrink-0" />
          <span>
            {activeSubTab === 'common'
              ? L('공통 화면 스포트라이트 투어 시작', '共通画面スポットライトツアーを開始', 'Start Common Screen Spotlight Tour')
              : L('스포트라이트 투어 시작', 'スポットライトツアー開始', 'Start Spotlight Tour')}
          </span>
        </button>

        {/* 1. Overview Hero Card */}
        <section className="rounded-2xl border border-forest-200/80 bg-gradient-to-br from-forest-50/80 via-white to-ivory-50 p-4 sm:p-5 space-y-3.5">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-forest-800 text-white flex items-center justify-center shadow-xs shrink-0">
              <ActiveIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h4 className="text-base sm:text-[17px] font-extrabold text-charcoal-900 leading-snug">
                {pickText(activeManual.title, language)}
              </h4>
              <p className="text-[13.5px] text-charcoal-600 mt-0.5 leading-relaxed">
                {pickText(activeManual.subtitle, language)}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-white/90 border border-ivory-200 p-3.5 text-[13.5px] sm:text-[14px] leading-relaxed text-charcoal-800">
            <div className="text-xs font-extrabold text-forest-800 mb-1">
              {L('한눈에 보기', '概要', 'At a Glance')}
            </div>
            <p>{pickText(activeManual.overview, language)}</p>
            {activeManual.overviewNotes.length > 0 && (
              <ul className="mt-2.5 pt-2.5 border-t border-ivory-200 space-y-1.5">
                {activeManual.overviewNotes.map((note, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 text-[13px] sm:text-[13.5px] text-forest-900 font-medium"
                  >
                    <Sparkles className="w-4 h-4 text-forest-600 shrink-0 mt-0.5" />
                    <span>{pickText(note, language)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* 2. Key Features & Usage */}
        {activeManual.features.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-forest-700 shrink-0" />
              <h4 className="text-[15.5px] font-extrabold text-charcoal-900">
                {L('주요 기능 및 사용법', '主な機能と使い方', 'Key Features & How to Use')}
              </h4>
            </div>

            <div className="space-y-2.5">
              {activeManual.features.map((feat, idx) => {
                const toneStyle = FEATURE_TONE_CLASSES[feat.tone || 'slate'];
                return (
                  <div
                    key={idx}
                    className={`rounded-xl border p-3.5 sm:p-4 transition-colors ${toneStyle.card}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-full text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 ${toneStyle.number}`}
                        >
                          {idx + 1}
                        </span>
                        <h5 className="text-[14.5px] font-bold text-charcoal-900 leading-snug">
                          {pickText(feat.title, language)}
                        </h5>
                      </div>
                      {feat.badge && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-bold border shrink-0 ${toneStyle.badge}`}
                        >
                          {pickText(feat.badge, language)}
                        </span>
                      )}
                    </div>

                    <p className="mt-2 pl-8 text-[13.5px] leading-relaxed text-charcoal-700">
                      {pickText(feat.description, language)}
                    </p>

                    {feat.steps && feat.steps.length > 0 && (
                      <ul className="mt-2.5 pl-8 space-y-1.5">
                        {feat.steps.map((step, sIdx) => (
                          <li
                            key={sIdx}
                            className="flex items-start gap-2 text-[13px] sm:text-[13.5px] text-charcoal-700 leading-relaxed"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-forest-600 shrink-0 mt-2" />
                            <span>{pickText(step, language)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 3. PC vs Mobile/Tablet Controls */}
        {activeManual.deviceControls.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-forest-700 shrink-0" />
              <h4 className="text-[15.5px] font-extrabold text-charcoal-900">
                {L('PC vs 모바일 · 태블릿 조작 안내', 'PC・モバイル／タブレット操作ガイド', 'PC vs Mobile & Tablet Controls')}
              </h4>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {activeManual.deviceControls.map((ctrl, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-ivory-300 bg-white p-3.5 sm:p-4 space-y-2 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {renderPlatformChip(ctrl.platform)}
                    <h5 className="text-[14px] font-bold text-charcoal-900 leading-snug">
                      {pickText(ctrl.title, language)}
                    </h5>
                  </div>
                  <p className="text-[13.5px] leading-relaxed text-charcoal-700">
                    {pickText(ctrl.description, language)}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 4. Push Notification Delivery Table */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-forest-700 shrink-0" />
            <h4 className="text-[15.5px] font-extrabold text-charcoal-900">
              {activeSubTab === 'common'
                ? L('공통 푸시 알림 발송 및 수신 기준표', '共通プッシュ通知の送信・受信基準表', 'Common Push Notification Rules')
                : L('이 탭의 푸시 알림 발송 기준표', 'このタブのプッシュ通知送信基準表', 'Push Notification Criteria for This Tab')}
            </h4>
          </div>

          {activeManual.pushRules.length > 0 ? (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-hidden rounded-xl border border-ivory-300 bg-white">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-ivory-100 border-b border-ivory-300 text-xs font-extrabold text-charcoal-800">
                      <th className="py-2.5 px-3.5 w-[32%]">{L('발송 시점', '送信タイミング', 'Trigger')}</th>
                      <th className="py-2.5 px-3.5 w-[30%]">{L('수신 대상', '受信対象', 'Recipients')}</th>
                      <th className="py-2.5 px-3.5 w-[38%]">{L('발송 조건 · 비고', '条件・備考', 'Conditions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory-200 text-[13px]">
                    {activeManual.pushRules.map((rule, idx) => (
                      <tr key={idx} className="align-top hover:bg-ivory-50/70">
                        <td className="py-3 px-3.5 font-bold text-charcoal-900 leading-relaxed">
                          {pickText(rule.trigger, language)}
                        </td>
                        <td className="py-3 px-3.5 text-forest-900 font-medium leading-relaxed">
                          {pickText(rule.recipients, language)}
                        </td>
                        <td className="py-3 px-3.5 text-charcoal-700 leading-relaxed">
                          {pickText(rule.condition, language)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Push Cards */}
              <div className="md:hidden space-y-2.5">
                {activeManual.pushRules.map((rule, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-ivory-300 bg-white p-3.5 space-y-2 text-[13px]"
                  >
                    <div className="font-bold text-charcoal-900 leading-snug">
                      {pickText(rule.trigger, language)}
                    </div>
                    <div className="rounded-lg bg-forest-50/80 border border-forest-200/70 px-2.5 py-1.5 text-forest-900">
                      <span className="font-extrabold mr-1.5">{L('수신 대상:', '受信対象:', 'To:')}</span>
                      <span>{pickText(rule.recipients, language)}</span>
                    </div>
                    <div className="text-charcoal-600 leading-relaxed">
                      <span className="font-bold text-charcoal-800 mr-1.5">
                        {L('조건:', '条件:', 'Condition:')}
                      </span>
                      <span>{pickText(rule.condition, language)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-ivory-300 bg-ivory-50 p-4 flex items-start gap-2.5 text-[13.5px] text-charcoal-600 leading-relaxed">
              <BellOff className="w-4 h-4 text-charcoal-400 shrink-0 mt-0.5" />
              <span>
                {activeManual.pushEmptyNote
                  ? pickText(activeManual.pushEmptyNote, language)
                  : L(
                      '이 탭에서 발송되는 별도의 푸시 알림은 없습니다.',
                      'このタブ固有のプッシュ通知はありません。',
                      'No separate push notifications apply to this tab.'
                    )}
              </span>
            </div>
          )}
        </section>

        {/* 5. Owner vs Member Permissions Guide */}
        {activeManual.permissions.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-forest-700 shrink-0" />
              <div>
                <h4 className="text-[15.5px] font-extrabold text-charcoal-900">
                  {L('방장(Owner) vs 멤버 권한 안내', 'オーナー vs メンバー権限ガイド', 'Owner vs Member Permissions')}
                </h4>
                <p className="text-xs text-charcoal-500">
                  {L(
                    '방장과 참여 멤버가 각각 수행할 수 있는 작업과 제한 사항입니다.',
                    'オーナーとメンバーそれぞれが可能な操作と制限事項です。',
                    'What Owners and Members can and cannot do in this area.'
                  )}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {activeManual.permissions.map((perm, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-ivory-300 bg-ivory-50/80 p-3.5 sm:p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                        perm.roleTone === 'owner'
                          ? 'bg-amber-100 text-amber-900 border-amber-300'
                          : 'bg-white text-charcoal-800 border-ivory-300'
                      }`}
                    >
                      {perm.roleTone === 'owner' && <Crown className="w-3.5 h-3.5 text-amber-700" />}
                      <span>{pickText(perm.roleLabel, language)}</span>
                    </span>
                    <span className="text-[13.5px] font-bold text-charcoal-900">
                      {pickText(perm.summary, language)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {perm.canDo.length > 0 && (
                      <div className="rounded-lg bg-emerald-50/75 border border-emerald-200/80 p-3 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-800">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{L('가능 항목', '可能な操作', 'Allowed')}</span>
                        </div>
                        <ul className="space-y-1 text-[13px] text-charcoal-800 leading-relaxed">
                          {perm.canDo.map((line, lIdx) => (
                            <li key={lIdx} className="flex items-start gap-1.5">
                              <span className="text-emerald-600 font-bold">•</span>
                              <span>{pickText(line, language)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {perm.cannotDo.length > 0 && (
                      <div
                        className={`rounded-lg bg-rose-50/75 border border-rose-200/80 p-3 space-y-1.5 ${
                          perm.canDo.length === 0 ? 'md:col-span-2' : ''
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-extrabold text-rose-800">
                          <EyeOff className="w-3.5 h-3.5 shrink-0" />
                          <span>{L('제한 · 참고 항목', '制限・注意事項', 'Restricted / Notes')}</span>
                        </div>
                        <ul className="space-y-1 text-[13px] text-charcoal-800 leading-relaxed">
                          {perm.cannotDo.map((line, lIdx) => (
                            <li key={lIdx} className="flex items-start gap-1.5">
                              <span className="text-rose-600 font-bold">•</span>
                              <span>{pickText(line, language)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 6. Practical Tips & Cautions */}
        {activeManual.tips.length > 0 && (
          <section className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Lightbulb className="w-5 h-5 text-amber-600 shrink-0" />
              <h4 className="text-[15.5px] font-extrabold text-charcoal-900">
                {L('실전 팁 · 주의사항', '活用ヒント・注意事項', 'Tips & Notes')}
              </h4>
            </div>

            <div className="space-y-2">
              {activeManual.tips.map((tip, idx) => {
                const isCaution = tip.tone === 'caution';
                return (
                  <div
                    key={idx}
                    className={`rounded-xl border p-3.5 flex items-start gap-2.5 text-[13.5px] leading-relaxed ${
                      isCaution
                        ? 'bg-amber-50/85 border-amber-200 text-amber-950'
                        : 'bg-ivory-50 border-ivory-300 text-charcoal-800'
                    }`}
                  >
                    {isCaution ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    ) : (
                      <Lightbulb className="w-4 h-4 text-forest-700 shrink-0 mt-0.5" />
                    )}
                    <span>{pickText(tip.text, language)}</span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Explicit Bottom Close Action */}
        <div className="flex items-center justify-between gap-2 pt-3 border-t border-ivory-200">
          <button
            type="button"
            onClick={handleLaunchTour}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-forest-800 bg-forest-50 hover:bg-forest-100 border border-forest-200 transition cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{L('스포트라이트 투어 시작', 'ツアーを開始', 'Start Spotlight Tour')}</span>
          </button>
          <Button type="button" variant="primary" size="sm" onClick={onClose}>
            {L('닫기', '閉じる', 'Close')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
