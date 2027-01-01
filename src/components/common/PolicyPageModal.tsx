import { useEffect } from 'react';
import { FileText, Mail, MapPin, Phone, RotateCcw, ShieldCheck, Truck, X } from 'lucide-react';
import type { SiteSettings } from '../../types';
import { formatBDT, sanitizePhoneForLink } from '../../utils/formatters';

export type PolicyKey = 'privacy' | 'terms' | 'refund' | 'shipping';

export interface PolicyItemMeta {
  key: PolicyKey;
  label: string;
  labelBn: string;
}

export const POLICY_ITEMS: PolicyItemMeta[] = [
  { key: 'privacy', label: 'Privacy Policy', labelBn: 'গোপনীয়তা নীতি' },
  { key: 'terms', label: 'Terms & Conditions', labelBn: 'শর্তাবলী' },
  { key: 'refund', label: 'Refund Policy', labelBn: 'রিটার্ন ও রিফান্ড নীতি' },
  { key: 'shipping', label: 'Shipping Policy', labelBn: 'ডেলিভারি নীতি' },
];

interface PolicyPageModalProps {
  activePolicy: PolicyKey | null;
  settings: SiteSettings;
  onChangePolicy: (policy: PolicyKey) => void;
  onClose: () => void;
}

export function PolicyPageModal({
  activePolicy,
  settings,
  onChangePolicy,
  onClose,
}: PolicyPageModalProps) {
  useEffect(() => {
    if (!activePolicy) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePolicy, onClose]);

  if (!activePolicy) return null;

  const brandName = (settings.siteName || 'SS SMART DELIVERY').trim();
  const safeEmail = (settings.email || '').trim();
  const safePhone = (settings.phone || '').trim();
  const safePhoneHref = sanitizePhoneForLink(safePhone);
  const safeAddress = (settings.address || 'Dhaka, Bangladesh').trim();
  const dhakaCharge = Number(settings.dhakaDeliveryCharge) > 0 ? Number(settings.dhakaDeliveryCharge) : 80;
  const outsideCharge =
    Number(settings.outsideDeliveryCharge) > 0 ? Number(settings.outsideDeliveryCharge) : 120;
  const freeThreshold = Number(settings.freeDeliveryThreshold) || 0;
  const updatedYear = new Date().getFullYear();

  const iconMap = {
    privacy: ShieldCheck,
    terms: FileText,
    refund: RotateCcw,
    shipping: Truck,
  } as const;

  const ActiveIcon = iconMap[activePolicy];
  const activeMeta = POLICY_ITEMS.find((p) => p.key === activePolicy) || POLICY_ITEMS[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={activeMeta.label}
      onClick={onClose}
      className="fixed inset-0 z-[100] bg-slate-950/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 normal-case"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] bg-white rounded-md shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="bg-[#0B1E40] text-white px-4 sm:px-6 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xs bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <ActiveIcon className="w-4 h-4 text-emerald-400" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold leading-tight truncate">
                {activeMeta.label} ({activeMeta.labelBn})
              </h2>
              <p className="text-[11px] text-slate-300 truncate">{brandName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close policy dialog"
            className="w-8 h-8 rounded-xs bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Policy Tabs */}
        <div className="bg-slate-50 border-b border-slate-200 px-3 sm:px-5 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {POLICY_ITEMS.map((item) => {
            const isActive = item.key === activePolicy;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onChangePolicy(item.key)}
                className={`px-3 py-1.5 rounded-xs text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors border ${
                  isActive
                    ? 'bg-[#007562] border-[#007562] text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-[#007562] hover:text-[#007562]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto text-[13px] leading-relaxed text-slate-700 space-y-4">
          {activePolicy === 'privacy' && (
            <>
              <p>
                <strong>{brandName}</strong> আপনার ব্যক্তিগত তথ্যের গোপনীয়তা ও নিরাপত্তাকে সর্বোচ্চ
                গুরুত্ব দেয়। আমাদের ওয়েবসাইট ব্যবহার বা অর্ডার করার সময় যে তথ্যগুলো সংগ্রহ করা হয় তা
                কেবল অর্ডার প্রক্রিয়াকরণ, ডেলিভারি এবং গ্রাহক সেবার জন্য ব্যবহৃত হয়।
              </p>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">
                  ১. আমরা কী তথ্য সংগ্রহ করি (Information We Collect)
                </h3>
                <ul className="list-disc pl-5 space-y-1">
                  <li>অর্ডার করার সময় আপনার নাম, মোবাইল নম্বর এবং পূর্ণ ডেলিভারি ঠিকানা।</li>
                  <li>অর্ডারকৃত পণ্যের বিবরণ, পরিমাণ ও পছন্দের পেমেন্ট মাধ্যম (COD/bKash/Nagad)।</li>
                  <li>ওয়েবসাইট ব্যবহারের সাধারণ প্রযুক্তিগত তথ্য (যেমন ব্রাউজার ধরন ও পেজ ভিজিট)।</li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">
                  ২. তথ্যের ব্যবহার ও সুরক্ষা (How We Use Your Data)
                </h3>
                <ul className="list-disc pl-5 space-y-1">
                  <li>আপনার অর্ডার নিশ্চিত করা, কুরিয়ারের মাধ্যমে পণ্য পৌঁছে দেওয়া এবং সাপোর্ট প্রদান।</li>
                  <li>আমরা কখনোই আপনার ব্যক্তিগত তথ্য তৃতীয় পক্ষের কাছে বিক্রি বা ভাড়া দিই না।</li>
                  <li>কেবল ডেলিভারি সম্পন্ন করার জন্য প্রয়োজনীয় নাম, ফোন ও ঠিকানা কুরিয়ার পার্টনারের সাথে শেয়ার করা হয়।</li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">
                  ৩. কুকিজ ও Meta (Facebook) Pixel বিজ্ঞাপন নীতি
                </h3>
                <p>
                  আমাদের ওয়েবসাইটে বিজ্ঞাপনের কার্যকারিতা পরিমাপ এবং গ্রাহক অভিজ্ঞতা উন্নত করতে
                  কুকিজ ও <strong>Meta (Facebook) Pixel</strong> ব্যবহৃত হতে পারে। আমরা কখনোই আপনার
                  নাম, ফোন নম্বর বা ঠিকানা সরাসরি (unhashed) বিজ্ঞাপন প্ল্যাটফর্মে পাঠাই না। আপনি চাইলে
                  আপনার ব্রাউজারের Cookie Settings অথবা Facebook/Meta Ad Preferences থেকে এটি নিয়ন্ত্রণ
                  করতে পারবেন।
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">
                  ৪. আপনার অধিকার ও তথ্য মুছে ফেলা (Your Rights)
                </h3>
                <p>
                  আপনার অর্ডার বা সংরক্ষিত তথ্য সংশোধন কিংবা মুছে ফেলার অনুরোধ জানাতে নিচে দেওয়া ফোন
                  বা ইমেইলে যোগাযোগ করুন।
                </p>
              </section>
            </>
          )}

          {activePolicy === 'terms' && (
            <>
              <p>
                <strong>{brandName}</strong> ওয়েবসাইট থেকে পণ্য ক্রয় বা ব্রাউজ করার মাধ্যমে আপনি নিচের
                শর্তাবলীতে সম্মত হচ্ছেন।
              </p>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">১. অর্ডার ও মূল্য</h3>
                <ul className="list-disc pl-5 space-y-1">
                  <li>সকল মূল্য বাংলাদেশি টাকায় (BDT) দেখানো হয়েছে।</li>
                  <li>অর্ডার করার পর আমাদের টিম ফোন বা মেসেজের মাধ্যমে অর্ডার নিশ্চিত করে।</li>
                  <li>কোনো লুকানো চার্জ নেই; চেকআউট বা অর্ডার ফর্মে দেখানো ডেলিভারি চার্জ ও মোট মূল্যই প্রযোজ্য।</li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">২. পেমেন্ট পদ্ধতি</h3>
                <p>
                  আমরা ক্যাশ অন ডেলিভারি (COD) এবং অনুমোদিত মোবাইল পেমেন্ট (bKash/Nagad, যেখানে
                  প্রযোজ্য) গ্রহণ করি। ভুয়া বা ভুল তথ্য দিয়ে অর্ডার করলে অর্ডার বাতিল করার অধিকার
                  কর্তৃপক্ষ সংরক্ষণ করে।
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">৩. পণ্যের বিবরণ ও ছবি</h3>
                <p>
                  পণ্যের ছবি ও বিবরণ যথাসম্ভব নির্ভুল রাখার চেষ্টা করা হয়। আলোকসজ্জা বা ডিসপ্লে সেটিংসের
                  কারণে রঙের সামান্য তারতম্য হতে পারে।
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">৪. আইনগত এখতিয়ার</h3>
                <p>
                  এই শর্তাবলী বাংলাদেশের প্রচলিত ই-কমার্স ও ভোক্তা অধিকার আইন অনুযায়ী পরিচালিত হয়।
                </p>
              </section>
            </>
          )}

          {activePolicy === 'refund' && (
            <>
              <p>
                <strong>{brandName}</strong>-এ আপনার সন্তুষ্টি আমাদের প্রথম অগ্রাধিকার। ভুল, ক্ষতিগ্রস্ত বা
                সাইজের সমস্যাযুক্ত পণ্য পেলে আপনি সহজ রিটার্ন ও এক্সচেঞ্জ সুবিধা পাবেন।
              </p>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">
                  ১. ডেলিভারির সময় পণ্য যাচাই
                </h3>
                <p>
                  পণ্য গ্রহণের সময় ডেলিভারি ম্যানের সামনেই পার্সেলটি খুলে ভালোভাবে চেক করে নেওয়ার
                  অনুরোধ রইল। কোনো ত্রুটি বা অমিল দেখা গেলে সাথে সাথেই আমাদের হেল্পলাইনে যোগাযোগ করুন।
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">
                  ২. ৭ দিনের রিটার্ন ও এক্সচেঞ্জ শর্ত
                </h3>
                <ul className="list-disc pl-5 space-y-1">
                  <li>পণ্য হাতে পাওয়ার ৭ দিনের মধ্যে আমাদের সাপোর্টে জানাতে হবে।</li>
                  <li>পণ্যটি অব্যবহৃত, অক্ষত এবং মূল প্যাকেজিং ও ট্যাগসহ থাকতে হবে।</li>
                  <li>ভুল পণ্য বা ডিফেক্ট থাকলে এক্সচেঞ্জ/রিটার্ন ডেলিভারি চার্জ আমরা বহন করব।</li>
                  <li>পছন্দ পরিবর্তন বা ব্যক্তিগত কারণে সাইজ পরিবর্তনের ক্ষেত্রে ডেলিভারি চার্জ গ্রাহককে বহন করতে হবে।</li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">
                  ৩. রিফান্ডের সময়সীমা
                </h3>
                <p>
                  রিটার্নকৃত পণ্য যাচাই সম্পন্ন হওয়ার পর ৩ থেকে ৭ কর্মদিবসের মধ্যে আপনার bKash/Nagad বা
                  নির্ধারিত মাধ্যমে রিফান্ড অথবা রিপ্লেসমেন্ট পণ্য পাঠানো হবে।
                </p>
              </section>
            </>
          )}

          {activePolicy === 'shipping' && (
            <>
              <p>
                আমরা সারা বাংলাদেশের ৬৪টি জেলায় বিশ্বস্ত কুরিয়ার পার্টনারের মাধ্যমে দ্রুত ও নিরাপদ
                হোম ডেলিভারি প্রদান করি।
              </p>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">
                  ১. ডেলিভারি চার্জ ও সময়সীমা
                </h3>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    <strong>ঢাকা সিটির ভিতরে:</strong> ডেলিভারি চার্জ {formatBDT(dhakaCharge)} (আনুমানিক
                    ১–৩ কর্মদিবস)।
                  </li>
                  <li>
                    <strong>ঢাকা সিটির বাইরে:</strong> ডেলিভারি চার্জ {formatBDT(outsideCharge)}{' '}
                    (আনুমানিক ২–৫ কর্মদিবস)।
                  </li>
                  {freeThreshold > 0 && (
                    <li>
                      <strong>ফ্রি ডেলিভারি:</strong> {formatBDT(freeThreshold)} বা তার বেশি মূল্যের
                      অর্ডারে ডেলিভারি চার্জ প্রযোজ্য নাও হতে পারে (চেকআউটে স্পষ্টভাবে দেখানো হবে)।
                    </li>
                  )}
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-[#0B1E40]">২. অর্ডার প্রক্রিয়াকরণ ও ট্র্যাকিং</h3>
                <p>
                  অর্ডার কনফার্ম করার পর সাধারণত ২৪ ঘণ্টার মধ্যে কুরিয়ারে হস্তান্তর করা হয়। প্রাকৃতিক
                  দুর্যোগ বা সরকারি ছুটির কারণে ডেলিভারি সময়ে কিছুটা বিলম্ব হতে পারে।
                </p>
              </section>
            </>
          )}

          {/* Contact Footer Box */}
          <div className="mt-4 pt-4 border-t border-slate-200 bg-slate-50 rounded-xs p-3.5 space-y-1.5 text-xs">
            <div className="font-extrabold text-[#0B1E40]">
              যোগাযোগ (Contact &amp; Support) — {brandName}
            </div>
            <div className="flex items-start gap-2 text-slate-600">
              <MapPin className="w-3.5 h-3.5 text-[#F26522] shrink-0 mt-0.5" />
              <span>{safeAddress}</span>
            </div>
            {safePhoneHref && (
              <div className="flex items-center gap-2 text-slate-700">
                <Phone className="w-3.5 h-3.5 text-[#007562] shrink-0" />
                <a href={`tel:${safePhoneHref}`} className="font-mono font-bold hover:text-[#F26522]">
                  {safePhone}
                </a>
              </div>
            )}
            {safeEmail && (
              <div className="flex items-center gap-2 text-slate-700">
                <Mail className="w-3.5 h-3.5 text-[#007562] shrink-0" />
                <a href={`mailto:${safeEmail}`} className="font-bold hover:text-[#F26522] break-all">
                  {safeEmail}
                </a>
              </div>
            )}
            <p className="text-[11px] text-slate-400 pt-1">
              Last updated: {updatedYear} · © {updatedYear} {brandName}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
