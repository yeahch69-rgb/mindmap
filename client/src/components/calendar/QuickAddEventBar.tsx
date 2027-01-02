import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  Bell,
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  Hash,
  Loader2,
  Plus,
  Repeat,
  User,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { CollabSpace, RecurrenceType, SpaceLabelPreset, SpaceMember } from '../../types/spaces';
import {
  buildHighlightSegments,
  parseQuickEventText,
  QuickEventParseResult,
  QuickEventPrefill,
  QuickTokenKind,
} from '../../utils/quickEventParser';
import { triggerHaptic } from '../../utils/nativeBridge';
import { useModalBackHandler } from '../../utils/modalHistory';
import { useVisualViewportBottomOffset } from '../../hooks/useVisualViewportBottomOffset';

export interface QuickAddSubmitPayload {
  spaceId: number;
  parsed: QuickEventParseResult;
  isTodo: boolean;
}

export interface QuickAddEventBarProps {
  /** 'overlay' = floating composer opened from FAB, 'sheet' = MobileDayBottomSheet footer, 'panel' = desktop sidebar footer */
  variant: 'overlay' | 'sheet' | 'panel';
  /** Controls visibility when variant === 'overlay' */
  isOpen?: boolean;
  /** Called to dismiss overlay when variant === 'overlay' */
  onClose?: () => void;
  /** Fallback date YYYY-MM-DD (today for Calendar Main, selectedDate for Day Sheet / Side Panel) */
  baseDate: string;
  /** Currently displayed calendar year (helps infer month/day expressions) */
  viewYear?: number;
  /** Currently displayed calendar month 1-12 */
  viewMonth?: number;
  /** Currently active single space (null when in 'all' spaces mode) */
  activeSpace: CollabSpace | null;
  /** All spaces available to the user */
  spaces: CollabSpace[];
  /** Whether calendar is currently viewing All Spaces */
  isAllSpaces: boolean;
  /** Submit quick-created event */
  onSubmitQuickEvent: (payload: QuickAddSubmitPayload) => Promise<boolean>;
  /** Open detailed EventEditorModal (with optional prefill when handing off typed text) */
  onOpenDetailModal: (ymd: string, prefill?: QuickEventPrefill) => void;
  /** Optional callback when input focus changes (e.g. to auto-expand MobileDayBottomSheet) */
  onFocusChange?: (focused: boolean) => void;
}

const LAST_SPACE_STORAGE_KEY = 'mindsync-quick-add-space-id';

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
const WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土'];
const WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseYmd(ymd: string): { year: number; month: number; day: number; dow: number } {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const year = m ? Number(m[1]) : new Date().getFullYear();
  const month = m ? Number(m[2]) : new Date().getMonth() + 1;
  const day = m ? Number(m[3]) : new Date().getDate();
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { year, month, day, dow };
}

function getTokenHighlightStyle(kind: QuickTokenKind | null): {
  className: string;
  style?: React.CSSProperties;
} {
  switch (kind) {
    case 'date':
    case 'time':
      return {
        className: 'ms-qa-tok-datetime rounded-[5px]',
      };
    case 'recurrence':
      return {
        className: 'ms-qa-tok-recurrence rounded-[5px]',
      };
    case 'reminder':
      return {
        className: 'ms-qa-tok-reminder rounded-[5px]',
      };
    case 'label':
      return {
        className: 'ms-qa-tok-label rounded-[5px]',
      };
    case 'attendee':
      return {
        className: 'ms-qa-tok-attendee rounded-[5px]',
      };
    case 'todo':
      return {
        className: 'ms-qa-tok-todo rounded-[5px]',
      };
    default:
      return { className: '' };
  }
}

interface AutocompleteTrigger {
  kind: 'label' | 'attendee';
  start: number;
  end: number;
  query: string;
}

function detectAutocompleteTrigger(text: string, caret: number): AutocompleteTrigger | null {
  const before = text.slice(0, caret);
  const m = before.match(/(?:^|\s)([#@])([^\s#@]*)$/);
  if (!m) return null;
  const sym = m[1];
  const query = m[2];
  const start = caret - query.length - 1;
  return {
    kind: sym === '#' ? 'label' : 'attendee',
    start,
    end: caret,
    query,
  };
}

export const QuickAddEventBar: React.FC<QuickAddEventBarProps> = ({
  variant,
  isOpen = true,
  onClose,
  baseDate,
  viewYear,
  viewMonth,
  activeSpace,
  spaces,
  isAllSpaces,
  onSubmitQuickEvent,
  onOpenDetailModal,
  onFocusChange,
}) => {
  const { L, language } = useLanguage();
  const isOverlay = variant === 'overlay';
  const active = isOverlay ? isOpen : true;

  useModalBackHandler(Boolean(isOverlay && isOpen), () => {
    onClose?.();
  });

  const kbOffset = useVisualViewportBottomOffset(active);

  const [rawText, setRawText] = useState('');
  const [caretPos, setCaretPos] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const [manualTodoMode, setManualTodoMode] = useState<boolean | null>(null);
  const [ignoredTokenKeys, setIgnoredTokenKeys] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [spacePickerOpen, setSpacePickerOpen] = useState(false);
  const [acIndex, setAcIndex] = useState(0);

  // Target space selection (remembered for All Spaces mode)
  const [preferredSpaceId, setPreferredSpaceId] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(LAST_SPACE_STORAGE_KEY) || '0');
      if (Number.isInteger(saved) && saved > 0) return saved;
    } catch {}
    return 0;
  });

  const targetSpace = useMemo<CollabSpace | null>(() => {
    if (!isAllSpaces && activeSpace) return activeSpace;
    if (preferredSpaceId > 0) {
      const found = spaces.find((s) => s.id === preferredSpaceId);
      if (found) return found;
    }
    return spaces.find((s) => s.is_personal) || spaces[0] || null;
  }, [isAllSpaces, activeSpace, preferredSpaceId, spaces]);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const mirrorRef = useRef<HTMLDivElement | null>(null);
  const composerRootRef = useRef<HTMLDivElement | null>(null);
  const isComposingRef = useRef(false);

  // Sync horizontal scroll of mirror backdrop with input
  const syncScroll = useCallback(() => {
    if (inputRef.current && mirrorRef.current) {
      mirrorRef.current.scrollLeft = inputRef.current.scrollLeft;
    }
  }, []);

  useEffect(() => {
    syncScroll();
  }, [rawText, syncScroll]);

  // Reset draft & auto-focus when overlay opens
  useEffect(() => {
    if (!isOverlay) return;
    if (isOpen) {
      setRawText('');
      setCaretPos(0);
      setManualTodoMode(null);
      setIgnoredTokenKeys(new Set());
      setSpacePickerOpen(false);
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(timer);
    } else {
      setIsFocused(false);
      setSpacePickerOpen(false);
    }
  }, [isOverlay, isOpen]);

  // Reset ignored keys when input becomes empty
  useEffect(() => {
    if (rawText.trim() === '' && ignoredTokenKeys.size > 0) {
      setIgnoredTokenKeys(new Set());
    }
  }, [rawText, ignoredTokenKeys.size]);

  // Clear draft when baseDate changes on sheet/panel if empty
  useEffect(() => {
    if (!isOverlay && rawText === '') {
      setManualTodoMode(null);
      setIgnoredTokenKeys(new Set());
      setSpacePickerOpen(false);
    }
  }, [baseDate, isOverlay, rawText]);

  const parsed = useMemo(
    () =>
      parseQuickEventText(rawText, {
        baseDate,
        viewYear,
        viewMonth,
        labels: targetSpace?.labels || [],
        members: targetSpace?.members || [],
        ignoredTokenKeys,
      }),
    [rawText, baseDate, viewYear, viewMonth, targetSpace?.labels, targetSpace?.members, ignoredTokenKeys]
  );

  const effectiveIsTodo = manualTodoMode !== null ? manualTodoMode : parsed.detectedTodoKeyword;
  const highlightSegments = useMemo(
    () => buildHighlightSegments(rawText, parsed.tokens),
    [rawText, parsed.tokens]
  );

  const isEmpty = rawText.trim().length === 0;
  const canSubmit = !isEmpty && parsed.title.length > 0 && Boolean(targetSpace) && !saving;

  // Autocomplete for `#label` and `@member`
  const acTrigger = useMemo(
    () => (isFocused ? detectAutocompleteTrigger(rawText, caretPos) : null),
    [isFocused, rawText, caretPos]
  );

  const acSuggestions = useMemo<Array<{ id: string; kind: 'label' | 'attendee'; label: string; color?: string; insertText: string }>>(() => {
    if (!acTrigger || !targetSpace) return [];
    const q = acTrigger.query.trim().toLowerCase();
    if (acTrigger.kind === 'label') {
      const list: SpaceLabelPreset[] = targetSpace.labels || [];
      return list
        .filter((l) => !q || l.name.toLowerCase().includes(q) || l.key.toLowerCase().includes(q))
        .slice(0, 6)
        .map((l) => {
          const shortWord = l.name.split(/[·・/\s]+/)[0] || l.key;
          return {
            id: `lbl-${l.key}`,
            kind: 'label' as const,
            label: l.name,
            color: l.color,
            insertText: `#${shortWord} `,
          };
        });
    } else {
      const list: SpaceMember[] = targetSpace.members || [];
      return list
        .filter((m) => !q || m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
        .slice(0, 6)
        .map((m) => ({
          id: `mem-${m.user_id}`,
          kind: 'attendee' as const,
          label: m.name,
          insertText: `@${m.name.replace(/\s+/g, '')} `,
        }));
    }
  }, [acTrigger, targetSpace]);

  useEffect(() => {
    setAcIndex(0);
  }, [acTrigger?.kind, acTrigger?.query]);

  const applyAutocomplete = useCallback(
    (item: { insertText: string }) => {
      if (!acTrigger) return;
      const next =
        rawText.slice(0, acTrigger.start) + item.insertText + rawText.slice(acTrigger.end);
      const nextCaret = acTrigger.start + item.insertText.length;
      setRawText(next);
      setCaretPos(nextCaret);
      window.requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.setSelectionRange(nextCaret, nextCaret);
          syncScroll();
        }
      });
    },
    [acTrigger, rawText, syncScroll]
  );

  const handleIgnoreToken = (ignoreKey: string) => {
    setIgnoredTokenKeys((prev) => {
      const next = new Set(prev);
      next.add(ignoreKey);
      return next;
    });
    inputRef.current?.focus();
  };

  const handleSelectSpace = (spaceId: number) => {
    setPreferredSpaceId(spaceId);
    try {
      localStorage.setItem(LAST_SPACE_STORAGE_KEY, String(spaceId));
    } catch {}
    setSpacePickerOpen(false);
    inputRef.current?.focus();
  };

  const handleToggleTodoMode = () => {
    triggerHaptic('light');
    setManualTodoMode((prev) => {
      const current = prev !== null ? prev : parsed.detectedTodoKeyword;
      return !current;
    });
    inputRef.current?.focus();
  };

  const buildPrefill = (): QuickEventPrefill => ({
    spaceId: targetSpace?.id,
    title: parsed.title,
    startDate: parsed.startDate,
    endDate: parsed.endDate,
    isAllDay: parsed.isAllDay,
    startTime: parsed.startTime,
    endTime:
      effectiveIsTodo && !parsed.isAllDay && !parsed.hasExplicitEndTime
        ? parsed.startTime
        : parsed.endTime,
    isTodo: effectiveIsTodo,
    recurrenceType: parsed.recurrenceType,
    reminders: parsed.reminders,
    labelKey: parsed.matchedLabel?.key,
    color: parsed.matchedLabel?.color,
    attendeeIds:
      parsed.matchedAttendees.length > 0
        ? parsed.matchedAttendees.map((m) => m.user_id)
        : undefined,
  });

  const handleOpenDetail = () => {
    triggerHaptic('light');
    if (isEmpty) {
      onClose?.();
      onOpenDetailModal(baseDate, effectiveIsTodo ? { spaceId: targetSpace?.id, isTodo: true } : { spaceId: targetSpace?.id });
    } else {
      const prefill = buildPrefill();
      onClose?.();
      onOpenDetailModal(parsed.startDate, prefill);
    }
  };

  const handleSubmit = async () => {
    if (!canSubmit || !targetSpace) return;
    setSaving(true);
    try {
      const ok = await onSubmitQuickEvent({
        spaceId: targetSpace.id,
        parsed,
        isTodo: effectiveIsTodo,
      });
      if (ok) {
        triggerHaptic('success');
        setRawText('');
        setCaretPos(0);
        setManualTodoMode(null);
        setIgnoredTokenKeys(new Set());
        setSpacePickerOpen(false);
        if (isOverlay) {
          onClose?.();
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || isComposingRef.current) return;

    if (acSuggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcIndex((i) => (i + 1) % acSuggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcIndex((i) => (i - 1 + acSuggestions.length) % acSuggestions.length);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        applyAutocomplete(acSuggestions[acIndex] || acSuggestions[0]);
        return;
      }
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      if (spacePickerOpen) {
        setSpacePickerOpen(false);
      } else if (isOverlay) {
        onClose?.();
      } else {
        inputRef.current?.blur();
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (canSubmit) {
        void handleSubmit();
      }
    }
  };

  // Format localized placeholder (`1월 2일에 추가` / `1月2日に追加` / `Add to Jan 2`)
  const placeholderText = useMemo(() => {
    const p = parseYmd(baseDate);
    if (effectiveIsTodo) {
      if (language === 'ja') return `${p.month}月${p.day}日にToDoを追加`;
      if (language === 'en') return `Add todo to ${MONTH_EN[p.month - 1]} ${p.day}`;
      return `${p.month}월 ${p.day}일에 할 일 추가`;
    }
    if (language === 'ja') return `${p.month}月${p.day}日に追加`;
    if (language === 'en') return `Add to ${MONTH_EN[p.month - 1]} ${p.day}`;
    return `${p.month}월 ${p.day}일에 추가`;
  }, [baseDate, effectiveIsTodo, language]);

  // Format parsed date/time summary chip
  const dateTimeSummary = useMemo(() => {
    const sp = parseYmd(parsed.startDate);
    const dow =
      language === 'ja'
        ? WEEKDAY_JA[sp.dow]
        : language === 'en'
          ? WEEKDAY_EN[sp.dow]
          : WEEKDAY_KO[sp.dow];

    const datePart =
      parsed.endDate > parsed.startDate
        ? `${sp.month}/${sp.day}~${parseYmd(parsed.endDate).month}/${parseYmd(parsed.endDate).day}`
        : `${sp.month}/${sp.day}(${dow})`;

    const effectiveEndTime =
      effectiveIsTodo && !parsed.isAllDay && !parsed.hasExplicitEndTime
        ? null
        : parsed.endTime;

    const timePart = parsed.isAllDay
      ? L('종일', '終日', 'All day')
      : `${parsed.startTime || ''}${effectiveEndTime && effectiveEndTime !== parsed.startTime ? `~${effectiveEndTime}` : ''}`;

    return `${datePart} · ${timePart}`;
  }, [parsed.startDate, parsed.endDate, parsed.isAllDay, parsed.startTime, parsed.endTime, parsed.hasExplicitEndTime, effectiveIsTodo, language, L]);

  const formatRecurrenceBadge = (rec: RecurrenceType) => {
    switch (rec) {
      case 'DAILY':
        return L('매일', '毎日', 'Daily');
      case 'WEEKLY':
        return L('매주', '毎週', 'Weekly');
      case 'MONTHLY':
        return L('매월', '毎月', 'Monthly');
      case 'YEARLY':
        return L('매년', '毎年', 'Yearly');
      default:
        return '';
    }
  };

  const showPreviewRow = isOverlay || isFocused || !isEmpty;

  const dateToken = parsed.tokens.find((t) => t.kind === 'date');
  const timeToken = parsed.tokens.find((t) => t.kind === 'time');
  const recToken = parsed.tokens.find((t) => t.kind === 'recurrence');
  const remTokens = parsed.tokens.filter((t) => t.kind === 'reminder');
  const labelToken = parsed.tokens.find((t) => t.kind === 'label');
  const attendeeTokens = parsed.tokens.filter((t) => t.kind === 'attendee');
  const todoToken = parsed.tokens.find((t) => t.kind === 'todo');

  const composerContent = (
    <div ref={composerRootRef} className="relative w-full">
      {/* Autocomplete Popup for `#label` & `@member` */}
      {acSuggestions.length > 0 && (
        <div
          role="listbox"
          className="absolute bottom-full left-0 right-0 mb-2 z-20 rounded-2xl border border-ivory-300 bg-white shadow-ms-menu overflow-hidden py-1"
        >
          <div className="px-3 py-1 text-[10px] font-bold text-charcoal-400 flex items-center gap-1 border-b border-ivory-100">
            {acTrigger?.kind === 'label' ? (
              <>
                <Hash className="w-3 h-3 text-forest-700" />
                <span>{L('라벨 선택', 'ラベルを選択', 'Pick label')}</span>
              </>
            ) : (
              <>
                <User className="w-3 h-3 text-indigo-600" />
                <span>{L('참석자 선택', '参加者を選択', 'Pick attendee')}</span>
              </>
            )}
          </div>
          <div className="max-h-40 overflow-y-auto">
            {acSuggestions.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === acIndex}
                onPointerDown={(e) => {
                  e.preventDefault();
                  applyAutocomplete(item);
                }}
                className={`w-full px-3 py-2 text-left text-xs font-semibold flex items-center gap-2 transition ${
                  idx === acIndex
                    ? 'bg-forest-50 text-forest-900'
                    : 'text-charcoal-800 hover:bg-ivory-50'
                }`}
              >
                {item.kind === 'label' ? (
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: item.color || '#1B4D3E' }}
                  />
                ) : (
                  <span className="w-5 h-5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-bold flex items-center justify-center shrink-0">
                    {item.label.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Space Switcher Popover (All Spaces mode) */}
      {spacePickerOpen && isAllSpaces && spaces.length > 1 && (
        <div className="absolute bottom-full left-0 mb-2 z-20 w-60 rounded-2xl border border-ivory-300 bg-white shadow-ms-menu overflow-hidden py-1">
          <div className="px-3 py-1.5 text-[10px] font-bold text-charcoal-400 border-b border-ivory-100">
            {L('저장할 스페이스 선택', '保存先スペースを選択', 'Target Space')}
          </div>
          <div className="max-h-48 overflow-y-auto">
            {spaces.map((sp) => {
              const selected = sp.id === targetSpace?.id;
              return (
                <button
                  key={sp.id}
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    handleSelectSpace(sp.id);
                  }}
                  className={`w-full px-3 py-2 text-left text-xs font-semibold flex items-center justify-between gap-2 transition ${
                    selected
                      ? 'bg-forest-50 text-forest-900 font-bold'
                      : 'text-charcoal-700 hover:bg-ivory-50'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: sp.color || '#1B4D3E' }}
                    />
                    <span className="truncate">{sp.name}</span>
                  </span>
                  {selected && <Check className="w-3.5 h-3.5 text-forest-700 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Compact Live Preview & Actions Row */}
      {showPreviewRow && (
        <div className="mb-1.5 flex items-center gap-1.5 flex-wrap px-1">
          {/* Space Selector Chip (clickable in All Spaces mode) */}
          {targetSpace && (isAllSpaces || isOverlay) && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (isAllSpaces && spaces.length > 1) {
                  setSpacePickerOpen((v) => !v);
                }
              }}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border transition ${
                isAllSpaces && spaces.length > 1
                  ? 'bg-white hover:bg-ivory-50 border-ivory-300 text-charcoal-800 cursor-pointer'
                  : 'bg-ivory-100/90 border-ivory-200 text-charcoal-600 cursor-default'
              }`}
              title={L('저장할 스페이스', '保存先スペース', 'Target space')}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: targetSpace.color || '#1B4D3E' }}
              />
              <span className="max-w-[100px] truncate">{targetSpace.name}</span>
              {isAllSpaces && spaces.length > 1 && (
                <ChevronDown className="w-3 h-3 text-charcoal-400 shrink-0" />
              )}
            </button>
          )}

          {/* Parsed Date / Time Chip */}
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${
              parsed.hasExplicitDate || parsed.hasExplicitTime
                ? 'bg-sky-50 text-sky-800 border-sky-200'
                : 'bg-ivory-100 text-charcoal-600 border-ivory-200'
            }`}
          >
            <span>{dateTimeSummary}</span>
            {dateToken && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleIgnoreToken(dateToken.ignoreKey)}
                aria-label={L('날짜 인식 해제', '日付認識を解除', 'Ignore date')}
                title={L('날짜 인식 해제 (제목으로 유지)', '日付認識を解除', 'Keep date as plain text')}
                className="ml-0.5 rounded-full p-0.5 hover:bg-sky-200/70 transition"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
            {timeToken && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleIgnoreToken(timeToken.ignoreKey)}
                aria-label={L('시간 인식 해제', '時間認識を解除', 'Ignore time')}
                title={L('시간 인식 해제 (제목으로 유지)', '時間認識を解除', 'Keep time as plain text')}
                className="rounded-full p-0.5 hover:bg-sky-200/70 transition"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </span>

          {/* Recurrence Chip */}
          {recToken && parsed.recurrenceType !== 'NONE' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-violet-50 text-violet-800 border border-violet-200">
              <Repeat className="w-2.5 h-2.5" />
              <span>{formatRecurrenceBadge(parsed.recurrenceType)}</span>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleIgnoreToken(recToken.ignoreKey)}
                className="rounded-full p-0.5 hover:bg-violet-200/70"
                aria-label={L('반복 해제', '繰り返し解除', 'Ignore recurrence')}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          )}

          {/* Reminder Chips */}
          {remTokens.map((rt) => (
            <span
              key={rt.ignoreKey}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200"
            >
              <Bell className="w-2.5 h-2.5" />
              <span>{rt.displayLabel}</span>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleIgnoreToken(rt.ignoreKey)}
                className="rounded-full p-0.5 hover:bg-amber-200/70"
                aria-label={L('알림 해제', '通知解除', 'Ignore reminder')}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}

          {/* Label Chip */}
          {labelToken && parsed.matchedLabel && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-900 border border-emerald-200">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: parsed.matchedLabel.color }}
              />
              <span>{parsed.matchedLabel.name}</span>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleIgnoreToken(labelToken.ignoreKey)}
                className="rounded-full p-0.5 hover:bg-emerald-200/70"
                aria-label={L('라벨 해제', 'ラベル解除', 'Ignore label')}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          )}

          {/* Attendee Chips */}
          {attendeeTokens.map((at) => (
            <span
              key={at.ignoreKey}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200"
            >
              <span>{at.displayLabel}</span>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleIgnoreToken(at.ignoreKey)}
                className="rounded-full p-0.5 hover:bg-indigo-200/70"
                aria-label={L('참석자 해제', '参加者解除', 'Ignore attendee')}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}

          {/* Todo Keyword Chip */}
          {todoToken && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
              <CheckSquare className="w-2.5 h-2.5" />
              <span>{L('할 일', 'ToDo', 'Todo')}</span>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleIgnoreToken(todoToken.ignoreKey)}
                className="rounded-full p-0.5 hover:bg-amber-200/80"
                aria-label={L('할 일 키워드 해제', 'ToDo解除', 'Keep as text')}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          )}

          {/* Missing title hint when only tokens typed */}
          {!isEmpty && parsed.title.length === 0 && (
            <span className="text-[11px] font-semibold text-amber-700">
              {L('일정명을 입력해 주세요', '予定名を入力してください', 'Add a title')}
            </span>
          )}

          {/* Right-aligned Open Detail Handoff Button (when user has typed anything) */}
          {!isEmpty && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleOpenDetail}
              className="ml-auto inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-white hover:bg-ivory-100 text-forest-800 border border-ivory-300 transition"
              title={L('입력한 내용으로 상세 모달 열기', '入力内容で詳細モーダルを開く', 'Open in full editor')}
            >
              <span>{L('상세 열기', '詳細', 'Details')}</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* Main Chat-Style Pill Input Bar */}
      <div
        className={`flex items-center gap-1.5 rounded-full border transition-all px-1.5 py-1.5 ${
          isOverlay
            ? 'bg-white border-ivory-300 shadow-ms-modal'
            : variant === 'sheet'
              ? 'bg-ivory-50/90 border-ivory-300 shadow-sm focus-within:bg-white focus-within:border-forest-500 focus-within:shadow-md'
              : 'bg-white border-ivory-300 shadow-xs focus-within:border-forest-500 focus-within:shadow-sm'
        } ${effectiveIsTodo ? 'ring-1 ring-amber-400/70' : ''}`}
      >
        {/* Far-Left: 📅 / ☑️ Event vs Todo Toggle Button */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleToggleTodoMode}
          aria-pressed={effectiveIsTodo}
          aria-label={
            effectiveIsTodo
              ? L('할 일 모드 (눌러서 일반 일정으로 전환)', 'ToDoモード（タップで予定に切替）', 'Todo mode (tap for Event)')
              : L('일반 일정 모드 (눌러서 할 일로 전환)', '予定モード（タップでToDoに切替）', 'Event mode (tap for Todo)')
          }
          title={
            effectiveIsTodo
              ? L('☑️ 할 일 모드 (마감·재촉 알람)', '☑️ ToDoモード', '☑️ Todo Mode')
              : L('📅 일반 일정 모드 (탭하여 할 일 전환)', '📅 予定モード（タップでToDo切替）', '📅 Event Mode (tap for Todo)')
          }
          className={`ms-press shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition ${
            effectiveIsTodo
              ? 'bg-amber-100 text-amber-800 border border-amber-300'
              : 'bg-ivory-100 text-forest-800 hover:bg-forest-50 border border-ivory-200'
          }`}
        >
          {effectiveIsTodo ? (
            <CheckSquare className="w-[18px] h-[18px]" strokeWidth={2.2} />
          ) : (
            <Calendar className="w-[18px] h-[18px]" strokeWidth={2.1} />
          )}
        </button>

        {/* Center: IME-Safe Mirror Highlight Input */}
        <div className="relative flex-1 min-w-0 h-9 flex items-center overflow-hidden">
          {/* Mirror Highlight Backdrop Layer */}
          <div
            ref={mirrorRef}
            aria-hidden="true"
            style={{ fontFamily: 'inherit' }}
            className="pointer-events-none select-none absolute inset-0 flex items-center overflow-hidden whitespace-pre px-1.5 text-[15px] sm:text-sm font-medium leading-[1.4] tracking-normal"
          >
            {rawText.length === 0 ? (
              <span className="text-charcoal-400 truncate">{placeholderText}</span>
            ) : (
              <span className="text-charcoal-900">
                {highlightSegments.map((seg, idx) => {
                  if (!seg.kind) {
                    return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
                  }
                  const tokStyle = getTokenHighlightStyle(seg.kind);
                  return (
                    <span key={idx} className={tokStyle.className} style={tokStyle.style}>
                      {seg.text}
                    </span>
                  );
                })}
              </span>
            )}
          </div>

          {/* Transparent Native Input Layer (100% IME-safe) */}
          <input
            ref={inputRef}
            type="text"
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setCaretPos(e.target.selectionStart ?? e.target.value.length);
              window.requestAnimationFrame(syncScroll);
            }}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              isComposingRef.current = false;
              setCaretPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length);
              window.requestAnimationFrame(syncScroll);
            }}
            onScroll={syncScroll}
            onClick={(e) => {
              setCaretPos(e.currentTarget.selectionStart ?? rawText.length);
              syncScroll();
            }}
            onKeyUp={(e) => {
              setCaretPos(e.currentTarget.selectionStart ?? rawText.length);
              syncScroll();
            }}
            onFocus={() => {
              setIsFocused(true);
              onFocusChange?.(true);
            }}
            onBlur={(e) => {
              const related = e.relatedTarget as Node | null;
              if (related && composerRootRef.current?.contains(related)) {
                return;
              }
              setIsFocused(false);
              onFocusChange?.(false);
            }}
            onKeyDown={handleKeyDown}
            enterKeyHint="done"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            aria-label={placeholderText}
            style={{ fontFamily: 'inherit' }}
            className="ms-qa-transparent-input relative z-10 w-full h-full bg-transparent px-1.5 text-[15px] sm:text-sm font-medium leading-[1.4] tracking-normal text-transparent outline-none"
          />
        </div>

        {/* Far-Right: `+` (Empty -> Detail Modal) OR `✓` (Typing -> Create, disabled if title missing) */}
        {isEmpty ? (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleOpenDetail}
            aria-label={L('상세 일정 추가 모달 열기', '詳細予定追加を開く', 'Open detailed event editor')}
            title={L('일정 추가 상세 모달 열기', '詳細予定追加を開く', 'Open detailed event editor')}
            className="ms-press shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-charcoal-700 hover:bg-ivory-200/80 active:bg-ivory-200 transition"
          >
            <Plus className="w-5 h-5" strokeWidth={2.2} />
          </button>
        ) : (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void handleSubmit()}
            disabled={!canSubmit}
            aria-label={L('일정 생성', '予定を作成', 'Create event')}
            title={
              canSubmit
                ? L('바로 추가 (Enter)', 'すぐ追加 (Enter)', 'Create now (Enter)')
                : L('일정명을 입력해 주세요', '予定名を入力してください', 'Please enter a title')
            }
            className={`ms-press shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition ${
              canSubmit
                ? effectiveIsTodo
                  ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-sm'
                  : 'bg-forest-800 hover:bg-forest-900 text-white shadow-sm'
                : 'bg-charcoal-200 text-charcoal-400 cursor-not-allowed'
            }`}
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-5 h-5" strokeWidth={2.5} />
            )}
          </button>
        )}
      </div>

      {/* Subtle Quick-Syntax Tip (overlay empty state only) */}
      {isOverlay && isEmpty && (
        <div className="mt-1.5 px-2 flex items-center justify-between gap-2 text-[11px] text-charcoal-500">
          <span className="truncate">
            {L(
              '예: "1월15일 오후3시 치과", "매주 월 10시 30분전 #업무 @이름"',
              '例: "1月15日 午後3時 歯医者", "毎週月曜 10時 30分前 #仕事"',
              'e.g. "Jan 15 3pm Dentist", "Every Mon 10am 30m before #work"'
            )}
          </span>
          <button
            type="button"
            onClick={() => onClose?.()}
            className="shrink-0 px-1.5 py-0.5 rounded text-[11px] font-bold text-charcoal-500 hover:text-charcoal-800 hover:bg-white/70"
          >
            {L('닫기', '閉じる', 'Close')}
          </button>
        </div>
      )}
    </div>
  );

  // Overlay mode: rendered in portal docked cleanly above mobile keyboard or viewport bottom
  if (isOverlay) {
    if (!isOpen || typeof document === 'undefined') return null;

    return createPortal(
      <div className="fixed inset-0 z-50 flex flex-col justify-end">
        {/* Light Translucent Backdrop so user can still read calendar dates above */}
        <div
          onClick={() => onClose?.()}
          className="fixed inset-0 bg-charcoal-950/20 backdrop-blur-[1px]"
          aria-hidden="true"
        />

        {/* Floating Chat Composer Docked Above Keyboard */}
        <div
          style={{
            bottom: kbOffset > 0 ? `${kbOffset}px` : '0px',
            paddingBottom:
              kbOffset > 0 ? '10px' : 'calc(env(safe-area-inset-bottom, 0px) + 12px)',
          }}
          className="fixed inset-x-0 z-10 px-3 pt-2"
        >
          <div className="max-w-2xl mx-auto rounded-3xl bg-white/92 backdrop-blur-md border border-ivory-200/90 shadow-ms-modal p-2.5">
            {composerContent}
          </div>
        </div>
      </div>,
      document.body
    );
  }

  // Sheet footer mode (MobileDayBottomSheet)
  if (variant === 'sheet') {
    return (
      <div
        className="shrink-0 border-t border-ivory-200 bg-white px-3 pt-2 pb-2.5"
        style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom, 0px))' }}
      >
        {composerContent}
      </div>
    );
  }

  // Desktop side panel footer mode
  return (
    <div className="shrink-0 border-t border-ivory-200 bg-ivory-50/80 p-2.5">
      {composerContent}
    </div>
  );
};
