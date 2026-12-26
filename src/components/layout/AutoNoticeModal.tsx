import { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import type { SpecialOfferSettings } from '../../types';

interface AutoNoticeModalProps {
  open: boolean;
  offers: SpecialOfferSettings;
  onClose: () => void;
  onShopNow: () => void;
}

export function AutoNoticeModal({ open, offers, onClose, onShopNow }: AutoNoticeModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(offers.popupCouponCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 sm:backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="special-offer-title"
    >
      <div className="w-full max-w-md bg-white border border-gray-200 rounded-md shadow-2xl p-6 sm:p-8 relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center border border-gray-300 rounded-sm bg-gray-50 hover:bg-[#F26522] hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <p className="text-xs font-extrabold text-[#F26522] mb-2">
          SPECIAL INVITATION · {offers.popupDiscountText}
        </p>
        <h2
          id="special-offer-title"
          className="text-2xl sm:text-3xl font-extrabold text-[#0B1E40] leading-tight mb-3"
        >
          {offers.popupTitle}
        </h2>
        <p className="text-sm text-gray-600 leading-relaxed mb-6">{offers.popupSubtitle}</p>

        <div className="flex items-center justify-between gap-3 bg-orange-50 border-2 border-[#F26522] border-dashed rounded-sm px-4 py-3 mb-6">
          <div>
            <div className="text-[11px] font-bold text-gray-500">COUPON CODE</div>
            <div className="font-mono text-lg font-extrabold tracking-wider text-[#F26522]">
              {offers.popupCouponCode}
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B1E40] text-white text-xs font-bold rounded-xs hover:bg-[#F26522] transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'COPIED' : 'COPY CODE'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            onShopNow();
          }}
          className="w-full py-3 bg-[#F26522] text-white rounded-sm font-extrabold text-sm hover:bg-[#D95316] transition-colors cursor-pointer"
        >
          START SHOPPING NOW
        </button>
      </div>
    </div>
  );
}
