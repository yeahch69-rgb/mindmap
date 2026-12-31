import React from 'react';
import { useLanguage } from '../../context/LanguageContext';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  className = '',
  disabled,
  ...props
}) => {
  const { L } = useLanguage();
  const base =
    'ms-press inline-flex items-center justify-center font-semibold tracking-[-0.01em] focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed select-none';

  const sizes = {
    sm: 'text-xs min-h-[38px] sm:min-h-[32px] px-3 py-1.5 rounded-lg gap-1.5',
    md: 'text-sm min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg gap-2',
    lg: 'text-base min-h-[48px] sm:min-h-[44px] px-5 py-2.5 rounded-xl gap-2.5',
  };

  const variants = {
    primary:
      'bg-forest-700 hover:bg-forest-800 active:bg-forest-900 text-white shadow-ms-brand focus-visible:ring-forest-600',
    secondary:
      'bg-ivory-200 hover:bg-ivory-300 active:bg-ivory-400 text-charcoal-900 focus-visible:ring-charcoal-400 border border-ivory-300',
    outline:
      'bg-white border border-ivory-300 text-charcoal-800 hover:border-forest-400 hover:bg-forest-50/70 hover:text-forest-900 active:bg-forest-100 focus-visible:ring-forest-600',
    danger:
      'bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white shadow-ms-brand focus-visible:ring-rose-500',
    ghost:
      'hover:bg-ivory-200/80 text-charcoal-700 hover:text-charcoal-900 active:bg-ivory-300 focus-visible:ring-charcoal-400',
  };

  return (
    <button
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading ? (
        <>
          <svg aria-hidden="true" className="animate-spin -ml-1 mr-2 h-4 w-4 text-current" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            ></path>
          </svg>
          {L('처리 중…', '処理中…', 'Processing…')}
        </>
      ) : (
        children
      )}
    </button>
  );
};
