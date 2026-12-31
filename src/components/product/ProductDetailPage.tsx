import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Minus,
  Phone,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Star,
  Truck,
} from 'lucide-react';
import type { Product, SiteSettings } from '../../types';
import {
  formatBDT,
  getDiscountedPrice,
  parseProductVariants,
  sanitizePhoneForLink,
  sanitizePhoneForWhatsApp,
} from '../../utils/formatters';
import { trackFbContact, trackFbViewContent } from '../../utils/facebookPixel';
import { getProductShareUrl } from '../../utils/scaledStore';
import { SafeImage } from '../common/SafeImage';
import { buildProductWhatsAppMessage } from '../common/WhatsAppButton';

function WhatsAppIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0012.04 2zm5.82 14.07c-.24.68-1.42 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.38-.14-.19-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.59-.36.79-.36.2 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.14.07.15.12.32.02.51-.1.19-.15.32-.29.49-.15.17-.31.38-.44.51-.15.15-.3.31-.13.6.17.29.76 1.25 1.63 2.02 1.12 1 2.06 1.31 2.35 1.45.29.15.46.12.63-.07.17-.19.73-.85.92-1.14.19-.29.39-.24.66-.15.27.1 1.71.81 2 .95.29.15.49.22.56.34.07.12.07.7-.17 1.38z" />
    </svg>
  );
}

interface ProductDetailPageProps {
  product: Product;
  allProducts: Product[];
  wishlistIds: string[];
  settings?: SiteSettings;
  onBack: () => void;
  onSelectCategory: (categorySlug: string) => void;
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product, quantity: number, variant?: string) => void;
  onDirectOrder: (product: Product, quantity: number, variant?: string) => void;
  onToggleWishlist: (productId: string) => void;
  onAddReview: (productId: string, author: string, rating: number, comment: string) => void;
}

export function ProductDetailPage({
  product,
  allProducts,
  settings,
  onBack,
  onSelectCategory,
  onSelectProduct,
  onAddToCart,
  onDirectOrder,
  onAddReview,
}: ProductDetailPageProps) {
  const availableVariants = useMemo(
    () => parseProductVariants(product.variants),
    [product.variants]
  );
  const [activeThumbIdx, setActiveThumbIdx] = useState(0);
  const [selectedVariant, setSelectedVariant] = useState(
    () => parseProductVariants(product.variants)[0] || ''
  );
  const [quantity, setQuantity] = useState(1);
  const [zoomOrigin, setZoomOrigin] = useState('50% 50%');
  const [isZooming, setIsZooming] = useState(false);
  const [skuCopied, setSkuCopied] = useState(false);

  const [reviewsOpen, setReviewsOpen] = useState(false);
  const [reviewAuthor, setReviewAuthor] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSubmitted, setReviewSubmitted] = useState(false);

  const trackedProductIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setActiveThumbIdx(0);
    setSelectedVariant(parseProductVariants(product.variants)[0] || '');
    setQuantity(1);
    setReviewSubmitted(false);
    setReviewsOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (!trackedProductIdsRef.current.has(product.id)) {
      trackedProductIdsRef.current.add(product.id);
      trackFbViewContent({
        id: product.id,
        name: product.name,
        price: getDiscountedPrice(product.price, product.discountPercent, product.salePrice),
        category: product.category,
      });
    }
  }, [product.id, product.image, product.variants, product.name, product.price, product.discountPercent, product.salePrice, product.category]);

  const gallerySlides = useMemo(() => {
    const slides: { src: string; alt: string; productRef?: Product }[] = [];
    const seen = new Set<string>();
    const addSlide = (rawSrc: string | undefined, alt: string, productRef?: Product) => {
      const src = (rawSrc || '').trim();
      if (!src || seen.has(src)) return;
      seen.add(src);
      slides.push({ src, alt, productRef });
    };

    addSlide(product.image, product.name, product);
    if (Array.isArray(product.gallery)) {
      product.gallery.forEach((url, idx) => {
        if (url && url !== product.image) {
          addSlide(url, `${product.name} (${idx + 2})`);
        }
      });
    }

    const normMainTitle = (product.name || '').trim().toLowerCase();
    if (normMainTitle) {
      allProducts.forEach((rp) => {
        if (slides.length >= 24) return;
        if (rp.id === product.id) return;
        if ((rp.name || '').trim().toLowerCase() !== normMainTitle) return;
        addSlide(rp.image, rp.name, rp);
      });
    }

    return slides;
  }, [product, allProducts]);

  const galleryImages = useMemo(
    () => gallerySlides.map((s) => s.src),
    [gallerySlides]
  );

  const relatedProducts = useMemo(() => {
    const sameCat = allProducts.filter(
      (p) => p.id !== product.id && p.category === product.category
    );
    const others = allProducts.filter(
      (p) => p.id !== product.id && p.category !== product.category
    );
    return [...sameCat, ...others].slice(0, 5);
  }, [allProducts, product.id, product.category]);

  const finalPrice = getDiscountedPrice(product.price, product.discountPercent, product.salePrice);
  const saveAmount = Math.max(0, product.price - finalPrice);
  const hasDiscount = saveAmount > 0 && product.price > 0;
  const displayDiscountPercent = hasDiscount
    ? Math.max(1, Math.min(90, Math.round((saveAmount / product.price) * 100)))
    : 0;
  const outOfStock = product.stock <= 0;
  const whatsappNumber = sanitizePhoneForWhatsApp(settings?.whatsapp || settings?.phone || '01711004422');
  const callNumber = sanitizePhoneForLink(settings?.phone || settings?.whatsapp || '+8801711004422');
  const baseProductShareUrl = getProductShareUrl(product.sku || product.id);
  const productShareUrl =
    activeThumbIdx > 0 ? `${baseProductShareUrl}&img=${activeThumbIdx}` : baseProductShareUrl;
  const whatsappMessage = encodeURIComponent(
    buildProductWhatsAppMessage({
      name: product.name,
      sku: product.sku,
      postId: product.postId,
      variant: selectedVariant || undefined,
      quantity,
      priceText: formatBDT(finalPrice * quantity),
      productUrl: productShareUrl,
      imageUrl: galleryImages[activeThumbIdx] || product.image,
    })
  );

  const handleCopySku = async () => {
    try {
      await navigator.clipboard.writeText(product.sku);
      setSkuCopied(true);
      setTimeout(() => setSkuCopied(false), 1400);
    } catch {
      setSkuCopied(false);
    }
  };

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setZoomOrigin(`${x}% ${y}%`);
  };

  const handleSubmitReview = (e: FormEvent) => {
    e.preventDefault();
    if (!reviewAuthor.trim() || !reviewComment.trim()) return;
    onAddReview(product.id, reviewAuthor.trim(), reviewRating, reviewComment.trim());
    setReviewAuthor('');
    setReviewComment('');
    setReviewRating(5);
    setReviewSubmitted(true);
  };

  return (
    <div className="w-full min-h-screen">
      <div className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 py-3 sm:py-4 my-2 glass-surface rounded-sm">
        {/* Top Back Button + Breadcrumb with subtle bottom hairline divider */}
        <div className="flex flex-wrap items-center gap-3 pb-4 mb-6 border-b border-gray-200 text-xs">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-gray-300 rounded-xs bg-white hover:border-[#F26522] hover:text-[#F26522] font-bold text-[#0B1E40] cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>BACK</span>
          </button>

          <nav className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-gray-500">
            <button
              type="button"
              onClick={onBack}
              className="hover:text-[#F26522] cursor-pointer"
            >
              HOME
            </button>
            <span>/</span>
            <button
              type="button"
              onClick={() => onSelectCategory(product.category)}
              className="hover:text-[#F26522] cursor-pointer"
            >
              {product.category}
            </button>
            <span>/</span>
            <span className="text-[#0B1E40] font-bold truncate max-w-[260px] sm:max-w-lg">
              {product.name}
            </span>
          </nav>
        </div>

        {/* Main 2-Column Product Hero — Zero Image Cropping + Elevated Purchase Panel */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-10 items-start pb-10">
          {/* Left Gallery: Distinct Gallery Photos + Same-Name Color Variants (Zero Duplicate Padding) */}
          <div className="lg:col-span-6 flex flex-col-reverse sm:flex-row gap-3.5">
            {gallerySlides.length > 1 && (
              <div className="flex sm:flex-col gap-3 overflow-x-auto sm:overflow-y-auto sm:max-h-[520px] shrink-0 pb-1 sm:pb-0 sm:pr-0.5">
                {gallerySlides.map((slide, idx) => {
                  const active = idx === activeThumbIdx;
                  return (
                    <button
                      key={`${idx}-${slide.productRef?.id || 'img'}-${slide.src.slice(-14)}`}
                      type="button"
                      onClick={() => {
                        if (slide.productRef && slide.productRef.id !== product.id) {
                          onSelectProduct(slide.productRef);
                        } else {
                          setActiveThumbIdx(idx);
                        }
                      }}
                      aria-label={slide.alt}
                      className={`w-20 h-20 sm:w-[108px] sm:h-[108px] lg:w-[114px] lg:h-[114px] rounded-md overflow-hidden border-2 shrink-0 cursor-pointer transition-all bg-white p-1 ${
                        active
                          ? 'border-[#F26522] shadow-sm ring-2 ring-[#F26522]/20'
                          : 'border-gray-200 hover:border-[#F26522]/70 opacity-85 hover:opacity-100'
                      }`}
                    >
                      <SafeImage
                        src={slide.src}
                        alt={slide.alt}
                        eager={idx < 4}
                        className="w-full h-full object-contain"
                      />
                    </button>
                  );
                })}
              </div>
            )}

            <div
              className="flex-1 aspect-square max-h-[520px] bg-white border border-gray-200 rounded-md overflow-hidden relative cursor-zoom-in shadow-xs flex items-center justify-center p-2 sm:p-4"
              onMouseEnter={() => setIsZooming(true)}
              onMouseLeave={() => setIsZooming(false)}
              onMouseMove={handleMouseMove}
            >
              <div
                className="w-full h-full flex items-center justify-center transition-transform duration-150"
                style={{
                  transform: isZooming ? 'scale(1.7)' : 'scale(1)',
                  transformOrigin: zoomOrigin,
                }}
              >
                <SafeImage
                  src={galleryImages[activeThumbIdx] || product.image}
                  alt={product.name}
                  eager
                  className="w-full h-full object-contain"
                />
              </div>

              {hasDiscount && !outOfStock && displayDiscountPercent > 0 && (
                <span className="absolute top-3 left-3 bg-[#EA580C] text-white text-[11px] font-black px-2.5 py-1 rounded-xs shadow-sm tabular-nums">
                  {displayDiscountPercent}% OFF
                </span>
              )}
              {outOfStock && (
                <span className="absolute top-3 left-3 bg-gray-900 text-white text-[11px] font-black px-2.5 py-1 rounded-xs">
                  STOCK OUT
                </span>
              )}
            </div>
          </div>

          {/* Right Upgraded Unique Purchase Panel */}
          <div className="lg:col-span-6 space-y-5 pt-0.5">
            {/* Title + Stock & Copyable SKU Pills */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs text-[10px] font-black tracking-wide ${
                    outOfStock
                      ? 'bg-red-50 text-red-700 border border-red-200'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${outOfStock ? 'bg-red-500' : 'bg-emerald-500'}`}
                  />
                  {outOfStock ? 'STOCK OUT' : 'IN STOCK'}
                </span>
                <button
                  type="button"
                  onClick={handleCopySku}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[10px] font-extrabold text-[#0B1E40] cursor-pointer transition-colors"
                >
                  <span>SKU: {product.sku}</span>
                  {skuCopied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-slate-500" />}
                </button>
                {product.postId && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(product.postId || '').catch(() => {});
                    }}
                    title="POST ID কপি করুন"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[10px] font-extrabold text-[#0B1E40] cursor-pointer transition-colors"
                  >
                    <span>POST ID: {product.postId}</span>
                  </button>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-black text-[#0B1E40] leading-tight tracking-tight">
                {product.name}
              </h1>
            </div>

            {/* Elevated Price, Savings & Quantity Card */}
            <div className="border-2 border-[#E2E8F0] rounded-md px-5 py-4 bg-gradient-to-br from-[#F8FAFC] to-white shadow-xs flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-[10px] font-extrabold text-slate-500 tracking-wider">
                  OFFER PRICE
                </div>
                <div className="flex items-baseline gap-3 flex-wrap">
                  <span className="text-3xl sm:text-4xl font-black text-[#EA580C] tabular-nums leading-none">
                    {formatBDT(finalPrice)}
                  </span>
                  {hasDiscount && (
                    <span className="text-base font-bold text-slate-400 line-through tabular-nums">
                      {formatBDT(product.price)}
                    </span>
                  )}
                </div>
                {hasDiscount && saveAmount > 0 && displayDiscountPercent > 0 && (
                  <div className="inline-block px-2 py-0.5 rounded-xs bg-emerald-100 text-emerald-800 text-[10px] font-black tabular-nums">
                    SAVE {formatBDT(saveAmount * quantity)} ({displayDiscountPercent}% OFF)
                  </div>
                )}
              </div>

              <div>
                <div className="text-[10px] font-extrabold text-slate-500 tracking-wider mb-1.5 text-left sm:text-right">
                  QUANTITY
                </div>
                <div className="inline-flex items-center border-2 border-[#CBD5E1] rounded-md bg-white overflow-hidden shadow-2xs">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="w-10 h-10 flex items-center justify-center hover:bg-slate-100 cursor-pointer text-[#0B1E40]"
                  >
                    <Minus className="w-4 h-4" strokeWidth={2.6} />
                  </button>
                  <span className="w-12 text-center font-mono text-sm font-black tabular-nums border-x-2 border-[#E2E8F0] h-10 flex items-center justify-center text-[#0B1E40]">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() =>
                      setQuantity((q) => Math.min(Math.max(1, product.stock || 50), q + 1))
                    }
                    className="w-10 h-10 flex items-center justify-center hover:bg-slate-100 cursor-pointer text-[#0B1E40]"
                  >
                    <Plus className="w-4 h-4" strokeWidth={2.6} />
                  </button>
                </div>
              </div>
            </div>

            {/* Tactile Pill-Style Size / Variant Selector */}
            {availableVariants.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-black text-[#0B1E40]">
                  সাইজ নির্বাচন করুন:{' '}
                  <span className="text-[#EA580C]">{selectedVariant}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {availableVariants.map((variant) => {
                    const active = selectedVariant === variant;
                    return (
                      <button
                        key={variant}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setSelectedVariant(variant)}
                        className={`min-w-[54px] px-4 py-2 rounded-md border-2 text-xs sm:text-sm font-black transition-all cursor-pointer ${
                          active
                            ? 'bg-[#0B1E40] border-[#0B1E40] text-white shadow-sm scale-[1.03]'
                            : 'bg-white border-gray-300 text-[#0B1E40] hover:border-[#EA580C] hover:text-[#EA580C]'
                        }`}
                      >
                        {variant}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* BIG High-Converting Action Buttons: Order Now + Add to Cart + WhatsApp + Call */}
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={outOfStock}
                  onClick={() => onDirectOrder(product, quantity, selectedVariant || undefined)}
                  className="h-14 px-5 bg-gradient-to-r from-[#EA580C] to-[#F26522] hover:from-[#C2410C] hover:to-[#EA580C] text-white rounded-md text-sm sm:text-base font-black shadow-md hover:shadow-lg inline-flex items-center justify-center gap-2.5 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer sm:order-2"
                >
                  <span>অর্ডার করুন</span>
                  <ArrowRight className="w-5 h-5" strokeWidth={2.8} />
                </button>

                <button
                  type="button"
                  disabled={outOfStock}
                  onClick={() => onAddToCart(product, quantity, selectedVariant || undefined)}
                  className="h-14 px-5 border-2 border-[#0B1E40] bg-white hover:bg-[#0B1E40] text-[#0B1E40] hover:text-white rounded-md text-sm sm:text-base font-black inline-flex items-center justify-center gap-2.5 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer sm:order-1"
                >
                  <ShoppingCart className="w-5 h-5" strokeWidth={2.5} />
                  <span>{outOfStock ? 'OUT OF STOCK' : 'ADD TO CART'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <a
                  href={`https://wa.me/${whatsappNumber}?text=${whatsappMessage}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackFbContact('WhatsAppProductPage')}
                  className="sm:col-span-8 h-13 px-5 bg-[#16A34A] hover:bg-[#15803D] text-white rounded-md text-sm sm:text-base font-black shadow-sm hover:shadow-md inline-flex items-center justify-center gap-2.5 transition-all"
                >
                  <WhatsAppIcon className="w-5 h-5 shrink-0" />
                  <span>WHATSAPP-এ অর্ডার করুন</span>
                </a>
                <a
                  href={`tel:${callNumber}`}
                  onClick={() => trackFbContact('PhoneProductPage')}
                  className="sm:col-span-4 h-13 px-4 bg-[#EFF6FF] hover:bg-[#2563EB] border-2 border-[#2563EB] text-[#1D4ED8] hover:text-white rounded-md text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 transition-all"
                >
                  <Phone className="w-4 h-4 shrink-0" strokeWidth={2.6} />
                  <span>CALL NOW</span>
                </a>
              </div>
            </div>

            {/* 3-Card Trust Guarantee Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
              <div className="flex items-center gap-2.5 p-3 rounded-md bg-[#F8FAFC] border border-gray-200">
                <span className="w-9 h-9 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Truck className="w-4 h-4" strokeWidth={2.4} />
                </span>
                <div className="min-w-0 leading-tight">
                  <div className="text-[11px] font-black text-[#0B1E40]">CASH ON DELIVERY</div>
                  <div className="text-[10px] font-semibold text-gray-700 normal-case mt-0.5 tabular-nums">
                    ডেলিভারি চার্জ: ঢাকা{' '}
                    {(typeof product.dhakaDeliveryCharge === 'number'
                      ? product.dhakaDeliveryCharge
                      : (settings?.dhakaDeliveryCharge ?? 60)) === 0
                      ? 'ফ্রি'
                      : formatBDT(
                          typeof product.dhakaDeliveryCharge === 'number'
                            ? product.dhakaDeliveryCharge
                            : (settings?.dhakaDeliveryCharge ?? 60)
                        )}{' '}
                    · বাইরে{' '}
                    {(typeof product.outsideDeliveryCharge === 'number'
                      ? product.outsideDeliveryCharge
                      : (settings?.outsideDeliveryCharge ?? 120)) === 0
                      ? 'ফ্রি'
                      : formatBDT(
                          typeof product.outsideDeliveryCharge === 'number'
                            ? product.outsideDeliveryCharge
                            : (settings?.outsideDeliveryCharge ?? 120)
                        )}
                  </div>
                  <div className="text-[10px] font-semibold text-[#C2410C] normal-case mt-0.5 leading-snug">
                    ডেলিভারি হতে সর্বোচ্চ ৭ দিন সময় লাগতে পারে, এর আগেও হতে পারে।
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2.5 p-3 rounded-md bg-[#F8FAFC] border border-gray-200">
                <span className="w-9 h-9 rounded-md bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                  <RotateCcw className="w-4 h-4" strokeWidth={2.4} />
                </span>
                <div className="min-w-0 leading-tight">
                  <div className="text-[11px] font-black text-[#0B1E40]">7 DAYS RETURN</div>
                  <div className="text-[10px] font-semibold text-gray-500">EASY REPLACEMENT</div>
                </div>
              </div>
              <div className="flex items-center gap-2.5 p-3 rounded-md bg-[#F8FAFC] border border-gray-200">
                <span className="w-9 h-9 rounded-md bg-orange-100 text-orange-700 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" strokeWidth={2.4} />
                </span>
                <div className="min-w-0 leading-tight">
                  <div className="text-[11px] font-black text-[#0B1E40]">100% AUTHENTIC</div>
                  <div className="text-[10px] font-semibold text-gray-500">QUALITY CHECKED</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Clean Pure-Text PRODUCT DETAILS & SPECIFICATIONS Section */}
        <section className="py-5 border-t border-gray-200 space-y-3">
          <h2 className="text-sm font-black text-[#0B1E40] tracking-wide">
            PRODUCT DETAILS &amp; SPECIFICATIONS
          </h2>

          <div className="space-y-4 text-xs sm:text-[13px] text-gray-700 leading-relaxed w-full">
            <div className="font-extrabold text-[#0B1E40]">পণ্যের বিবরণ</div>
            <p className="normal-case font-semibold whitespace-pre-line">{product.description}</p>
            {product.descriptionEn && product.descriptionEn !== product.description && (
              <p className="normal-case text-gray-600 whitespace-pre-line">{product.descriptionEn}</p>
            )}

            {/* DETAILS Block (clean plain text matching reference screenshot) */}
            <div className="pt-2 space-y-1 text-gray-700 font-medium">
              <div className="font-extrabold text-[#0B1E40] pb-0.5">ডিটেইলস:</div>
              <div>
                <strong className="text-[#0B1E40]">SKU:</strong> {product.sku}
                {product.postId && (
                  <span className="ml-3">
                    <strong className="text-[#0B1E40]">POST ID:</strong> {product.postId}
                  </span>
                )}
              </div>
              {product.material && (
                <div>
                  <strong className="text-[#0B1E40]">ফেব্রিকস / মেটেরিয়াল:</strong> {product.material}
                </div>
              )}
              {product.origin && (
                <div>
                  <strong className="text-[#0B1E40]">অরিজিন:</strong> {product.origin}
                </div>
              )}
              {product.unit && (
                <div>
                  <strong className="text-[#0B1E40]">ইউনিট / সাইজ:</strong> {product.unit}
                </div>
              )}
              <div>
                <strong className="text-[#0B1E40]">কোয়ালিটি:</strong> ১০০% প্রিমিয়াম এক্সপোর্ট কোয়ালিটি ফিনিশিং।
              </div>
              {product.careInstructions && (
                <div>
                  <strong className="text-[#0B1E40]">যত্ন নির্দেশনা:</strong>{' '}
                  {product.careInstructions}
                </div>
              )}
            </div>

            {/* SIZE MEASUREMENT (INCHES) Block matching reference screenshot */}
            <div className="pt-3 space-y-3 text-gray-700 font-medium">
              <div className="font-extrabold text-[#0B1E40]">সাইজ মেজারমেন্ট (ইঞ্চি):</div>

              {(() => {
                const text = `${product.category} ${product.name} ${(product.variants || []).join(' ')}`.toUpperCase();
                if (text.includes('SARE') || text.includes('JAMDANI')) {
                  return (
                    <div className="space-y-1 text-xs sm:text-[13px]">
                      <div>শাড়ির দৈর্ঘ্য = ১২ হাত (প্রায় ২১৬ ইঞ্চি)</div>
                      <div>শাড়ির প্রস্থ = ৪৭ ইঞ্চি</div>
                      <div>ব্লাউজ পিস = ৩২ থেকে ৩৬ ইঞ্চি (রানিং)</div>
                    </div>
                  );
                }
                if (text.includes('KANTHA') || text.includes('BED')) {
                  return (
                    <div className="space-y-1 text-xs sm:text-[13px]">
                      <div>সিঙ্গেল / স্ট্যান্ডার্ড = ৬০ ইঞ্চি × ৯০ ইঞ্চি</div>
                      <div>কুইন সাইজ = ৭২ ইঞ্চি × ৮৪ ইঞ্চি</div>
                      <div>কিং সাইজ = ৮৪ ইঞ্চি × ৯৬ ইঞ্চি</div>
                    </div>
                  );
                }
                if (text.includes('BRASS') || text.includes('POTTERY') || text.includes('TERRACOTTA') || text.includes('DECOR')) {
                  return (
                    <div className="space-y-1 text-xs sm:text-[13px]">
                      <div>মাপ = স্ট্যান্ডার্ড আর্টিসান টেবিলটপ সাইজ ({product.unit || 'FULL SET'})</div>
                      <div>উচ্চতা ও ধারণক্ষমতা = নিখুঁত হাতে তৈরি পরিমাপ।</div>
                    </div>
                  );
                }
                if (text.includes('BABY') || text.includes('KIDS') || text.includes('2-3Y')) {
                  return (
                    <div className="space-y-3 text-xs sm:text-[13px]">
                      <div className="space-y-0.5">
                        <div className="font-extrabold text-[#0B1E40]">টপ / টি-শার্ট সাইজ:</div>
                        <div>2-3Y = চেস্ট 24 ইঞ্চি, লম্বা 16 ইঞ্চি</div>
                        <div>4-5Y = চেস্ট 26 ইঞ্চি, লম্বা 17 ইঞ্চি</div>
                        <div>6-7Y = চেস্ট 28 ইঞ্চি, লম্বা 18 ইঞ্চি</div>
                        <div>8-9Y = চেস্ট 30 ইঞ্চি, লম্বা 19 ইঞ্চি</div>
                      </div>
                      <div className="space-y-0.5">
                        <div className="font-extrabold text-[#0B1E40]">প্যান্ট সাইজ:</div>
                        <div>2-3Y = কোমর 18 ইঞ্চি, লম্বা 14 ইঞ্চি</div>
                        <div>4-5Y = কোমর 20 ইঞ্চি, লম্বা 15 ইঞ্চি</div>
                        <div>6-7Y = কোমর 22 ইঞ্চি, লম্বা 16 ইঞ্চি</div>
                        <div>8-9Y = কোমর 24 ইঞ্চি, লম্বা 18 ইঞ্চি</div>
                      </div>
                    </div>
                  );
                }
                return (
                  <div className="space-y-3 text-xs sm:text-[13px]">
                    <div className="space-y-0.5">
                      <div className="font-extrabold text-[#0B1E40]">বডি / টপ সাইজ (ইঞ্চি):</div>
                      <div>M (38) = চেস্ট 40 ইঞ্চি, লম্বা 40 ইঞ্চি</div>
                      <div>L (40) = চেস্ট 42 ইঞ্চি, লম্বা 42 ইঞ্চি</div>
                      <div>XL (42) = চেস্ট 44 ইঞ্চি, লম্বা 44 ইঞ্চি</div>
                      <div>XXL (44) = চেস্ট 46 ইঞ্চি, লম্বা 45 ইঞ্চি</div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="font-extrabold text-[#0B1E40]">ছোট / কিডস অপশন (ইঞ্চি):</div>
                      <div>2-3Y = চেস্ট 24 ইঞ্চি, লম্বা 16 ইঞ্চি</div>
                      <div>4-5Y = চেস্ট 26 ইঞ্চি, লম্বা 17 ইঞ্চি</div>
                      <div>6-7Y = চেস্ট 28 ইঞ্চি, লম্বা 18 ইঞ্চি</div>
                      <div>8-9Y = চেস্ট 30 ইঞ্চি, লম্বা 19 ইঞ্চি</div>
                    </div>
                  </div>
                );
              })()}

              <p className="text-[11px] font-semibold text-gray-500 pt-1">
                বিঃ দ্রঃ: আলোর কারণে ছবির রঙ সামান্য ভিন্ন হতে পারে। অর্ডার করার আগে আপনার সাইজ মেজারমেন্ট দেখে নিন (±০.৫ ইঞ্চি)।
              </p>
            </div>

            {/* Subtle Collapsible Reviews Toggle (keeps specs clean like screenshot) */}
            <div className="pt-3">
              <button
                type="button"
                onClick={() => setReviewsOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#007562] hover:underline cursor-pointer"
              >
                <span>CUSTOMER REVIEWS ({product.reviews.length})</span>
                {reviewsOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {reviewsOpen && (
                <div className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-7 space-y-3">
                    {product.reviews.length === 0 ? (
                      <p className="text-xs text-gray-500 font-semibold">
                        NO REVIEWS YET. BE THE FIRST TO SHARE YOUR FEEDBACK.
                      </p>
                    ) : (
                      product.reviews.map((rev) => (
                        <div
                          key={rev.id}
                          className="border border-gray-200 rounded-xs p-3 bg-[#FAFAFA]"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-xs font-extrabold text-[#0B1E40]">
                              {rev.author}
                            </span>
                            <span className="text-[10px] text-gray-500 font-mono">{rev.date}</span>
                          </div>
                          <div className="flex items-center gap-0.5 mb-1">
                            {Array.from({ length: 5 }).map((_, i) => (
                              <Star
                                key={i}
                                className={`w-3 h-3 ${
                                  i < rev.rating ? 'fill-[#F26522] text-[#F26522]' : 'text-gray-300'
                                }`}
                              />
                            ))}
                          </div>
                          <p className="text-xs text-gray-700">{rev.comment}</p>
                        </div>
                      ))
                    )}
                  </div>

                  <form
                    onSubmit={handleSubmitReview}
                    className="lg:col-span-5 border border-gray-200 rounded-xs p-4 bg-[#FAFAFA] space-y-3"
                  >
                    <h4 className="text-xs font-black text-[#0B1E40]">WRITE A REVIEW</h4>
                    <input
                      type="text"
                      required
                      value={reviewAuthor}
                      onChange={(e) => setReviewAuthor(e.target.value)}
                      placeholder="YOUR NAME"
                      className="w-full h-9 px-3 bg-white border border-gray-300 rounded-xs text-xs font-semibold focus:border-[#F26522] focus:outline-none"
                    />
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setReviewRating(num)}
                          className="p-0.5 cursor-pointer"
                          aria-label={`${num} stars`}
                        >
                          <Star
                            className={`w-4 h-4 ${
                              num <= reviewRating
                                ? 'fill-[#F26522] text-[#F26522]'
                                : 'text-gray-300'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <textarea
                      required
                      rows={3}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="SHARE YOUR FEEDBACK..."
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xs text-xs font-semibold focus:border-[#F26522] focus:outline-none resize-none"
                    />
                    <button
                      type="submit"
                      className="w-full py-2 bg-[#0B1E40] hover:bg-[#F26522] text-white rounded-xs text-xs font-extrabold cursor-pointer transition-colors"
                    >
                      SUBMIT REVIEW
                    </button>
                    {reviewSubmitted && (
                      <p className="text-xs font-bold text-[#007562]">
                        THANK YOU! YOUR REVIEW HAS BEEN ADDED.
                      </p>
                    )}
                  </form>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Clean 5-Column MORE ITEMS YOU MIGHT LIKE Grid (exact match to reference screenshot) */}
        {relatedProducts.length > 0 && (
          <section className="py-5 border-t border-gray-200 space-y-3">
            <h2 className="text-sm sm:text-base font-black text-[#0B1E40]">
              MORE ITEMS YOU MIGHT LIKE
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 sm:gap-4">
              {relatedProducts.map((p) => {
                const pPrice = getDiscountedPrice(p.price, p.discountPercent, p.salePrice);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectProduct(p)}
                    className="group text-left bg-white border border-gray-200 hover:border-[#F26522] rounded-xs p-2.5 flex flex-col transition-all cursor-pointer"
                  >
                    <div className="aspect-square w-full bg-white p-1.5 overflow-hidden mb-2.5">
                      <SafeImage
                        src={p.image}
                        alt={p.name}
                        className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <div className="text-[11px] sm:text-xs font-semibold text-[#1F2937] truncate group-hover:text-[#F26522]">
                      {p.name}
                    </div>
                    <div className="text-xs font-extrabold text-[#F26522] tabular-nums mt-0.5">
                      {formatBDT(pPrice)}.00
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
