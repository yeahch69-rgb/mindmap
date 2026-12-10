import React, { useEffect, useState } from 'react';
import { Cake, CalendarDays } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { CollabSpace } from '../../types/spaces';
import {
  CalendarHolidayPrefs,
  HolidayDisplayTarget,
  HolidayRedDayScope,
} from '../../utils/statutoryHolidays';
import { Modal } from '../common/Modal';
import { CountryFlag } from '../common/CountryFlag';
import { SpaceAnniversariesSection } from '../spaces/SpaceAnniversariesSection';

interface AnniversaryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  space: CollabSpace | null;
  spaces?: CollabSpace[];
  isAllSpaces?: boolean;
  holidayPrefs: CalendarHolidayPrefs;
  onChangeHolidayPrefs: (next: CalendarHolidayPrefs) => void;
  onChanged: () => Promise<void> | void;
}

export const AnniversaryManagerModal: React.FC<AnniversaryManagerModalProps> = ({
  isOpen,
  onClose,
  space,
  spaces = [],
  isAllSpaces = false,
  holidayPrefs,
  onChangeHolidayPrefs,
  onChanged,
}) => {
  const { L } = useLanguage();
  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(space?.id ?? spaces[0]?.id ?? null);

  useEffect(() => {
    if (!isOpen) return;
    if (space?.id) {
      setSelectedSpaceId(space.id);
    } else if (spaces.length > 0) {
      setSelectedSpaceId(spaces[0].id);
    }
  }, [isOpen, space?.id, spaces]);

  const effectiveSpace = isAllSpaces
    ? spaces.find((s) => s.id === selectedSpaceId) || space || spaces[0] || null
    : space;

  if (!effectiveSpace) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="2xl"
      title={
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
            <Cake className="w-4 h-4" />
          </span>
          <span className="truncate">
            {isAllSpaces
              ? L('기념일 · D-Day 관리', '記念日・D-Day管理', 'Manage Anniversaries & D-Day')
              : `${effectiveSpace.name} · ${L('기념일 · D-Day 관리', '記念日・D-Day管理', 'Manage Anniversaries & D-Day')}`}
          </span>
        </div>
      }
    >
      <div className="space-y-3">
        {/* Personal (Device + Account) Statutory Holiday Settings */}
        <div className="rounded-xl border border-ivory-300 bg-ivory-50/70 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4 text-rose-600 shrink-0" />
              <span className="text-xs font-bold text-charcoal-900">
                {L('공휴일 표시 설정', '祝日表示設定', 'Public Holiday Display')}
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-white border border-ivory-300 text-[10px] font-bold text-charcoal-600">
              {L('내 계정 · 이 기기 전용', '自分・この端末のみ', 'Personal · This device')}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-charcoal-600">
              {L('표시할 공휴일', '表示する祝日', 'Holidays to show')}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  {
                    value: 'jp',
                    flags: ['jp'] as const,
                    label: L('일본 공휴일', '日本の祝日', 'Japan'),
                  },
                  {
                    value: 'kr',
                    flags: ['kr'] as const,
                    label: L('한국 공휴일', '韓国の祝日', 'Korea'),
                  },
                  {
                    value: 'both',
                    flags: ['jp', 'kr'] as const,
                    label: L('둘 다', '両方', 'Both'),
                  },
                  {
                    value: 'off',
                    flags: [] as const,
                    label: L('끄기', 'オフ', 'Off'),
                  },
                ] as { value: HolidayDisplayTarget; flags: readonly ('jp' | 'kr')[]; label: string }[]
              ).map((opt) => {
                const active = holidayPrefs.displayTarget === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      onChangeHolidayPrefs({
                        ...holidayPrefs,
                        displayTarget: opt.value,
                      })
                    }
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition inline-flex items-center justify-center gap-1 ${
                      active
                        ? 'bg-forest-800 border-forest-900 text-white shadow-2xs'
                        : 'bg-white border-ivory-300 text-charcoal-700 hover:bg-ivory-100'
                    }`}
                  >
                    {opt.flags.map((c) => (
                      <CountryFlag key={c} country={c} className="w-3.5 h-2.5" />
                    ))}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {holidayPrefs.displayTarget === 'both' && (
            <div className="pt-1.5 border-t border-ivory-200 space-y-1.5">
              <div className="text-[11px] font-semibold text-charcoal-600">
                {L('빨간날로 표시할 국가 기준', '赤字（休日色）で表示する基準', 'Red-day date color basis')}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    {
                      value: 'jp',
                      flag: 'jp' as const,
                      label: L('일본만', '日本のみ', 'Japan only'),
                    },
                    {
                      value: 'kr',
                      flag: 'kr' as const,
                      label: L('한국만', '韓国のみ', 'Korea only'),
                    },
                    {
                      value: 'both',
                      flag: null,
                      label: L('둘 다', '両方', 'Both'),
                    },
                  ] as { value: HolidayRedDayScope; flag: 'jp' | 'kr' | null; label: string }[]
                ).map((opt) => {
                  const active = holidayPrefs.redDayScope === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        onChangeHolidayPrefs({
                          ...holidayPrefs,
                          redDayScope: opt.value,
                        })
                      }
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition inline-flex items-center justify-center gap-1 ${
                        active
                          ? 'bg-rose-600 border-rose-700 text-white shadow-2xs'
                          : 'bg-white border-ivory-300 text-charcoal-700 hover:bg-ivory-100'
                      }`}
                    >
                      {opt.flag && <CountryFlag country={opt.flag} className="w-3.5 h-2.5" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <p className="text-[10px] text-charcoal-500 leading-relaxed flex items-center gap-1 flex-wrap">
            <span>{L('표시되는 모든 공휴일명 앞에는', '表示される祝日名には常に', 'Displayed holidays include')}</span>
            <CountryFlag country="jp" className="w-3.5 h-2.5" />
            <span>/</span>
            <CountryFlag country="kr" className="w-3.5 h-2.5" />
            <span>
              {L(
                '국기가 함께 표시됩니다.',
                'の国旗が先頭に表示されます。',
                'flag icons.'
              )}
            </span>
          </p>
        </div>

        {isAllSpaces && spaces.length > 1 && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-ivory-50 border border-ivory-200">
            <span className="text-xs font-bold text-charcoal-700 shrink-0">
              {L('관리할 스페이스', '管理するスペース', 'Target Space')}
            </span>
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: effectiveSpace.color }}
              />
              <select
                value={effectiveSpace.id}
                onChange={(e) => setSelectedSpaceId(Number(e.target.value))}
                className="text-xs font-bold text-charcoal-900 bg-white border border-ivory-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-forest-600 max-w-[220px]"
              >
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.members.length})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <SpaceAnniversariesSection
          key={effectiveSpace.id}
          spaceId={effectiveSpace.id}
          isOpen={isOpen}
          onChanged={onChanged}
        />
      </div>
    </Modal>
  );
};
