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
import { DEFAULT_SITE_SETTINGS } from '../../defaults/mockData';
import type {
  DeliveryArea,
  LandingPageConfig,
  Order,
  Product,
  SiteSettings,
} from '../../types';
import { detectDeliveryAreaFromLocation } from '../../utils/deliveryArea';
import {
  trackFbContact,
  trackFbInitiateCheckout,
  trackFbPurchase,
  trackFbViewContent,
} from '../../utils/facebookPixel';
import {
  formatBDT,
  getBangladeshPhoneValidationError,
  getDiscountedPrice,
  isSetProductItem,
  normalizeBangladeshPhone,
  normalizeExternalUrl,
  parseProductVariants,
  sanitizePhoneForLink,
  sanitizePhoneForWhatsApp,
} from '../../utils/formatters';
import { addOrderFromCheckout } from '../../utils/ordersManager';
import { getLandingPageUrl, getProductAutoLandingUrl } from '../../utils/scaledStore';
import { trackLandingEvent } from '../../utils/trackingManager';
import { BrandLogo } from '../common/BrandLogo';
import { DistrictSelect } from '../common/DistrictSelect';
import { PolicyPageModal, type PolicyKey } from '../common/PolicyPageModal';
import { SafeImage } from '../common/SafeImage';
import { buildProductWhatsAppMessage } from '../common/WhatsAppButton';

interface LandingPageViewProps {
  config: LandingPageConfig;
  product: Product | undefined;
  allProducts?: Product[];
  settings: SiteSettings;
  customerToken?: string | null;
  standalone?: boolean;
  previewMode?: boolean;
  disableTracking?: boolean;
  onBack: () => void;
  onOpenInvoice: (order: Order) => void;
  onSelectProduct?: (product: Product) => void;
}

function safeHex(val: string | undefined, fallback: string): string {
  if (!val) return fallback;
  const trimmed = val.trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : fallback;
}

function isDarkHexColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.slice(0, 6);
  if (full.length !== 6) return false;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (![r, g, b].every((n) => Number.isFinite(n))) return false;
  return (r * 299 + g * 587 + b * 114) / 1000 < 140;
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
  previewMode = false,
  disableTracking = false,
  onBack,
  onOpenInvoice,
}: LandingPageViewProps) {
  const isTrackingBlocked = Boolean(previewMode || disableTracking);
  const showcaseRef = useRef<HTMLElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const villageInputRef = useRef<HTMLInputElement>(null);
  const thanaInputRef = useRef<HTMLInputElement>(null);
  const districtInputRef = useRef<HTMLInputElement>(null);
  const sessionIdRef = useRef(`lp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  const visitLoggedSlugRef = useRef<string>('');
  const orderedRef = useRef(false);
  const exitLoggedRef = useRef(false);
  const initiateCheckoutLoggedRef = useRef(false);
  const trackedViewKeysRef = useRef<Set<string>>(new Set());
  const submittingRef = useRef(false);
  const [formError, setFormError] = useState('');
  const [invalidField, setInvalidField] = useState<
    'name' | 'phone' | 'village' | 'thana' | 'district' | null
  >(null);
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
  const displayVariants = useMemo(() => {
    if (!isUsingOverride && Array.isArray(config.customVariants) && config.customVariants.length > 0) {
      const custom = parseProductVariants(config.customVariants);
      if (custom.length > 0) return custom;
    }
    const direct = parseProductVariants(displayProduct?.variants);
    if (direct.length > 0) return direct;
    const normTitle = (displayProduct?.name || '').trim().toLowerCase();
    if (!normTitle) return [];
    for (const p of allProducts) {
      if (p.id === displayProduct?.id) continue;
      if ((p.name || '').trim().toLowerCase() !== normTitle) continue;
      const siblingSizes = parseProductVariants(p.variants);
      if (siblingSizes.length > 0) return siblingSizes;
    }
    return [];
  }, [
    isUsingOverride,
    config.customVariants,
    displayProduct?.id,
    displayProduct?.name,
    displayProduct?.variants,
    allProducts,
  ]);
  const [selectedVariant, setSelectedVariant] = useState(
    () =>
      parseProductVariants(config.customVariants)[0] ||
      parseProductVariants(displayProduct?.variants)[0] ||
      ''
  );
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [cardVariants, setCardVariants] = useState<Record<string, string>>({});
  const [cardQtys, setCardQtys] = useState<Record<string, number>>({});
  const pendingVariantRef = useRef<string | null>(null);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [confirmed, setConfirmed] = useState<Order | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [activePolicy, setActivePolicy] = useState<PolicyKey | null>(null);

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
    if (isTrackingBlocked) return;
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
  }, [config.slug, config.headline, isTrackingBlocked]);

  const handleExitLanding = (e?: { preventDefault?: () => void; stopPropagation?: () => void }) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (!isTrackingBlocked && !orderedRef.current && !exitLoggedRef.current) {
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
    const pending = pendingVariantRef.current;
    pendingVariantRef.current = null;
    if (pending && displayVariants.includes(pending)) {
      setSelectedVariant(pending);
    } else {
      setSelectedVariant(displayVariants[0] || '');
    }
    setActiveImageIdx(0);
  }, [displayProduct?.id, displayVariants]);

  const galleryImages = useMemo(() => {
    const imgs: string[] = [];
    const hasCustomMain = Boolean(!isUsingOverride && config.mainImage && config.mainImage.trim());
    if (hasCustomMain) {
      imgs.push(config.mainImage!.trim());
    }
    if (displayProduct) {
      // Avoid duplicating the main product photo when config.mainImage already represents the exact same image
      // (e.g. static WebP snapshot URL vs Firestore base64 data URI).
      if (!hasCustomMain && displayProduct.image && !imgs.includes(displayProduct.image)) {
        imgs.push(displayProduct.image);
      }
      if (Array.isArray(displayProduct.gallery)) {
        displayProduct.gallery.forEach((url) => {
          if (url && url !== displayProduct.image && !imgs.includes(url)) {
            imgs.push(url);
          }
        });
      }
    }
    return imgs;
  }, [displayProduct, config.mainImage, isUsingOverride]);

  const orderImage =
    galleryImages[0] ||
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

  // Static variant/photo thumbnails below the main product image (NO auto-slider):
  // Customer stays on the exact product they clicked, with its own gallery + same-name color variants underneath.
  const showcaseSlides = useMemo(() => {
    const slides: { src: string; alt: string; productRef?: Product }[] = [];
    const seen = new Set<string>();
    const addSlide = (rawSrc: string | undefined, alt: string, productRef?: Product) => {
      const src = (rawSrc || '').trim();
      if (!src || seen.has(src)) return;
      seen.add(src);
      slides.push({ src, alt, productRef });
    };

    const mainTitle = (effectiveMainProduct?.name || config.headline || '').trim();
    const normMainTitle = mainTitle.toLowerCase();

    if (effectiveMainProduct || config.mainImage) {
      const mainImg = (config.mainImage || effectiveMainProduct?.image || '').trim();
      addSlide(mainImg, mainTitle, effectiveMainProduct);
      if (Array.isArray(effectiveMainProduct?.gallery)) {
        effectiveMainProduct.gallery.forEach((url, idx) => {
          if (url && url !== effectiveMainProduct.image) {
            addSlide(url, `${mainTitle} (${idx + 2})`);
          }
        });
      }
    }

    if (normMainTitle) {
      allProducts.forEach((rp) => {
        if (slides.length >= 24) return;
        if (effectiveMainProduct && rp.id === effectiveMainProduct.id) return;
        const rpTitle = (rp.name || '').trim().toLowerCase();
        if (rpTitle !== normMainTitle) return;
        addSlide(rp.image, rp.name, rp);
      });
    }

    // If user switched to a different-name override product from the bottom grid, show its own gallery
    if (isUsingOverride && displayProduct && (displayProduct.name || '').trim().toLowerCase() !== normMainTitle) {
      const overrideSlides: { src: string; alt: string; productRef?: Product }[] = [];
      const oSeen = new Set<string>();
      const pushO = (rawSrc: string | undefined, alt: string, productRef?: Product) => {
        const src = (rawSrc || '').trim();
        if (!src || oSeen.has(src)) return;
        oSeen.add(src);
        overrideSlides.push({ src, alt, productRef });
      };
      pushO(displayProduct.image, displayProduct.name, displayProduct);
      if (Array.isArray(displayProduct.gallery)) {
        displayProduct.gallery.forEach((url, idx) => {
          if (url && url !== displayProduct.image) {
            pushO(url, `${displayProduct.name} (${idx + 2})`);
          }
        });
      }
      return overrideSlides;
    }

    return slides;
  }, [effectiveMainProduct, config.mainImage, config.headline, allProducts, isUsingOverride, displayProduct]);

  const safeActiveImageIdx = useMemo(() => {
    if (showcaseSlides.length === 0) return 0;
    if (isUsingOverride && displayProduct) {
      const matchIdx = showcaseSlides.findIndex((s) => s.productRef?.id === displayProduct.id);
      if (matchIdx >= 0) return matchIdx;
    }
    return activeImageIdx < showcaseSlides.length ? activeImageIdx : 0;
  }, [showcaseSlides, isUsingOverride, displayProduct, activeImageIdx]);

  const activeSlide = showcaseSlides[safeActiveImageIdx] || null;
  const activeImage = activeSlide?.src || orderImage;

  const selectShowcaseSlide = (nextIdx: number) => {
    if (showcaseSlides.length === 0) return;
    const normalized =
      ((nextIdx % showcaseSlides.length) + showcaseSlides.length) % showcaseSlides.length;
    const target = showcaseSlides[normalized];
    if (target?.productRef) {
      const refProd = target.productRef;
      const isBackToMain = Boolean(effectiveMainProduct && refProd.id === effectiveMainProduct.id);
      let refSizes = parseProductVariants(refProd.variants);
      if (refSizes.length === 0) {
        const normTitle = (refProd.name || '').trim().toLowerCase();
        if (normTitle) {
          const sibling = allProducts.find(
            (p) =>
              p.id !== refProd.id &&
              (p.name || '').trim().toLowerCase() === normTitle &&
              parseProductVariants(p.variants).length > 0
          );
          if (sibling) refSizes = parseProductVariants(sibling.variants);
        }
      }
      pendingVariantRef.current = refSizes[0] || null;
      setActiveProductOverride(isBackToMain ? null : refProd);
      setSelectedVariant(refSizes[0] || '');
    }
    setActiveImageIdx(normalized);
  };

  const hours = Math.floor(remainingSeconds / 3600);
  const minutes = Math.floor((remainingSeconds % 3600) / 60);
  const seconds = remainingSeconds % 60;

  const hasManualLpCustomization = Boolean(
    config.headerBgColor ||
      config.headerTextColor ||
      config.topBarBgColor ||
      config.topBarTextColor ||
      config.pageBgColor ||
      config.cardBgColor ||
      config.cardBorderColor ||
      config.formBgColor ||
      config.formBorderColor ||
      config.buttonBgColor ||
      config.buttonTextColor ||
      config.accentColor ||
      (Array.isArray(config.customVariants) && config.customVariants.length > 0)
  );
  const useLiveProductPrice = Boolean(
    displayProduct &&
      displayProduct.price > 0 &&
      (isUsingOverride ||
        config.id.startsWith('auto-lp-') ||
        config.offerPrice <= 0 ||
        !hasManualLpCustomization)
  );
  const effectiveRegularPrice =
    useLiveProductPrice && displayProduct
      ? displayProduct.price
      : config.regularPrice || displayProduct?.price || 0;
  const unitPrice =
    useLiveProductPrice && displayProduct
      ? getDiscountedPrice(
          displayProduct.price,
          displayProduct.discountPercent,
          displayProduct.salePrice
        )
      : config.offerPrice || product?.price || 0;
  const effectiveDiscountPercent =
    effectiveRegularPrice > unitPrice && effectiveRegularPrice > 0
      ? Math.max(
          1,
          Math.min(
            90,
            Math.round(((effectiveRegularPrice - unitPrice) / effectiveRegularPrice) * 100)
          )
        )
      : 0;
  const effectiveBadgeText = (() => {
    const raw = (config.badgeText || '').trim();
    if (!raw) return effectiveDiscountPercent > 0 ? `${effectiveDiscountPercent}% SPECIAL DISCOUNT` : '';
    const isAutoDiscountBadge =
      /^\d+%\s*SPECIAL\s*DISCOUNT$/i.test(raw) || /^SPECIAL\s*OFFER$/i.test(raw);
    if (isAutoDiscountBadge) {
      return effectiveDiscountPercent > 0
        ? `${effectiveDiscountPercent}% SPECIAL DISCOUNT`
        : 'SPECIAL OFFER';
    }
    return raw;
  })();
  const subtotal = unitPrice * qty;

  // Fire ViewContent accurately for the active landing page product (including switched related products)
  const activeViewId = displayProduct?.id || config.productId;
  const activeViewName = displayProduct?.name || config.headline;
  const activeViewCategory = displayProduct?.category;
  useEffect(() => {
    if (isTrackingBlocked) return;
    const viewKey = `${config.slug}:${activeViewId}`;
    if (!activeViewId || trackedViewKeysRef.current.has(viewKey)) return;
    if (unitPrice <= 0) return;
    trackedViewKeysRef.current.add(viewKey);
    trackFbViewContent({
      id: activeViewId,
      name: activeViewName,
      price: unitPrice,
      category: activeViewCategory,
    });
  }, [config.slug, activeViewId, activeViewName, activeViewCategory, unitPrice, isTrackingBlocked]);

  const triggerInitiateCheckout = (
    override?: { productId: string; price: number; quantity: number }
  ) => {
    if (isTrackingBlocked) return;
    if (initiateCheckoutLoggedRef.current) return;
    const itemId = override?.productId || displayProduct?.id || config.productId;
    const itemQty = Math.max(1, override?.quantity ?? qty);
    const itemPrice = Math.max(0, Math.round(override?.price ?? unitPrice));
    if (!itemId || itemPrice <= 0) return;
    initiateCheckoutLoggedRef.current = true;
    trackFbInitiateCheckout({
      total: itemPrice * itemQty,
      items: [
        {
          productId: itemId,
          quantity: itemQty,
          price: itemPrice,
        },
      ],
    });
  };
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
    triggerInitiateCheckout();
    formRef.current?.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    nameInputRef.current?.focus();
  };

  const handleOrderRelatedHere = (rp: Product, chosenVariant?: string, chosenQty?: number) => {
    const rpSizes = parseProductVariants(rp.variants);
    const nextVariant = chosenVariant && rpSizes.includes(chosenVariant) ? chosenVariant : rpSizes[0] || '';
    const nextQty = chosenQty && chosenQty > 0 ? Math.min(50, chosenQty) : 1;
    const nextPrice = getDiscountedPrice(rp.price, rp.discountPercent, rp.salePrice);
    pendingVariantRef.current = nextVariant || null;
    initiateCheckoutLoggedRef.current = false;
    setActiveProductOverride(product && rp.id === product.id ? null : rp);
    setConfirmed(null);
    setQty(nextQty);
    setActiveImageIdx(0);
    setSelectedVariant(nextVariant);
    triggerInitiateCheckout({ productId: rp.id, price: nextPrice, quantity: nextQty });
    showcaseRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
    nameInputRef.current?.focus();
  };

  const handleResetToMainOffer = () => {
    const mainSizes = parseProductVariants(product?.variants);
    submittingRef.current = false;
    initiateCheckoutLoggedRef.current = false;
    setFormError('');
    setInvalidField(null);
    pendingVariantRef.current = mainSizes[0] || null;
    setActiveProductOverride(null);
    setConfirmed(null);
    setQty(1);
    setActiveImageIdx(0);
    setSelectedVariant(mainSizes[0] || '');
  };

  const focusInvalidInput = (
    field: 'name' | 'phone' | 'village' | 'thana' | 'district',
    message: string
  ) => {
    setInvalidField(field);
    setFormError(message);
    const refMap = {
      name: nameInputRef,
      phone: phoneInputRef,
      village: villageInputRef,
      thana: thanaInputRef,
      district: districtInputRef,
    };
    const el = refMap[field].current;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      try {
        el.focus({ preventScroll: true });
      } catch {
        el.focus();
      }
      window.setTimeout(() => {
        try {
          el.focus({ preventScroll: true });
        } catch {
          el.focus();
        }
      }, 220);
    }
  };

  const clearFieldError = (field: 'name' | 'phone' | 'village' | 'thana' | 'district') => {
    if (invalidField === field) {
      setInvalidField(null);
      setFormError('');
    } else if (formError) {
      setFormError('');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      setFormError('প্রিভিউ মোড — এখানে অর্ডার সাবমিট বা Facebook-এ ডেটা যাবে না।');
      return;
    }
    if (submittingRef.current || confirmed) return;
    setFormError('');
    setInvalidField(null);

    if (!name.trim()) {
      focusInvalidInput('name', 'অনুগ্রহ করে আপনার পূর্ণ নাম লিখুন।');
      return;
    }
    const phoneErr = getBangladeshPhoneValidationError(phone, 'মোবাইল নম্বর');
    if (phoneErr) {
      focusInvalidInput('phone', phoneErr);
      return;
    }
    if (!village.trim()) {
      focusInvalidInput('village', 'অনুগ্রহ করে আপনার গ্রাম / এলাকার নাম লিখুন।');
      return;
    }
    if (!thana.trim()) {
      focusInvalidInput('thana', 'অনুগ্রহ করে আপনার থানা / উপজেলার নাম লিখুন।');
      return;
    }
    if (!district.trim()) {
      focusInvalidInput('district', 'অনুগ্রহ করে আপনার জেলার নাম লিখুন।');
      return;
    }
    if (qty < 1 || total <= 0) {
      setFormError('অর্ডার সম্পন্ন করা যায়নি — পণ্যের পরিমাণ ও মূল্য যাচাই করুন।');
      return;
    }

    submittingRef.current = true;
    triggerInitiateCheckout();
    const normalizedPhone = normalizeBangladeshPhone(phone);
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
      customerPhone: normalizedPhone,
      address: composedAddress,
      city: district.trim() || (area === 'dhaka' ? 'DHAKA' : 'OUTSIDE DHAKA'),
      deliveryArea: area,
      paymentMethod: 'cod',
      discountAmount: 0,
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
          image: orderImage || activeImage,
        },
      ],
    }, customerToken);
    orderedRef.current = true;
    if (!isTrackingBlocked) {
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
        customerPhone: created.customerPhone,
        customerName: created.customerName,
        customerCity: created.city,
        contentName: created.items[0]?.name || config.headline,
        contentCategory: displayProduct?.category,
        items: created.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          price: item.price,
        })),
      });
    }
    setConfirmed(created);
  };

  const handleNewOrder = () => {
    submittingRef.current = false;
    initiateCheckoutLoggedRef.current = false;
    setFormError('');
    setConfirmed(null);
    setQty(1);
    setTimeout(() => nameInputRef.current?.focus(), 80);
  };

  const themePageBg = safeHex(config.pageBgColor, '#F7F7F7');
  const themeHeaderBg = safeHex(config.headerBgColor, '#FFFFFF');
  const themeHeaderText = safeHex(config.headerTextColor, '#0B1E40');
  const themeHeaderIsDark = isDarkHexColor(themeHeaderBg);
  const themeTopBarBg = safeHex(config.topBarBgColor, '#008000');
  const themeTopBarText = safeHex(config.topBarTextColor, '#FFFFFF');
  const themeCardBg = safeHex(config.cardBgColor, '#FFFFFF');
  const themeCardBorder = safeHex(config.cardBorderColor, '#F59E0B');
  const themeFormBg = safeHex(config.formBgColor, '#FAFAFA');
  const themeFormBorder = safeHex(config.formBorderColor, '#008000');
  const themeButtonBg = safeHex(config.buttonBgColor, '#FF9800');
  const themeButtonText = safeHex(config.buttonTextColor, '#FFFFFF');
  const themeAccent = safeHex(config.accentColor, '#E65100');
  const rawCta = (config.ctaText || '').trim();
  const isDefaultGenericCta =
    !rawCta ||
    rawCta === 'ORDER NOW' ||
    rawCta === 'ORDER NOW — CASH ON DELIVERY' ||
    rawCta === 'অর্ডার করুন — CASH ON DELIVERY';
  const submitButtonLabel = isDefaultGenericCta ? 'অর্ডার কনফার্ম করুন' : rawCta;

  return (
    <div
      className={`w-full ${previewMode ? 'min-h-full pb-8' : 'min-h-screen pb-20 md:pb-8'}`}
      style={{ backgroundColor: themePageBg }}
    >
      {/* Top Brand Header — Always shows website name & logo (both standalone and storefront mode) */}
      <header
        className="w-full border-b px-3 sm:px-6 py-2.5 shadow-2xs"
        style={{
          backgroundColor: themeHeaderBg,
          borderColor: themeHeaderIsDark ? 'rgba(255,255,255,0.16)' : '#E5E7EB',
          color: themeHeaderText,
        }}
      >
        <div className="w-full max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            data-landing-back="true"
            onClick={handleExitLanding}
            className="cursor-pointer focus:outline-none text-left"
            aria-label={settings.siteName}
          >
            <BrandLogo
              name={settings.siteName}
              logoUrl={settings.logoUrl}
              tagline={settings.tagline}
              variant={themeHeaderIsDark ? 'light' : 'dark'}
              size="md"
            />
          </button>

          {!standalone ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-landing-back="true"
                onClick={handleExitLanding}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border rounded-xs text-[11px] font-extrabold cursor-pointer transition-colors"
                style={{
                  color: themeHeaderText,
                  borderColor: themeHeaderIsDark ? 'rgba(255,255,255,0.35)' : '#D1D5DB',
                }}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>BACK TO STORE</span>
              </button>
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border rounded-xs text-[11px] font-extrabold transition-colors cursor-pointer"
                style={{
                  color: themeHeaderIsDark ? themeHeaderText : themeTopBarBg,
                  borderColor: themeHeaderIsDark ? 'rgba(255,255,255,0.35)' : '#D1D5DB',
                }}
              >
                {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'LINK COPIED!' : 'COPY OFFER LINK'}</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-landing-back="true"
                onClick={handleExitLanding}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs border text-[11px] font-extrabold cursor-pointer transition-colors"
                style={{
                  backgroundColor: themeHeaderIsDark ? 'rgba(255,255,255,0.1)' : '#FFFFFF',
                  color: themeHeaderText,
                  borderColor: themeHeaderIsDark ? 'rgba(255,255,255,0.35)' : '#D1D5DB',
                }}
                aria-label="Back to store"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>ব্যাক</span>
              </button>
              <a
                href={`tel:${sanitizePhoneForLink(settings.phone)}`}
                onClick={() => {
                  if (!isTrackingBlocked) trackFbContact('PhoneLandingHeader');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-[#ECFDF5] border border-[#008000]/30 text-[11px] font-mono font-black text-[#008000] hover:bg-[#008000] hover:text-white transition-colors"
              >
                <span>HELPLINE: {settings.phone}</span>
              </a>
            </div>
          )}
        </div>
      </header>

      {/* COMPACT CAMPAIGN BAR — Keeps Product Front & Center Above the Fold */}
      <section
        className="w-full shadow-sm"
        style={{ backgroundColor: themeTopBarBg, color: themeTopBarText }}
      >
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 py-2 sm:py-3 flex flex-col sm:flex-row items-center justify-between gap-1.5 sm:gap-4">
          {/* Headline + Price */}
          <div className="min-w-0 text-center sm:text-left">
            <h1
              className="text-[15px] sm:text-xl font-black leading-tight tracking-tight line-clamp-1"
              style={{ color: themeTopBarText }}
            >
              {config.headline}
            </h1>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2.5 gap-y-0.5 text-[11px] sm:text-xs font-bold mt-0.5">
              {effectiveRegularPrice > unitPrice && (
                <span className="opacity-75 line-through tabular-nums">
                  {formatBDT(effectiveRegularPrice)}
                </span>
              )}
              <span className="text-[#FFE600] font-black text-sm sm:text-base tabular-nums">
                অফার মূল্য: {formatBDT(unitPrice)}
              </span>
              {effectiveBadgeText && (
                <span className="hidden md:inline-block px-2 py-0.5 bg-white/15 border border-white/25 rounded-xs text-[10px] font-extrabold text-[#FFF3B0]">
                  {effectiveBadgeText}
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
                  <div
                    className="w-9 h-8 sm:w-11 sm:h-10 bg-white/15 border border-white/30 rounded-xs flex flex-col items-center justify-center leading-none"
                    style={{ color: themeTopBarText }}
                  >
                    <span className="text-xs sm:text-base font-black tabular-nums">
                      {unit.value}
                    </span>
                    <span className="text-[7px] sm:text-[8px] font-bold opacity-85 mt-0.5">
                      {unit.label}
                    </span>
                  </div>
                  {idx < 2 && <span className="text-xs sm:text-sm font-black opacity-80">:</span>}
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={focusOrderForm}
              className="px-3.5 sm:px-5 h-8 sm:h-10 font-black text-xs sm:text-sm rounded-xs shadow-md hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
              style={{ backgroundColor: themeButtonBg, color: themeButtonText }}
            >
              অর্ডার করুন
            </button>

            <button
              type="button"
              data-landing-back="true"
              onClick={handleExitLanding}
              aria-label="মূল ওয়েবসাইটে ফিরুন"
              title="মূল ওয়েবসাইটে ফিরুন"
              className="w-8 h-8 sm:w-10 sm:h-10 bg-white/15 hover:bg-red-600 border border-white/40 rounded-xs flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              style={{ color: themeTopBarText }}
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={2.8} />
            </button>
          </div>
        </div>
      </section>

      {/* MAIN ABOVE-THE-FOLD SHOWCASE: Compact Mobile Product + Instant 1-Page Fast Order Form */}
      <section ref={showcaseRef} className="w-full px-2.5 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-4 scroll-mt-2">
        <div className="w-full max-w-6xl mx-auto">
          <div
            className="relative border-[3px] rounded-xs p-2.5 sm:p-5 shadow-sm"
            style={{ backgroundColor: themeCardBg, borderColor: themeCardBorder }}
          >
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
                    imageUrl: orderImage || displayProduct?.image,
                  })
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (!isTrackingBlocked) trackFbContact('WhatsAppLandingTop');
                }}
                className="inline-flex items-center gap-1.5 sm:gap-2 px-4 sm:px-5 py-1 sm:py-1.5 bg-[#008A00] hover:bg-[#007000] text-white font-black text-[11px] sm:text-xs rounded-xs shadow-md transition-colors"
              >
                <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                <span>প্রয়োজনে হোয়াটসঅ্যাপ করুন</span>
              </a>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-7 items-start">
              {/* LEFT: Primary Product Showcase — Fixed Main Image + Variant Thumbnails + Size Selector Directly Below */}
              <div className="lg:col-span-6 space-y-2.5 lg:space-y-3">
                <div className="flex flex-col items-stretch gap-2.5">
                  <div className="relative w-full aspect-square lg:aspect-auto lg:h-[400px] xl:h-[430px] bg-white border border-gray-200 rounded-xs overflow-hidden p-1 sm:p-2 flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => setZoomOpen(true)}
                      aria-label="ছবি বড় করে দেখুন"
                      className="w-full h-full flex items-center justify-center cursor-zoom-in focus:outline-none"
                    >
                      <SafeImage
                        src={activeImage}
                        alt={activeSlide?.alt || displayProduct?.name || config.headline}
                        eager
                        priority="high"
                        className="w-full h-full object-contain"
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => setZoomOpen(true)}
                      aria-label="ছবি বড় করুন"
                      className="absolute bottom-2 right-2 px-1.5 py-1 rounded-xs bg-[#0B1E40]/75 text-white text-[9.5px] font-bold inline-flex items-center gap-0.5 leading-none cursor-pointer"
                    >
                      <ZoomIn className="w-3 h-3" />
                      <span>বড়</span>
                    </button>
                  </div>

                  {/* Product Title (and mobile price) directly below the big image */}
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <h2 className="normal-case text-[15px] sm:text-base lg:text-lg font-black text-[#0B1E40] leading-snug line-clamp-1">
                      {displayProduct?.name || config.headline}
                    </h2>
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 lg:hidden">
                      <span className="text-base sm:text-lg font-black tabular-nums" style={{ color: themeAccent }}>
                        {formatBDT(unitPrice)}
                      </span>
                      {effectiveRegularPrice > unitPrice && (
                        <span className="text-[11px] font-bold text-gray-400 line-through tabular-nums">
                          {formatBDT(effectiveRegularPrice)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Larger Variant / Color Thumbnail Strip Directly Below the Big Image (Mobile + Desktop) */}
                  {showcaseSlides.length > 1 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-extrabold text-[#0B1E40]">
                        কালার / ভ্যারিয়েন্ট:
                      </div>
                      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 pb-0.5">
                        {showcaseSlides.map((slide, idx) => {
                          const isActiveSlide = idx === safeActiveImageIdx;
                          return (
                            <button
                              key={`${idx}-${slide.src.slice(-14)}`}
                              type="button"
                              onClick={() => selectShowcaseSlide(idx)}
                              aria-label={slide.alt || `OPTION ${idx + 1}`}
                              className={`w-20 h-20 sm:w-24 sm:h-24 lg:w-[100px] lg:h-[100px] shrink-0 rounded-xs overflow-hidden border-2 bg-white p-0.5 cursor-pointer transition-all ${
                                isActiveSlide
                                  ? 'border-[#008000] ring-2 ring-[#008000]/25 shadow-xs'
                                  : 'border-gray-200 opacity-90 hover:opacity-100 hover:border-[#F5A623]'
                              }`}
                            >
                              <SafeImage
                                src={slide.src}
                                alt={slide.alt || `OPTION ${idx + 1}`}
                                eager={idx < 4}
                                className="w-full h-full object-contain"
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* RIGHT: Instant Fast-Track Cash on Delivery Order Form */}
              <div
                ref={formRef}
                className="lg:col-span-6 border-2 rounded-xs p-3 sm:p-5 scroll-mt-16"
                style={{ backgroundColor: themeFormBg, borderColor: themeFormBorder }}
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
                    onFocus={(e) => {
                      const target = e.target as HTMLElement | null;
                      if (!target) return;
                      const tag = target.tagName;
                      if (tag === 'TEXTAREA' || tag === 'SELECT') {
                        triggerInitiateCheckout();
                      } else if (tag === 'INPUT') {
                        const inputType = ((target as HTMLInputElement).type || 'text').toLowerCase();
                        if (inputType !== 'button' && inputType !== 'submit' && inputType !== 'reset' && inputType !== 'hidden') {
                          triggerInitiateCheckout();
                        }
                      }
                    }}
                    noValidate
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
                            imageUrl: orderImage || displayProduct?.image,
                          })
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          if (!isTrackingBlocked) trackFbContact('WhatsAppLandingForm');
                        }}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#16A34A] bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xs text-[11px] font-black transition-colors shadow-2xs"
                      >
                        <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>WHATSAPP</span>
                      </a>
                    </div>

                    {isUsingOverride && displayProduct && (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2 bg-[#FFF7ED] border border-[#F59E0B] rounded-xs text-[11px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-14 h-14 sm:w-16 sm:h-16 bg-white border border-[#F59E0B]/40 p-0.5 rounded-xs shrink-0 flex items-center justify-center">
                            <SafeImage
                              src={displayProduct.image}
                              alt={displayProduct.name}
                              eager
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
                          aria-invalid={invalidField === 'name'}
                          {...NO_AUTOFILL_INPUT_PROPS}
                          value={name}
                          onChange={(e) => {
                            setName(e.target.value);
                            clearFieldError('name');
                          }}
                          placeholder="পূর্ণ নাম লিখুন / Full Name"
                          className={`normal-case w-full h-9 sm:h-10 px-3 rounded-xs text-xs font-semibold focus:outline-none transition-colors border ${
                            invalidField === 'name'
                              ? 'bg-red-50/70 border-red-500 ring-2 ring-red-200 focus:border-red-600'
                              : 'bg-white border-gray-300 focus:border-[#008000]'
                          }`}
                        />
                        {invalidField === 'name' && (
                          <p className="mt-1 text-[11px] font-bold text-red-600 normal-case">
                            {formError}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="block text-[11px] font-extrabold text-[#0B1E40] mb-0.5 sm:mb-1">
                          মোবাইল নম্বর *
                        </label>
                        <input
                          ref={phoneInputRef}
                          type="text"
                          name="lp_fld_2"
                          required
                          inputMode="numeric"
                          enterKeyHint="next"
                          aria-invalid={invalidField === 'phone'}
                          {...NO_AUTOFILL_INPUT_PROPS}
                          value={phone}
                          onChange={(e) => {
                            setPhone(e.target.value);
                            clearFieldError('phone');
                          }}
                          placeholder="01XXXXXXXXX"
                          className={`normal-case w-full h-9 sm:h-10 px-3 rounded-xs text-xs font-mono font-bold focus:outline-none transition-colors border ${
                            invalidField === 'phone'
                              ? 'bg-red-50/70 border-red-500 ring-2 ring-red-200 focus:border-red-600'
                              : 'bg-white border-gray-300 focus:border-[#008000]'
                          }`}
                        />
                        {invalidField === 'phone' && (
                          <p className="mt-1 text-[11px] font-bold text-red-600 normal-case">
                            {formError}
                          </p>
                        )}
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
                            ref={villageInputRef}
                            type="text"
                            name="lp_fld_3"
                            required
                            enterKeyHint="next"
                            aria-invalid={invalidField === 'village'}
                            {...NO_AUTOFILL_INPUT_PROPS}
                            value={village}
                            onChange={(e) => {
                              setVillage(e.target.value);
                              clearFieldError('village');
                            }}
                            placeholder="গ্রামের নাম"
                            className={`normal-case w-full h-9 px-2.5 rounded-xs text-xs font-semibold focus:outline-none transition-colors border ${
                              invalidField === 'village'
                                ? 'bg-red-50/70 border-red-500 ring-2 ring-red-200 focus:border-red-600'
                                : 'bg-white border-gray-300 focus:border-[#008000]'
                            }`}
                          />
                          {invalidField === 'village' && (
                            <p className="mt-1 text-[10.5px] font-bold text-red-600 normal-case">
                              {formError}
                            </p>
                          )}
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-bold text-[#0B1E40] mb-0.5 normal-case">
                            থানা / উপজেলা *
                          </label>
                          <input
                            ref={thanaInputRef}
                            type="text"
                            name="lp_fld_4"
                            required
                            enterKeyHint="next"
                            aria-invalid={invalidField === 'thana'}
                            {...NO_AUTOFILL_INPUT_PROPS}
                            value={thana}
                            onChange={(e) => {
                              const nextThana = e.target.value;
                              setThana(nextThana);
                              clearFieldError('thana');
                              const detected = detectDeliveryAreaFromLocation({
                                district,
                                thana: nextThana,
                              });
                              if (detected) setArea(detected);
                            }}
                            placeholder="থানার নাম"
                            className={`normal-case w-full h-9 px-2.5 rounded-xs text-xs font-semibold focus:outline-none transition-colors border ${
                              invalidField === 'thana'
                                ? 'bg-red-50/70 border-red-500 ring-2 ring-red-200 focus:border-red-600'
                                : 'bg-white border-gray-300 focus:border-[#008000]'
                            }`}
                          />
                          {invalidField === 'thana' && (
                            <p className="mt-1 text-[10.5px] font-bold text-red-600 normal-case">
                              {formError}
                            </p>
                          )}
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-bold text-[#0B1E40] mb-0.5 normal-case">
                            জেলা *
                          </label>
                          <DistrictSelect
                            ref={districtInputRef}
                            name="lp_fld_5"
                            compact
                            enterKeyHint="next"
                            invalid={invalidField === 'district'}
                            value={district}
                            onChange={(val) => {
                              setDistrict(val);
                              clearFieldError('district');
                              const detected = detectDeliveryAreaFromLocation({
                                district: val,
                                thana,
                              });
                              if (detected) setArea(detected);
                            }}
                            placeholder="জেলা সিলেক্ট / লিখুন"
                            className={
                              invalidField === 'district'
                                ? 'bg-red-50/70 border-red-500 ring-2 ring-red-200 focus:border-red-600'
                                : 'bg-white border-gray-300 focus:border-[#008000]'
                            }
                          />
                          {invalidField === 'district' && (
                            <p className="mt-1 text-[10.5px] font-bold text-red-600 normal-case">
                              {formError}
                            </p>
                          )}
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

                    {displayVariants.length > 0 && (
                      <div className="bg-white border border-gray-200 rounded-xs p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-[#0B1E40]">
                          <span>সাইজ নির্বাচন করুন:</span>
                          {selectedVariant && (
                            <span className="text-[#008000] normal-case">
                              সিলেক্টেড: {selectedVariant}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {displayVariants.map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() => setSelectedVariant(v)}
                              className={`normal-case min-w-[44px] h-10 px-3.5 text-xs font-black border-2 rounded-xs cursor-pointer transition-colors ${
                                selectedVariant === v
                                  ? 'text-white shadow-xs'
                                  : 'bg-white text-[#0B1E40] border-gray-300 hover:border-[#FF9800]'
                              }`}
                              style={
                                selectedVariant === v
                                  ? { backgroundColor: themeFormBorder, borderColor: themeFormBorder }
                                  : undefined
                              }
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
                        <span className="text-gray-600 font-bold">
                          মূল্য ({qty} {isSetProductItem(displayProduct || { name: config.headline }) ? 'সেট' : 'পিস'})
                        </span>
                        <span className="font-extrabold tabular-nums">{formatBDT(subtotal)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600 font-bold">ডেলিভারি চার্জ</span>
                        <span className="font-extrabold tabular-nums">
                          {deliveryCharge === 0 ? 'ফ্রি' : formatBDT(deliveryCharge)}
                        </span>
                      </div>
                      <div
                        className="flex justify-between items-baseline text-sm sm:text-base font-black pt-1.5 border-t border-gray-200"
                        style={{ color: themeAccent }}
                      >
                        <span>মোট পরিশোধযোগ্য</span>
                        <span className="tabular-nums">{formatBDT(total)}</span>
                      </div>
                    </div>

                    {formError && (
                      <div className="bg-red-50 border border-red-300 text-red-700 rounded-xs px-3 py-2 text-xs font-bold normal-case">
                        {formError}
                      </div>
                    )}

                    <button
                      type="submit"
                      className="w-full py-3.5 font-black text-sm sm:text-base rounded-xs shadow-md hover:opacity-90 transition-opacity cursor-pointer"
                      style={{ backgroundColor: themeButtonBg, color: themeButtonText }}
                    >
                      {submitButtonLabel} · {formatBDT(total)}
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

      {/* Related Category Products Grid — 4 per row x 2 rows = 8 products with Size Boxes, Qty Stepper & Order Button */}
      {relatedProducts.length > 0 && (
        <section className="w-full px-2.5 sm:px-6 lg:px-8 pt-2 pb-4">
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
                const finalP = getDiscountedPrice(rp.price, rp.discountPercent, rp.salePrice);
                const hasDiscount = finalP < rp.price;
                const disc =
                  rp.discountPercent && rp.discountPercent > 0
                    ? rp.discountPercent
                    : hasDiscount && rp.price > 0
                      ? Math.round(((rp.price - finalP) / rp.price) * 100)
                      : 0;
                const isSelected = activeProductOverride?.id === rp.id;
                const sizes = parseProductVariants(rp.variants);
                const pickedSize =
                  cardVariants[rp.id] && sizes.includes(cardVariants[rp.id])
                    ? cardVariants[rp.id]
                    : sizes[0] || '';
                const cardQty = cardQtys[rp.id] ?? 0;
                const jumpToCardImage = () => {
                  const foundIdx = showcaseSlides.findIndex((s) => s.src === rp.image);
                  if (foundIdx >= 0) {
                    selectShowcaseSlide(foundIdx);
                    showcaseRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
                  } else {
                    handleOrderRelatedHere(rp, pickedSize, cardQty > 0 ? cardQty : 1);
                  }
                };

                return (
                  <div
                    key={rp.id}
                    className={`bg-white rounded-xs overflow-hidden flex flex-col justify-between transition-shadow border ${
                      isSelected
                        ? 'border-[#F5A623] ring-2 ring-[#F5A623]/30 shadow-md'
                        : 'border-gray-200 hover:shadow-md'
                    }`}
                  >
                    <div>
                      <button
                        type="button"
                        onClick={jumpToCardImage}
                        aria-label={rp.name}
                        className="relative group aspect-square w-full bg-white p-1 sm:p-1.5 flex items-center justify-center overflow-hidden cursor-pointer block"
                      >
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
                      </button>

                      <div className="px-2.5 sm:px-3 pt-2.5 space-y-1 text-left">
                        <div className="normal-case text-[12.5px] sm:text-[13.5px] font-extrabold text-[#111827] leading-snug line-clamp-2 min-h-[34px]">
                          {rp.name}
                        </div>
                        {rp.sku && (
                          <div className="text-[10px] sm:text-[10.5px] font-mono font-medium text-gray-400 truncate">
                            {rp.sku}
                          </div>
                        )}
                        <div className="flex items-baseline gap-1.5 flex-wrap pt-0.5">
                          <span className="text-[14px] sm:text-[15.5px] font-black text-[#6B1D2C] tabular-nums">
                            TK. {finalP.toLocaleString('en-US')}
                          </span>
                          {hasDiscount && (
                            <span className="text-[10.5px] font-bold text-gray-400 line-through tabular-nums">
                              TK. {rp.price.toLocaleString('en-US')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="px-2.5 sm:px-3 pb-2.5 sm:pb-3 pt-2 space-y-2">
                      {/* Bordered Size Buttons Row — Wraps cleanly so every available size stays visible on mobile & PC */}
                      {sizes.length > 0 && (
                        <div
                          role="group"
                          aria-label={`${rp.name} size`}
                          className="flex flex-wrap items-stretch gap-1"
                        >
                          {sizes.map((size) => {
                            const active = pickedSize === size;
                            return (
                              <button
                                key={size}
                                type="button"
                                onClick={() =>
                                  setCardVariants((prev) => ({ ...prev, [rp.id]: size }))
                                }
                                className={`normal-case min-w-[34px] flex-1 basis-[calc(25%-4px)] h-8 sm:h-9 px-1.5 text-[10.5px] sm:text-[12px] font-extrabold rounded-[2px] border transition-colors cursor-pointer whitespace-nowrap ${
                                  active
                                    ? 'bg-[#0B1E40] text-white border-[#0B1E40]'
                                    : 'bg-white text-[#111827] border-gray-200 hover:border-[#F5A623]'
                                }`}
                              >
                                {size}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Full-Width Quantity Stepper (- | 0 | +) */}
                      <div className="h-8 sm:h-9 w-full border border-gray-200 rounded-[2px] bg-white flex items-center justify-between overflow-hidden">
                        <button
                          type="button"
                          aria-label="Decrease quantity"
                          onClick={() =>
                            setCardQtys((prev) => ({
                              ...prev,
                              [rp.id]: Math.max(0, (prev[rp.id] ?? 0) - 1),
                            }))
                          }
                          className="w-9 sm:w-10 h-full text-gray-500 hover:bg-gray-100 hover:text-[#111827] font-bold text-base flex items-center justify-center cursor-pointer transition-colors"
                        >
                          −
                        </button>
                        <span className="flex-1 text-center text-xs sm:text-[13px] font-black text-[#111827] tabular-nums select-none">
                          {cardQty}
                        </span>
                        <button
                          type="button"
                          aria-label="Increase quantity"
                          onClick={() =>
                            setCardQtys((prev) => ({
                              ...prev,
                              [rp.id]: Math.min(50, (prev[rp.id] ?? 0) + 1),
                            }))
                          }
                          className="w-9 sm:w-10 h-full text-gray-500 hover:bg-gray-100 hover:text-[#111827] font-bold text-base flex items-center justify-center cursor-pointer transition-colors"
                        >
                          +
                        </button>
                      </div>

                      {/* Full-Width Amber Order Button */}
                      <button
                        type="button"
                        onClick={() =>
                          handleOrderRelatedHere(rp, pickedSize, cardQty > 0 ? cardQty : 1)
                        }
                        className={`w-full h-9 sm:h-10 rounded-[2px] text-white text-[12px] sm:text-[13px] font-black transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#008000] hover:bg-[#006B00]'
                            : 'bg-[#F5A623] hover:bg-[#E69512]'
                        }`}
                      >
                        {isSelected ? 'সিলেক্টেড — অর্ডার করুন' : 'অর্ডার করতে চাই'}
                      </button>
                    </div>
                  </div>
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
                  imageUrl: orderImage || displayProduct?.image,
                })
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                if (!isTrackingBlocked) trackFbContact('WhatsAppLandingFooter');
              }}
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
            onClick={() => {
              if (!isTrackingBlocked) trackFbContact('PhoneLandingFooter');
            }}
            className="font-mono font-bold text-[#008000] hover:underline"
          >
            {settings.phone}
          </a>
          {(settings.email || '').trim() && (
            <>
              {' '}·{' '}
              <a
                href={`mailto:${settings.email.trim()}`}
                onClick={() => {
                  if (!isTrackingBlocked) trackFbContact('EmailLandingFooter');
                }}
                className="font-semibold text-gray-600 hover:underline break-all"
              >
                {settings.email.trim()}
              </a>
            </>
          )}
        </p>
        {(settings.address || '').trim() && (
          <p className="text-[10px] text-gray-500 max-w-2xl mx-auto">
            {settings.address.trim()}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-semibold text-gray-500 pt-0.5">
          {(
            [
              { key: 'privacy', label: 'Privacy Policy', url: normalizeExternalUrl(settings.privacyUrl) },
              { key: 'terms', label: 'Terms & Conditions', url: normalizeExternalUrl(settings.termsUrl) },
              { key: 'refund', label: 'Refund Policy', url: normalizeExternalUrl(settings.refundPolicyUrl) },
              { key: 'shipping', label: 'Shipping Policy', url: normalizeExternalUrl(settings.shippingPolicyUrl) },
            ] as { key: PolicyKey; label: string; url: string }[]
          ).map((pl) =>
            pl.url ? (
              <a
                key={pl.key}
                href={pl.url}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#007562] hover:underline"
              >
                {pl.label}
              </a>
            ) : (
              <button
                key={pl.key}
                type="button"
                onClick={() => setActivePolicy(pl.key)}
                className="hover:text-[#007562] hover:underline cursor-pointer"
              >
                {pl.label}
              </button>
            )
          )}
        </div>
      </footer>

      {/* Sticky Mobile Bottom Order CTA */}
      {!confirmed && !previewMode && (
        <div
          className="fixed bottom-0 left-0 right-0 z-30 md:hidden bg-white border-t-2 px-3 py-2 shadow-lg flex items-center justify-between gap-2 transform-gpu"
          style={{ borderTopColor: themeFormBorder }}
        >
          <div className="leading-tight shrink-0">
            <div className="text-[10px] font-bold text-gray-500">মোট মূল্য</div>
            <div className="text-base font-black tabular-nums" style={{ color: themeAccent }}>
              {formatBDT(total)}
            </div>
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
                  imageUrl: orderImage || displayProduct?.image,
                })
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                if (!isTrackingBlocked) trackFbContact('WhatsAppLandingSticky');
              }}
              aria-label="WhatsApp-এ অর্ডার করুন"
              className="h-10 w-10 shrink-0 rounded-xs bg-[#25D366] hover:bg-[#1EB857] text-white flex items-center justify-center shadow-md"
            >
              <WhatsAppIcon className="w-5 h-5" />
            </a>
          )}
          <button
            type="button"
            onClick={focusOrderForm}
            className="flex-1 max-w-[190px] h-10 text-xs font-black rounded-xs shadow-md hover:opacity-90 cursor-pointer"
            style={{ backgroundColor: themeButtonBg, color: themeButtonText }}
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
          {showcaseSlides.length > 1 && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-2 flex-wrap justify-center"
            >
              {showcaseSlides.map((slide, idx) => (
                <button
                  key={`zoom-${idx}-${slide.src.slice(-12)}`}
                  type="button"
                  onClick={() => selectShowcaseSlide(idx)}
                  className={`w-12 h-12 rounded-xs overflow-hidden border-2 bg-white p-0.5 cursor-pointer ${
                    idx === safeActiveImageIdx
                      ? 'border-[#FF9800]'
                      : 'border-white/50 opacity-80'
                  }`}
                >
                  <SafeImage
                    src={slide.src}
                    alt={slide.alt || `OPTION ${idx + 1}`}
                    className="w-full h-full object-contain"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <PolicyPageModal
        activePolicy={activePolicy}
        settings={settings}
        onChangePolicy={setActivePolicy}
        onClose={() => setActivePolicy(null)}
      />
    </div>
  );
}
