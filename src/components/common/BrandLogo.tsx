interface BrandLogoProps {
  name?: string;
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showTagline?: boolean;
}

/**
 * Custom geometric SS SMART DELIVERY monogram mark + sharp stacked wordmark.
 */
export function BrandLogo({
  name = 'SS SMART DELIVERY',
  variant = 'dark',
  size = 'md',
  showTagline = false,
}: BrandLogoProps) {
  const isLight = variant === 'light';
  const iconSize =
    size === 'sm'
      ? 'w-8 h-8'
      : size === 'xl'
        ? 'w-11 h-11 sm:w-12 sm:h-12'
        : size === 'lg'
          ? 'w-11 h-11'
          : 'w-9 h-9 sm:w-10 sm:h-10';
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

  // Split "SS SMART DELIVERY" neatly into crisp 2-line badge lockup
  const trimmed = (name || 'SS SMART DELIVERY').trim().toUpperCase();
  const isDefaultSs = trimmed === 'SS SMART DELIVERY';

  return (
    <div className="inline-flex items-center gap-2.5 sm:gap-3 shrink-0 select-none">
      {/* Geometric SS Express Shield Emblem */}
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
        {/* Crisp rounded square shield */}
        <rect x="2" y="2" width="44" height="44" rx="11" fill={isLight ? '#FFFFFF' : '#0B1E40'} />
        {/* Dynamic orange express slash ribbon */}
        <path d="M10 38 L24 8 L38 8 L24 38 Z" fill="url(#ssBadgeGrad)" opacity="0.22" />
        {/* Top-right speed arrow corner */}
        <path d="M31 10 L38 10 L38 17" fill="none" stroke="#F26522" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M30 18 L37.5 10.5" fill="none" stroke="#F26522" strokeWidth="3.2" strokeLinecap="round" />
        {/* Crisp SS monogram */}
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
          SS
        </text>
        {/* Underline express bar */}
        <rect x="11" y="36" width="26" height="3.2" rx="1.6" fill="#F26522" />
      </svg>

      {/* Stacked Wordmark */}
      <div className="flex flex-col leading-none text-left">
        {isDefaultSs ? (
          <>
            <span
              className={`${titleSize} font-black tracking-tight whitespace-nowrap ${
                isLight ? 'text-white' : 'text-[#0B1E40]'
              }`}
            >
              SS <span className="text-[#F26522]">SMART</span>
            </span>
            <span
              className={`${subSize} font-extrabold mt-0.5 whitespace-nowrap ${
                isLight ? 'text-white/80' : 'text-[#475569]'
              }`}
            >
              DELIVERY
            </span>
          </>
        ) : (
          <span
            className={`${titleSize} font-black tracking-tight whitespace-nowrap ${
              isLight ? 'text-white' : 'text-[#0B1E40]'
            }`}
          >
            {trimmed}
          </span>
        )}
        {showTagline && (
          <span
            className={`text-[9px] font-semibold tracking-wider mt-1 ${
              isLight ? 'text-white/65' : 'text-gray-400'
            }`}
          >
            FAST &amp; TRUSTED COD
          </span>
        )}
      </div>
    </div>
  );
}
