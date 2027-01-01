import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { triggerHaptic } from '../utils/nativeBridge';

export interface RowSnapshot {
  top: number;
  height: number;
}

/**
 * Given untransformed rest-state row snapshots, the scroll delta since drag start,
 * and the current vertical center of the dragged card, computes the target index (0..n-1)
 * without ever reading transformed DOM positions (eliminating height-mismatch oscillation).
 */
export function computeTargetIndexFromCenters(
  snapshots: readonly RowSnapshot[],
  fromIndex: number,
  draggedCenterY: number,
  scrollDelta: number
): number {
  const n = snapshots.length;
  if (n <= 1 || fromIndex < 0 || fromIndex >= n) return fromIndex;

  let countAbove = 0;
  for (let i = 0; i < n; i++) {
    if (i === fromIndex) continue;
    const restMidY = snapshots[i].top + snapshots[i].height / 2 - scrollDelta;
    if (restMidY < draggedCenterY) {
      countAbove++;
    }
  }
  return Math.max(0, Math.min(n - 1, countAbove));
}

/**
 * Computes exact subpixel Y translation for each row while dragging `fromIndex` -> `toIndex`,
 * opening a clean empty gap of exact dragged-item height at `toIndex` while smoothly shifting
 * displaced neighbor cards up or down.
 */
export function computeRowShiftY(
  snapshots: readonly RowSnapshot[],
  gapPx: number,
  fromIndex: number,
  toIndex: number,
  rowIndex: number
): number {
  const n = snapshots.length;
  if (
    n <= 1 ||
    fromIndex < 0 ||
    fromIndex >= n ||
    toIndex < 0 ||
    toIndex >= n ||
    rowIndex < 0 ||
    rowIndex >= n ||
    fromIndex === toIndex
  ) {
    return 0;
  }

  const draggedHeight = snapshots[fromIndex].height;
  const draggedStride = draggedHeight + gapPx;

  if (rowIndex === fromIndex) {
    // Move the empty placeholder pocket to the exact opened gap at `toIndex`
    if (toIndex < fromIndex) {
      return snapshots[toIndex].top - snapshots[fromIndex].top;
    }
    const targetSnap = snapshots[toIndex];
    const gapTop = targetSnap.top + targetSnap.height - draggedHeight;
    return gapTop - snapshots[fromIndex].top;
  }

  if (toIndex < fromIndex) {
    // Dragging UP: rows in [toIndex .. fromIndex - 1] glide DOWN to open space above
    if (rowIndex >= toIndex && rowIndex < fromIndex) {
      return draggedStride;
    }
    return 0;
  }

  // Dragging DOWN: rows in [fromIndex + 1 .. toIndex] glide UP to open space below
  if (rowIndex > fromIndex && rowIndex <= toIndex) {
    return -draggedStride;
  }
  return 0;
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

function getCurrentScrollY(scrollParent: HTMLElement | null): number {
  return scrollParent ? scrollParent.scrollTop : window.scrollY;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
  } catch {
    return false;
  }
}

/**
 * Zero-dependency touch + mouse vertical drag-and-drop reorder hook with smooth
 * live card displacement: as the user drags a card, surrounding cards glide smoothly
 * out of the way to open an empty drop pocket at the target slot.
 */
export function useVerticalPointerDragReorder({
  itemKeys,
  onReorder,
  disabled = false,
}: UseVerticalPointerDragReorderOptions) {
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number>(-1);
  const [targetIndex, setTargetIndex] = useState<number>(-1);
  const [floatingRect, setFloatingRect] = useState<FloatingDragRect | null>(null);

  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const itemKeysRef = useRef(itemKeys);
  itemKeysRef.current = itemKeys;

  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const snapshotsRef = useRef<RowSnapshot[]>([]);
  const gapPxRef = useRef<number>(6);
  const reducedMotionRef = useRef<boolean>(false);

  const activeDragRef = useRef<{
    pointerId: number;
    key: string;
    fromIndex: number;
    offsetY: number;
    left: number;
    width: number;
    height: number;
    lastClientY: number;
    lastTargetIndex: number;
    scrollParent: HTMLElement | null;
    initialScrollY: number;
    rafId: number | null;
    prevUserSelect: string;
  } | null>(null);
  const cleanupClickSuppressorRef = useRef<(() => void) | null>(null);

  const installPostDragClickSuppressor = useCallback(() => {
    cleanupClickSuppressorRef.current?.();

    let timerId: number | null = null;
    const remove = () => {
      window.removeEventListener('click', suppressClick, true);
      window.removeEventListener('pointerdown', remove, true);
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      if (cleanupClickSuppressorRef.current === remove) {
        cleanupClickSuppressorRef.current = null;
      }
    };

    const suppressClick = (clickEv: MouseEvent) => {
      clickEv.preventDefault();
      clickEv.stopPropagation();
      remove();
    };

    // Synthetic click after pointerup always fires before any new pointerdown (typically 0-50ms).
    // Clearing immediately on the next pointerdown guarantees a fast intentional follow-up tap
    // is never swallowed, while any trailing click from the drag release is always blocked.
    window.addEventListener('click', suppressClick, true);
    window.addEventListener('pointerdown', remove, true);
    timerId = window.setTimeout(remove, 400);
    cleanupClickSuppressorRef.current = remove;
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
    snapshotsRef.current = [];
    setDraggingKey(null);
    setDraggingIndex(-1);
    setTargetIndex(-1);
    setFloatingRect(null);
  }, []);

  useEffect(() => {
    return () => {
      cleanupClickSuppressorRef.current?.();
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
      const keys = itemKeysRef.current;
      if (disabled || keys.length <= 1) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const rowEl = rowRefs.current.get(key);
      if (!rowEl) return;

      e.preventDefault();
      e.stopPropagation();

      // Snapshot every row's untransformed geometry at drag start
      const snaps: RowSnapshot[] = [];
      for (let i = 0; i < keys.length; i++) {
        const el = rowRefs.current.get(keys[i]);
        if (!el) return;
        const r = el.getBoundingClientRect();
        snaps.push({ top: r.top, height: r.height });
      }
      snapshotsRef.current = snaps;

      // Measure actual inter-row vertical gap (e.g. Tailwind space-y-1.5 = 6px)
      let measuredGap = 6;
      if (snaps.length >= 2) {
        const diff = snaps[1].top - (snaps[0].top + snaps[0].height);
        if (Number.isFinite(diff) && diff >= 0 && diff <= 32) {
          measuredGap = diff;
        }
      }
      gapPxRef.current = measuredGap;
      reducedMotionRef.current = prefersReducedMotion();

      const rect = rowEl.getBoundingClientRect();
      const offsetY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
      const scrollParent = findScrollableAncestor(rowEl);
      const initialScrollY = getCurrentScrollY(scrollParent);
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.userSelect = 'none';

      activeDragRef.current = {
        pointerId: e.pointerId,
        key,
        fromIndex: index,
        offsetY,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        lastClientY: e.clientY,
        lastTargetIndex: index,
        scrollParent,
        initialScrollY,
        rafId: null,
        prevUserSelect,
      };

      setDraggingKey(key);
      setDraggingIndex(index);
      setTargetIndex(index);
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
        const floatingTop = clientY - drag.offsetY;
        setFloatingRect({
          top: floatingTop,
          left: drag.left,
          width: drag.width,
          height: drag.height,
        });

        const scrollDelta = getCurrentScrollY(drag.scrollParent) - drag.initialScrollY;
        const draggedCenterY = floatingTop + drag.height / 2;
        const nextTarget = computeTargetIndexFromCenters(
          snapshotsRef.current,
          drag.fromIndex,
          draggedCenterY,
          scrollDelta
        );
        if (nextTarget !== drag.lastTargetIndex) {
          drag.lastTargetIndex = nextTarget;
          setTargetIndex(nextTarget);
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
        const scrollDelta = getCurrentScrollY(drag.scrollParent) - drag.initialScrollY;
        const finalCenterY = ev.clientY - drag.offsetY + drag.height / 2;
        const toIdx = commit
          ? computeTargetIndexFromCenters(
              snapshotsRef.current,
              fromIdx,
              finalCenterY,
              scrollDelta
            )
          : fromIdx;

        cleanupDrag();
        installPostDragClickSuppressor();

        if (commit && toIdx !== fromIdx) {
          triggerHaptic('medium');
          onReorderRef.current(fromIdx, toIdx);
        }
      };

      const handlePointerUp = (ev: PointerEvent) => finish(ev, true);
      const handlePointerCancel = (ev: PointerEvent) => finish(ev, false);

      window.addEventListener('pointermove', handlePointerMove, { passive: false });
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerCancel);
      window.addEventListener('touchmove', handleTouchMove, { passive: false });
    },
    [disabled, cleanupDrag, installPostDragClickSuppressor]
  );

  const getHandleProps = useCallback(
    (key: string, index: number) => ({
      onPointerDown: (e: React.PointerEvent) => startDrag(key, index, e),
      style: { touchAction: 'none' as const },
    }),
    [startDrag]
  );

  const isDragging = draggingKey !== null;

  const getRowStyle = useCallback(
    (rowIndex: number): React.CSSProperties | undefined => {
      if (!isDragging || rowIndex < 0) return undefined;
      const shiftY = computeRowShiftY(
        snapshotsRef.current,
        gapPxRef.current,
        draggingIndex,
        targetIndex,
        rowIndex
      );
      const isDraggedPlaceholder = rowIndex === draggingIndex;
      return {
        transform: `translate3d(0, ${shiftY}px, 0)`,
        transition: reducedMotionRef.current
          ? 'none'
          : isDraggedPlaceholder
            ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
            : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        willChange: 'transform',
      };
    },
    [isDragging, draggingIndex, targetIndex]
  );

  return {
    draggingKey,
    draggingIndex,
    targetIndex,
    floatingRect,
    isDragging,
    setRowRef,
    getHandleProps,
    getRowStyle,
  };
}
