import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useModalBackHandler } from '../../utils/modalHistory';

interface MobileNodeBottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
}

export const MobileNodeBottomSheet: React.FC<MobileNodeBottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  children,
}) => {
  const { L } = useLanguage();
  useModalBackHandler(isOpen, onClose);

  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dragDeltaY, setDragDeltaY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startYRef = useRef<number | null>(null);
  const lastDragRef = useRef<{ y: number; t: number; velocity: number }>({ y: 0, t: 0, velocity: 0 });

  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      setExpanded(false);
      setDragDeltaY(0);
      const raf = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setVisible(true));
      });
      return () => window.cancelAnimationFrame(raf);
    } else {
      setVisible(false);
      const timer = window.setTimeout(() => setMounted(false), 240);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen]);

  const handleDragStart = (clientY: number) => {
    startYRef.current = clientY;
    lastDragRef.current = { y: clientY, t: performance.now(), velocity: 0 };
    setIsDragging(true);
    setDragDeltaY(0);
  };

  const handleDragMove = (clientY: number) => {
    if (startYRef.current === null) return;
    const now = performance.now();
    const dt = Math.max(now - lastDragRef.current.t, 8);
    lastDragRef.current = {
      y: clientY,
      t: now,
      velocity: (clientY - lastDragRef.current.y) / dt,
    };
    const rawDelta = clientY - startYRef.current;
    const damped = rawDelta < 0 ? -Math.min(72, Math.abs(rawDelta) * 0.42) : rawDelta;
    setDragDeltaY(damped);
  };

  const handleDragCancel = () => {
    startYRef.current = null;
    setIsDragging(false);
    setDragDeltaY(0);
  };

  const handleDragEnd = () => {
    if (startYRef.current === null) return;
    const delta = dragDeltaY;
    const last = lastDragRef.current;
    const velocity = performance.now() - last.t < 50 ? last.velocity : 0;
    startYRef.current = null;
    setIsDragging(false);
    setDragDeltaY(0);

    const flickedUp = velocity < -0.35;
    const flickedDown = velocity > 0.35;
    const flickedBack = Math.sign(velocity) === -Math.sign(delta) && Math.abs(velocity) > 0.14;

    if (!flickedBack && (flickedUp || delta < -36)) {
      setExpanded(true);
    } else if (!flickedBack && ((flickedDown && delta > 24) || delta > 140)) {
      onClose();
    } else if (!flickedBack && (flickedDown || delta > 55)) {
      if (expanded) {
        setExpanded(false);
      } else {
        onClose();
      }
    }
  };

  if (!mounted) return null;

  const targetHeight = expanded ? '88dvh' : '56dvh';
  const effectiveHeight =
    isDragging && dragDeltaY < 0
      ? `calc(${targetHeight} + ${Math.abs(dragDeltaY)}px)`
      : targetHeight;
  const translateStyle = !visible
    ? 'translateY(100%)'
    : isDragging && dragDeltaY > 0
      ? `translateY(${dragDeltaY}px)`
      : 'translateY(0)';

  return createPortal(
    <div
      className={`xl:hidden fixed inset-0 z-40 flex flex-col justify-end ${
        !visible ? 'pointer-events-none' : ''
      }`}
    >
      {/* modal-backdrop-ignore: Mobile/tablet-only (xl:hidden) mindmap node detail slide-up bottom sheet */}
      <div
        onClick={onClose}
        className={`fixed inset-0 bg-charcoal-950/45 backdrop-blur-[1px] transition-opacity ${
          visible ? 'opacity-100 duration-300' : 'opacity-0 duration-200 pointer-events-none'
        }`}
      />

      {/* Slide-Up Sheet */}
      <div
        style={{
          height: effectiveHeight,
          transform: translateStyle,
          transition: isDragging
            ? 'none'
            : visible
              ? 'transform var(--duration-drawer-in) var(--ease-drawer), height 240ms var(--ease-drawer)'
              : 'transform var(--duration-drawer-out) var(--ease-drawer)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
        className="relative z-10 w-full max-w-2xl mx-auto bg-ivory-50 rounded-t-3xl shadow-ms-modal border-t border-ivory-300 flex flex-col overflow-hidden overscroll-contain"
      >
        {/* Draggable Top Handle Bar */}
        <div
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            handleDragStart(e.clientY);
          }}
          onPointerMove={(e) => {
            if (isDragging) handleDragMove(e.clientY);
          }}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragCancel}
          className="pt-2.5 pb-1.5 flex flex-col items-center cursor-grab active:cursor-grabbing touch-none select-none shrink-0 bg-ivory-50"
        >
          <div className="w-11 h-1.5 rounded-full bg-charcoal-300" />
        </div>

        {/* Sheet Header */}
        <div className="px-4 py-2 bg-ivory-50 border-b border-ivory-200 flex items-center justify-between gap-2 shrink-0">
          <div className="text-xs font-bold text-forest-900 truncate">
            {title || L('노드 상세', 'ノード詳細', 'Node Detail')}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-label={expanded ? L('크기 축소', '縮小', 'Collapse') : L('크기 확장', '拡大', 'Expand')}
              className="ms-press p-1.5 rounded-lg text-charcoal-500 hover:text-charcoal-800 hover:bg-ivory-200"
              title={expanded ? L('크기 축소', '縮小', 'Collapse') : L('크기 확장', '拡大', 'Expand')}
            >
              {expanded ? <ChevronDown className="w-4 h-4" aria-hidden="true" /> : <ChevronUp className="w-4 h-4" aria-hidden="true" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={L('닫기', '閉じる', 'Close')}
              className="ms-press p-1.5 rounded-lg text-charcoal-500 hover:text-charcoal-800 hover:bg-ivory-200"
              title={L('닫기', '閉じる', 'Close')}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};
