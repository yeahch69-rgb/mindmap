import React, { useEffect, useState } from 'react';
import { Cake } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { CollabSpace } from '../../types/spaces';
import { Modal } from '../common/Modal';
import { SpaceAnniversariesSection } from '../spaces/SpaceAnniversariesSection';

interface AnniversaryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  space: CollabSpace | null;
  spaces?: CollabSpace[];
  isAllSpaces?: boolean;
  onChanged: () => Promise<void> | void;
}

export const AnniversaryManagerModal: React.FC<AnniversaryManagerModalProps> = ({
  isOpen,
  onClose,
  space,
  spaces = [],
  isAllSpaces = false,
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
