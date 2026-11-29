import React from 'react';
import { CollabSpace } from '../../types/spaces';

interface SpaceOriginBadgeProps {
  space: CollabSpace | undefined | null;
  size?: 'xs' | 'sm';
  className?: string;
}

export const SpaceOriginBadge: React.FC<SpaceOriginBadgeProps> = ({
  space,
  size = 'xs',
  className = '',
}) => {
  if (!space) return null;
  const color = space.color || '#1B4D3E';
  const sizeCls =
    size === 'sm'
      ? 'px-2 py-0.5 text-[11px] gap-1.5 max-w-[160px]'
      : 'px-1.5 py-0.5 text-[10px] gap-1 max-w-[130px]';

  return (
    <span
      title={space.name}
      style={{
        borderColor: `${color}45`,
        backgroundColor: `${color}14`,
        color,
      }}
      className={`inline-flex items-center rounded-full border font-bold leading-none shrink-0 ${sizeCls} ${className}`}
    >
      <span
        className={`${size === 'sm' ? 'w-2 h-2' : 'w-1.5 h-1.5'} rounded-full shrink-0`}
        style={{ backgroundColor: color }}
      />
      <span className="truncate">{space.name}</span>
    </span>
  );
};
