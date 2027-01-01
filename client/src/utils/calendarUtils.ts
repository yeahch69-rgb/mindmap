import { CalendarEventItem, CalendarSubEventItem } from '../types/spaces';

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatYmd(year: number, monthIndex0: number, day: number): string {
  const dt = new Date(Date.UTC(year, monthIndex0, day));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function parseYmd(ymd: string): { year: number; month: number; day: number } {
  const [y, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number);
  return { year: y || 2026, month: m || 1, day: d || 1 };
}

export function addDaysYmd(ymd: string, delta: number): string {
  const { year, month, day } = parseYmd(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day + delta));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function diffDaysYmd(fromYmd: string, toYmd: string): number {
  const a = parseYmd(fromYmd);
  const b = parseYmd(toYmd);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / (24 * 60 * 60 * 1000));
}

export interface MonthCell {
  ymd: string;
  day: number;
  inCurrentMonth: boolean;
  dayOfWeek: number; // 0 = Sun, 6 = Sat
}

/** Build 6-week (or 5-week) Sunday-first calendar grid for given year & 0-based month. */
export function buildMonthGrid(year: number, monthIndex0: number): MonthCell[][] {
  const firstDayOfWeek = new Date(Date.UTC(year, monthIndex0, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  const totalCells = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7;

  const weeks: MonthCell[][] = [];
  for (let i = 0; i < totalCells; i += 7) {
    const row: MonthCell[] = [];
    for (let d = 0; d < 7; d++) {
      const offset = i + d - firstDayOfWeek;
      const dt = new Date(Date.UTC(year, monthIndex0, 1 + offset));
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth();
      const day = dt.getUTCDate();
      row.push({
        ymd: `${y}-${pad2(m + 1)}-${pad2(day)}`,
        day,
        inCurrentMonth: m === monthIndex0 && y === year,
        dayOfWeek: d,
      });
    }
    weeks.push(row);
  }
  return weeks;
}

export interface ExpandedEventInstance {
  instanceKey: string;
  event: CalendarEventItem;
  startDate: string;
  endDate: string;
  isRecurringInstance: boolean;
}

/** Expand non-recurring & recurring events into concrete occurrences overlapping [rangeStart, rangeEnd]. */
export function expandEventsForRange(
  events: CalendarEventItem[],
  rangeStart: string,
  rangeEnd: string
): ExpandedEventInstance[] {
  const result: ExpandedEventInstance[] = [];

  for (const ev of events) {
    if (ev.event_status === 'CANCELLED') continue;
    const spanDays = Math.max(0, diffDaysYmd(ev.start_date, ev.end_date));

    if (ev.recurrence_type === 'NONE') {
      if (ev.end_date >= rangeStart && ev.start_date <= rangeEnd) {
        result.push({
          instanceKey: `${ev.id}:${ev.start_date}`,
          event: ev,
          startDate: ev.start_date,
          endDate: ev.end_date,
          isRecurringInstance: false,
        });
      }
      continue;
    }

    const until = ev.recurrence_until && ev.recurrence_until < rangeEnd ? ev.recurrence_until : rangeEnd;
    if (ev.start_date > until) continue;

    // Walk occurrences up to rangeEnd
    const { year: sy, month: sm, day: sd } = parseYmd(ev.start_date);
    const { year: ry, month: rm, day: rd } = parseYmd(rangeStart);
    const startMs = Date.UTC(sy, sm - 1, sd);
    const rangeStartMs = Date.UTC(ry, rm - 1, rd);
    const effectiveMinStart = addDaysYmd(rangeStart, -spanDays);

    if (ev.recurrence_type === 'DAILY') {
      const cursorStart = ev.start_date > effectiveMinStart ? ev.start_date : effectiveMinStart;
      let cur = cursorStart;
      let guard = 0;
      while (cur <= until && guard < 120) {
        const occEnd = addDaysYmd(cur, spanDays);
        if (occEnd >= rangeStart && cur <= rangeEnd) {
          result.push({
            instanceKey: `${ev.id}:${cur}`,
            event: ev,
            startDate: cur,
            endDate: occEnd,
            isRecurringInstance: cur !== ev.start_date,
          });
        }
        cur = addDaysYmd(cur, 1);
        guard++;
      }
    } else if (ev.recurrence_type === 'WEEKLY') {
      const diffWeeks = Math.max(0, Math.floor((rangeStartMs - startMs) / (7 * 24 * 60 * 60 * 1000)) - 1);
      let cur = addDaysYmd(ev.start_date, diffWeeks * 7);
      let guard = 0;
      while (cur <= until && guard < 30) {
        if (cur >= ev.start_date) {
          const occEnd = addDaysYmd(cur, spanDays);
          if (occEnd >= rangeStart && cur <= rangeEnd) {
            result.push({
              instanceKey: `${ev.id}:${cur}`,
              event: ev,
              startDate: cur,
              endDate: occEnd,
              isRecurringInstance: cur !== ev.start_date,
            });
          }
        }
        cur = addDaysYmd(cur, 7);
        guard++;
      }
    } else if (ev.recurrence_type === 'MONTHLY') {
      const startMonthIndex = sy * 12 + (sm - 1);
      const minMonthIndex = Math.max(startMonthIndex, ry * 12 + (rm - 1) - 1);
      const { year: uy, month: um } = parseYmd(until);
      const maxMonthIndex = uy * 12 + (um - 1);

      for (let mIdx = minMonthIndex; mIdx <= maxMonthIndex; mIdx++) {
        const y = Math.floor(mIdx / 12);
        const m0 = mIdx % 12;
        const lastDay = new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
        const occStart = formatYmd(y, m0, Math.min(sd, lastDay));
        if (occStart < ev.start_date || occStart > until) continue;
        const occEnd = addDaysYmd(occStart, spanDays);
        if (occEnd >= rangeStart && occStart <= rangeEnd) {
          result.push({
            instanceKey: `${ev.id}:${occStart}`,
            event: ev,
            startDate: occStart,
            endDate: occEnd,
            isRecurringInstance: occStart !== ev.start_date,
          });
        }
      }
    } else if (ev.recurrence_type === 'YEARLY') {
      const { year: uy } = parseYmd(until);
      const minYear = Math.max(sy, ry - 1);
      for (let y = minYear; y <= uy; y++) {
        const lastDay = new Date(Date.UTC(y, sm, 0)).getUTCDate();
        const occStart = formatYmd(y, sm - 1, Math.min(sd, lastDay));
        if (occStart < ev.start_date || occStart > until) continue;
        const occEnd = addDaysYmd(occStart, spanDays);
        if (occEnd >= rangeStart && occStart <= rangeEnd) {
          result.push({
            instanceKey: `${ev.id}:${occStart}`,
            event: ev,
            startDate: occStart,
            endDate: occEnd,
            isRecurringInstance: occStart !== ev.start_date,
          });
        }
      }
    }
  }

  return result;
}

export interface WeekBarPlacement {
  instance: ExpandedEventInstance;
  colStart: number; // 0..6
  colSpan: number; // 1..7
  lane: number; // 0, 1, 2...
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/** Compute non-overlapping horizontal bar lanes for a 7-day week row (TimeTree style!). */
export function layoutWeekBars(weekCells: MonthCell[], instances: ExpandedEventInstance[]): WeekBarPlacement[] {
  const weekStart = weekCells[0].ymd;
  const weekEnd = weekCells[6].ymd;

  const overlapping = instances
    .filter((inst) => inst.endDate >= weekStart && inst.startDate <= weekEnd)
    .sort((a, b) => {
      // Multi-day & all-day first, then earlier startDate, then longer span, then earlier startTime
      const spanA = diffDaysYmd(a.startDate, a.endDate);
      const spanB = diffDaysYmd(b.startDate, b.endDate);
      if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
      if (spanA !== spanB) return spanB - spanA;
      if (a.event.is_all_day !== b.event.is_all_day) return a.event.is_all_day ? -1 : 1;
      const tA = a.event.start_time || '00:00';
      const tB = b.event.start_time || '00:00';
      if (tA !== tB) return tA.localeCompare(tB);
      return a.event.id - b.event.id;
    });

  const lanes: boolean[][] = [];
  const placements: WeekBarPlacement[] = [];

  for (const inst of overlapping) {
    const clampedStart = inst.startDate < weekStart ? weekStart : inst.startDate;
    const clampedEnd = inst.endDate > weekEnd ? weekEnd : inst.endDate;
    const colStart = Math.max(0, Math.min(6, diffDaysYmd(weekStart, clampedStart)));
    const colEnd = Math.max(colStart, Math.min(6, diffDaysYmd(weekStart, clampedEnd)));
    const colSpan = colEnd - colStart + 1;

    let assignedLane = -1;
    for (let l = 0; l < lanes.length; l++) {
      let free = true;
      for (let c = colStart; c <= colEnd; c++) {
        if (lanes[l][c]) {
          free = false;
          break;
        }
      }
      if (free) {
        assignedLane = l;
        break;
      }
    }

    if (assignedLane === -1) {
      assignedLane = lanes.length;
      lanes.push(new Array(7).fill(false));
    }

    for (let c = colStart; c <= colEnd; c++) {
      lanes[assignedLane][c] = true;
    }

    placements.push({
      instance: inst,
      colStart,
      colSpan,
      lane: assignedLane,
      continuesBefore: inst.startDate < weekStart,
      continuesAfter: inst.endDate > weekEnd,
    });
  }

  return placements;
}

export interface SingleDayEventPlacement {
  instance: ExpandedEventInstance;
  /** Maximum lines allocated for this event within the 4-slot budget (1, 2, or 3). */
  maxLines: 1 | 2 | 3;
  /** True when the day has 4+ events forcing compact 1-line display. */
  isCrowded: boolean;
}

export interface WeekColumnLayout {
  ymd: string;
  /** Number of spanning lanes reserved at the top of this column (0..maxSlots). */
  reservedTop: number;
  /** Single-day events rendered in this column's independent vertical stack. */
  singleEvents: SingleDayEventPlacement[];
  /** Hidden event count (spanning + single-day) displayed in the last slot "+N" chip. */
  overflowCount: number;
}

export interface WeekLayoutResult {
  /** Visible multi-day / cross-week spanning bars for Layer A. */
  spanningBars: WeekBarPlacement[];
  /** Number of visible spanning lanes rendered in this week (0..maxSlots). */
  spanningLaneCount: number;
  /** Per-column (0..6) single-day stack & overflow info for Layer B. */
  columns: WeekColumnLayout[];
}

export interface WeekLayoutOptions {
  maxSlots?: number;
  isCompactViewport?: boolean;
  showSpaceDot?: boolean;
  hasChecklistBadge?: (inst: ExpandedEventInstance) => boolean;
  isOverdue?: (inst: ExpandedEventInstance) => boolean;
}

function measureTextVisualUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) || 0;
    if (
      (code >= 0x1100 && code <= 0x11ff) ||
      (code >= 0x2e80 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xffef) ||
      code >= 0x1f000
    ) {
      units += 1.85;
    } else if (
      ch === ' ' ||
      ch === '.' ||
      ch === ':' ||
      ch === '/' ||
      ch === 'i' ||
      ch === 'l' ||
      ch === '1'
    ) {
      units += 0.65;
    } else {
      units += 1.0;
    }
  }
  return units;
}

function estimateSingleDayUnits(
  inst: ExpandedEventInstance,
  opts: WeekLayoutOptions
): number {
  const ev = inst.event;
  const compact = Boolean(opts.isCompactViewport);
  let units = measureTextVisualUnits(ev.title || '');

  if (opts.showSpaceDot) units += 1.0;
  if (ev.is_todo) units += compact ? 1.5 : 1.7;
  if (ev.is_project_sync && ev.project_sync) units += compact ? 1.8 : 2.0;
  if (ev.event_status === 'PROPOSED') units += 1.0;
  if (!ev.is_all_day && ev.start_time) units += compact ? 3.6 : 3.9;
  if (opts.hasChecklistBadge?.(inst)) units += compact ? 3.6 : 4.0;

  if (!compact) {
    if (ev.recurrence_type !== 'NONE') units += 1.5;
    if (ev.comment_count > 0) units += 2.3;
  }

  if (opts.isOverdue?.(inst)) units += compact ? 1.6 : 1.8;
  return units;
}

/**
 * Canonical display order for events on a single day, shared across the Calendar Grid,
 * Mobile Day Bottom Sheet, and Desktop Day Agenda Sidebar so manual drag-reordering
 * stays 100% in sync everywhere.
 */
export function compareDayEvents(a: ExpandedEventInstance, b: ExpandedEventInstance): number {
  const orderA =
    a.event.sort_order !== null && a.event.sort_order !== undefined
      ? a.event.sort_order
      : Number.MAX_SAFE_INTEGER;
  const orderB =
    b.event.sort_order !== null && b.event.sort_order !== undefined
      ? b.event.sort_order
      : Number.MAX_SAFE_INTEGER;
  if (orderA !== orderB) return orderA - orderB;

  if (a.event.event_status !== b.event.event_status) {
    return a.event.event_status === 'PROPOSED' ? -1 : 1;
  }
  if (a.event.is_all_day !== b.event.is_all_day) return a.event.is_all_day ? -1 : 1;
  const tA = a.event.start_time || '';
  const tB = b.event.start_time || '';
  if (tA !== tB) return tA.localeCompare(tB);
  return a.event.id - b.event.id;
}

/**
 * Two-layer week layout:
 * - Layer A: Multi-day / cross-week spanning bars (1-line horizontal ribbons at top).
 * - Layer B: Per-day independent vertical stack for single-day events with:
 *   - Dynamic 1..3 line allocation within the day's remaining slot budget (default 4 slots),
 *     prioritizing the most-truncated events and never stretching short events needlessly.
 *   - Google-Calendar-style overflow: when total events exceed the slot budget, the last slot
 *     becomes a "+N" badge so row height stays steady and "+N" never overlaps any event bar.
 */
export function layoutWeekEvents(
  weekCells: MonthCell[],
  instances: ExpandedEventInstance[],
  options: WeekLayoutOptions = {}
): WeekLayoutResult {
  const MAX_SLOTS = options.maxSlots ?? 4;
  const weekStart = weekCells[0].ymd;
  const weekEnd = weekCells[6].ymd;

  const spanningCandidates: Array<{
    inst: ExpandedEventInstance;
    colStart: number;
    colEnd: number;
    colSpan: number;
    continuesBefore: boolean;
    continuesAfter: boolean;
  }> = [];
  const singlesByCol: ExpandedEventInstance[][] = [[], [], [], [], [], [], []];

  const overlapping = instances
    .filter((inst) => inst.endDate >= weekStart && inst.startDate <= weekEnd)
    .sort((a, b) => {
      const spanA = diffDaysYmd(a.startDate, a.endDate);
      const spanB = diffDaysYmd(b.startDate, b.endDate);
      if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
      if (spanA !== spanB) return spanB - spanA;
      return compareDayEvents(a, b);
    });

  for (const inst of overlapping) {
    const clampedStart = inst.startDate < weekStart ? weekStart : inst.startDate;
    const clampedEnd = inst.endDate > weekEnd ? weekEnd : inst.endDate;
    const colStart = Math.max(0, Math.min(6, diffDaysYmd(weekStart, clampedStart)));
    const colEnd = Math.max(colStart, Math.min(6, diffDaysYmd(weekStart, clampedEnd)));
    const colSpan = colEnd - colStart + 1;
    const continuesBefore = inst.startDate < weekStart;
    const continuesAfter = inst.endDate > weekEnd;

    if (colSpan > 1 || continuesBefore || continuesAfter) {
      spanningCandidates.push({ inst, colStart, colEnd, colSpan, continuesBefore, continuesAfter });
    } else {
      singlesByCol[colStart].push(inst);
    }
  }

  for (let c = 0; c < 7; c++) {
    if (singlesByCol[c].length > 1) {
      singlesByCol[c].sort(compareDayEvents);
    }
  }

  // Layer A: pack spanning bars into horizontal lanes
  const lanes: boolean[][] = [];
  const allSpanningPlacements: WeekBarPlacement[] = [];
  const spanningCountByCol = [0, 0, 0, 0, 0, 0, 0];

  for (const cand of spanningCandidates) {
    let assignedLane = -1;
    for (let l = 0; l < lanes.length; l++) {
      let free = true;
      for (let c = cand.colStart; c <= cand.colEnd; c++) {
        if (lanes[l][c]) {
          free = false;
          break;
        }
      }
      if (free) {
        assignedLane = l;
        break;
      }
    }
    if (assignedLane === -1) {
      assignedLane = lanes.length;
      lanes.push(new Array(7).fill(false));
    }
    for (let c = cand.colStart; c <= cand.colEnd; c++) {
      lanes[assignedLane][c] = true;
      spanningCountByCol[c]++;
    }
    allSpanningPlacements.push({
      instance: cand.inst,
      colStart: cand.colStart,
      colSpan: cand.colSpan,
      lane: assignedLane,
      continuesBefore: cand.continuesBefore,
      continuesAfter: cand.continuesAfter,
    });
  }

  // Determine which columns will overflow (> MAX_SLOTS total events)
  const colOverflows = weekCells.map(
    (_, c) => spanningCountByCol[c] + singlesByCol[c].length > MAX_SLOTS
  );

  // Keep spanning bars that fit cleanly; if a bar sits in the final slot (MAX_SLOTS - 1)
  // AND any covered column overflows, push it to overflow so the "+N" chip has a guaranteed slot.
  const visibleSpanningBars: WeekBarPlacement[] = [];
  const hiddenSpanningByCol = [0, 0, 0, 0, 0, 0, 0];
  const reservedTopByCol = [0, 0, 0, 0, 0, 0, 0];

  for (const bar of allSpanningPlacements) {
    let blockedByOverflowSlot = false;
    if (bar.lane >= MAX_SLOTS) {
      blockedByOverflowSlot = true;
    } else if (bar.lane === MAX_SLOTS - 1) {
      for (let c = bar.colStart; c < bar.colStart + bar.colSpan; c++) {
        if (colOverflows[c]) {
          blockedByOverflowSlot = true;
          break;
        }
      }
    }

    if (blockedByOverflowSlot) {
      for (let c = bar.colStart; c < bar.colStart + bar.colSpan; c++) {
        hiddenSpanningByCol[c]++;
      }
    } else {
      visibleSpanningBars.push(bar);
      for (let c = bar.colStart; c < bar.colStart + bar.colSpan; c++) {
        reservedTopByCol[c] = Math.max(reservedTopByCol[c], bar.lane + 1);
      }
    }
  }

  const spanningLaneCount = visibleSpanningBars.reduce((m, b) => Math.max(m, b.lane + 1), 0);

  // Layer B: Per-column single-day stack with dynamic 1..3 line allocation & Option 2 overflow
  const line1Cap = options.isCompactViewport ? 5.5 : 12.5;
  const contLineCap = options.isCompactViewport ? 6.2 : 14.0;

  const columns: WeekColumnLayout[] = weekCells.map((cell, c) => {
    const reservedTop = reservedTopByCol[c];
    const budget = Math.max(0, MAX_SLOTS - reservedTop);
    const singles = singlesByCol[c];
    const hiddenSpan = hiddenSpanningByCol[c];
    const needsOverflowChip = hiddenSpan > 0 || singles.length > budget;

    if (needsOverflowChip) {
      const maxVisibleSingles = Math.max(0, budget - 1);
      const visibleSingles: SingleDayEventPlacement[] = singles
        .slice(0, maxVisibleSingles)
        .map((inst) => ({
          instance: inst,
          maxLines: 1,
          isCrowded: true,
        }));
      const overflowCount = hiddenSpan + Math.max(0, singles.length - maxVisibleSingles);
      return {
        ymd: cell.ymd,
        reservedTop,
        singleEvents: visibleSingles,
        overflowCount,
      };
    }

    // All single-day events fit within `budget`
    const count = singles.length;
    const isCrowded = count >= MAX_SLOTS || (reservedTop + count >= MAX_SLOTS && count >= 3);
    const allocatedLines: Array<1 | 2 | 3> = singles.map(() => 1);
    const estimatedUnits = singles.map((inst) => estimateSingleDayUnits(inst, options));
    let freeSlots = budget - count;

    while (freeSlots > 0 && count > 0) {
      let bestIdx = -1;
      let bestDeficit = 0;

      for (let i = 0; i < count; i++) {
        if (allocatedLines[i] >= 3) continue;
        const currentCap = line1Cap + (allocatedLines[i] - 1) * contLineCap;
        const deficit = estimatedUnits[i] - currentCap;
        if (deficit > bestDeficit) {
          bestDeficit = deficit;
          bestIdx = i;
        }
      }

      if (bestIdx === -1) break;
      allocatedLines[bestIdx] = (allocatedLines[bestIdx] + 1) as 1 | 2 | 3;
      freeSlots--;
    }

    // Distribute remaining unused slots (up to 3 lines) so OS font zoom or CJK/badge wrapping
    // never gets artificially capped at 1-2 lines when the day cell has plenty of free space.
    // CSS line-clamp only expands to lines actually used, so short events stay compact.
    while (freeSlots > 0 && count > 0) {
      let bestIdx = -1;
      let bestScore = -Infinity;
      for (let i = 0; i < count; i++) {
        if (allocatedLines[i] >= 3) continue;
        const score = estimatedUnits[i] - allocatedLines[i] * 2;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      allocatedLines[bestIdx] = (allocatedLines[bestIdx] + 1) as 1 | 2 | 3;
      freeSlots--;
    }

    return {
      ymd: cell.ymd,
      reservedTop,
      singleEvents: singles.map((inst, i) => ({
        instance: inst,
        maxLines: allocatedLines[i],
        isCrowded,
      })),
      overflowCount: 0,
    };
  });

  return {
    spanningBars: visibleSpanningBars,
    spanningLaneCount,
    columns,
  };
}

export function formatShortDate(ymd: string): string {
  const { month, day } = parseYmd(ymd);
  return `${month}/${day}`;
}

/**
 * Returns sub-events belonging to `targetYmd` for a given expanded event instance
 * (accounting for day offset on recurring instances), sorted in canonical time order.
 */
export function getSubEventsForInstanceDate(
  inst: ExpandedEventInstance,
  targetYmd: string
): CalendarSubEventItem[] {
  const subs = inst.event.sub_events || [];
  if (subs.length === 0) return [];
  const offset = inst.isRecurringInstance ? diffDaysYmd(inst.event.start_date, inst.startDate) : 0;
  return subs
    .filter((s) => {
      const effectiveDate = offset === 0 ? s.sub_date : addDaysYmd(s.sub_date, offset);
      return effectiveDate === targetYmd;
    })
    .sort((a, b) => {
      const aUntimed = !a.start_time || !a.start_time.trim();
      const bUntimed = !b.start_time || !b.start_time.trim();
      if (aUntimed !== bUntimed) return aUntimed ? 1 : -1;
      if (!aUntimed && !bUntimed && a.start_time !== b.start_time) {
        return (a.start_time || '').localeCompare(b.start_time || '');
      }
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      return a.id - b.id;
    });
}
