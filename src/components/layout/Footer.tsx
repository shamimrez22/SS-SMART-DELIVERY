import { useState } from 'react';
import {
  Award,
  Clock,
  ExternalLink,
  Facebook,
  Globe,
  Instagram,
  Mail,
  MapPin,
  MessageCircle,
  Music2,
  Phone,
  ShieldCheck,
  Truck,
  Undo2,
  Youtube,
} from 'lucide-react';
import { DEFAULT_SITE_SETTINGS } from '../../defaults/mockData';
import type { ActivePage, SiteSettings } from '../../types';
import { trackFbContact } from '../../utils/facebookPixel';
import {
  normalizeExternalUrl,
  sanitizePhoneForLink,
  sanitizePhoneForWhatsApp,
} from '../../utils/formatters';
import { BrandLogo } from '../common/BrandLogo';
import { PolicyPageModal, type PolicyKey } from '../common/PolicyPageModal';
import { buildWhatsAppWelcomeMessage, WhatsAppIcon } from '../common/WhatsAppButton';

interface FooterProps {
  settings: SiteSettings;
  onNavigate: (page: ActivePage) => void;
  onOpenAccount?: () => void;
  onOpenBkash?: () => void;
  onOpenNagad?: () => void;
}

export function Footer({
  settings,
  onNavigate,
  onOpenAccount,
  onOpenBkash,
  onOpenNagad,
}: FooterProps) {
  const year = new Date().getFullYear();
  const [activePolicy, setActivePolicy] = useState<PolicyKey | null>(null);

  const socialItems = [
    { label: 'Facebook', url: normalizeExternalUrl(settings.facebookUrl), icon: Facebook },
    { label: 'Instagram', url: normalizeExternalUrl(settings.instagramUrl), icon: Instagram },
    { label: 'YouTube', url: normalizeExternalUrl(settings.youtubeUrl), icon: Youtube },
    { label: 'TikTok', url: normalizeExternalUrl(settings.tiktokUrl), icon: Music2 },
    { label: 'Messenger', url: normalizeExternalUrl(settings.messengerUrl), icon: MessageCircle },
    { label: 'Website', url: normalizeExternalUrl(settings.websiteUrl), icon: Globe },
  ].filter((item) => Boolean(item.url));

  const policyLinks: { key: PolicyKey; label: string; url: string }[] = [
    { key: 'privacy', label: 'Privacy Policy', url: normalizeExternalUrl(settings.privacyUrl) },
    { key: 'terms', label: 'Terms & Conditions', url: normalizeExternalUrl(settings.termsUrl) },
    { key: 'refund', label: 'Refund Policy', url: normalizeExternalUrl(settings.refundPolicyUrl) },
    { key: 'shipping', label: 'Shipping Policy', url: normalizeExternalUrl(settings.shippingPolicyUrl) },
  ];

  const safeEmail = (settings.email || '').trim();
  const safePhoneHref = sanitizePhoneForLink(settings.phone || '');
  const safeWhatsAppHref = sanitizePhoneForWhatsApp(
    settings.whatsapp || settings.phone || DEFAULT_SITE_SETTINGS.whatsapp
  );

  const confidenceItems = [
    {
      icon: Truck,
      title: 'Express Home Delivery',
      desc: 'Door-to-door shipping across 64 districts.',
    },
    {
      icon: Undo2,
      title: 'Easy Return Security',
      desc: 'Simple refund or exchange guarantee.',
    },
    {
      icon: ShieldCheck,
      title: '100% Verified Quality',
      desc: 'Checked before every single dispatch.',
    },
    {
      icon: Award,
      title: 'Genuine Products Only',
      desc: 'Direct from trusted brands & suppliers.',
    },
  ];

  return (
    <footer className="glass-dark text-white mt-6 no-print border-t border-white/15">
      <div className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 pt-5 pb-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-6 lg:gap-7">
          {/* Column 1: Brand Info, Contact Details & Social Icons */}
          <div className="lg:col-span-3 space-y-2.5">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex cursor-pointer focus:outline-none hover:opacity-95 transition-opacity"
              aria-label={settings.siteName}
            >
              <BrandLogo
                name={settings.siteName}
                logoUrl={settings.logoUrl}
                tagline={settings.tagline}
                variant="light"
                size="sm"
              />
            </button>

            <p className="text-[11px] text-slate-300/90 leading-snug line-clamp-3">
              {settings.description ||
                `${settings.siteName} delivers quality products with fast nationwide cash on delivery across all 64 districts.`}
            </p>

            <div className="border-t border-white/10 pt-2.5 space-y-1.5 text-[11px] text-slate-200">
              <div className="flex items-start gap-2">
                <MapPin className="w-3.5 h-3.5 mt-0.5 text-emerald-400 shrink-0" />
                <span className="leading-tight line-clamp-2">{settings.address}</span>
              </div>
              {safeEmail && (
                <div className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <a
                    href={`mailto:${safeEmail}`}
                    onClick={() => trackFbContact('EmailFooter')}
                    className="hover:text-white transition-colors truncate"
                  >
                    {safeEmail}
                  </a>
                </div>
              )}
              {safePhoneHref && (
                <div className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <a
                    href={`tel:${safePhoneHref}`}
                    onClick={() => trackFbContact('PhoneFooter')}
                    className="font-mono hover:text-white transition-colors"
                  >
                    {settings.phone}
                  </a>
                </div>
              )}
              {safeWhatsAppHref && (
                <div className="pt-1.5">
                  <a
                    href={`https://wa.me/${safeWhatsAppHref}?text=${encodeURIComponent(
                      buildWhatsAppWelcomeMessage(settings.siteName)
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackFbContact('WhatsAppFooter')}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xs bg-[#25D366] hover:bg-[#1EB857] text-white text-[11px] font-extrabold transition-colors normal-case"
                  >
                    <WhatsAppIcon className="w-4 h-4 shrink-0" />
                    <span>WhatsApp-এ মেসেজ করুন</span>
                  </a>
                </div>
              )}
            </div>

            {socialItems.length > 0 && (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Follow Us:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {socialItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <a
                        key={item.label}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={item.label}
                        title={item.label}
                        className="w-7 h-7 rounded-xs border border-white/15 bg-white/[0.03] hover:bg-emerald-500/20 hover:border-emerald-400/50 text-slate-200 hover:text-white flex items-center justify-center transition-colors"
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Column 2: Shop With Confidence */}
          <div className="lg:col-span-3 space-y-2.5">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-white pb-1.5 border-b border-white/10">
              Shop With Confidence
            </h3>
            <ul className="space-y-2">
              {confidenceItems.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.title} className="flex items-start gap-2.5">
                    <span className="w-7 h-7 rounded-xs border border-emerald-500/25 bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0 leading-tight">
                      <div className="text-[11px] font-bold text-white">{item.title}</div>
                      <p className="text-[10px] text-slate-400 leading-snug mt-0.5">{item.desc}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Column 3: Useful Hyperlinks */}
          <div className="lg:col-span-3 space-y-2.5">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-white pb-1.5 border-b border-white/10">
              Useful Hyperlinks
            </h3>
            <ul className="space-y-1.5 text-[11px] font-semibold text-slate-300">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('track')}
                  className="hover:text-emerald-400 transition-colors cursor-pointer text-left"
                >
                  Order Tracking System
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => (onOpenAccount ? onOpenAccount() : onNavigate('shop'))}
                  className="hover:text-emerald-400 transition-colors cursor-pointer text-left"
                >
                  My Profile Portal
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('about')}
                  className="hover:text-emerald-400 transition-colors cursor-pointer text-left font-bold text-white"
                >
                  About Us (আমাদের সম্পর্কে)
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('contact')}
                  className="hover:text-emerald-400 transition-colors cursor-pointer text-left"
                >
                  Get In Touch / Support Desk
                </button>
              </li>
              {policyLinks.map((pl) => (
                <li key={pl.key}>
                  {pl.url ? (
                    <a
                      href={pl.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 hover:text-emerald-400 transition-colors"
                    >
                      <span>{pl.label}</span>
                      <ExternalLink className="w-3 h-3 opacity-70" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActivePolicy(pl.key)}
                      className="hover:text-emerald-400 transition-colors cursor-pointer text-left"
                    >
                      {pl.label}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* Column 4: Delivery Operational Timing & Authorized Gateways */}
          <div className="lg:col-span-3 space-y-3.5">
            <div className="space-y-2.5">
              <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-white pb-1.5 border-b border-white/10">
                Delivery Operational Timing
              </h3>
              <div className="rounded-xs border border-white/15 bg-white/[0.03] px-3 py-2.5 flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-[11px]">
                  <p className="text-slate-200 leading-tight">
                    Everyday dispatch orders from
                  </p>
                  <p className="font-mono text-[11px] font-bold text-emerald-400">
                    08:00 AM - 10:00 PM (Everyday)
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-[10px] font-extrabold uppercase tracking-wider text-white">
                Authorized Systems &amp; Gateways
              </h4>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpenBkash?.()}
                  title="bKash পেমেন্ট ভেরিফাই করতে ক্লিক করুন"
                  className="px-3 py-1.5 rounded-xs bg-[#E2136E] hover:bg-[#C11564] text-white text-[11px] font-black tracking-wide cursor-pointer shadow-sm ring-1 ring-white/20 hover:ring-white/60 active:scale-95 transition-all"
                >
                  bKash
                </button>
                <button
                  type="button"
                  onClick={() => onOpenNagad?.()}
                  title="Nagad পেমেন্ট ভেরিফাই করতে ক্লিক করুন"
                  className="px-3 py-1.5 rounded-xs bg-[#EA580C] hover:bg-[#C2410C] text-white text-[11px] font-black tracking-wide cursor-pointer shadow-sm ring-1 ring-white/20 hover:ring-white/60 active:scale-95 transition-all"
                >
                  Nagad
                </button>
                <span className="px-2.5 py-1 rounded-xs bg-[#334155] border border-white/15 text-white text-[10px] font-extrabold tracking-wide">
                  COD
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-5 pt-3 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-1.5 text-[10px] text-slate-400">
          <p>© {year} {settings.siteName}. All rights reserved.</p>
          <p>Cash on Delivery · bKash · Nagad · 100% Genuine Products</p>
        </div>
      </div>
      <PolicyPageModal
        activePolicy={activePolicy}
        settings={settings}
        onChangePolicy={setActivePolicy}
        onClose={() => setActivePolicy(null)}
      />
    </footer>
  );
}
