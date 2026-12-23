import { CheckCircle2, MessageCircle, X } from 'lucide-react';
import type { SiteSettings } from '../../types';
import { sanitizePhoneForLink, sanitizePhoneForWhatsApp, toBnNum } from '../../utils/formatters';

interface GlobalTopNoticeBarProps {
  settings: SiteSettings;
  onDismiss: () => void;
  onOpenOffer: () => void;
}

export function GlobalTopNoticeBar({
  settings,
  onDismiss,
  onOpenOffer,
}: GlobalTopNoticeBarProps) {
  return (
    <div className="bg-[#0B1E40] text-white min-h-[26px] py-[3px] flex items-center text-[10px] sm:text-[10.5px] leading-none no-print">
      <div className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-3">
        {/* Left Notice */}
        <button
          type="button"
          onClick={onOpenOffer}
          className="flex items-center gap-2 overflow-hidden text-left truncate cursor-pointer hover:text-orange-200 transition-colors leading-none py-0.5"
        >
          <span className="truncate">
            Free Delivery on all orders over ৳{toBnNum(settings.freeDeliveryThreshold)}
          </span>
          <span aria-hidden="true" className="text-white/35 hidden sm:inline">|</span>
          <a
            href={`tel:${sanitizePhoneForLink(settings.phone)}`}
            onClick={(e) => e.stopPropagation()}
            className="hidden sm:inline whitespace-nowrap shrink-0"
          >
            Helpline: <strong className="font-mono font-semibold text-white">{settings.phone}</strong>
          </a>
        </button>

        {/* Right Support Links */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0 leading-none">
          <a
            href={`https://wa.me/${sanitizePhoneForWhatsApp(settings.whatsapp)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden md:inline-flex items-center gap-1 hover:text-green-300 transition-colors whitespace-nowrap"
          >
            <MessageCircle className="w-3 h-3 shrink-0" />
            <span>WhatsApp Support</span>
          </a>
          <span className="hidden sm:inline-flex items-center gap-1 text-[#4ADE80] font-medium whitespace-nowrap">
            <CheckCircle2 className="w-3 h-3 shrink-0" />
            <span>100% Genuine Products</span>
          </span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close notice"
            className="text-white/60 hover:text-white transition-colors cursor-pointer flex items-center"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
