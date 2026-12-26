import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  FileText,
  RotateCcw,
  Share2,
  ShieldCheck,
  Truck,
  X,
  ZoomIn,
} from 'lucide-react';
import { DEFAULT_SITE_SETTINGS } from '../../data/mockData';
import type {
  DeliveryArea,
  LandingPageConfig,
  Order,
  Product,
  SiteSettings,
} from '../../types';
import { trackFbContact, trackFbPurchase, trackFbViewContent } from '../../utils/facebookPixel';
import { formatBDT, sanitizePhoneForLink, sanitizePhoneForWhatsApp } from '../../utils/formatters';
import { addOrderFromCheckout } from '../../utils/ordersManager';
import { getLandingPageUrl, getProductAutoLandingUrl } from '../../utils/scaledStore';
import { trackLandingEvent } from '../../utils/trackingManager';
import { BrandLogo } from '../common/BrandLogo';
import { SafeImage } from '../common/SafeImage';
import { buildProductWhatsAppMessage } from '../common/WhatsAppButton';

interface LandingPageViewProps {
  config: LandingPageConfig;
  product: Product | undefined;
  allProducts?: Product[];
  settings: SiteSettings;
  customerToken?: string | null;
  standalone?: boolean;
  onBack: () => void;
  onOpenInvoice: (order: Order) => void;
  onSelectProduct?: (product: Product) => void;
}

function WhatsAppIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0012.04 2zm5.82 14.07c-.24.68-1.42 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.38-.14-.19-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.59-.36.79-.36.2 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.14.07.15.12.32.02.51-.1.19-.15.32-.29.49-.15.17-.31.38-.44.51-.15.15-.3.31-.13.6.17.29.76 1.25 1.63 2.02 1.12 1 2.06 1.31 2.35 1.45.29.15.46.12.63-.07.17-.19.73-.85.92-1.14.19-.29.39-.24.66-.15.27.1 1.71.81 2 .95.29.15.49.22.56.34.07.12.07.7-.17 1.38z" />
    </svg>
  );
}

const DEFAULT_COUNTDOWN_SECONDS = 20 * 3600 + 12 * 60 + 50;

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

const NO_AUTOFILL_INPUT_PROPS = {
  autoComplete: 'nope',
  autoCorrect: 'off',
  autoCapitalize: 'off',
  spellCheck: false,
  'data-lpignore': 'true',
  'data-1p-ignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
} as const;

export function LandingPageView({
  config,
  product,
  allProducts = [],
  settings,
  customerToken,
  standalone = false,
  onBack,
  onOpenInvoice,
}: LandingPageViewProps) {
  const showcaseRef = useRef<HTMLElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const sessionIdRef = useRef(`lp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  const visitLoggedSlugRef = useRef<string>('');
  const orderedRef = useRef(false);
  const exitLoggedRef = useRef(false);
  const [activeProductOverride, setActiveProductOverride] = useState<Product | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [village, setVillage] = useState('');
  const [thana, setThana] = useState('');
  const [district, setDistrict] = useState('');
  const [address, setAddress] = useState('');
  const [area, setArea] = useState<DeliveryArea>('dhaka');
  const [qty, setQty] = useState(1);
  const effectiveMainProduct = useMemo(
    () => product || allProducts.find((p) => p.id === config.productId),
    [product, allProducts, config.productId]
  );
  const displayProduct = activeProductOverride || effectiveMainProduct;
  const isUsingOverride = Boolean(
    activeProductOverride && activeProductOverride.id !== effectiveMainProduct?.id
  );
  const [selectedVariant, setSelectedVariant] = useState(
    () => displayProduct?.variants?.[0] || ''
  );
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [confirmed, setConfirmed] = useState<Order | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [remainingSeconds, setRemainingSeconds] = useState(() => {
    try {
      const key = `bt-lp-timer-${config.slug}`;
      const saved = sessionStorage.getItem(key);
      const endMs = saved ? Number(saved) : Date.now() + DEFAULT_COUNTDOWN_SECONDS * 1000;
      if (!saved) sessionStorage.setItem(key, String(endMs));
      const diff = Math.floor((endMs - Date.now()) / 1000);
      return diff > 0 ? diff : DEFAULT_COUNTDOWN_SECONDS;
    } catch {
      return DEFAULT_COUNTDOWN_SECONDS;
    }
  });

  useEffect(() => {
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev > 1 ? prev - 1 : DEFAULT_COUNTDOWN_SECONDS));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Track real landing page visits & exits (tab close / leaving without ordering)
  useEffect(() => {
    orderedRef.current = false;
    exitLoggedRef.current = false;
    if (visitLoggedSlugRef.current !== config.slug) {
      visitLoggedSlugRef.current = config.slug;
      trackLandingEvent({
        slug: config.slug,
        headline: config.headline,
        type: 'visit',
        sessionId: sessionIdRef.current,
      });
      trackFbViewContent({
        id: product?.id || config.productId,
        name: product?.name || config.headline,
        price: config.offerPrice,
        category: product?.category,
      });
    }

    const handlePageHide = () => {
      if (!orderedRef.current && !exitLoggedRef.current) {
        exitLoggedRef.current = true;
        trackLandingEvent({
          slug: config.slug,
          headline: config.headline,
          type: 'exit',
          sessionId: sessionIdRef.current,
        });
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [config.slug, config.headline]);

  const handleExitLanding = () => {
    if (!orderedRef.current && !exitLoggedRef.current) {
      exitLoggedRef.current = true;
      trackLandingEvent({
        slug: config.slug,
        headline: config.headline,
        type: 'exit',
        sessionId: sessionIdRef.current,
      });
    }
    onBack();
  };

  useEffect(() => {
    setActiveProductOverride(null);
  }, [config.id, config.slug]);

  useEffect(() => {
    setSelectedVariant(displayProduct?.variants?.[0] || '');
    setActiveImageIdx(0);
  }, [displayProduct?.id, displayProduct?.variants]);

  const galleryImages = useMemo(() => {
    const imgs: string[] = [];
    if (!isUsingOverride && config.mainImage && config.mainImage.trim()) {
      imgs.push(config.mainImage.trim());
    }
    if (displayProduct) {
      const base =
        displayProduct.gallery && displayProduct.gallery.length > 0
          ? displayProduct.gallery
          : [displayProduct.image];
      base.forEach((url) => {
        if (url && !imgs.includes(url)) imgs.push(url);
      });
    }
    return imgs;
  }, [displayProduct, config.mainImage, isUsingOverride]);

  const activeImage =
    galleryImages[activeImageIdx] ||
    (!isUsingOverride ? config.mainImage : '') ||
    displayProduct?.image ||
    '';

  const productDescription = (
    displayProduct?.description ||
    displayProduct?.descriptionEn ||
    (!isUsingOverride ? config.subheadline : '') ||
    ''
  ).trim();

  // Related products under the landing page:
  // ALWAYS auto-shows minimum 4 (up to 8) products from the same category without manual picking.
  const relatedProducts = useMemo(() => {
    if (!allProducts.length) return [];

    const mainId = effectiveMainProduct?.id || config.productId || '';
    const map = new Map(allProducts.map((p) => [p.id, p]));
    const result: Product[] = [];
    const seen = new Set<string>();
    if (mainId) seen.add(mainId);

    // 1. Keep any valid manually picked products first (preserving admin order)
    const pickedIds = (config.relatedProductIds || []).filter(Boolean);
    for (const id of pickedIds) {
      if (result.length >= 8) break;
      if (seen.has(id)) continue;
      const found = map.get(id);
      if (found) {
        seen.add(found.id);
        result.push(found);
      }
    }

    // Helper: newest-first sort by createdAt (falls back cleanly to existing catalog order)
    const sortNewestFirst = (list: Product[]) =>
      [...list].sort((a, b) => {
        const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
        const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
        if (Number.isFinite(tb) && Number.isFinite(ta) && tb !== ta) return tb - ta;
        return 0;
      });

    // 2. Auto-fill from same category up to 8 (guarantees 4–8 same-category products automatically)
    const targetCategory = (config.relatedCategory || effectiveMainProduct?.category || '')
      .trim()
      .toLowerCase();
    if (targetCategory && result.length < 8) {
      const sameCategory = sortNewestFirst(
        allProducts.filter(
          (p) => !seen.has(p.id) && (p.category || '').trim().toLowerCase() === targetCategory
        )
      );
      for (const p of sameCategory) {
        if (result.length >= 8) break;
        seen.add(p.id);
        result.push(p);
      }
    }

    // 3. If category has fewer than 4 other items, auto top-up to at least 4 (or catalog max)
    //    so the 4-column related row is always balanced locally and after going live
    if (result.length < 4) {
      const extras = sortNewestFirst(allProducts.filter((p) => !seen.has(p.id)));
      for (const p of extras) {
        if (result.length >= 4) break;
        seen.add(p.id);
        result.push(p);
      }
    }

    return result.slice(0, 8);
  }, [
    allProducts,
    config.productId,
    config.relatedProductIds,
    config.relatedCategory,
    effectiveMainProduct?.id,
    effectiveMainProduct?.category,
  ]);

  const hours = Math.floor(remainingSeconds / 3600);
  const minutes = Math.floor((remainingSeconds % 3600) / 60);
  const seconds = remainingSeconds % 60;

  const overrideDiscount =
    displayProduct?.discountPercent && displayProduct.discountPercent > 0
      ? displayProduct.discountPercent
      : 0;
  const effectiveRegularPrice = isUsingOverride
    ? displayProduct?.price || 0
    : config.regularPrice;
  const unitPrice = isUsingOverride
    ? overrideDiscount > 0
      ? Math.round((displayProduct?.price || 0) * (1 - overrideDiscount / 100))
      : displayProduct?.price || 0
    : config.offerPrice || product?.price || 0;
  const subtotal = unitPrice * qty;
  const effectiveDhakaCharge =
    typeof displayProduct?.dhakaDeliveryCharge === 'number'
      ? Math.max(0, displayProduct.dhakaDeliveryCharge)
      : subtotal >= settings.freeDeliveryThreshold
        ? 0
        : settings.dhakaDeliveryCharge;
  const effectiveOutsideCharge =
    typeof displayProduct?.outsideDeliveryCharge === 'number'
      ? Math.max(0, displayProduct.outsideDeliveryCharge)
      : subtotal >= settings.freeDeliveryThreshold
        ? 0
        : settings.outsideDeliveryCharge;
  const deliveryCharge = area === 'dhaka' ? effectiveDhakaCharge : effectiveOutsideCharge;
  const total = subtotal + deliveryCharge;
  const saveAmount = Math.max(0, (effectiveRegularPrice - unitPrice) * qty);
  const baseShareUrl =
    (isUsingOverride || config.id.startsWith('auto-lp-')) && displayProduct?.sku
      ? getProductAutoLandingUrl(displayProduct.sku)
      : getLandingPageUrl(config.slug);
  const shareUrl =
    activeImageIdx > 0 ? `${baseShareUrl}&img=${activeImageIdx}` : baseShareUrl;

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setCopiedLink(false);
    }
  };

  const focusOrderForm = () => {
    formRef.current?.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    nameInputRef.current?.focus();
  };

  const handleOrderRelatedHere = (rp: Product) => {
    setActiveProductOverride(product && rp.id === product.id ? null : rp);
    setConfirmed(null);
    setQty(1);
    setActiveImageIdx(0);
    setSelectedVariant(rp.variants?.[0] || '');
    showcaseRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
    nameInputRef.current?.focus();
  };

  const handleResetToMainOffer = () => {
    setActiveProductOverride(null);
    setConfirmed(null);
    setQty(1);
    setActiveImageIdx(0);
    setSelectedVariant(product?.variants?.[0] || '');
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim() || !village.trim() || !thana.trim() || !district.trim()) return;
    const composedAddress = [
      `গ্রাম: ${village.trim()}`,
      `থানা: ${thana.trim()}`,
      `জেলা: ${district.trim()}`,
      address.trim() ? `বিস্তারিত: ${address.trim()}` : '',
    ]
      .filter(Boolean)
      .join(', ');
    const created = addOrderFromCheckout({
      customerName: name.trim(),
      customerPhone: phone.trim(),
      address: composedAddress,
      city: district.trim() || (area === 'dhaka' ? 'DHAKA' : 'OUTSIDE DHAKA'),
      deliveryArea: area,
      paymentMethod: 'cod',
      discountAmount: saveAmount,
      subtotal,
      deliveryCharge,
      total,
      note: `[LP: ${config.slug}${isUsingOverride && displayProduct ? ` · ITEM: ${displayProduct.sku}` : ''}]`,
      items: [
        {
          productId: displayProduct?.id || config.productId,
          sku: displayProduct?.sku || 'LP-OFFER',
          name: displayProduct?.name || config.headline,
          variant: selectedVariant || undefined,
          price: unitPrice,
          quantity: qty,
          image: activeImage,
        },
      ],
    }, customerToken);
    orderedRef.current = true;
    trackLandingEvent({
      slug: config.slug,
      headline: config.headline,
      type: 'order',
      amount: total,
      sessionId: sessionIdRef.current,
    });
    trackFbPurchase({
      orderId: created.id,
      total: created.total,
      items: created.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      })),
    });
    setConfirmed(created);
  };

  const handleNewOrder = () => {
    setConfirmed(null);
    setQty(1);
    setTimeout(() => nameInputRef.current?.focus(), 80);
  };

  return (
    <div className="w-full min-h-screen bg-[#F7F7F7] pb-20 md:pb-8">
      {/* Top Brand Header — Always shows website name & logo (both standalone and storefront mode) */}
      <header className="w-full bg-white border-b border-gray-200 px-3 sm:px-6 py-2.5 shadow-2xs">
        <div className="w-full max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleExitLanding}
            className="cursor-pointer focus:outline-none text-left"
            aria-label={settings.siteName}
          >
            <BrandLogo
              name={settings.siteName}
              logoUrl={settings.logoUrl}
              tagline={settings.tagline}
              variant="dark"
              size="md"
            />
          </button>

          {!standalone ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExitLanding}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-gray-300 rounded-xs text-[11px] font-extrabold text-[#0B1E40] hover:border-[#008000] hover:text-[#008000] cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>BACK TO STORE</span>
              </button>
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-gray-300 rounded-xs text-[11px] font-extrabold text-[#008000] hover:bg-[#008000] hover:text-white transition-colors cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'LINK COPIED!' : 'COPY OFFER LINK'}</span>
              </button>
            </div>
          ) : (
            <a
              href={`tel:${sanitizePhoneForLink(settings.phone)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-[#ECFDF5] border border-[#008000]/30 text-[11px] font-mono font-black text-[#008000] hover:bg-[#008000] hover:text-white transition-colors"
            >
              <span>HELPLINE: {settings.phone}</span>
            </a>
          )}
        </div>
      </header>

      {/* COMPACT GREEN CAMPAIGN BAR — Keeps Product Front & Center Above the Fold */}
      <section className="w-full bg-[#008000] text-white shadow-sm">
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 py-2 sm:py-3 flex flex-col sm:flex-row items-center justify-between gap-1.5 sm:gap-4">
          {/* Headline + Price */}
          <div className="min-w-0 text-center sm:text-left">
            <h1 className="text-[15px] sm:text-xl font-black leading-tight tracking-tight text-white line-clamp-1">
              {config.headline}
            </h1>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2.5 gap-y-0.5 text-[11px] sm:text-xs font-bold mt-0.5">
              {effectiveRegularPrice > unitPrice && (
                <span className="text-white/75 line-through tabular-nums">
                  {formatBDT(effectiveRegularPrice)}
                </span>
              )}
              <span className="text-[#FFE600] font-black text-sm sm:text-base tabular-nums">
                অফার মূল্য: {formatBDT(unitPrice)}
              </span>
              {config.badgeText && (
                <span className="hidden md:inline-block px-2 py-0.5 bg-white/15 border border-white/25 rounded-xs text-[10px] font-extrabold text-[#FFF3B0]">
                  {config.badgeText}
                </span>
              )}
            </div>
          </div>

          {/* Right: Compact Countdown Timer + Instant Order CTA + Close X */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div
              className="flex items-center gap-1"
              aria-label="Offer countdown timer"
            >
              {[
                { value: pad2(hours), label: 'H' },
                { value: pad2(minutes), label: 'M' },
                { value: pad2(seconds), label: 'S' },
              ].map((unit, idx) => (
                <div key={unit.label} className="flex items-center gap-1">
                  <div className="w-9 h-8 sm:w-11 sm:h-10 bg-[#1B8E1B] border border-white/30 rounded-xs flex flex-col items-center justify-center leading-none">
                    <span className="text-xs sm:text-base font-black tabular-nums">
                      {unit.value}
                    </span>
                    <span className="text-[7px] sm:text-[8px] font-bold text-white/85 mt-0.5">
                      {unit.label}
                    </span>
                  </div>
                  {idx < 2 && <span className="text-xs sm:text-sm font-black text-white/80">:</span>}
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={focusOrderForm}
              className="px-3.5 sm:px-5 h-8 sm:h-10 bg-[#FF9800] hover:bg-[#E68900] text-white font-black text-xs sm:text-sm rounded-xs shadow-md transition-colors whitespace-nowrap cursor-pointer"
            >
              অর্ডার করুন
            </button>

            <button
              type="button"
              onClick={handleExitLanding}
              aria-label="EXIT LANDING PAGE"
              title="CLOSE / BACK TO STORE"
              className="w-8 h-8 sm:w-10 sm:h-10 bg-white/15 hover:bg-red-600 border border-white/40 text-white rounded-xs flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={2.8} />
            </button>
          </div>
        </div>
      </section>

      {/* MAIN ABOVE-THE-FOLD SHOWCASE: Compact Mobile Product + Instant 1-Page Fast Order Form */}
      <section ref={showcaseRef} className="w-full px-2.5 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-4 scroll-mt-2">
        <div className="w-full max-w-6xl mx-auto">
          <div className="relative bg-white border-[3px] border-[#F59E0B] rounded-xs p-2.5 sm:p-5 shadow-sm">
            {/* Compact Overlapping Green WhatsApp Support Button */}
            <div className="flex justify-center -mt-5 sm:-mt-7 mb-2 sm:mb-3 relative z-10">
              <a
                href={`https://wa.me/${sanitizePhoneForWhatsApp(settings.whatsapp)}?text=${encodeURIComponent(
                  buildProductWhatsAppMessage({
                    name: displayProduct?.name || config.headline,
                    sku: displayProduct?.sku,
                    postId: displayProduct?.postId,
                    variant: selectedVariant || undefined,
                    quantity: qty,
                    priceText: formatBDT(total),
                    productUrl: shareUrl,
                    imageUrl: activeImage || displayProduct?.image,
                  })
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 sm:gap-2 px-4 sm:px-5 py-1 sm:py-1.5 bg-[#008A00] hover:bg-[#007000] text-white font-black text-[11px] sm:text-xs rounded-xs shadow-md transition-colors"
              >
                <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                <span>প্রয়োজনে হোয়াটসঅ্যাপ করুন</span>
              </a>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-7 items-start">
              {/* LEFT: Primary Product Showcase — Compact Horizontal Row on Mobile, Full Square on Desktop */}
              <div className="lg:col-span-6 space-y-2 lg:space-y-3">
                <div className="flex flex-row lg:flex-col items-start gap-3 lg:gap-3">
                  <button
                    type="button"
                    onClick={() => setZoomOpen(true)}
                    aria-label="ছবি বড় করে দেখুন"
                    className="relative group shrink-0 w-[116px] h-[116px] sm:w-[156px] sm:h-[156px] lg:w-full lg:h-auto lg:aspect-square bg-white border border-gray-200 rounded-xs overflow-hidden p-1.5 lg:p-2 flex items-center justify-center cursor-zoom-in"
                  >
                    <SafeImage
                      src={activeImage}
                      alt={displayProduct?.name || config.headline}
                      eager
                      className="w-full h-full object-contain"
                    />
                    <span className="lg:hidden absolute bottom-1 right-1 px-1.5 py-0.5 rounded-xs bg-[#0B1E40]/75 text-white text-[9px] font-bold inline-flex items-center gap-0.5 leading-none">
                      <ZoomIn className="w-2.5 h-2.5" />
                      <span>বড় করুন</span>
                    </span>
                  </button>

                  {/* Mobile-only compact title + price + thumbnails right beside the photo */}
                  <div className="flex-1 min-w-0 lg:hidden space-y-1.5">
                    <h2 className="normal-case text-[13.5px] sm:text-base font-black text-[#0B1E40] leading-snug line-clamp-2">
                      {displayProduct?.name || config.headline}
                    </h2>

                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-[15px] sm:text-lg font-black text-[#E65100] tabular-nums">
                        {formatBDT(unitPrice)}
                      </span>
                      {effectiveRegularPrice > unitPrice && (
                        <span className="text-[11px] font-bold text-gray-400 line-through tabular-nums">
                          {formatBDT(effectiveRegularPrice)}
                        </span>
                      )}
                    </div>

                    {galleryImages.length > 1 && (
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        {galleryImages.map((img, idx) => (
                          <button
                            key={`mob-${idx}-${img.slice(-12)}`}
                            type="button"
                            onClick={() => setActiveImageIdx(idx)}
                            className={`w-9 h-9 sm:w-11 sm:h-11 rounded-xs overflow-hidden border-2 bg-white p-0.5 cursor-pointer transition-all ${
                              idx === activeImageIdx
                                ? 'border-[#008000] shadow-xs'
                                : 'border-gray-200 opacity-85'
                            }`}
                          >
                            <SafeImage
                              src={img}
                              alt={`OPTION ${idx + 1}`}
                              className="w-full h-full object-contain"
                            />
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="text-[10.5px] font-extrabold text-[#008000] leading-tight pt-0.5">
                      নিচে আপনার নাম, মোবাইল ও ঠিকানা দিন ↓
                    </div>
                  </div>
                </div>

                {/* Desktop gallery thumbnails */}
                {galleryImages.length > 1 && (
                  <div className="hidden lg:flex items-center gap-2 flex-wrap">
                    {galleryImages.map((img, idx) => (
                      <button
                        key={`${idx}-${img.slice(-12)}`}
                        type="button"
                        onClick={() => setActiveImageIdx(idx)}
                        className={`w-20 h-20 rounded-xs overflow-hidden border-2 bg-white p-0.5 cursor-pointer transition-all ${
                          idx === activeImageIdx
                            ? 'border-[#008000] shadow-xs'
                            : 'border-gray-200 opacity-85 hover:opacity-100 hover:border-[#F59E0B]'
                        }`}
                      >
                        <SafeImage
                          src={img}
                          alt={`OPTION ${idx + 1}`}
                          className="w-full h-full object-contain"
                        />
                      </button>
                    ))}
                  </div>
                )}

                {/* Desktop title + variants */}
                <div className="hidden lg:block pt-1 space-y-2.5">
                  <h2 className="normal-case text-xl font-black text-[#0B1E40] leading-snug">
                    {displayProduct?.name || config.headline}
                  </h2>

                  {displayProduct?.variants && displayProduct.variants.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-extrabold text-[#0B1E40]">
                        সাইজ / ভ্যারিয়েন্ট নির্বাচন করুন:
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {displayProduct.variants.map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => setSelectedVariant(v)}
                            className={`normal-case px-3 py-1.5 text-[11px] font-extrabold border-2 rounded-xs cursor-pointer transition-colors ${
                              selectedVariant === v
                                ? 'bg-[#008000] text-white border-[#008000]'
                                : 'bg-white text-[#0B1E40] border-gray-300 hover:border-[#FF9800]'
                            }`}
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* RIGHT: Instant Fast-Track Cash on Delivery Order Form */}
              <div
                ref={formRef}
                className="lg:col-span-6 bg-[#FAFAFA] border-2 border-[#008000] rounded-xs p-3 sm:p-5 scroll-mt-16"
              >
                {confirmed ? (
                  <div className="text-center py-8 space-y-4">
                    <CheckCircle2 className="w-14 h-14 text-[#008000] mx-auto" />
                    <div className="space-y-1">
                      <h2 className="text-xl sm:text-2xl font-black text-[#0B1E40]">
                        আপনার অর্ডার কনফার্ম হয়েছে!
                      </h2>
                      <p className="text-xs sm:text-sm font-bold text-gray-600">
                        ORDER ID:{' '}
                        <strong className="font-mono text-[#008000]">{confirmed.id}</strong> · মোট:{' '}
                        <strong className="text-[#E65100] tabular-nums">
                          {formatBDT(confirmed.total)}
                        </strong>
                      </p>
                      <p className="text-xs text-gray-500">
                        আমাদের প্রতিনিধি শীঘ্রই{' '}
                        <strong className="font-mono text-[#0B1E40]">
                          {confirmed.customerPhone}
                        </strong>{' '}
                        নম্বরে কল করবেন।
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => onOpenInvoice(confirmed)}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#008000] hover:bg-[#006B00] text-white rounded-xs text-xs font-black cursor-pointer"
                      >
                        <FileText className="w-4 h-4" />
                        <span>PRINT INVOICE</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleNewOrder}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-white border-2 border-gray-300 hover:border-[#008000] rounded-xs text-xs font-extrabold text-[#0B1E40] cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>আরেকটি অর্ডার করুন</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <form
                    onSubmit={handleSubmit}
                    autoComplete="off"
                    data-form-type="other"
                    className="space-y-2.5 sm:space-y-3"
                  >
                    <div className="pb-2 sm:pb-2.5 border-b border-gray-200 flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-[15px] sm:text-lg font-black text-[#6B1D2C] leading-snug">
                          দ্রুত অর্ডার কনফার্ম করুন
                        </h2>
                        <p className="text-[11px] font-bold text-gray-600">
                          নিচে নাম, মোবাইল ও ঠিকানা লিখুন — হাতে পেয়ে টাকা দিন।
                        </p>
                      </div>
                      <a
                        href={`https://wa.me/${sanitizePhoneForWhatsApp(settings.whatsapp)}?text=${encodeURIComponent(
                          buildProductWhatsAppMessage({
                            name: displayProduct?.name || config.headline,
                            sku: displayProduct?.sku,
                            postId: displayProduct?.postId,
                            variant: selectedVariant || undefined,
                            quantity: qty,
                            priceText: formatBDT(total),
                            productUrl: shareUrl,
                            imageUrl: activeImage || displayProduct?.image,
                          })
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#16A34A] bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xs text-[11px] font-black transition-colors shadow-2xs"
                      >
                        <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>WHATSAPP</span>
                      </a>
                    </div>

                    {isUsingOverride && displayProduct && (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2 bg-[#FFF7ED] border border-[#F59E0B] rounded-xs text-[11px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-8 h-8 bg-white border border-[#F59E0B]/40 p-0.5 rounded-xs shrink-0 flex items-center justify-center">
                            <SafeImage
                              src={displayProduct.image}
                              alt={displayProduct.name}
                              className="w-full h-full object-contain"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="font-black text-[#9A3412] truncate">
                              {displayProduct.name}
                            </div>
                            <div className="text-[10px] font-bold text-[#008000]">
                              মূল্য: {formatBDT(unitPrice)}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleResetToMainOffer}
                          className="shrink-0 px-2 py-1 bg-white border border-[#F59E0B] hover:bg-[#F59E0B] hover:text-white text-[#9A3412] text-[10px] font-extrabold rounded-xs cursor-pointer transition-colors"
                        >
                          মূল অফারে ফিরুন
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5">
                      <div>
                        <label className="block text-[11px] font-extrabold text-[#0B1E40] mb-0.5 sm:mb-1">
                          আপনার নাম *
                        </label>
                        <input
                          ref={nameInputRef}
                          type="text"
                          name="lp_fld_1"
                          required
                          enterKeyHint="next"
                          {...NO_AUTOFILL_INPUT_PROPS}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="পূর্ণ নাম লিখুন / Full Name"
                          className="normal-case w-full h-9 sm:h-10 px-3 bg-white border border-gray-300 rounded-xs text-xs font-semibold focus:border-[#008000] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-extrabold text-[#0B1E40] mb-0.5 sm:mb-1">
                          মোবাইল নম্বর *
                        </label>
                        <input
                          type="text"
                          name="lp_fld_2"
                          required
                          inputMode="numeric"
                          enterKeyHint="next"
                          {...NO_AUTOFILL_INPUT_PROPS}
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="01XXXXXXXXX"
                          className="normal-case w-full h-9 sm:h-10 px-3 bg-white border border-gray-300 rounded-xs text-xs font-mono font-bold focus:border-[#008000] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5 sm:space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="text-[11px] font-extrabold text-[#0B1E40]">
                          ঠিকানা (গ্রাম, থানা, জেলা) *
                        </span>
                        <span className="text-[10px] font-bold text-[#008000] normal-case">
                          বাংলা বা ইংরেজিতে লিখতে পারবেন
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10.5px] font-bold text-[#0B1E40] mb-0.5 normal-case">
                            গ্রাম / এলাকা *
                          </label>
                          <input
                            type="text"
                            name="lp_fld_3"
                            required
                            enterKeyHint="next"
                            {...NO_AUTOFILL_INPUT_PROPS}
                            value={village}
                            onChange={(e) => setVillage(e.target.value)}
                            placeholder="গ্রামের নাম"
                            className="normal-case w-full h-9 px-2.5 bg-white border border-gray-300 rounded-xs text-xs font-semibold focus:border-[#008000] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-bold text-[#0B1E40] mb-0.5 normal-case">
                            থানা / উপজেলা *
                          </label>
                          <input
                            type="text"
                            name="lp_fld_4"
                            required
                            enterKeyHint="next"
                            {...NO_AUTOFILL_INPUT_PROPS}
                            value={thana}
                            onChange={(e) => setThana(e.target.value)}
                            placeholder="থানার নাম"
                            className="normal-case w-full h-9 px-2.5 bg-white border border-gray-300 rounded-xs text-xs font-semibold focus:border-[#008000] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-bold text-[#0B1E40] mb-0.5 normal-case">
                            জেলা *
                          </label>
                          <input
                            type="text"
                            name="lp_fld_5"
                            required
                            enterKeyHint="next"
                            {...NO_AUTOFILL_INPUT_PROPS}
                            value={district}
                            onChange={(e) => setDistrict(e.target.value)}
                            placeholder="জেলার নাম"
                            className="normal-case w-full h-9 px-2.5 bg-white border border-gray-300 rounded-xs text-xs font-semibold focus:border-[#008000] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] font-bold text-[#0B1E40] mb-0.5 normal-case">
                          <span>আরো বিস্তারিত লিখতে চাইলে এখানে লিখুন (ঐচ্ছিক / Optional)</span>
                          <span className="text-[10px] font-semibold text-gray-500">
                            বাংলায় / English
                          </span>
                        </label>
                        <textarea
                          rows={2}
                          name="lp_fld_6"
                          enterKeyHint="done"
                          {...NO_AUTOFILL_INPUT_PROPS}
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="বাসা/বাড়ি নং, রোড, বাজার বা পরিচিত স্থান (বাংলা বা ইংরেজি)"
                          className="normal-case w-full px-3 py-1.5 bg-white border border-gray-300 rounded-xs text-xs font-semibold focus:border-[#008000] focus:outline-none resize-none"
                        />
                      </div>
                    </div>

                    {displayProduct?.variants && displayProduct.variants.length > 0 && (
                      <div>
                        <div className="text-[11px] font-extrabold text-[#0B1E40] mb-1.5">
                          সাইজ / কালার:
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {displayProduct.variants.map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() => setSelectedVariant(v)}
                              className={`normal-case px-3 py-1.5 text-[11px] font-extrabold border-2 rounded-xs cursor-pointer transition-colors ${
                                selectedVariant === v
                                  ? 'bg-[#008000] text-white border-[#008000]'
                                  : 'bg-white text-[#0B1E40] border-gray-300 hover:border-[#FF9800]'
                              }`}
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 sm:gap-2 items-end">
                      <div className="sm:col-span-4">
                        <label className="block text-[11px] font-extrabold text-[#0B1E40] mb-1">
                          পরিমাণ
                        </label>
                        <div className="flex items-center h-11 bg-white border border-gray-300 rounded-xs overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setQty((q) => Math.max(1, q - 1))}
                            className="w-10 h-full bg-gray-100 hover:bg-gray-200 font-black text-base cursor-pointer"
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={50}
                            value={qty}
                            onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
                            className="flex-1 w-0 h-full text-center font-mono font-black text-sm focus:outline-none tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => setQty((q) => Math.min(50, q + 1))}
                            className="w-10 h-full bg-gray-100 hover:bg-gray-200 font-black text-base cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div className="sm:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => setArea('dhaka')}
                          className={`px-2.5 py-1.5 border-2 rounded-xs font-extrabold cursor-pointer leading-tight flex flex-col items-start justify-center text-left ${
                            area === 'dhaka'
                              ? 'border-[#008000] bg-[#ECFDF5] text-[#065F46]'
                              : 'border-gray-200 bg-white text-gray-700'
                          }`}
                        >
                          <span className="w-full flex items-center justify-between gap-2 leading-tight">
                            <span className="text-[11px] font-extrabold whitespace-nowrap">ঢাকার ভিতরে</span>
                            <span className="font-mono text-[11px] font-black normal-case tabular-nums whitespace-nowrap">
                              {effectiveDhakaCharge === 0 ? 'ফ্রি' : formatBDT(effectiveDhakaCharge)}
                            </span>
                          </span>
                          <span className="text-[9.5px] font-semibold opacity-90 mt-0.5 normal-case leading-[1.25]">
                            ডেলিভারি হতে সর্বোচ্চ ৭ দিন সময় লাগতে পারে, এর আগেও হতে পারে।
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setArea('outside')}
                          className={`px-2.5 py-1.5 border-2 rounded-xs font-extrabold cursor-pointer leading-tight flex flex-col items-start justify-center text-left ${
                            area === 'outside'
                              ? 'border-[#008000] bg-[#ECFDF5] text-[#065F46]'
                              : 'border-gray-200 bg-white text-gray-700'
                          }`}
                        >
                          <span className="w-full flex items-center justify-between gap-2 leading-tight">
                            <span className="text-[11px] font-extrabold whitespace-nowrap">ঢাকার বাইরে</span>
                            <span className="font-mono text-[11px] font-black normal-case tabular-nums whitespace-nowrap">
                              {effectiveOutsideCharge === 0 ? 'ফ্রি' : formatBDT(effectiveOutsideCharge)}
                            </span>
                          </span>
                          <span className="text-[9.5px] font-semibold opacity-90 mt-0.5 normal-case leading-[1.25]">
                            ডেলিভারি হতে সর্বোচ্চ ৭ দিন সময় লাগতে পারে, এর আগেও হতে পারে।
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="bg-white border border-gray-200 rounded-xs px-3.5 py-2.5 space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-gray-600 font-bold">মূল্য ({qty} পিস)</span>
                        <span className="font-extrabold tabular-nums">{formatBDT(subtotal)}</span>
                      </div>
                      {saveAmount > 0 && (
                        <div className="flex justify-between text-[#008000]">
                          <span className="font-bold">ডিসকাউন্ট সেভ</span>
                          <span className="font-extrabold tabular-nums">
                            −{formatBDT(saveAmount)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span className="text-gray-600 font-bold">ডেলিভারি চার্জ</span>
                        <span className="font-extrabold tabular-nums">
                          {deliveryCharge === 0 ? 'ফ্রি' : formatBDT(deliveryCharge)}
                        </span>
                      </div>
                      <div className="flex justify-between items-baseline text-sm sm:text-base font-black pt-1.5 border-t border-gray-200 text-[#E65100]">
                        <span>মোট পরিশোধযোগ্য</span>
                        <span className="tabular-nums">{formatBDT(total)}</span>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="w-full py-3.5 bg-[#FF9800] hover:bg-[#E68900] text-white font-black text-sm sm:text-base rounded-xs shadow-md transition-colors cursor-pointer"
                    >
                      অর্ডার কনফার্ম করুন · {formatBDT(total)}
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* Full Product Description — Directly Below Order Information */}
            <div className="mt-4 pt-4 border-t border-gray-200">
              <div className="bg-[#FAFAFA] border border-gray-200 rounded-xs p-3.5 sm:p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-200">
                  <h3 className="text-xs sm:text-sm font-black text-[#0B1E40]">
                    পণ্যের বিবরণ
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-bold text-gray-600">
                    {displayProduct?.sku && (
                      <span className="font-mono font-extrabold text-[#008000]">
                        SKU: {displayProduct.sku}
                      </span>
                    )}
                    {displayProduct?.unit && <span>ইউনিট: {displayProduct.unit}</span>}
                    {displayProduct?.material && <span>উপাদান: {displayProduct.material}</span>}
                    {displayProduct?.origin && <span>উৎস: {displayProduct.origin}</span>}
                  </div>
                </div>

                {productDescription ? (
                  <p className="normal-case text-xs sm:text-[13.5px] font-medium text-[#1E293B] leading-relaxed whitespace-pre-line break-words">
                    {productDescription}
                  </p>
                ) : (
                  <p className="normal-case text-xs font-medium text-gray-500">
                    এই পণ্যের বিস্তারিত বিবরণ শীঘ্রই যুক্ত করা হবে।
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2 text-[11px] sm:max-w-md pt-1">
                  <div className="p-2 rounded-xs bg-[#ECFDF5] border border-[#008000]/25 flex items-center gap-1.5 font-extrabold text-[#065F46]">
                    <Truck className="w-3.5 h-3.5 shrink-0" />
                    <span>সর্বোচ্চ ৭ দিন (আগেও হতে পারে)</span>
                  </div>
                  <div className="p-2 rounded-xs bg-[#FFF7ED] border border-[#F59E0B]/40 flex items-center gap-1.5 font-extrabold text-[#9A3412]">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>দেখে টাকা পরিশোধ</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Related Category Products Grid — 4 per row x 2 rows = 8 products */}
      {relatedProducts.length > 0 && (
        <section className="w-full px-3 sm:px-6 lg:px-8 pt-2 pb-4">
          <div className="w-full max-w-6xl mx-auto">
            <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b-2 border-[#008000]">
              <h2 className="text-sm sm:text-base font-black text-[#0B1E40]">
                {config.relatedCategory || effectiveMainProduct?.category
                  ? `${config.relatedCategory || effectiveMainProduct?.category} — আরও পণ্য`
                  : 'আরও জনপ্রিয় পণ্য'}
              </h2>
              <span className="text-[11px] font-extrabold text-[#008000]">
                {relatedProducts.length} ITEMS
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3.5">
              {relatedProducts.map((rp) => {
                const disc = rp.discountPercent && rp.discountPercent > 0 ? rp.discountPercent : 0;
                const finalP = disc > 0 ? Math.round(rp.price * (1 - disc / 100)) : rp.price;
                const isSelected = activeProductOverride?.id === rp.id;
                return (
                  <button
                    key={rp.id}
                    type="button"
                    onClick={() => handleOrderRelatedHere(rp)}
                    className={`group bg-white rounded-xs overflow-hidden text-left flex flex-col shadow-2xs hover:shadow-md transition-all cursor-pointer border-2 ${
                      isSelected
                        ? 'border-[#FF9800] ring-2 ring-[#FF9800]/25'
                        : 'border-gray-200 hover:border-[#008000]'
                    }`}
                  >
                    <div className="relative aspect-square w-full bg-white p-2 flex items-center justify-center overflow-hidden">
                      <SafeImage
                        src={rp.image}
                        alt={rp.name}
                        className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                      />
                      {disc > 0 && (
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 bg-[#F26522] text-white text-[10px] font-black rounded-xs leading-none">
                          -{disc}%
                        </span>
                      )}
                    </div>
                    <div className="p-2.5 flex-1 flex flex-col justify-between gap-1.5 border-t border-gray-100">
                      <div className="space-y-1">
                        <div className="text-[11.5px] sm:text-xs font-extrabold text-[#0B1E40] line-clamp-2 leading-snug">
                          {rp.name}
                        </div>
                        {rp.variants && rp.variants.length > 0 && (
                          <div className="text-[10px] font-bold text-gray-500 truncate">
                            সাইজ: {rp.variants.slice(0, 5).join(', ')}
                          </div>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-baseline gap-1.5 flex-wrap">
                          <span className="text-sm font-black text-[#E65100] tabular-nums">
                            {formatBDT(finalP)}
                          </span>
                          {disc > 0 && (
                            <span className="text-[10.5px] font-bold text-gray-400 line-through tabular-nums">
                              {formatBDT(rp.price)}
                            </span>
                          )}
                        </div>
                        <div
                          className={`w-full py-1.5 text-white text-[11px] font-black text-center rounded-xs transition-colors ${
                            isSelected ? 'bg-[#FF9800]' : 'bg-[#008000] group-hover:bg-[#FF9800]'
                          }`}
                        >
                          {isSelected ? 'সিলেক্টেড — উপরে অর্ডার করুন' : 'অর্ডার করুন'}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}


      {/* Minimal Footer with WhatsApp Support inside Standalone Landing Page */}
      <footer className="w-full pt-5 pb-2 px-4 text-center space-y-2.5">
        {sanitizePhoneForWhatsApp(
          settings.whatsapp || settings.phone || DEFAULT_SITE_SETTINGS.whatsapp
        ) && (
          <div>
            <a
              href={`https://wa.me/${sanitizePhoneForWhatsApp(
                settings.whatsapp || settings.phone || DEFAULT_SITE_SETTINGS.whatsapp
              )}?text=${encodeURIComponent(
                buildProductWhatsAppMessage({
                  name: displayProduct?.name || config.headline,
                  sku: displayProduct?.sku,
                  postId: displayProduct?.postId,
                  variant: selectedVariant || undefined,
                  quantity: qty,
                  priceText: formatBDT(total),
                  productUrl: shareUrl,
                  imageUrl: activeImage || displayProduct?.image,
                })
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackFbContact('WhatsAppLandingFooter')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#25D366] hover:bg-[#1EB857] text-white text-xs sm:text-sm font-extrabold shadow-md transition-colors normal-case"
            >
              <WhatsAppIcon className="w-4 h-4 shrink-0" />
              <span>WhatsApp-এ সরাসরি অর্ডার / কথা বলুন</span>
            </a>
          </div>
        )}
        <p className="text-[11px] font-semibold text-gray-500">
          © {new Date().getFullYear()} {settings.siteName} · HELPLINE:{' '}
          <a
            href={`tel:${sanitizePhoneForLink(settings.phone)}`}
            className="font-mono font-bold text-[#008000] hover:underline"
          >
            {settings.phone}
          </a>
        </p>
      </footer>

      {/* Sticky Mobile Bottom Order CTA */}
      {!confirmed && (
        <div className="fixed bottom-0 left-0 right-0 z-30 md:hidden bg-white border-t-2 border-[#008000] px-3 py-2 shadow-lg flex items-center justify-between gap-2 transform-gpu">
          <div className="leading-tight shrink-0">
            <div className="text-[10px] font-bold text-gray-500">মোট মূল্য</div>
            <div className="text-base font-black text-[#E65100] tabular-nums">{formatBDT(total)}</div>
          </div>
          {sanitizePhoneForWhatsApp(
            settings.whatsapp || settings.phone || DEFAULT_SITE_SETTINGS.whatsapp
          ) && (
            <a
              href={`https://wa.me/${sanitizePhoneForWhatsApp(
                settings.whatsapp || settings.phone || DEFAULT_SITE_SETTINGS.whatsapp
              )}?text=${encodeURIComponent(
                buildProductWhatsAppMessage({
                  name: displayProduct?.name || config.headline,
                  sku: displayProduct?.sku,
                  postId: displayProduct?.postId,
                  variant: selectedVariant || undefined,
                  quantity: qty,
                  priceText: formatBDT(total),
                  productUrl: shareUrl,
                  imageUrl: activeImage || displayProduct?.image,
                })
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackFbContact('WhatsAppLandingSticky')}
              aria-label="WhatsApp-এ অর্ডার করুন"
              className="h-10 w-10 shrink-0 rounded-xs bg-[#25D366] hover:bg-[#1EB857] text-white flex items-center justify-center shadow-md"
            >
              <WhatsAppIcon className="w-5 h-5" />
            </a>
          )}
          <button
            type="button"
            onClick={focusOrderForm}
            className="flex-1 max-w-[190px] h-10 bg-[#FF9800] hover:bg-[#E68900] text-white text-xs font-black rounded-xs shadow-md cursor-pointer"
          >
            অর্ডার করতে চাই (COD)
          </button>
        </div>
      )}

      {zoomOpen && activeImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="পণ্যের বড় ছবি"
          onClick={() => setZoomOpen(false)}
          className="fixed inset-0 z-50 bg-black/80 p-4 flex flex-col items-center justify-center gap-3"
        >
          <button
            type="button"
            onClick={() => setZoomOpen(false)}
            aria-label="বন্ধ করুন"
            className="self-end w-10 h-10 rounded-full bg-white text-[#0B1E40] flex items-center justify-center shadow-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[75vh] bg-white rounded-xs p-2 flex items-center justify-center overflow-hidden shadow-2xl"
          >
            <SafeImage
              src={activeImage}
              alt={displayProduct?.name || config.headline}
              className="w-full h-full max-h-[70vh] object-contain"
            />
          </div>
          {galleryImages.length > 1 && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-2 flex-wrap justify-center"
            >
              {galleryImages.map((img, idx) => (
                <button
                  key={`zoom-${idx}-${img.slice(-12)}`}
                  type="button"
                  onClick={() => setActiveImageIdx(idx)}
                  className={`w-12 h-12 rounded-xs overflow-hidden border-2 bg-white p-0.5 cursor-pointer ${
                    idx === activeImageIdx ? 'border-[#FF9800]' : 'border-white/50 opacity-80'
                  }`}
                >
                  <SafeImage
                    src={img}
                    alt={`OPTION ${idx + 1}`}
                    className="w-full h-full object-contain"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
