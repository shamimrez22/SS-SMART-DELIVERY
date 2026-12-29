import {
  Award,
  CheckCircle2,
  Headphones,
  MapPin,
  PackageCheck,
  Phone,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import { DEFAULT_SITE_SETTINGS } from '../../defaults/mockData';
import type { SiteSettings } from '../../types';
import { trackFbContact } from '../../utils/facebookPixel';
import { sanitizePhoneForLink, sanitizePhoneForWhatsApp } from '../../utils/formatters';
import { buildWhatsAppWelcomeMessage, WhatsAppIcon } from '../common/WhatsAppButton';

interface AboutPageProps {
  settings: SiteSettings;
  onExploreShop: () => void;
}

export function AboutPage({ settings, onExploreShop }: AboutPageProps) {
  const brandName = settings.siteName || 'SS SMART DELIVERY';
  const safePhone = sanitizePhoneForLink(settings.phone || DEFAULT_SITE_SETTINGS.phone);
  const safeWhatsApp = sanitizePhoneForWhatsApp(
    settings.whatsapp || settings.phone || DEFAULT_SITE_SETTINGS.whatsapp
  );

  const pillars = [
    {
      icon: PackageCheck,
      title: '১০০% যাচাইকৃত মানসম্পন্ন পণ্য',
      subtitle: 'Quality Checked Before Dispatch',
      desc: 'প্রতিটি পণ্য প্যাকেজিং করার আগে আমাদের টিম নিজ হাতে মান, সাইজ ও ফিনিশিং যাচাই করে পাঠায় যাতে আপনি হাতে পেয়ে নিশ্চিন্তে সন্তুষ্ট হন।',
    },
    {
      icon: ShieldCheck,
      title: 'ক্যাশ অন ডেলিভারি সুবিধা',
      subtitle: 'Zero Advance Required',
      desc: 'কোনো অগ্রিম পেমেন্ট ছাড়াই অর্ডার করুন। পণ্য হাতে পেয়ে ভালোভাবে দেখে ও চেক করে ডেলিভারি ম্যানের কাছে মূল্য পরিশোধ করার সম্পূর্ণ স্বাধীনতা।',
    },
    {
      icon: Truck,
      title: 'সারা বাংলাদেশে দ্রুত হোম ডেলিভারি',
      subtitle: 'Nationwide 64-District Coverage',
      desc: 'ঢাকা ও ঢাকার বাইরের যেকোনো গ্রাম, থানা বা জেলায় নিরাপদ কুরিয়ার পার্টনারের মাধ্যমে আপনার দোরগোড়ায় পৌঁছে দিই নির্ধারিত সময়ে।',
    },
    {
      icon: RotateCcw,
      title: '৭ দিনের সহজ রিটার্ন ও এক্সচেঞ্জ',
      subtitle: 'Hassle-Free Exchange Policy',
      desc: 'সাইজ বা পছন্দের কোনো সমস্যা হলে কিংবা কোনো ত্রুটি পেলে আমাদের সাপোর্টে জানালেই দ্রুত এক্সচেঞ্জ বা রিটার্ন সুবিধা পাবেন।',
    },
    {
      icon: Award,
      title: 'সুলভ ও ন্যায্য বাজারমূল্য',
      subtitle: 'Direct Sourcing & Fair Price',
      desc: 'সরাসরি বিশ্বস্ত সরবরাহকারী ও প্রস্তুতকারক থেকে সংগ্রহ করার কারণে মাঝখানের অতিরিক্ত খরচ কমে যায় — তাই পান সেরা মানের পণ্য সেরা দামে।',
    },
    {
      icon: Headphones,
      title: 'সার্বক্ষণিক আন্তরিক কাস্টমার সাপোর্ট',
      subtitle: '24/7 Call & WhatsApp Support',
      desc: 'অর্ডার করতে, সাইজ বেছে নিতে বা যেকোনো তথ্যের জন্য কল কিংবা হোয়াটসঅ্যাপে যেকোনো সময় আমাদের পাশে পাবেন।',
    },
  ];

  const stats = [
    { value: '৬৪', label: 'জেলায় হোম ডেলিভারি' },
    { value: '১০০%', label: 'মান যাচাইকৃত পণ্য' },
    { value: '৭ দিন', label: 'সহজ রিটার্ন সুবিধা' },
    { value: '২৪/৭', label: 'গ্রাহক সেবা সহায়তা' },
  ];

  return (
    <div className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 py-5 sm:py-8 space-y-6 sm:space-y-8">
      {/* Hero Story Card */}
      <section className="bg-white border border-gray-200 rounded-md shadow-xs overflow-hidden">
        <div className="bg-gradient-to-r from-[#0B1E40] via-[#0F2A56] to-[#007562] text-white px-6 py-8 sm:px-10 sm:py-12">
          <div className="max-w-3xl space-y-4">
            <span className="inline-block px-3 py-1 rounded-xs bg-[#F26522] text-white text-[11px] font-black tracking-wider">
              ABOUT US · আমাদের সম্পর্কে
            </span>
            <h1 className="text-2xl sm:text-4xl font-black leading-tight normal-case">
              {brandName} — বিশ্বাস, মান এবং দ্রুত ডেলিভারির নির্ভরযোগ্য অনলাইন মার্কেট
            </h1>
            <p className="text-sm sm:text-base text-slate-100/95 leading-relaxed normal-case">
              আমরা বিশ্বাস করি অনলাইন শপিং হতে হবে সহজ, স্বচ্ছ এবং শতভাগ নিরাপদ।{' '}
              <strong>{brandName}</strong> প্রতিদিন সারা বাংলাদেশের ক্রেতাদের কাছে বাছাইকৃত
              প্রিমিয়াম ফ্যাশন, লাইফস্টাইল ও নিত্যপ্রয়োজনীয় পণ্য পৌঁছে দিচ্ছে ন্যায্য দামে এবং
              ক্যাশ অন ডেলিভারির নিশ্চয়তায়।
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onExploreShop}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#F26522] hover:bg-[#D95316] text-white rounded-xs text-xs sm:text-sm font-black transition-colors cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>সব পণ্য দেখুন</span>
              </button>
              {safeWhatsApp && (
                <a
                  href={`https://wa.me/${safeWhatsApp}?text=${encodeURIComponent(
                    buildWhatsAppWelcomeMessage(settings.siteName)
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackFbContact('WhatsAppAboutPage')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#25D366] hover:bg-[#1EB857] text-white rounded-xs text-xs sm:text-sm font-black transition-colors normal-case"
                >
                  <WhatsAppIcon className="w-4 h-4" />
                  <span>WhatsApp-এ যোগাযোগ করুন</span>
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Highlights Bar */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-gray-200 bg-white">
          {stats.map((stat) => (
            <div key={stat.label} className="px-5 py-5 text-center space-y-1">
              <div className="text-2xl sm:text-3xl font-black text-[#F26522] tabular-nums">
                {stat.value}
              </div>
              <div className="text-xs sm:text-sm font-extrabold text-[#0B1E40] normal-case">
                {stat.label}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Why Choose Us Grid */}
      <section className="space-y-4">
        <div className="space-y-1">
          <p className="text-[11px] font-black text-[#F26522] tracking-wider">
            WHY SHOP WITH US
          </p>
          <h2 className="text-xl sm:text-2xl font-black text-[#0B1E40] normal-case">
            কেন {brandName} থেকে নিশ্চিন্তে কেনাকাটা করবেন?
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pillars.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="bg-white border border-gray-200 rounded-md p-5 space-y-2.5 hover:border-[#007562] transition-colors"
              >
                <div className="w-10 h-10 rounded-xs bg-[#ECFDF5] border border-[#007562]/20 text-[#007562] flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-[#0B1E40] normal-case">
                    {item.title}
                  </h3>
                  <p className="text-[11px] font-bold text-[#F26522]">{item.subtitle}</p>
                </div>
                <p className="text-xs sm:text-sm text-gray-600 leading-relaxed normal-case">
                  {item.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Promise & Contact Details */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white border border-gray-200 rounded-md p-6 space-y-3">
          <h2 className="text-lg sm:text-xl font-black text-[#0B1E40] normal-case">
            আমাদের প্রতিশ্রুতি (Our Promise)
          </h2>
          <p className="text-xs sm:text-sm text-gray-600 leading-relaxed normal-case">
            প্রতিটি ক্রেতার আস্থাই আমাদের সবচেয়ে বড় সম্পদ। ছবির সাথে পণ্যের মিল, সঠিক সাইজ,
            নিরাপদ প্যাকেজিং এবং সময়মতো ডেলিভারি নিশ্চিত করতে আমরা প্রতিদিন নিষ্ঠার সাথে কাজ
            করে যাচ্ছি।
          </p>
          <ul className="space-y-2 pt-1 text-xs sm:text-sm font-bold text-[#0B1E40] normal-case">
            {[
              'কোনো লুকানো চার্জ নেই — অর্ডারের সময় দেখানো মূল্যই চূড়ান্ত।',
              'অর্ডার কনফার্ম করার পর ফোন বা মেসেজে দ্রুত আপডেট জানানো হয়।',
              'বাংলাদেশের যেকোনো গ্রাম, থানা ও জেলায় সহজে অর্ডার ও হোম ডেলিভারি।',
              'পণ্য পছন্দ না হলে বা সাইজ না মিললে সহজ এক্সচেঞ্জ সুবিধা।',
            ].map((line) => (
              <li key={line} className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#007562] shrink-0 mt-0.5" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-5 bg-[#F8FAFC] border border-gray-200 rounded-md p-6 space-y-4">
          <h2 className="text-lg font-black text-[#0B1E40] normal-case">
            যোগাযোগ ও ঠিকানা
          </h2>
          <div className="space-y-3 text-xs sm:text-sm text-gray-700 normal-case">
            {settings.address && (
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#F26522] shrink-0 mt-0.5" />
                <span>{settings.address}</span>
              </div>
            )}
            {settings.phone && (
              <div className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-[#007562] shrink-0" />
                <a
                  href={`tel:${safePhone}`}
                  onClick={() => trackFbContact('PhoneAboutPage')}
                  className="font-mono font-black text-[#0B1E40] hover:text-[#F26522]"
                >
                  {settings.phone}
                </a>
              </div>
            )}
            <div className="pt-2 text-xs text-gray-500 font-semibold">
              প্রতিদিন সকাল ৮:০০ টা থেকে রাত ১০:০০ টা পর্যন্ত অর্ডার ও সাপোর্ট চালু থাকে।
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
