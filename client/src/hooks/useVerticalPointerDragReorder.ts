import { useCallback, useEffect, useRef, useState } from 'react';
import { triggerHaptic } from '../utils/nativeBridge';

export function computeDropTargetIndex(
  fromIndex: number,
  insertSlot: number,
  length: number
): number {
  if (length <= 1 || fromIndex < 0 || fromIndex >= length || insertSlot < 0) {
    return fromIndex;
  }
  const clampedSlot = Math.max(0, Math.min(length, insertSlot));
  const raw = clampedSlot > fromIndex ? clampedSlot - 1 : clampedSlot;
  return Math.max(0, Math.min(length - 1, raw));
}

export function reorderArray<T>(list: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export interface FloatingDragRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface UseVerticalPointerDragReorderOptions {
  itemKeys: string[];
  onReorder: (fromIndex: number, toIndex: number) => void;
  disabled?: boolean;
}

function findScrollableAncestor(el: HTMLElement | null): HTMLElement | null {
  let cur = el?.parentElement ?? null;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const style = window.getComputedStyle(cur);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      cur.scrollHeight > cur.clientHeight + 4
    ) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

/**
 * Zero-dependency touch + mouse vertical drag-and-drop reorder hook.
 * Uses Pointer Events attached to a dedicated drag handle (`touch-action: none`)
 * so normal vertical scrolling on list text continues to work on mobile while
 * dragging the handle smoothly reorders across long scrollable lists with edge auto-scroll.
 */
export function useVerticalPointerDragReorder({
  itemKeys,
  onReorder,
  disabled = false,
}: UseVerticalPointerDragReorderOptions) {
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number>(-1);
  const [insertSlot, setInsertSlot] = useState<number>(-1);
  const [floatingRect, setFloatingRect] = useState<FloatingDragRect | null>(null);

  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const itemKeysRef = useRef(itemKeys);
  itemKeysRef.current = itemKeys;

  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const activeDragRef = useRef<{
    pointerId: number;
    key: string;
    fromIndex: number;
    offsetY: number;
    left: number;
    width: number;
    height: number;
    lastClientY: number;
    lastSlot: number;
    scrollParent: HTMLElement | null;
    rafId: number | null;
    prevUserSelect: string;
  } | null>(null);

  const computeInsertSlot = useCallback((clientY: number): number => {
    const keys = itemKeysRef.current;
    let slot = 0;
    for (let i = 0; i < keys.length; i++) {
      const el = rowRefs.current.get(keys[i]);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (clientY > rect.top + rect.height / 2) {
        slot = i + 1;
      }
    }
    return slot;
  }, []);

  const cleanupDrag = useCallback(() => {
    const drag = activeDragRef.current;
    if (drag) {
      if (drag.rafId !== null) {
        window.cancelAnimationFrame(drag.rafId);
      }
      document.body.style.userSelect = drag.prevUserSelect;
      activeDragRef.current = null;
    }
    setDraggingKey(null);
    setDraggingIndex(-1);
    setInsertSlot(-1);
    setFloatingRect(null);
  }, []);

  useEffect(() => {
    return () => {
      const drag = activeDragRef.current;
      if (drag?.rafId !== null && drag?.rafId !== undefined) {
        window.cancelAnimationFrame(drag.rafId);
      }
      if (drag) {
        document.body.style.userSelect = drag.prevUserSelect;
      }
    };
  }, []);

  const setRowRef = useCallback(
    (key: string) => (el: HTMLElement | null) => {
      if (el) {
        rowRefs.current.set(key, el);
      } else {
        rowRefs.current.delete(key);
      }
    },
    []
  );

  const startDrag = useCallback(
    (key: string, index: number, e: React.PointerEvent) => {
      if (disabled || itemKeysRef.current.length <= 1) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const rowEl = rowRefs.current.get(key);
      if (!rowEl) return;

      e.preventDefault();
      e.stopPropagation();

      const rect = rowEl.getBoundingClientRect();
      const offsetY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
      const scrollParent = findScrollableAncestor(rowEl);
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.userSelect = 'none';

      const initialSlot = index;
      activeDragRef.current = {
        pointerId: e.pointerId,
        key,
        fromIndex: index,
        offsetY,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        lastClientY: e.clientY,
        lastSlot: initialSlot,
        scrollParent,
        rafId: null,
        prevUserSelect,
      };

      setDraggingKey(key);
      setDraggingIndex(index);
      setInsertSlot(initialSlot);
      setFloatingRect({
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      });
      triggerHaptic('light');

      const updateForClientY = (clientY: number) => {
        const drag = activeDragRef.current;
        if (!drag) return;
        drag.lastClientY = clientY;
        setFloatingRect({
          top: clientY - drag.offsetY,
          left: drag.left,
          width: drag.width,
          height: drag.height,
        });
        const nextSlot = computeInsertSlot(clientY);
        if (nextSlot !== drag.lastSlot) {
          drag.lastSlot = nextSlot;
          setInsertSlot(nextSlot);
          triggerHaptic('light');
        }
      };

      const stepAutoScroll = () => {
        const drag = activeDragRef.current;
        if (!drag) return;

        const EDGE_ZONE = 56;
        const MAX_SPEED = 14;
        const y = drag.lastClientY;

        if (drag.scrollParent) {
          const sc = drag.scrollParent;
          const scRect = sc.getBoundingClientRect();
          const topBound = Math.max(0, scRect.top);
          const bottomBound = Math.min(window.innerHeight, scRect.bottom);
          let delta = 0;
          if (y < topBound + EDGE_ZONE && sc.scrollTop > 0) {
            const ratio = Math.min(1, (topBound + EDGE_ZONE - y) / EDGE_ZONE);
            delta = -Math.ceil(MAX_SPEED * ratio);
          } else if (
            y > bottomBound - EDGE_ZONE &&
            sc.scrollTop + sc.clientHeight < sc.scrollHeight
          ) {
            const ratio = Math.min(1, (y - (bottomBound - EDGE_ZONE)) / EDGE_ZONE);
            delta = Math.ceil(MAX_SPEED * ratio);
          }
          if (delta !== 0) {
            sc.scrollTop += delta;
            updateForClientY(y);
          }
        } else {
          let delta = 0;
          if (y < EDGE_ZONE && window.scrollY > 0) {
            const ratio = Math.min(1, (EDGE_ZONE - y) / EDGE_ZONE);
            delta = -Math.ceil(MAX_SPEED * ratio);
          } else if (y > window.innerHeight - EDGE_ZONE) {
            const ratio = Math.min(1, (y - (window.innerHeight - EDGE_ZONE)) / EDGE_ZONE);
            delta = Math.ceil(MAX_SPEED * ratio);
          }
          if (delta !== 0) {
            window.scrollBy(0, delta);
            updateForClientY(y);
          }
        }

        drag.rafId = window.requestAnimationFrame(stepAutoScroll);
      };

      activeDragRef.current.rafId = window.requestAnimationFrame(stepAutoScroll);

      const handlePointerMove = (ev: PointerEvent) => {
        const drag = activeDragRef.current;
        if (!drag || ev.pointerId !== drag.pointerId) return;
        ev.preventDefault();
        updateForClientY(ev.clientY);
      };

      const handleTouchMove = (ev: TouchEvent) => {
        if (activeDragRef.current) {
          ev.preventDefault();
        }
      };

      const finish = (ev: PointerEvent, commit: boolean) => {
        const drag = activeDragRef.current;
        if (!drag || ev.pointerId !== drag.pointerId) return;

        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerCancel);
        window.removeEventListener('touchmove', handleTouchMove);

        const fromIdx = drag.fromIndex;
        const finalSlot = commit ? computeInsertSlot(ev.clientY) : drag.fromIndex;
        const total = itemKeysRef.current.length;
        cleanupDrag();

        if (commit) {
          const toIdx = computeDropTargetIndex(fromIdx, finalSlot, total);
          if (toIdx !== fromIdx) {
            triggerHaptic('medium');
            onReorderRef.current(fromIdx, toIdx);
          }
        }
      };

      const handlePointerUp = (ev: PointerEvent) => finish(ev, true);
      const handlePointerCancel = (ev: PointerEvent) => finish(ev, false);

      window.addEventListener('pointermove', handlePointerMove, { passive: false });
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerCancel);
      window.addEventListener('touchmove', handleTouchMove, { passive: false });
    },
    [disabled, computeInsertSlot, cleanupDrag]
  );

  const getHandleProps = useCallback(
    (key: string, index: number) => ({
      onPointerDown: (e: React.PointerEvent) => startDrag(key, index, e),
      style: { touchAction: 'none' as const },
    }),
    [startDrag]
  );

  const isDragging = draggingKey !== null;

  const shouldShowDropLineBefore = useCallback(
    (index: number): boolean => {
      if (!isDragging || insertSlot < 0) return false;
      if (insertSlot !== index) return false;
      return insertSlot !== draggingIndex && insertSlot !== draggingIndex + 1;
    },
    [isDragging, insertSlot, draggingIndex]
  );

  const shouldShowDropLineAfterLast = useCallback(
    (index: number, total: number): boolean => {
      if (!isDragging || insertSlot < 0) return false;
      if (index !== total - 1 || insertSlot !== total) return false;
      return draggingIndex !== total - 1;
    },
    [isDragging, insertSlot, draggingIndex]
  );

  return {
    draggingKey,
    draggingIndex,
    insertSlot,
    floatingRect,
    isDragging,
    setRowRef,
    getHandleProps,
    shouldShowDropLineBefore,
    shouldShowDropLineAfterLast,
  };
}
