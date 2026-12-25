import { useEffect, useState } from 'react';
import { Check, CheckCheck, Copy, Send, X } from 'lucide-react';
import { DEFAULT_SITE_SETTINGS } from '../../data/mockData';
import type { SiteSettings } from '../../types';
import { trackFbContact } from '../../utils/facebookPixel';
import { sanitizePhoneForWhatsApp } from '../../utils/formatters';
import { WhatsAppIcon } from './WhatsAppButton';

interface WhatsAppWelcomeModalProps {
  settings: SiteSettings;
}

interface PendingWhatsAppTarget {
  phone: string;
  text: string;
  timeLabel: string;
}

function formatDisplayPhone(waDigits: string, fallbackRaw: string): string {
  if (fallbackRaw && fallbackRaw.trim()) return fallbackRaw.trim();
  if (!waDigits) return '';
  if (waDigits.startsWith('880') && waDigits.length === 13) {
    return `+880 ${waDigits.slice(3, 7)}-${waDigits.slice(7)}`;
  }
  return `+${waDigits}`;
}

export function WhatsAppWelcomeModal({ settings }: WhatsAppWelcomeModalProps) {
  const [target, setTarget] = useState<PendingWhatsAppTarget | null>(null);
  const [draftMessage, setDraftMessage] = useState('');
  const [copied, setCopied] = useState(false);

  const brandName = (settings.siteName || 'SS Smart Delivery').trim();
  const defaultWaNumber = sanitizePhoneForWhatsApp(
    settings.whatsapp || settings.phone || DEFAULT_SITE_SETTINGS.whatsapp
  );
  const defaultCustomerMessage = `আসসালামু আলাইকুম! ${brandName} থেকে একটি পণ্য সম্পর্কে জানতে চাই।`;

  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      // Only intercept normal primary clicks without modifier keys
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const eventTarget = e.target as HTMLElement | null;
      const anchor = eventTarget?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.dataset.waDirect === 'true') return;

      let parsed: URL;
      try {
        parsed = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      const isWhatsAppHost =
        parsed.hostname === 'wa.me' ||
        parsed.hostname === 'www.wa.me' ||
        parsed.hostname === 'api.whatsapp.com';
      if (!isWhatsAppHost) return;

      e.preventDefault();

      const phoneFromUrl = parsed.pathname.replace(/\D/g, '') || parsed.searchParams.get('phone')?.replace(/\D/g, '') || '';
      const phone = phoneFromUrl || defaultWaNumber;
      const rawText = (parsed.searchParams.get('text') || '')
        .trim()
        .replace(/^Assalamu Alaikum!?/i, 'আসসালামু আলাইকুম!');
      const messageText = rawText || defaultCustomerMessage;
      const timeLabel = new Date().toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });

      setCopied(false);
      setTarget({ phone, text: messageText, timeLabel });
      setDraftMessage(messageText);
    };

    document.addEventListener('click', handleDocumentClick);
    return () => document.removeEventListener('click', handleDocumentClick);
  }, [defaultWaNumber, defaultCustomerMessage]);

  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTarget(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [target]);

  if (!target) return null;

  const finalPhone = target.phone || defaultWaNumber;
  const finalMessage = draftMessage.trim() || defaultCustomerMessage;
  const waHref = finalPhone
    ? `https://wa.me/${finalPhone}?text=${encodeURIComponent(finalMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(finalMessage)}`;
  const displayPhone = formatDisplayPhone(
    finalPhone,
    settings.whatsapp || settings.phone || DEFAULT_SITE_SETTINGS.whatsapp
  );

  const handleCopyPhone = async () => {
    const toCopy = displayPhone || finalPhone;
    if (!toCopy) return;
    try {
      await navigator.clipboard.writeText(toCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-welcome-title"
      onClick={() => setTarget(null)}
    >
      <div
        className="w-full max-w-[390px] rounded-2xl overflow-hidden shadow-2xl border border-black/10 bg-[#ECE5DD] translate-y-0 transition-transform"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Authentic WhatsApp Green Header */}
        <div className="bg-[#075E54] text-white px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <div className="w-11 h-11 rounded-full bg-[#25D366] border-2 border-white/80 flex items-center justify-center shadow-sm">
                <WhatsAppIcon className="w-6 h-6 text-white" />
              </div>
              <span
                aria-hidden="true"
                className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#4ADE80] border-2 border-[#075E54]"
              />
            </div>
            <div className="min-w-0">
              <h2
                id="wa-welcome-title"
                className="text-[15px] font-extrabold leading-tight truncate normal-case"
              >
                {brandName}
              </h2>
              <p className="text-[11px] font-medium text-emerald-100 mt-0.5 flex items-center gap-1.5 normal-case">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#4ADE80]" />
                অনলাইন · দ্রুত উত্তর দেওয়া হয়
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setTarget(null)}
            aria-label="বন্ধ করুন"
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Chat Background & Welcome Message Bubble */}
        <div className="px-4 py-4 space-y-3 bg-[radial-gradient(#d5cdc3_1px,transparent_1px)] [background-size:16px_16px] bg-[#ECE5DD]">
          <div className="flex justify-center">
            <span className="px-2.5 py-0.5 rounded-md bg-white/85 text-[#54656F] text-[10.5px] font-bold shadow-2xs normal-case">
              আজকে
            </span>
          </div>

          {/* Incoming Welcome Bubble */}
          <div className="relative max-w-[95%] bg-white rounded-xl rounded-tl-xs px-3.5 py-3 shadow-sm border border-black/5">
            <p className="text-[14px] font-extrabold text-[#075E54] leading-snug normal-case">
              আসসালামু আলাইকুম!
            </p>
            <p className="text-[13.5px] font-bold text-[#111B21] leading-relaxed mt-1 normal-case">
              SS Smart Delivery-তে আপনাকে স্বাগতম।
            </p>
            <p className="text-[13px] font-medium text-[#3B4A54] leading-relaxed mt-1 normal-case">
              এই পণ্য বা যেকোনো পণ্য সম্পর্কে জানতে এখানে মেসেজ করুন, আমাদের প্রতিনিধি আপনার সাথে যোগাযোগ করবে।
            </p>
            <div className="flex items-center justify-end gap-1 mt-1.5 text-[10px] text-[#667781] font-medium">
              <span>{target.timeLabel}</span>
              <CheckCheck className="w-3.5 h-3.5 text-[#53BDEB]" />
            </div>
          </div>

          {/* Editable Message Input Box */}
          <div className="bg-white rounded-xl p-2.5 shadow-sm border border-black/5 space-y-1.5">
            <label
              htmlFor="wa-welcome-message-input"
              className="block text-[11px] font-bold text-[#075E54] px-0.5 normal-case"
            >
              আপনার মেসেজ লিখুন (চাইলে পরিবর্তন করতে পারেন)
            </label>
            <textarea
              id="wa-welcome-message-input"
              rows={3}
              value={draftMessage}
              onChange={(e) => setDraftMessage(e.target.value)}
              placeholder="আপনার প্রশ্ন বা অর্ডারের তথ্য লিখুন..."
              className="w-full rounded-lg border border-gray-200 focus:border-[#25D366] focus:outline-none bg-[#F8FAFC] px-2.5 py-2 text-[12.5px] font-medium text-[#111B21] leading-relaxed resize-none normal-case"
            />
          </div>
        </div>

        {/* Bottom Action Bar */}
        <div className="bg-[#F0F2F5] px-4 py-3 border-t border-black/5 space-y-2">
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            data-wa-direct="true"
            onClick={() => {
              trackFbContact('WhatsAppWelcomeSend');
              setTimeout(() => setTarget(null), 150);
            }}
            className="w-full h-11 rounded-full bg-[#25D366] hover:bg-[#1EB857] text-white font-extrabold text-[13.5px] shadow-md hover:shadow-lg flex items-center justify-center gap-2 transition-all active:scale-[0.98] normal-case"
          >
            <WhatsAppIcon className="w-5 h-5 shrink-0" />
            <span>WhatsApp-এ মেসেজ পাঠান</span>
            <Send className="w-3.5 h-3.5 shrink-0" />
          </a>

          {displayPhone && (
            <div className="flex items-center justify-center gap-2 text-[11px] text-[#54656F] font-semibold">
              <span className="font-mono">{displayPhone}</span>
              <button
                type="button"
                onClick={handleCopyPhone}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-gray-300 hover:border-[#25D366] text-[#111B21] text-[10px] font-bold transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    <span>COPIED</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>COPY</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
