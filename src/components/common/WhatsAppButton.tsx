import { Globe } from 'lucide-react';
import { DEFAULT_SITE_SETTINGS } from '../../defaults/mockData';
import type { SiteSettings } from '../../types';
import { trackFbContact } from '../../utils/facebookPixel';
import { sanitizePhoneForWhatsApp } from '../../utils/formatters';

export function buildWhatsAppWelcomeMessage(siteName?: string): string {
  const brand = (siteName || DEFAULT_SITE_SETTINGS.siteName).trim() || 'SS SMART DELIVERY';
  return `আসসালামু আলাইকুম! ${brand}-তে আপনাকে স্বাগতম। এই পণ্য বা যেকোনো পণ্য সম্পর্কে জানতে এখানে মেসেজ করুন, আমাদের প্রতিনিধি আপনার সাথে যোগাযোগ করবে।`;
}

export const DEFAULT_WHATSAPP_WELCOME_MESSAGE = buildWhatsAppWelcomeMessage();

export const PRODUCT_WHATSAPP_INTRO =
  'আসসালামু আলাইকুম! আমি এই পণ্য সম্পর্কে জানতে চাই এবং নিতে চাই।';

export function buildProductWhatsAppMessage(params: {
  name: string;
  priceText: string;
  sku?: string;
  postId?: string;
  variant?: string;
  quantity?: number;
  productUrl?: string;
  imageUrl?: string;
}): string {
  const lines: string[] = [PRODUCT_WHATSAPP_INTRO, ''];
  if (params.productUrl) {
    lines.push(params.productUrl);
    lines.push('');
  }
  lines.push(`• পণ্য: ${params.name}`);
  if (params.sku) lines.push(`• SKU: ${params.sku}`);
  if (params.postId) lines.push(`• POST ID: ${params.postId}`);
  if (params.variant) lines.push(`• সাইজ: ${params.variant}`);
  if (params.quantity && params.quantity > 0) lines.push(`• পরিমাণ: ${params.quantity} পিস`);
  lines.push(`• মূল্য: ${params.priceText}`);
  if (
    params.imageUrl &&
    /^https?:\/\//i.test(params.imageUrl.trim()) &&
    params.imageUrl.trim().length <= 500
  ) {
    lines.push(`• ছবি: ${params.imageUrl.trim()}`);
  }
  return lines.join('\n');
}

export function WhatsAppIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0012.04 2zm5.82 14.07c-.24.68-1.42 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.38-.14-.19-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.59-.36.79-.36.2 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.14.07.15.12.32.02.51-.1.19-.15.32-.29.49-.15.17-.31.38-.44.51-.15.15-.3.31-.13.6.17.29.76 1.25 1.63 2.02 1.12 1 2.06 1.31 2.35 1.45.29.15.46.12.63-.07.17-.19.73-.85.92-1.14.19-.29.39-.24.66-.15.27.1 1.71.81 2 .95.29.15.49.22.56.34.07.12.07.7-.17 1.38z" />
    </svg>
  );
}

interface FloatingWhatsAppButtonProps {
  settings: SiteSettings;
  raiseAboveSupport?: boolean;
}

export function FloatingWhatsAppButton({
  settings,
  raiseAboveSupport = false,
}: FloatingWhatsAppButtonProps) {
  const waNumber = sanitizePhoneForWhatsApp(
    settings.whatsapp || settings.phone || DEFAULT_SITE_SETTINGS.whatsapp
  );
  if (!waNumber) return null;

  const message = encodeURIComponent(buildWhatsAppWelcomeMessage(settings.siteName));

  return (
    <a
      href={`https://wa.me/${waNumber}?text=${message}`}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackFbContact('WhatsAppFloating')}
      aria-label="LIVE SUPPORT - WhatsApp-এ যোগাযোগ করুন"
      title="LIVE SUPPORT (WhatsApp)"
      className={`no-print fixed right-2.5 sm:right-5 z-40 inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-1.5 sm:py-2.5 bg-[#F26522] hover:bg-[#D95316] text-white font-bold text-[10px] sm:text-xs tracking-wide uppercase rounded-xs shadow-lg hover:shadow-xl transition-colors active:scale-95 transform-gpu ${
        raiseAboveSupport
          ? 'bottom-[116px] md:bottom-[82px]'
          : 'bottom-[62px] md:bottom-5'
      }`}
    >
      <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-white shrink-0" />
      <Globe className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
      <span className="whitespace-nowrap">LIVE SUPPORT</span>
    </a>
  );
}
