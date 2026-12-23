import { Megaphone } from 'lucide-react';

interface AnnouncementNoticeBarProps {
  badge?: string;
  text: string;
  className?: string;
}

export function AnnouncementNoticeBar({
  badge = 'ANNOUNCEMENT',
  text,
  className = '',
}: AnnouncementNoticeBarProps) {
  const cleanText = text.trim();
  if (!cleanText) return null;

  const badgeLabel = badge.trim() || 'ANNOUNCEMENT';

  return (
    <div className={`w-full max-w-[1340px] mx-auto px-3 sm:px-5 no-print ${className}`}>
      <div className="glass-notice rounded-[2px] px-2.5 sm:px-3 py-1.5 sm:py-2 flex items-center gap-2.5 sm:gap-3 overflow-hidden">
        <span className="inline-flex items-center justify-center bg-[#D97706] text-white font-black text-[10px] sm:text-[11px] tracking-wider px-2.5 py-1 rounded-[2px] shrink-0 uppercase leading-none select-none">
          {badgeLabel}
        </span>

        <div className="flex-1 overflow-hidden min-w-0">
          <div className="animate-bt-marquee items-center gap-12 sm:gap-20">
            {[0, 1].map((dupIdx) => (
              <div
                key={dupIdx}
                className="inline-flex items-center gap-1.5 sm:gap-2 whitespace-nowrap pr-8 sm:pr-14"
              >
                <Megaphone
                  className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#DC2626] shrink-0 -rotate-12"
                  strokeWidth={2.4}
                  aria-hidden="true"
                />
                <span className="text-[#92400E] font-extrabold text-[12px] sm:text-[13.5px] leading-snug normal-case">
                  {cleanText}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
