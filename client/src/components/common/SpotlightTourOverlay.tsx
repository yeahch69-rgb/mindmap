import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Compass, Lightbulb, Sparkles, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { HelpTabKey, getTabManual, getTourSteps, pickText } from '../../data/helpManual';
import { useModalBackHandler } from '../../utils/modalHistory';

interface SpotlightTourOverlayProps {
  isOpen: boolean;
  tourKey: HelpTabKey | null;
  onFinish: (tourKey: HelpTabKey) => void;
}

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const SPOTLIGHT_PADDING = 6;
const VIEWPORT_MARGIN = 16;
const POPOVER_GAP = 14;
const DESKTOP_BREAKPOINT = 1024;
const POPOVER_WIDTH = 360;

function findFirstVisibleElement(selectors?: string[]): HTMLElement | null {
  if (!selectors || selectors.length === 0) return null;
  for (const selector of selectors) {
    try {
      const nodes = document.querySelectorAll<HTMLElement>(selector);
      for (let i = 0; i < nodes.length; i += 1) {
        const el = nodes[i];
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width > 4 && rect.height > 4) {
          return el;
        }
      }
    } catch {
      // ignore invalid selector
    }
  }
  return null;
}

export const SpotlightTourOverlay: React.FC<SpotlightTourOverlayProps> = ({
  isOpen,
  tourKey,
  onFinish,
}) => {
  const { language, L } = useLanguage();
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<HighlightRect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [cardHeight, setCardHeight] = useState(240);

  const steps = useMemo(() => (tourKey ? getTourSteps(tourKey) : []), [tourKey]);
  const manualMeta = useMemo(() => (tourKey ? getTabManual(tourKey) : null), [tourKey]);
  const currentStep = steps[stepIndex] || null;

  const handleClose = useCallback(() => {
    if (tourKey) {
      onFinish(tourKey);
    }
  }, [tourKey, onFinish]);

  useModalBackHandler(isOpen && Boolean(tourKey), handleClose);

  // Reset to step 0 when opening a tour
  useEffect(() => {
    if (isOpen && tourKey) {
      setStepIndex(0);
    }
  }, [isOpen, tourKey]);

  const measureTarget = useCallback(
    (shouldScroll: boolean) => {
      if (!isOpen || !currentStep) {
        setTargetRect(null);
        return;
      }
      const el = findFirstVisibleElement(currentStep.selectors);
      if (!el) {
        setTargetRect(null);
        return;
      }

      if (shouldScroll) {
        const initialRect = el.getBoundingClientRect();
        const outOfView =
          initialRect.top < 64 ||
          initialRect.bottom > window.innerHeight - 80 ||
          initialRect.left < 0 ||
          initialRect.right > window.innerWidth;
        if (outOfView) {
          try {
            el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
          } catch {
            el.scrollIntoView();
          }
        }
      }

      const rect = el.getBoundingClientRect();
      if (rect.width <= 4 || rect.height <= 4) {
        setTargetRect(null);
        return;
      }

      const top = Math.max(4, rect.top - SPOTLIGHT_PADDING);
      const left = Math.max(4, rect.left - SPOTLIGHT_PADDING);
      const right = Math.min(window.innerWidth - 4, rect.right + SPOTLIGHT_PADDING);
      const bottom = Math.min(window.innerHeight - 4, rect.bottom + SPOTLIGHT_PADDING);

      setTargetRect({
        top,
        left,
        width: Math.max(12, right - left),
        height: Math.max(12, bottom - top),
      });
    },
    [isOpen, currentStep]
  );

  // Scroll to target & re-measure after smooth scroll settles
  useEffect(() => {
    if (!isOpen || !currentStep) return;
    measureTarget(true);

    const t1 = window.setTimeout(() => measureTarget(false), 180);
    const t2 = window.setTimeout(() => measureTarget(false), 420);

    let rafId = 0;
    const onViewportChange = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => measureTarget(false));
    };

    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [isOpen, currentStep, measureTarget]);

  useLayoutEffect(() => {
    if (!isOpen || !cardRef.current) return;
    const measured = cardRef.current.getBoundingClientRect().height;
    if (measured > 0 && Math.abs(measured - cardHeight) > 4) {
      setCardHeight(measured);
    }
  }, [isOpen, stepIndex, tourKey, language, targetRect, cardHeight]);

  if (!isOpen || !tourKey || !currentStep || !manualMeta) return null;

  const isDesktop = viewport.width >= DESKTOP_BREAKPOINT;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;

  // Compute card placement
  let cardStyle: React.CSSProperties;
  let isCenteredFallback = !targetRect;

  if (!targetRect) {
    // Centered fallback (empty state or element not currently rendered)
    cardStyle = {
      position: 'fixed',
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      width: Math.min(400, viewport.width - 24),
    };
  } else if (!isDesktop) {
    // Mobile / Tablet: fixed bottom card (or top card if target is near the bottom bar)
    const targetNearBottom = targetRect.top > viewport.height * 0.62;
    cardStyle = targetNearBottom
      ? {
          position: 'fixed',
          top: 60,
          left: 12,
          right: 12,
          maxWidth: 480,
          marginInline: 'auto',
        }
      : {
          position: 'fixed',
          bottom: 'max(14px, env(safe-area-inset-bottom))',
          left: 12,
          right: 12,
          maxWidth: 480,
          marginInline: 'auto',
        };
  } else {
    // Desktop: smart placement near targetRect without overflowing viewport
    const cardW = Math.min(POPOVER_WIDTH, viewport.width - VIEWPORT_MARGIN * 2);
    const cardH = Math.min(cardHeight, viewport.height - VIEWPORT_MARGIN * 2);
    const pref = currentStep.placement || 'bottom';

    const spaceBelow = viewport.height - (targetRect.top + targetRect.height) - VIEWPORT_MARGIN;
    const spaceAbove = targetRect.top - VIEWPORT_MARGIN;
    const spaceRight = viewport.width - (targetRect.left + targetRect.width) - VIEWPORT_MARGIN;
    const spaceLeft = targetRect.left - VIEWPORT_MARGIN;

    const fits = (dir: 'top' | 'bottom' | 'left' | 'right') => {
      if (dir === 'bottom') return spaceBelow >= cardH + POPOVER_GAP;
      if (dir === 'top') return spaceAbove >= cardH + POPOVER_GAP;
      if (dir === 'right') return spaceRight >= cardW + POPOVER_GAP;
      return spaceLeft >= cardW + POPOVER_GAP;
    };

    const order: Array<'top' | 'bottom' | 'left' | 'right'> = [
      pref,
      'bottom',
      'top',
      'right',
      'left',
    ];
    const chosen = order.find((d) => fits(d)) || null;

    if (!chosen) {
      // Very large target (e.g. full calendar grid): anchor cleanly near bottom-right
      isCenteredFallback = false;
      cardStyle = {
        position: 'fixed',
        bottom: 24,
        right: 24,
        width: cardW,
      };
    } else {
      let top = VIEWPORT_MARGIN;
      let left = VIEWPORT_MARGIN;

      if (chosen === 'bottom') {
        top = targetRect.top + targetRect.height + POPOVER_GAP;
        left = targetRect.left + targetRect.width / 2 - cardW / 2;
      } else if (chosen === 'top') {
        top = targetRect.top - cardH - POPOVER_GAP;
        left = targetRect.left + targetRect.width / 2 - cardW / 2;
      } else if (chosen === 'right') {
        top = targetRect.top + targetRect.height / 2 - cardH / 2;
        left = targetRect.left + targetRect.width + POPOVER_GAP;
      } else {
        top = targetRect.top + targetRect.height / 2 - cardH / 2;
        left = targetRect.left - cardW - POPOVER_GAP;
      }

      left = Math.max(VIEWPORT_MARGIN, Math.min(viewport.width - cardW - VIEWPORT_MARGIN, left));
      top = Math.max(VIEWPORT_MARGIN, Math.min(viewport.height - cardH - VIEWPORT_MARGIN, top));

      cardStyle = {
        position: 'fixed',
        top,
        left,
        width: cardW,
      };
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[60]"
      role="dialog"
      aria-modal="true"
      aria-label={L('인터랙티브 스포트라이트 투어', 'インタラクティブツアー', 'Interactive Spotlight Tour')}
    >
      {/* Interaction shield & Backdrop */}
      {targetRect ? (
        <>
          <div className="fixed inset-0 bg-transparent" aria-hidden="true" />
          {/* Spotlight Cutout + Highlight Ring */}
          <div
            aria-hidden="true"
            className="fixed rounded-xl pointer-events-none transition-all duration-200 ease-out ring-2 ring-emerald-400"
            style={{
              top: targetRect.top,
              left: targetRect.left,
              width: targetRect.width,
              height: targetRect.height,
              boxShadow: '0 0 0 9999px rgba(15, 23, 20, 0.62), 0 0 0 5px rgba(52, 211, 153, 0.28)',
            }}
          />
        </>
      ) : (
        <div
          className="fixed inset-0 bg-charcoal-950/60 backdrop-blur-[2px] transition-opacity"
          aria-hidden="true"
        />
      )}

      {/* Tour Guidance Card */}
      <div
        ref={cardRef}
        style={cardStyle}
        className="z-10 rounded-2xl bg-white border border-forest-200 shadow-2xl overflow-hidden transition-all duration-200 ease-out"
      >
        {/* Top Accent Header */}
        <div className="px-4 py-2.5 bg-gradient-to-r from-forest-800 to-forest-700 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 text-[11px] font-extrabold tracking-wide shrink-0">
              <Compass className="w-3 h-3" />
              <span>
                {stepIndex + 1} / {steps.length}
              </span>
            </span>
            <span className="text-xs font-bold text-forest-50 truncate">
              {pickText(manualMeta.title, language)}
            </span>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition cursor-pointer shrink-0"
            title={L('투어 닫기', 'ツアーを閉じる', 'Close tour')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3">
          <div className="space-y-1.5">
            {isCenteredFallback && (
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-forest-50 border border-forest-200 text-forest-800 text-[11px] font-bold">
                <Sparkles className="w-3 h-3" />
                <span>{L('핵심 기능 안내', '機能ガイド', 'Feature Highlight')}</span>
              </div>
            )}
            <h4 className="text-[15px] font-extrabold text-charcoal-900 leading-snug">
              {pickText(currentStep.title, language)}
            </h4>
            <p className="text-[13.5px] text-charcoal-700 leading-relaxed">
              {pickText(currentStep.description, language)}
            </p>
          </div>

          {currentStep.tip && (
            <div className="rounded-xl bg-amber-50/85 border border-amber-200 px-3 py-2 flex items-start gap-2 text-xs text-amber-950 leading-relaxed">
              <Lightbulb className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
              <span>{pickText(currentStep.tip, language)}</span>
            </div>
          )}

          {/* Progress Dots */}
          <div className="flex items-center justify-center gap-1.5 pt-0.5">
            {steps.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStepIndex(idx)}
                aria-label={`${idx + 1} / ${steps.length}`}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === stepIndex
                    ? 'w-5 bg-forest-700'
                    : idx < stepIndex
                      ? 'w-1.5 bg-forest-400'
                      : 'w-1.5 bg-ivory-300 hover:bg-ivory-400'
                }`}
              />
            ))}
          </div>

          {/* Footer Navigation */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-ivory-200">
            <button
              type="button"
              onClick={handleClose}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-charcoal-500 hover:text-charcoal-800 hover:bg-ivory-100 transition cursor-pointer"
            >
              {L('건너뛰기', 'スキップ', 'Skip')}
            </button>

            <div className="flex items-center gap-1.5">
              {!isFirst && (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-ivory-300 bg-white hover:bg-ivory-100 text-charcoal-700 text-xs font-bold transition cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>{L('이전', '戻る', 'Back')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (isLast) {
                    handleClose();
                  } else {
                    setStepIndex((i) => Math.min(steps.length - 1, i + 1));
                  }
                }}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold shadow-xs transition cursor-pointer"
              >
                <span>
                  {isLast
                    ? L('완료', '完了', 'Done')
                    : L('다음', '次へ', 'Next')}
                </span>
                {!isLast && <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
