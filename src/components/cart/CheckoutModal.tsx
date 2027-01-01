import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Check, CheckCircle2, Copy, FileText, Truck, X, ZoomIn } from 'lucide-react';
import type {
  CartItem,
  CouponDefinition,
  DeliveryArea,
  Order,
  PaymentMethod,
  Product,
  SiteSettings,
  UserProfile,
} from '../../types';
import { DEFAULT_SITE_SETTINGS } from '../../defaults/mockData';
import { detectDeliveryAreaFromLocation } from '../../utils/deliveryArea';
import {
  trackFbContact,
  trackFbInitiateCheckout,
  trackFbPurchase,
} from '../../utils/facebookPixel';
import {
  formatBDT,
  formatOrderQtyUnit,
  getBangladeshPhoneValidationError,
  normalizeBangladeshPhone,
  parseProductVariants,
  sanitizePhoneForWhatsApp,
} from '../../utils/formatters';
import { addOrderFromCheckout } from '../../utils/ordersManager';
import { submitPaymentMessage } from '../../utils/paymentMessagesManager';
import { getProductShareUrl } from '../../utils/scaledStore';
import {
  MAIN_WEBSITE_TRACKING_HEADLINE,
  MAIN_WEBSITE_TRACKING_SLUG,
  trackLandingEvent,
} from '../../utils/trackingManager';
import { DistrictSelect } from '../common/DistrictSelect';
import { SafeImage } from '../common/SafeImage';
import { PRODUCT_WHATSAPP_INTRO, WhatsAppIcon } from '../common/WhatsAppButton';

interface CheckoutModalProps {
  open: boolean;
  items: CartItem[];
  allProducts?: Product[];
  settings: SiteSettings;
  user: UserProfile;
  customerToken?: string | null;
  appliedCoupon: CouponDefinition | null;
  onClose: () => void;
  onOrderConfirmed: (order: Order) => void;
  onOpenInvoice: (order: Order) => void;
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

export function CheckoutModal({
  open,
  items,
  allProducts = [],
  settings,
  user,
  customerToken,
  appliedCoupon,
  onClose,
  onOrderConfirmed,
  onOpenInvoice,
}: CheckoutModalProps) {
  const [customerName, setCustomerName] = useState(user.name);
  const [customerPhone, setCustomerPhone] = useState(user.phone);
  const [village, setVillage] = useState('');
  const [thana, setThana] = useState('');
  const [city, setCity] = useState(user.city || '');
  const [address, setAddress] = useState(user.address);
  const [deliveryArea, setDeliveryArea] = useState<DeliveryArea>(
    () =>
      detectDeliveryAreaFromLocation({
        district: user.city,
        address: user.address,
      }) || 'dhaka'
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [paymentSenderNumber, setPaymentSenderNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [copiedMerchantNo, setCopiedMerchantNo] = useState(false);
  const [note, setNote] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [invalidField, setInvalidField] = useState<
    'name' | 'phone' | 'village' | 'thana' | 'city' | 'senderPhone' | 'trxId' | null
  >(null);
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [zoomImage, setZoomImage] = useState<{ src: string; alt: string } | null>(null);
  const submittingRef = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const villageRef = useRef<HTMLInputElement>(null);
  const thanaRef = useRef<HTMLInputElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);
  const senderPhoneRef = useRef<HTMLInputElement>(null);
  const trxIdRef = useRef<HTMLInputElement>(null);

  const { productLookup, skuLookup } = useMemo(() => {
    const byId = new Map<string, Product>();
    const bySku = new Map<string, Product>();
    for (const p of allProducts) {
      byId.set(p.id, p);
      if (p.sku && p.sku.trim()) {
        bySku.set(p.sku.trim().toLowerCase(), p);
      }
    }
    return { productLookup: byId, skuLookup: bySku };
  }, [allProducts]);

  const findProductForItem = (item: CartItem): Product | undefined => {
    const byId = productLookup.get(item.productId);
    if (byId) return byId;
    if (item.sku && item.sku.trim()) {
      return skuLookup.get(item.sku.trim().toLowerCase());
    }
    return undefined;
  };

  const getAvailableSizesForItem = (item: CartItem): string[] => {
    const matched = findProductForItem(item);
    const direct = parseProductVariants(matched?.variants, item.variant);
    if (direct.length > 0) return direct;
    const normTitle = (matched?.name || item.name || '').trim().toLowerCase();
    if (!normTitle) return [];
    for (const p of allProducts) {
      if (p.id === matched?.id) continue;
      if ((p.name || '').trim().toLowerCase() !== normTitle) continue;
      const siblingSizes = parseProductVariants(p.variants);
      if (siblingSizes.length > 0) return siblingSizes;
    }
    return [];
  };

  const itemsSignature = items.map((i) => `${i.productId}:${i.sku || ''}:${i.variant || ''}:${i.quantity}`).join('|');

  useEffect(() => {
    if (!open) {
      setZoomImage(null);
      return;
    }
    setSelectedVariants((prev) => {
      const next: Record<string, string> = {};
      items.forEach((item, idx) => {
        const key = `${item.productId}-${idx}`;
        const sizes = getAvailableSizesForItem(item);
        const existing = prev[key];
        if (existing && sizes.includes(existing)) {
          next[key] = existing;
        } else if (item.variant && sizes.includes(item.variant)) {
          next[key] = item.variant;
        } else {
          next[key] = sizes[0] || item.variant || '';
        }
      });
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, itemsSignature, allProducts.length]);

  useEffect(() => {
    if (!open) {
      submittingRef.current = false;
      return;
    }
    if (items.length === 0) return;
    const estSubtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    trackFbInitiateCheckout({
      total: estSubtotal,
      items: items.map((i) => ({ productId: i.productId, quantity: i.quantity, price: i.price })),
    });
    // Fire once each time checkout opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const getItemKey = (item: CartItem, idx: number) => `${item.productId}-${idx}`;
  const getItemVariant = (item: CartItem, idx: number): string => {
    const key = getItemKey(item, idx);
    if (Object.prototype.hasOwnProperty.call(selectedVariants, key) && selectedVariants[key]) {
      return selectedVariants[key];
    }
    const sizes = getAvailableSizesForItem(item);
    if (item.variant && sizes.includes(item.variant)) return item.variant;
    return sizes[0] || item.variant || '';
  };

  const orderQtySummaryLabel = formatOrderQtyUnit(
    items.map((i) => ({
      quantity: i.quantity,
      name: i.name,
      nameEn: i.nameEn,
      unit: findProductForItem(i)?.unit,
    })),
    'en'
  );

  const descriptionItems = items.reduce<{ id: string; name: string; desc: string; descEn: string }[]>(
    (acc, item) => {
      if (acc.some((x) => x.id === item.productId)) return acc;
      const matched = productLookup.get(item.productId);
      const desc = (matched?.description || '').trim();
      const descEn = (matched?.descriptionEn || '').trim();
      if (!desc && !descEn) return acc;
      acc.push({
        id: item.productId,
        name: item.name,
        desc,
        descEn: descEn && descEn !== desc ? descEn : '',
      });
      return acc;
    },
    []
  );

  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const discountAmount =
    appliedCoupon && appliedCoupon.type === 'percent' && subtotal >= appliedCoupon.minOrder
      ? Math.round((subtotal * appliedCoupon.value) / 100)
      : 0;

  const isCouponFreeShipping = Boolean(
    appliedCoupon && appliedCoupon.type === 'free_shipping' && subtotal >= appliedCoupon.minOrder
  );
  const hasCustomDhaka = items.some((i) => typeof i.dhakaDeliveryCharge === 'number');
  const hasCustomOutside = items.some((i) => typeof i.outsideDeliveryCharge === 'number');
  const effectiveDhakaCharge = isCouponFreeShipping
    ? 0
    : hasCustomDhaka
      ? Math.max(
          ...items.map((i) =>
            typeof i.dhakaDeliveryCharge === 'number'
              ? i.dhakaDeliveryCharge
              : subtotal >= settings.freeDeliveryThreshold
                ? 0
                : settings.dhakaDeliveryCharge
          )
        )
      : subtotal >= settings.freeDeliveryThreshold
        ? 0
        : settings.dhakaDeliveryCharge;
  const effectiveOutsideCharge = isCouponFreeShipping
    ? 0
    : hasCustomOutside
      ? Math.max(
          ...items.map((i) =>
            typeof i.outsideDeliveryCharge === 'number'
              ? i.outsideDeliveryCharge
              : subtotal >= settings.freeDeliveryThreshold
                ? 0
                : settings.outsideDeliveryCharge
          )
        )
      : subtotal >= settings.freeDeliveryThreshold
        ? 0
        : settings.outsideDeliveryCharge;
  const isFreeShipping =
    deliveryArea === 'dhaka' ? effectiveDhakaCharge === 0 : effectiveOutsideCharge === 0;
  const deliveryCharge =
    deliveryArea === 'dhaka' ? effectiveDhakaCharge : effectiveOutsideCharge;

  const total = Math.max(0, subtotal - discountAmount + deliveryCharge);

  const focusInvalidInput = (
    field: 'name' | 'phone' | 'village' | 'thana' | 'city' | 'senderPhone' | 'trxId',
    message: string
  ) => {
    setInvalidField(field);
    setErrorMsg(message);
    const refMap = {
      name: nameRef,
      phone: phoneRef,
      village: villageRef,
      thana: thanaRef,
      city: cityRef,
      senderPhone: senderPhoneRef,
      trxId: trxIdRef,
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

  const clearFieldError = (
    field: 'name' | 'phone' | 'village' | 'thana' | 'city' | 'senderPhone' | 'trxId'
  ) => {
    if (invalidField === field) {
      setInvalidField(null);
      setErrorMsg('');
    } else if (errorMsg) {
      setErrorMsg('');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || confirmedOrder) return;
    setErrorMsg('');
    setInvalidField(null);

    if (!customerName.trim()) {
      focusInvalidInput('name', 'অনুগ্রহ করে আপনার পূর্ণ নাম লিখুন।');
      return;
    }
    const phoneErr = getBangladeshPhoneValidationError(customerPhone, 'মোবাইল নম্বর');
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
    if (!city.trim()) {
      focusInvalidInput('city', 'অনুগ্রহ করে আপনার জেলার নাম লিখুন।');
      return;
    }
    if (items.length === 0 || total <= 0) {
      setErrorMsg('অর্ডার সম্পন্ন করা যায়নি — কার্টের তথ্য পুনরায় যাচাই করুন।');
      return;
    }
    if (paymentMethod === 'bkash' || paymentMethod === 'nagad') {
      const label = paymentMethod === 'bkash' ? 'bKash' : 'Nagad';
      const senderErr = getBangladeshPhoneValidationError(paymentSenderNumber, label + ' নম্বর');
      if (senderErr) {
        focusInvalidInput('senderPhone', senderErr);
        return;
      }
      if (transactionId.trim().length < 4) {
        focusInvalidInput('trxId', 'অনুগ্রহ করে সঠিক ' + label + ' Transaction ID (TrxID) লিখুন।');
        return;
      }
    }

    submittingRef.current = true;
    const normalizedCustomerPhone = normalizeBangladeshPhone(customerPhone);

    const composedAddress = [
      `গ্রাম: ${village.trim()}`,
      `থানা: ${thana.trim()}`,
      `জেলা: ${city.trim()}`,
      address.trim() ? `বিস্তারিত: ${address.trim()}` : '',
    ]
      .filter(Boolean)
      .join(', ');

    const cleanSenderNo =
      paymentMethod === 'bkash' || paymentMethod === 'nagad'
        ? normalizeBangladeshPhone(paymentSenderNumber)
        : undefined;
    const cleanTrxId =
      paymentMethod === 'bkash' || paymentMethod === 'nagad'
        ? transactionId.trim().toUpperCase()
        : undefined;

    const created = addOrderFromCheckout({
      customerName: customerName.trim(),
      customerPhone: normalizedCustomerPhone,
      address: composedAddress,
      city: city.trim() || (deliveryArea === 'dhaka' ? 'DHAKA' : 'BANGLADESH'),
      deliveryArea,
      paymentMethod,
      paymentSenderNumber: cleanSenderNo,
      transactionId: cleanTrxId,
      couponCode: appliedCoupon?.code,
      discountAmount,
      subtotal,
      deliveryCharge,
      total,
      note: note.trim() || undefined,
      items: items.map((i, idx) => {
        const chosenVariant = getItemVariant(i, idx);
        return {
          productId: i.productId,
          sku: i.sku,
          name: i.name,
          variant: chosenVariant || undefined,
          price: i.price,
          quantity: i.quantity,
          image: i.image,
        };
      }),
    }, customerToken);

    if (
      (paymentMethod === 'bkash' || paymentMethod === 'nagad') &&
      cleanSenderNo &&
      cleanTrxId
    ) {
      void submitPaymentMessage({
        method: paymentMethod,
        senderNumber: cleanSenderNo,
        transactionId: cleanTrxId,
        amount: total,
        customerName: customerName.trim(),
        orderId: created.id,
        note: note.trim() || undefined,
      });
    }

    trackFbPurchase({
      orderId: created.id,
      total: created.total,
      customerPhone: created.customerPhone,
      customerName: created.customerName,
      customerCity: created.city,
      contentName: created.items[0]?.name,
      contentCategory: productLookup.get(created.items[0]?.productId || '')?.category,
      items: created.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        price: item.price,
      })),
    });
    trackLandingEvent({
      slug: MAIN_WEBSITE_TRACKING_SLUG,
      headline: MAIN_WEBSITE_TRACKING_HEADLINE,
      type: 'order',
      amount: created.total,
    });
    window.dispatchEvent(new CustomEvent('bt-website-order-placed'));
    setConfirmedOrder(created);
    onOrderConfirmed(created);
  };

  const handleClose = () => {
    submittingRef.current = false;
    setConfirmedOrder(null);
    setErrorMsg('');
    setInvalidField(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/65 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="CHECKOUT FORM"
    >
      <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto bg-white border border-gray-200 rounded-md shadow-2xl relative my-auto">
        <div className="px-5 py-4 border-b border-gray-200 bg-[#F8F9FA] flex items-center justify-between sticky top-0 z-10">
          <h2 className="text-xl font-extrabold text-[#0B1E40]">
            {confirmedOrder ? 'ORDER CONFIRMED' : 'CHECKOUT & DELIVERY DETAILS'}
          </h2>
          <button
            type="button"
            onClick={handleClose}
            aria-label="CLOSE"
            className="w-8 h-8 border border-gray-300 rounded-xs bg-white hover:bg-[#F26522] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {confirmedOrder ? (
          <div className="p-6 sm:p-10 text-center space-y-5">
            <CheckCircle2 className="w-14 h-14 text-[#007562] mx-auto" strokeWidth={1.75} />
            <div className="space-y-1.5">
              <p className="text-xs font-extrabold text-[#F26522]">THANK YOU, {confirmedOrder.customerName}!</p>
              <h3 className="text-2xl sm:text-3xl font-extrabold text-[#0B1E40]">
                ORDER ID: <span className="font-mono text-[#007562]">{confirmedOrder.id}</span>
              </h3>
              <p className="text-sm text-gray-600 max-w-md mx-auto">
                OUR TEAM WILL CONTACT YOU SHORTLY AT{' '}
                <strong className="font-mono text-[#0B1E40]">{confirmedOrder.customerPhone}</strong>{' '}
                TO CONFIRM DISPATCH.
              </p>
            </div>

            <div className="max-w-md mx-auto bg-gray-50 border border-gray-200 rounded-sm p-4 text-sm space-y-2 text-left">
              <div className="flex justify-between">
                <span className="text-gray-600 font-semibold">PRICE</span>
                <span className="font-bold tabular-nums">{formatBDT(confirmedOrder.subtotal)}</span>
              </div>
              {confirmedOrder.couponCode && confirmedOrder.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span className="font-semibold">DISCOUNT ({confirmedOrder.couponCode})</span>
                  <span className="font-bold tabular-nums">−{formatBDT(confirmedOrder.discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-gray-600 font-semibold">DELIVERY</span>
                <span className="font-bold tabular-nums">
                  {confirmedOrder.deliveryCharge === 0 ? 'FREE' : formatBDT(confirmedOrder.deliveryCharge)}
                </span>
              </div>
              <div className="flex justify-between text-base font-extrabold pt-2 border-t border-gray-300">
                <span>TOTAL</span>
                <span className="text-[#F26522] tabular-nums">{formatBDT(confirmedOrder.total)}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {(() => {
                const waNum = sanitizePhoneForWhatsApp(
                  settings.whatsapp || settings.phone || DEFAULT_SITE_SETTINGS.whatsapp
                );
                if (!waNum) return null;
                return (
                  <a
                    href={`https://wa.me/${waNum}?text=${encodeURIComponent(
                      `${PRODUCT_WHATSAPP_INTRO}${confirmedOrder.items[0]?.sku ? `\n\n${getProductShareUrl(confirmedOrder.items[0].sku)}` : ''}\n\nOrder ID: ${confirmedOrder.id}\nনাম: ${confirmedOrder.customerName}\nমোট: ${formatBDT(confirmedOrder.total)}`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackFbContact('WhatsAppOrderConfirmed')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#25D366] hover:bg-[#1EB857] text-white rounded-sm font-extrabold text-sm transition-colors normal-case"
                  >
                    <WhatsAppIcon className="w-4 h-4 shrink-0" />
                    <span>WhatsApp-এ কনফার্ম করুন</span>
                  </a>
                );
              })()}
              <button
                type="button"
                onClick={() => onOpenInvoice(confirmedOrder)}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#007562] text-white rounded-sm font-extrabold text-sm hover:bg-[#005C4D] cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>PRINT INVOICE</span>
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="px-5 py-2.5 bg-gray-100 text-[#0B1E40] border border-gray-300 rounded-sm font-bold text-sm hover:bg-[#0B1E40] hover:text-white cursor-pointer"
              >
                BACK TO STORE
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            noValidate
            autoComplete="off"
            data-form-type="other"
            className="p-5 sm:p-7 grid grid-cols-1 lg:grid-cols-12 gap-7"
          >
            {/* Left Form */}
            <div className="lg:col-span-7 space-y-5">
              {/* Mobile-first Product Preview + Large Image + Size Selector */}
              <div className="lg:hidden bg-[#F8FAFC] border border-gray-200 rounded-sm p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-[#0B1E40] tracking-wide">
                    অর্ডারের পণ্য ({orderQtySummaryLabel})
                  </span>
                  <span className="text-xs font-black text-[#F26522] tabular-nums">
                    {formatBDT(subtotal)}
                  </span>
                </div>
                <ul className="divide-y divide-gray-200/80 space-y-2.5">
                  {items.map((item, idx) => {
                    const itemKey = getItemKey(item, idx);
                    const availableSizes = getAvailableSizesForItem(item);
                    const activeVariant = getItemVariant(item, idx);
                    const imgSrc = item.image || findProductForItem(item)?.image || '';
                    return (
                      <li key={`m-${itemKey}`} className="pt-2.5 first:pt-0 space-y-2.5">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => imgSrc && setZoomImage({ src: imgSrc, alt: item.name })}
                            aria-label="ছবি বড় করে দেখুন"
                            className="relative w-24 h-24 shrink-0 rounded-xs overflow-hidden border border-gray-300 bg-white p-1 flex items-center justify-center cursor-zoom-in shadow-2xs"
                          >
                            <SafeImage
                              src={imgSrc}
                              alt={item.name}
                              eager
                              className="w-full h-full object-contain"
                            />
                            <span className="absolute bottom-1 right-1 w-5 h-5 rounded-xs bg-[#0B1E40]/75 text-white flex items-center justify-center">
                              <ZoomIn className="w-3 h-3" />
                            </span>
                          </button>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="normal-case text-[13px] font-extrabold text-[#0B1E40] line-clamp-2 leading-snug">
                              {item.name}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-bold text-gray-600">
                              <span>QTY: {item.quantity}</span>
                              {activeVariant && (
                                <span className="text-[#007562] font-extrabold normal-case">
                                  · সাইজ: {activeVariant}
                                </span>
                              )}
                            </div>
                            <div className="text-sm font-black text-[#F26522] tabular-nums">
                              {formatBDT(item.price * item.quantity)}
                            </div>
                          </div>
                        </div>

                        {availableSizes.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-[#0B1E40]">
                              <span>সাইজ সিলেক্ট করুন:</span>
                              {activeVariant && (
                                <span className="text-[#007562] normal-case">
                                  সিলেক্টেড: {activeVariant}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {availableSizes.map((size) => {
                                const selected = activeVariant === size;
                                return (
                                  <button
                                    key={size}
                                    type="button"
                                    onClick={() =>
                                      setSelectedVariants((prev) => ({
                                        ...prev,
                                        [itemKey]: size,
                                      }))
                                    }
                                    className={`normal-case min-w-[44px] h-9 px-3 text-xs font-black border-2 rounded-xs cursor-pointer transition-colors ${
                                      selected
                                        ? 'bg-[#007562] text-white border-[#007562] shadow-xs'
                                        : 'bg-white text-[#0B1E40] border-gray-300 hover:border-[#F26522]'
                                    }`}
                                  >
                                    {size}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              {errorMsg && (
                <div className="bg-red-50 border border-red-300 rounded-xs p-3 text-xs font-bold text-red-700">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#0B1E40] mb-1">
                    FULL NAME *
                  </label>
                  <input
                    ref={nameRef}
                    type="text"
                    name="co_fld_1"
                    required
                    enterKeyHint="next"
                    aria-invalid={invalidField === 'name'}
                    {...NO_AUTOFILL_INPUT_PROPS}
                    value={customerName}
                    onChange={(e) => {
                      setCustomerName(e.target.value);
                      clearFieldError('name');
                    }}
                    placeholder="পূর্ণ নাম লিখুন / Full Name"
                    className={`normal-case w-full h-10 px-3 rounded-xs text-sm focus:outline-none transition-colors border ${
                      invalidField === 'name'
                        ? 'bg-red-50/70 border-red-500 ring-2 ring-red-200 focus:border-red-600'
                        : 'bg-gray-50 border-gray-300 focus:border-[#F26522]'
                    }`}
                  />
                  {invalidField === 'name' && (
                    <p className="mt-1 text-xs font-bold text-red-600 normal-case">{errorMsg}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0B1E40] mb-1">
                    MOBILE NUMBER *
                  </label>
                  <input
                    ref={phoneRef}
                    type="text"
                    name="co_fld_2"
                    required
                    inputMode="numeric"
                    enterKeyHint="next"
                    aria-invalid={invalidField === 'phone'}
                    {...NO_AUTOFILL_INPUT_PROPS}
                    value={customerPhone}
                    onChange={(e) => {
                      setCustomerPhone(e.target.value);
                      clearFieldError('phone');
                    }}
                    placeholder="01XXXXXXXXX"
                    className={`normal-case w-full h-10 px-3 rounded-xs text-sm font-mono focus:outline-none transition-colors border ${
                      invalidField === 'phone'
                        ? 'bg-red-50/70 border-red-500 ring-2 ring-red-200 focus:border-red-600'
                        : 'bg-gray-50 border-gray-300 focus:border-[#F26522]'
                    }`}
                  />
                  {invalidField === 'phone' && (
                    <p className="mt-1 text-xs font-bold text-red-600 normal-case">{errorMsg}</p>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-xs font-extrabold text-[#0B1E40]">
                    ডেলিভারি ঠিকানা (গ্রাম, থানা, জেলা) *
                  </span>
                  <span className="text-[10.5px] font-bold text-[#007562] normal-case">
                    বাংলা বা ইংরেজি উভয় ভাষায় লিখতে পারবেন
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-[#0B1E40] mb-1 normal-case">
                      গ্রাম / এলাকা *
                    </label>
                    <input
                      ref={villageRef}
                      type="text"
                      name="co_fld_3"
                      required
                      enterKeyHint="next"
                      aria-invalid={invalidField === 'village'}
                      {...NO_AUTOFILL_INPUT_PROPS}
                      value={village}
                      onChange={(e) => {
                        setVillage(e.target.value);
                        clearFieldError('village');
                      }}
                      placeholder="গ্রাম বা এলাকার নাম"
                      className={`normal-case w-full h-10 px-3 rounded-xs text-sm focus:outline-none transition-colors border ${
                        invalidField === 'village'
                          ? 'bg-red-50/70 border-red-500 ring-2 ring-red-200 focus:border-red-600'
                          : 'bg-gray-50 border-gray-300 focus:border-[#F26522]'
                      }`}
                    />
                    {invalidField === 'village' && (
                      <p className="mt-1 text-[11px] font-bold text-red-600 normal-case">{errorMsg}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#0B1E40] mb-1 normal-case">
                      থানা / উপজেলা *
                    </label>
                    <input
                      ref={thanaRef}
                      type="text"
                      name="co_fld_4"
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
                          district: city,
                          thana: nextThana,
                        });
                        if (detected) setDeliveryArea(detected);
                      }}
                      placeholder="থানা বা উপজেলার নাম"
                      className={`normal-case w-full h-10 px-3 rounded-xs text-sm focus:outline-none transition-colors border ${
                        invalidField === 'thana'
                          ? 'bg-red-50/70 border-red-500 ring-2 ring-red-200 focus:border-red-600'
                          : 'bg-gray-50 border-gray-300 focus:border-[#F26522]'
                      }`}
                    />
                    {invalidField === 'thana' && (
                      <p className="mt-1 text-[11px] font-bold text-red-600 normal-case">{errorMsg}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#0B1E40] mb-1 normal-case">
                      জেলা *
                    </label>
                    <DistrictSelect
                      ref={cityRef}
                      name="co_fld_5"
                      enterKeyHint="next"
                      invalid={invalidField === 'city'}
                      value={city}
                      onChange={(val) => {
                        setCity(val);
                        clearFieldError('city');
                        const detected = detectDeliveryAreaFromLocation({
                          district: val,
                          thana,
                        });
                        if (detected) setDeliveryArea(detected);
                      }}
                      placeholder="জেলা সিলেক্ট / লিখুন"
                      className={
                        invalidField === 'city'
                          ? 'bg-red-50/70 border-red-500 ring-2 ring-red-200 focus:border-red-600'
                          : 'bg-gray-50 border-gray-300 focus:border-[#F26522]'
                      }
                    />
                    {invalidField === 'city' && (
                      <p className="mt-1 text-[11px] font-bold text-red-600 normal-case">{errorMsg}</p>
                    )}
                  </div>
                </div>

                <div>
                  <label className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-[#0B1E40] mb-1 normal-case">
                    <span>আরো বিস্তারিত লিখতে চাইলে এখানে লিখুন (ঐচ্ছিক / Optional)</span>
                    <span className="text-[10px] font-semibold text-gray-500">
                      বাংলায় লিখুন (ইংরেজিতেও লিখতে পারবেন)
                    </span>
                  </label>
                  <textarea
                    rows={2}
                    name="co_fld_6"
                    enterKeyHint="next"
                    {...NO_AUTOFILL_INPUT_PROPS}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="বাসা/বাড়ি নং, রোড, বাজার বা পরিচিত স্থান (Bangla / English)"
                    className="normal-case w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-xs text-sm focus:border-[#F26522] focus:outline-none resize-none"
                  />
                </div>
              </div>

              {/* Delivery Area */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-[#0B1E40] flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[#F26522]" />
                  <span>DELIVERY AREA</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryArea('dhaka')}
                    className={`px-2.5 py-1.5 border-2 rounded-xs text-left transition-colors cursor-pointer ${
                      deliveryArea === 'dhaka'
                        ? 'border-[#F26522] bg-[#F26522] text-white'
                        : 'border-gray-300 bg-gray-50 text-[#0B1E40]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 leading-tight">
                      <span className="text-[11px] font-extrabold whitespace-nowrap normal-case">ঢাকার ভিতরে</span>
                      <span className="text-[11px] font-black tabular-nums normal-case whitespace-nowrap">
                        {effectiveDhakaCharge === 0 ? 'ফ্রি' : formatBDT(effectiveDhakaCharge)}
                      </span>
                    </div>
                    <div className="text-[9.5px] font-semibold opacity-95 mt-0.5 leading-[1.25] normal-case">
                      ডেলিভারি হতে সর্বোচ্চ ৭ দিন সময় লাগতে পারে, এর আগেও হতে পারে।
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryArea('outside')}
                    className={`px-2.5 py-1.5 border-2 rounded-xs text-left transition-colors cursor-pointer ${
                      deliveryArea === 'outside'
                        ? 'border-[#F26522] bg-[#F26522] text-white'
                        : 'border-gray-300 bg-gray-50 text-[#0B1E40]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 leading-tight">
                      <span className="text-[11px] font-extrabold whitespace-nowrap normal-case">ঢাকার বাইরে</span>
                      <span className="text-[11px] font-black tabular-nums normal-case whitespace-nowrap">
                        {effectiveOutsideCharge === 0 ? 'ফ্রি' : formatBDT(effectiveOutsideCharge)}
                      </span>
                    </div>
                    <div className="text-[9.5px] font-semibold opacity-95 mt-0.5 leading-[1.25] normal-case">
                      ডেলিভারি হতে সর্বোচ্চ ৭ দিন সময় লাগতে পারে, এর আগেও হতে পারে।
                    </div>
                  </button>
                </div>
              </div>

              {/* Payment Method */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-[#0B1E40]">PAYMENT METHOD</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      {
                        id: 'cod',
                        label: 'CASH ON DELIVERY',
                        activeBorder: 'border-[#007562] bg-[#F0FDF9]',
                        badgeBg: 'bg-[#007562]',
                        logo: (
                          <svg viewBox="0 0 40 28" className="w-9 h-6 shrink-0" aria-hidden="true">
                            <rect x="1" y="3" width="38" height="22" rx="3" fill="#007562" />
                            <rect x="4" y="6" width="32" height="16" rx="1.5" fill="none" stroke="#B7F0DF" strokeWidth="1.2" />
                            <circle cx="20" cy="14" r="5" fill="#B7F0DF" />
                            <text x="20" y="17.2" textAnchor="middle" fontSize="9" fontWeight="900" fill="#007562">৳</text>
                            <circle cx="8" cy="14" r="1.4" fill="#B7F0DF" />
                            <circle cx="32" cy="14" r="1.4" fill="#B7F0DF" />
                          </svg>
                        ),
                      },
                      {
                        id: 'bkash',
                        label: 'bKash',
                        activeBorder: 'border-[#E2136E] bg-[#FDF2F7]',
                        badgeBg: 'bg-[#E2136E]',
                        logo: (
                          <svg viewBox="0 0 36 32" className="w-8 h-7 shrink-0" aria-hidden="true">
                            <polygon points="16,2 25,14 14,19" fill="#E2136E" />
                            <polygon points="14,19 25,14 29,22" fill="#C40F5E" />
                            <polygon points="3,10 16,2 14,19" fill="#EC3D8B" />
                            <polygon points="14,19 29,22 18,30" fill="#A90C50" />
                            <polygon points="25,14 34,12 29,22" fill="#F05DA0" />
                          </svg>
                        ),
                      },
                      {
                        id: 'nagad',
                        label: 'Nagad',
                        activeBorder: 'border-[#EC1C24] bg-[#FFF5F5]',
                        badgeBg: 'bg-[#EC1C24]',
                        logo: (
                          <svg viewBox="0 0 36 32" className="w-8 h-7 shrink-0" aria-hidden="true">
                            <circle cx="18" cy="17" r="11" fill="#F6921E" />
                            <path d="M18 6 C23 9, 27 14, 24 22 C21 18, 17 16, 13 17 C13 11, 15 8, 18 6 Z" fill="#EC1C24" />
                            <path d="M19 3 C23 5, 25 8, 25 11 C22 10, 20 8, 19 3 Z" fill="#F7941D" />
                            <circle cx="18" cy="19" r="3.5" fill="#FFF7ED" />
                          </svg>
                        ),
                      },
                      {
                        id: 'card',
                        label: 'CARD',
                        activeBorder: 'border-[#0B1E40] bg-[#F1F5F9]',
                        badgeBg: 'bg-[#0B1E40]',
                        logo: (
                          <svg viewBox="0 0 42 28" className="w-9 h-6 shrink-0" aria-hidden="true">
                            <rect x="1" y="2" width="40" height="24" rx="3" fill="#0B1E40" />
                            <rect x="5" y="7" width="8" height="6" rx="1" fill="#FBBF24" />
                            <circle cx="28" cy="17" r="4.5" fill="#EB001B" />
                            <circle cx="33" cy="17" r="4.5" fill="#F79E1B" fillOpacity="0.9" />
                          </svg>
                        ),
                      },
                    ] as {
                      id: PaymentMethod;
                      label: string;
                      activeBorder: string;
                      badgeBg: string;
                      logo: ReactNode;
                    }[]
                  ).map((pm) => {
                    const isActive = paymentMethod === pm.id;
                    return (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => setPaymentMethod(pm.id)}
                        className={`relative px-2 py-2.5 border-2 rounded-xs flex flex-col items-center justify-center gap-1.5 min-h-[68px] transition-colors cursor-pointer ${
                          isActive
                            ? pm.activeBorder
                            : 'border-gray-200 bg-white hover:border-gray-400'
                        }`}
                      >
                        {isActive && (
                          <span
                            className={`absolute top-1 right-1 w-4 h-4 rounded-full ${pm.badgeBg} text-white flex items-center justify-center`}
                          >
                            <Check className="w-2.5 h-2.5" strokeWidth={3.5} />
                          </span>
                        )}
                        {pm.logo}
                        <span
                          className={`text-[10.5px] font-black leading-tight text-center ${
                            pm.id === 'bkash'
                              ? 'text-[#E2136E]'
                              : pm.id === 'nagad'
                                ? 'text-[#EC1C24]'
                                : pm.id === 'cod'
                                  ? 'text-[#007562]'
                                  : 'text-[#0B1E40]'
                          }`}
                        >
                          {pm.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {(paymentMethod === 'bkash' || paymentMethod === 'nagad') && (() => {
                  const isBkash = paymentMethod === 'bkash';
                  const methodLabel = isBkash ? 'bKash' : 'Nagad';
                  const merchantNumber = isBkash
                    ? (settings.bkashNumber || '').trim() ||
                      (settings.phone || '').trim() ||
                      DEFAULT_SITE_SETTINGS.bkashNumber ||
                      ''
                    : (settings.nagadNumber || '').trim() ||
                      (settings.phone || '').trim() ||
                      '';
                  const accentBorder = isBkash ? 'border-[#E2136E]' : 'border-[#EC1C24]';
                  const accentBg = isBkash ? 'bg-[#FDF2F7]' : 'bg-[#FFF5F5]';
                  const accentText = isBkash ? 'text-[#9D174D]' : 'text-[#B91C1C]';
                  const btnBg = isBkash
                    ? 'bg-[#E2136E] hover:bg-[#BE123C]'
                    : 'bg-[#EC1C24] hover:bg-[#B91C1C]';

                  return (
                    <div className={`mt-2 p-3 border-2 ${accentBorder} ${accentBg} rounded-xs space-y-2.5 normal-case`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className={`text-[11px] font-extrabold ${accentText}`}>
                            {methodLabel} পার্সোনাল / মার্চেন্ট নম্বর:
                          </div>
                          <div className="text-base font-mono font-black text-[#0F172A] tracking-wide">
                            {merchantNumber}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(merchantNumber);
                              setCopiedMerchantNo(true);
                              setTimeout(() => setCopiedMerchantNo(false), 1600);
                            } catch {
                              setCopiedMerchantNo(false);
                            }
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs text-[11px] font-black text-white cursor-pointer ${btnBg}`}
                        >
                          {copiedMerchantNo ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>COPIED</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>COPY</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-extrabold text-[#0B1E40] mb-1">
                            {methodLabel} নম্বর (যে নম্বর থেকে পাঠিয়েছেন) *
                          </label>
                          <input
                            ref={senderPhoneRef}
                            type="text"
                            name="co_fld_7"
                            inputMode="numeric"
                            enterKeyHint="next"
                            aria-invalid={invalidField === 'senderPhone'}
                            {...NO_AUTOFILL_INPUT_PROPS}
                            value={paymentSenderNumber}
                            onChange={(e) => {
                              setPaymentSenderNumber(e.target.value);
                              clearFieldError('senderPhone');
                            }}
                            placeholder="01XXXXXXXXX"
                            className={`w-full h-10 px-3 rounded-xs text-sm font-mono font-bold focus:outline-none border transition-colors ${
                              invalidField === 'senderPhone'
                                ? 'bg-red-50/70 border-red-500 ring-2 ring-red-200 focus:border-red-600'
                                : `bg-white border-gray-300 focus:border-2 ${isBkash ? 'focus:border-[#E2136E]' : 'focus:border-[#EC1C24]'}`
                            }`}
                          />
                          {invalidField === 'senderPhone' && (
                            <p className="mt-1 text-[11px] font-bold text-red-600 normal-case">{errorMsg}</p>
                          )}
                        </div>
                        <div>
                          <label className="block text-[11px] font-extrabold text-[#0B1E40] mb-1">
                            Transaction ID (TrxID) *
                          </label>
                          <input
                            ref={trxIdRef}
                            type="text"
                            name="co_fld_8"
                            enterKeyHint="done"
                            aria-invalid={invalidField === 'trxId'}
                            {...NO_AUTOFILL_INPUT_PROPS}
                            value={transactionId}
                            onChange={(e) => {
                              setTransactionId(e.target.value);
                              clearFieldError('trxId');
                            }}
                            placeholder="যেমন: BKH92KL81X"
                            className={`w-full h-10 px-3 rounded-xs text-sm font-mono font-bold uppercase focus:outline-none border transition-colors ${
                              invalidField === 'trxId'
                                ? 'bg-red-50/70 border-red-500 ring-2 ring-red-200 focus:border-red-600'
                                : `bg-white border-gray-300 focus:border-2 ${isBkash ? 'focus:border-[#E2136E]' : 'focus:border-[#EC1C24]'}`
                            }`}
                          />
                          {invalidField === 'trxId' && (
                            <p className="mt-1 text-[11px] font-bold text-red-600 normal-case">{errorMsg}</p>
                          )}
                        </div>
                      </div>
                      <p className="text-[11px] font-semibold text-gray-600">
                        টাকা পাঠিয়ে আপনার {methodLabel} নম্বর ও TrxID দিলে অ্যাডমিন MESSAGE প্যানেলে সাথে সাথে চলে যাবে।
                      </p>
                    </div>
                  );
                })()}
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1E40] mb-1">
                  ORDER NOTE (OPTIONAL)
                </label>
                <input
                  type="text"
                  name="co_fld_9"
                  enterKeyHint="done"
                  {...NO_AUTOFILL_INPUT_PROPS}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="যেমন: সন্ধ্যার পর ডেলিভারি দিন / e.g. Deliver in the evening"
                  className="normal-case w-full h-10 px-3 bg-gray-50 border border-gray-300 rounded-xs text-sm focus:border-[#F26522] focus:outline-none"
                />
              </div>
            </div>

            {/* Right Summary — Clean & Uncluttered with Crisp Thumbnails */}
            <div className="lg:col-span-5 bg-white border border-gray-200 rounded-sm p-5 h-fit space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-gray-200">
                <h3 className="text-sm font-black text-[#0B1E40]">ORDER SUMMARY</h3>
                <span className="text-[11px] font-extrabold text-[#007562]">
                  {orderQtySummaryLabel}
                </span>
              </div>

              <ul className="divide-y divide-gray-100 max-h-[440px] overflow-y-auto pr-1">
                {items.map((item, idx) => {
                  const itemKey = getItemKey(item, idx);
                  const availableSizes = getAvailableSizesForItem(item);
                  const activeVariant = getItemVariant(item, idx);
                  const imgSrc = item.image || findProductForItem(item)?.image || '';
                  return (
                    <li
                      key={itemKey}
                      className="py-3 first:pt-1 last:pb-1 space-y-2.5"
                    >
                      <div className="flex items-center gap-3.5">
                        <button
                          type="button"
                          onClick={() => imgSrc && setZoomImage({ src: imgSrc, alt: item.name })}
                          aria-label="ছবি বড় করে দেখুন"
                          className="relative group w-20 h-20 sm:w-24 sm:h-24 shrink-0 rounded-xs overflow-hidden border border-gray-200 bg-white p-1 flex items-center justify-center cursor-zoom-in shadow-2xs hover:border-[#F26522] transition-colors"
                        >
                          <SafeImage
                            src={imgSrc}
                            alt={item.name}
                            eager
                            className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-200"
                          />
                          <span className="absolute bottom-1 right-1 w-5 h-5 rounded-xs bg-[#0B1E40]/75 text-white flex items-center justify-center">
                            <ZoomIn className="w-3 h-3" />
                          </span>
                        </button>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="normal-case text-[13px] sm:text-sm font-extrabold text-[#0B1E40] line-clamp-2 leading-snug">
                            {item.name}
                          </div>
                          <div className="text-[11px] font-bold text-gray-600 flex flex-wrap items-center gap-x-2">
                            <span>QTY: {item.quantity}</span>
                            {activeVariant && (
                              <span className="text-[#007562] font-extrabold normal-case">
                                · সাইজ: {activeVariant}
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-black text-[#F26522] tabular-nums">
                            {formatBDT(item.price * item.quantity)}
                          </div>
                        </div>
                      </div>

                      {availableSizes.length > 0 && (
                        <div className="bg-gray-50 border border-gray-200 rounded-xs p-2 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-[#0B1E40]">
                            <span>সাইজ সিলেক্ট করুন:</span>
                            {activeVariant && (
                              <span className="text-[#007562] normal-case">
                                সিলেক্টেড: {activeVariant}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {availableSizes.map((size) => {
                              const selected = activeVariant === size;
                              return (
                                <button
                                  key={size}
                                  type="button"
                                  onClick={() =>
                                    setSelectedVariants((prev) => ({
                                      ...prev,
                                      [itemKey]: size,
                                    }))
                                  }
                                  className={`normal-case min-w-[42px] h-9 px-3 text-xs font-black border-2 rounded-xs cursor-pointer transition-colors ${
                                    selected
                                      ? 'bg-[#007562] text-white border-[#007562] shadow-xs'
                                      : 'bg-white text-[#0B1E40] border-gray-300 hover:border-[#F26522]'
                                  }`}
                                >
                                  {size}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              <div className="space-y-2 text-xs sm:text-sm pt-3 border-t border-gray-200">
                <div className="flex justify-between">
                  <span className="text-gray-600 font-semibold">PRICE</span>
                  <span className="font-bold text-[#0B1E40] tabular-nums">{formatBDT(subtotal)}</span>
                </div>
                {appliedCoupon?.code && discountAmount > 0 && (
                  <div className="flex justify-between text-[#007562]">
                    <span className="font-semibold">DISCOUNT ({appliedCoupon.code})</span>
                    <span className="font-bold tabular-nums">−{formatBDT(discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-gray-600 font-semibold">DELIVERY</span>
                  <span className="font-bold text-[#0B1E40] tabular-nums">
                    {deliveryCharge === 0 ? 'FREE' : formatBDT(deliveryCharge)}
                  </span>
                </div>
                <div className="flex justify-between items-baseline text-base sm:text-lg font-black pt-2.5 border-t border-gray-200">
                  <span className="text-[#0B1E40]">TOTAL</span>
                  <span className="text-[#F26522] tabular-nums">{formatBDT(total)}</span>
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3.5 bg-[#F26522] text-white rounded-xs hover:bg-[#D95316] font-black text-sm transition-colors cursor-pointer"
              >
                অর্ডার কনফার্ম করুন · {formatBDT(total)}
              </button>

              {(() => {
                const waNum = sanitizePhoneForWhatsApp(
                  settings.whatsapp || settings.phone || DEFAULT_SITE_SETTINGS.whatsapp
                );
                if (!waNum) return null;
                return (
                  <a
                    href={`https://wa.me/${waNum}?text=${encodeURIComponent(
                      `${PRODUCT_WHATSAPP_INTRO}${items[0]?.sku ? `\n\n${getProductShareUrl(items[0].sku)}` : ''}\n\n${items
                        .map(
                          (i, idx) =>
                            `• ${i.name}${getItemVariant(i, idx) ? ` (সাইজ: ${getItemVariant(i, idx)})` : ''} x${i.quantity} - ${formatBDT(i.price * i.quantity)}`
                        )
                        .join('\n')}\nমোট: ${formatBDT(total)}`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackFbContact('WhatsAppCheckout')}
                    className="w-full py-2.5 bg-[#25D366] hover:bg-[#1EB857] text-white rounded-xs font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors normal-case"
                  >
                    <WhatsAppIcon className="w-4 h-4 shrink-0" />
                    <span>WhatsApp-এ অর্ডার / যোগাযোগ করুন</span>
                  </a>
                );
              })()}

              {/* Product Description directly below Confirm Order button (preserves exact Bangla or English language & case) */}
              {descriptionItems.length > 0 && (
                <div className="pt-3 mt-1 border-t border-gray-200 space-y-2.5">
                  <div className="text-[11px] font-black text-[#0B1E40] tracking-wide">
                    পণ্যের বিবরণ / DESCRIPTION
                  </div>
                  <div className="space-y-2.5">
                    {descriptionItems.map((entry) => (
                      <div
                        key={entry.id}
                        className="bg-gray-50 border border-gray-200 rounded-xs p-2.5 space-y-1"
                      >
                        {descriptionItems.length > 1 && (
                          <div className="normal-case text-[11px] font-extrabold text-[#0B1E40]">
                            {entry.name}
                          </div>
                        )}
                        {entry.desc && (
                          <p className="normal-case text-xs font-medium text-gray-700 leading-relaxed whitespace-pre-line">
                            {entry.desc}
                          </p>
                        )}
                        {entry.descEn && (
                          <p className="normal-case text-xs font-medium text-gray-600 leading-relaxed whitespace-pre-line">
                            {entry.descEn}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </form>
        )}
      </div>

      {zoomImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="পণ্যের বড় ছবি"
          onClick={() => setZoomImage(null)}
          className="fixed inset-0 z-[60] bg-black/85 p-4 flex flex-col items-center justify-center gap-3"
        >
          <button
            type="button"
            onClick={() => setZoomImage(null)}
            aria-label="বন্ধ করুন"
            className="self-end w-10 h-10 rounded-full bg-white text-[#0B1E40] flex items-center justify-center shadow-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[80vh] bg-white rounded-xs p-2 flex items-center justify-center overflow-hidden shadow-2xl"
          >
            <SafeImage
              src={zoomImage.src}
              alt={zoomImage.alt}
              eager
              className="w-full h-full max-h-[75vh] object-contain"
            />
          </div>
          <p className="text-xs sm:text-sm font-bold text-white text-center normal-case">
            {zoomImage.alt}
          </p>
        </div>
      )}
    </div>
  );
}
