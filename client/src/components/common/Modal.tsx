import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useModalBackHandler } from '../../utils/modalHistory';

const openModalStack: string[] = [];

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | '5xl';
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | '5xl';
  /** For modals opened by long-press: block native text selection/callout over the whole modal. */
  noSelect?: boolean;
}

export const Modal: React.FC<ModalProps> = ({ isOpen, onClose, title, children, size, maxWidth, noSelect }) => {
  const { L } = useLanguage();
  const titleId = useId();
  const effectiveMaxWidth = maxWidth || size || 'lg';
  useModalBackHandler(isOpen, onClose);

  const [mounted, setMounted] = useState(isOpen);
  const [visible, setVisible] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setMounted(true);
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setVisible(true);
          if (panelRef.current && !panelRef.current.contains(document.activeElement)) {
            panelRef.current.focus({ preventScroll: true });
          }
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2) window.cancelAnimationFrame(raf2);
      };
    }

    setVisible(false);
    const timer = window.setTimeout(() => {
      setMounted(false);
      if (openerRef.current && openerRef.current.isConnected) {
        openerRef.current.focus({ preventScroll: true });
      }
      openerRef.current = null;
    }, 170);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    openModalStack.push(titleId);
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (openModalStack[openModalStack.length - 1] !== titleId) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const idx = openModalStack.lastIndexOf(titleId);
      if (idx !== -1) openModalStack.splice(idx, 1);
      if (openModalStack.length === 0) {
        document.body.style.overflow = 'unset';
      }
    };
  }, [isOpen, onClose, titleId]);

  if (!mounted) return null;

  const lgMaxWidthClass = {
    sm: 'lg:max-w-sm',
    md: 'lg:max-w-md',
    lg: 'lg:max-w-lg',
    xl: 'lg:max-w-xl',
    '2xl': 'lg:max-w-2xl',
    '3xl': 'lg:max-w-3xl',
    '4xl': 'lg:max-w-4xl',
    '5xl': 'lg:max-w-5xl',
  }[effectiveMaxWidth];

  const state = visible ? 'open' : 'closed';

  return createPortal(
    <div
      data-state={state}
      className={`${noSelect ? 'no-select-surface ' : ''}ms-modal-backdrop fixed inset-0 z-50 m-0 overflow-hidden lg:overflow-y-auto overscroll-contain bg-charcoal-950/50 backdrop-blur-[3px] flex items-stretch lg:items-center justify-center p-0 lg:p-5 ${
        visible ? '' : 'pointer-events-none'
      }`}
      onContextMenu={
        noSelect
          ? (e) => {
              const target = e.target as HTMLElement | null;
              if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
              e.preventDefault();
            }
          : undefined
      }
    >
      <div className="hidden lg:block fixed inset-0" aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-state={state}
        className={`ms-modal-panel relative w-full h-full lg:h-auto lg:max-h-[90vh] ${lgMaxWidthClass} bg-white rounded-none lg:rounded-2xl shadow-none lg:shadow-ms-modal border-0 lg:border lg:border-ivory-300 flex flex-col overflow-hidden m-0 lg:my-8 z-10 focus:outline-none`}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 lg:px-6 lg:py-4 border-b border-ivory-200 bg-ivory-50/90 shrink-0">
          <h3
            id={titleId}
            className="font-display text-sm lg:text-base font-bold tracking-[-0.02em] text-charcoal-900 leading-snug break-words min-w-0"
          >
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={L('창 닫기', '閉じる', 'Close modal')}
            className="ms-press p-1.5 rounded-lg text-charcoal-500 hover:text-charcoal-900 hover:bg-ivory-200/80 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div
          data-modal-body="true"
          className="flex-1 min-h-0 px-4 py-4 lg:p-6 lg:max-h-[calc(85vh-5rem)] overflow-y-auto overflow-x-hidden overscroll-contain"
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};
