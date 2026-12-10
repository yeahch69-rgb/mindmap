import React from 'react';
import { HolidayCountry } from '../../utils/statutoryHolidays';

interface CountryFlagProps {
  country: HolidayCountry;
  className?: string;
}

/**
 * Cross-platform inline SVG flag (Windows Chromium does not render Unicode flag emojis).
 */
export const CountryFlag: React.FC<CountryFlagProps> = ({
  country,
  className = 'w-3.5 h-2.5',
}) => {
  if (country === 'jp') {
    return (
      <svg
        viewBox="0 0 24 16"
        aria-hidden="true"
        className={`inline-block shrink-0 rounded-[2px] ring-1 ring-black/15 ${className}`}
      >
        <rect width="24" height="16" fill="#FFFFFF" />
        <circle cx="12" cy="8" r="4.8" fill="#BC002D" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 16"
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-[2px] ring-1 ring-black/15 ${className}`}
    >
      <rect width="24" height="16" fill="#FFFFFF" />
      {/* Taegeuk */}
      <g transform="rotate(33.69 12 8)">
        <path
          d="M 8 8 A 4 4 0 0 1 16 8 A 2 2 0 0 1 12 8 A 2 2 0 0 0 8 8 Z"
          fill="#CD2E3A"
        />
        <path
          d="M 8 8 A 4 4 0 0 0 16 8 A 2 2 0 0 1 12 8 A 2 2 0 0 0 8 8 Z"
          fill="#0047A0"
        />
      </g>
      {/* Top-left trigram (Geon) */}
      <g stroke="#111827" strokeWidth="1" strokeLinecap="butt" transform="rotate(-56.31 5.2 3.8)">
        <line x1="3.4" y1="2.4" x2="7" y2="2.4" />
        <line x1="3.4" y1="3.8" x2="7" y2="3.8" />
        <line x1="3.4" y1="5.2" x2="7" y2="5.2" />
      </g>
      {/* Bottom-left trigram (Ri) */}
      <g stroke="#111827" strokeWidth="1" strokeLinecap="butt" transform="rotate(56.31 5.2 12.2)">
        <line x1="3.4" y1="10.8" x2="7" y2="10.8" />
        <line x1="3.4" y1="12.2" x2="4.9" y2="12.2" />
        <line x1="5.5" y1="12.2" x2="7" y2="12.2" />
        <line x1="3.4" y1="13.6" x2="7" y2="13.6" />
      </g>
      {/* Top-right trigram (Gam) */}
      <g stroke="#111827" strokeWidth="1" strokeLinecap="butt" transform="rotate(56.31 18.8 3.8)">
        <line x1="17" y1="2.4" x2="18.5" y2="2.4" />
        <line x1="19.1" y1="2.4" x2="20.6" y2="2.4" />
        <line x1="17" y1="3.8" x2="20.6" y2="3.8" />
        <line x1="17" y1="5.2" x2="18.5" y2="5.2" />
        <line x1="19.1" y1="5.2" x2="20.6" y2="5.2" />
      </g>
      {/* Bottom-right trigram (Gon) */}
      <g stroke="#111827" strokeWidth="1" strokeLinecap="butt" transform="rotate(-56.31 18.8 12.2)">
        <line x1="17" y1="10.8" x2="18.5" y2="10.8" />
        <line x1="19.1" y1="10.8" x2="20.6" y2="10.8" />
        <line x1="17" y1="12.2" x2="18.5" y2="12.2" />
        <line x1="19.1" y1="12.2" x2="20.6" y2="12.2" />
        <line x1="17" y1="13.6" x2="18.5" y2="13.6" />
        <line x1="19.1" y1="13.6" x2="20.6" y2="13.6" />
      </g>
    </svg>
  );
};
