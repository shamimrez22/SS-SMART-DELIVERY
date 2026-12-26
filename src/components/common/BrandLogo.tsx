import { useEffect, useState } from 'react';

interface BrandLogoProps {
  name?: string;
  logoUrl?: string;
  tagline?: string;
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showTagline?: boolean;
}

function getBrandInitials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'SS';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
}

function splitWordmark(name: string): { top: string; accent: string; bottom: string } {
  const clean = name.trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return { top: 'SS', accent: 'SMART', bottom: 'DELIVERY' };
  }
  if (words.length === 1) {
    return { top: words[0], accent: '', bottom: '' };
  }
  if (words.length === 2) {
    return { top: words[0], accent: words[1], bottom: '' };
  }
  return {
    top: words[0],
    accent: words[1],
    bottom: words.slice(2).join(' '),
  };
}

/**
 * White-label BrandLogo: displays the store's custom uploaded logo when configured,
 * or a crisp dynamic monogram emblem + stacked wordmark for any store name.
 */
export function BrandLogo({
  name = 'SS SMART DELIVERY',
  logoUrl,
  tagline,
  variant = 'dark',
  size = 'md',
  showTagline = false,
}: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoUrl]);

  const isLight = variant === 'light';
  const cleanLogo = (logoUrl || '').trim();
  const hasCustomLogo = Boolean(cleanLogo) && !imgFailed;

  const iconSize =
    size === 'sm'
      ? 'w-8 h-8'
      : size === 'xl'
        ? 'w-11 h-11 sm:w-12 sm:h-12'
        : size === 'lg'
          ? 'w-11 h-11'
          : 'w-9 h-9 sm:w-10 sm:h-10';
  const customImgHeight =
    size === 'sm'
      ? 'h-8 max-w-[120px]'
      : size === 'xl'
        ? 'h-11 sm:h-12 max-w-[180px]'
        : size === 'lg'
          ? 'h-11 max-w-[160px]'
          : 'h-9 sm:h-10 max-w-[140px]';
  const titleSize =
    size === 'sm'
      ? 'text-[12px] sm:text-[13px]'
      : size === 'xl'
        ? 'text-[18px] sm:text-[21px] lg:text-[24px]'
        : size === 'lg'
          ? 'text-[18px] sm:text-[20px]'
          : 'text-[14px] sm:text-[15px]';
  const subSize =
    size === 'xl'
      ? 'text-[11px] sm:text-[12px] tracking-[0.24em]'
      : size === 'lg'
        ? 'text-[10.5px] sm:text-[11px] tracking-[0.22em]'
        : 'text-[10px] sm:text-[10.5px] tracking-[0.2em]';

  const trimmed = (name || 'SS SMART DELIVERY').trim();
  const initials = getBrandInitials(trimmed);
  const wordmark = splitWordmark(trimmed.toUpperCase());

  return (
    <div className="inline-flex items-center gap-2.5 sm:gap-3 shrink-0 select-none">
      {hasCustomLogo ? (
        <img
          src={cleanLogo}
          alt={trimmed}
          onError={() => setImgFailed(true)}
          className={`${customImgHeight} w-auto object-contain rounded-[4px] shrink-0`}
        />
      ) : (
        <svg
          viewBox="0 0 48 48"
          shapeRendering="geometricPrecision"
          textRendering="geometricPrecision"
          className={`${iconSize} shrink-0`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="ssBadgeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FF7A2F" />
              <stop offset="100%" stopColor="#EA580C" />
            </linearGradient>
          </defs>
          <rect x="2" y="2" width="44" height="44" rx="11" fill={isLight ? '#FFFFFF' : '#0B1E40'} />
          <path d="M10 38 L24 8 L38 8 L24 38 Z" fill="url(#ssBadgeGrad)" opacity="0.22" />
          <path d="M31 10 L38 10 L38 17" fill="none" stroke="#F26522" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M30 18 L37.5 10.5" fill="none" stroke="#F26522" strokeWidth="3.2" strokeLinecap="round" />
          <text
            x="22.5"
            y="31.5"
            textAnchor="middle"
            fontFamily="Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
            fontSize="19"
            fontWeight="900"
            letterSpacing="-1.2"
            fill={isLight ? '#0B1E40' : '#FFFFFF'}
          >
            {initials}
          </text>
          <rect x="11" y="36" width="26" height="3.2" rx="1.6" fill="#F26522" />
        </svg>
      )}

      {/* Dynamic Stacked Wordmark */}
      <div className="flex flex-col leading-none text-left min-w-0">
        <span
          className={`${titleSize} font-black tracking-tight whitespace-nowrap truncate max-w-[200px] sm:max-w-[260px] ${
            isLight ? 'text-white' : 'text-[#0B1E40]'
          }`}
        >
          {wordmark.top}
          {wordmark.accent && (
            <>
              {' '}
              <span className="text-[#F26522]">{wordmark.accent}</span>
            </>
          )}
        </span>
        {wordmark.bottom && (
          <span
            className={`${subSize} font-extrabold mt-0.5 whitespace-nowrap truncate max-w-[200px] sm:max-w-[260px] ${
              isLight ? 'text-white/80' : 'text-[#475569]'
            }`}
          >
            {wordmark.bottom}
          </span>
        )}
        {showTagline && (
          <span
            className={`text-[9px] font-semibold tracking-wider mt-1 truncate max-w-[220px] ${
              isLight ? 'text-white/65' : 'text-gray-400'
            }`}
          >
            {tagline || 'FAST & TRUSTED COD'}
          </span>
        )}
      </div>
    </div>
  );
}
