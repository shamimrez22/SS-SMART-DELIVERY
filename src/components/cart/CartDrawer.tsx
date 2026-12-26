import { useState, type FormEvent } from 'react';
import { Minus, Plus, ShoppingBag, Tag, Trash2, X } from 'lucide-react';
import type { CartItem, CouponDefinition, SiteSettings } from '../../types';
import { formatBDT } from '../../utils/formatters';
import { SafeImage } from '../common/SafeImage';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  settings: SiteSettings;
  coupons: CouponDefinition[];
  appliedCoupon: CouponDefinition | null;
  onClose: () => void;
  onUpdateQty: (productId: string, variant: string | undefined, qty: number) => void;
  onRemoveItem: (productId: string, variant: string | undefined) => void;
  onApplyCoupon: (coupon: CouponDefinition | null) => void;
  onProceedCheckout: () => void;
}

export function CartDrawer({
  open,
  items,
  settings,
  coupons,
  appliedCoupon,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onApplyCoupon,
  onProceedCheckout,
}: CartDrawerProps) {
  const [couponInput, setCouponInput] = useState('');
  const [couponMsg, setCouponMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!open) return null;

  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const discountAmount =
    appliedCoupon && appliedCoupon.type === 'percent' && subtotal >= appliedCoupon.minOrder
      ? Math.round((subtotal * appliedCoupon.value) / 100)
      : 0;
  const remainingForFreeShip = Math.max(0, settings.freeDeliveryThreshold - subtotal);
  const estimatedTotal = Math.max(0, subtotal - discountAmount);
  const isCouponFreeShipping =
    Boolean(appliedCoupon && appliedCoupon.type === 'free_shipping' && subtotal >= appliedCoupon.minOrder);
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

  const activeCoupons = coupons.filter((c) => c.active !== false);
  const couponHints = activeCoupons.map((c) => c.code).join(' / ');

  const handleCouponSubmit = (e: FormEvent) => {
    e.preventDefault();
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    const found = activeCoupons.find((c) => c.code.toUpperCase() === code);
    if (!found) {
      setCouponMsg({
        type: 'err',
        text: couponHints
          ? `INVALID COUPON CODE. ACTIVE CODES: ${activeCoupons.map((c) => c.code).join(', ')}`
          : 'NO ACTIVE COUPONS RIGHT NOW.',
      });
      return;
    }
    if (subtotal < found.minOrder) {
      setCouponMsg({
        type: 'err',
        text: `MINIMUM ORDER OF ${formatBDT(found.minOrder)} REQUIRED FOR THIS COUPON.`,
      });
      return;
    }
    onApplyCoupon(found);
    setCouponMsg({ type: 'ok', text: `${found.code} APPLIED (${found.label}).` });
    setCouponInput('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 sm:backdrop-blur-[2px] overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-label="SHOPPING BAG"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full bg-white border-l border-gray-200 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between bg-[#F8F9FA]">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-[#F26522]" />
            <h2 className="text-lg font-extrabold text-[#0B1E40]">
              SHOPPING CART ({items.reduce((s, i) => s + i.quantity, 0)})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="CLOSE"
            className="w-8 h-8 border border-gray-300 rounded-xs bg-white hover:bg-[#F26522] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Free Delivery Progress */}
        {items.length > 0 && (
          <div className="px-5 py-3 bg-orange-50/70 border-b border-orange-200/70 text-xs font-semibold">
            {remainingForFreeShip > 0 ? (
              <p className="text-gray-700">
                ADD <strong className="text-[#F26522] tabular-nums">{formatBDT(remainingForFreeShip)}</strong>{' '}
                MORE FOR FREE NATIONWIDE DELIVERY!
              </p>
            ) : (
              <p className="text-emerald-700 font-bold">
                CONGRATULATIONS! FREE NATIONWIDE DELIVERY IS UNLOCKED.
              </p>
            )}
            <div className="h-1.5 bg-orange-200/70 mt-2 overflow-hidden rounded-full">
              <div
                className="h-full bg-[#F26522] transition-all duration-300"
                style={{
                  width: `${Math.min(100, (subtotal / Math.max(1, settings.freeDeliveryThreshold)) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Item List */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 gap-3">
              <ShoppingBag className="w-10 h-10 text-gray-300" strokeWidth={1.5} />
              <p className="text-base font-extrabold text-[#0B1E40]">YOUR CART IS EMPTY</p>
              <p className="text-xs text-gray-500">ADD YOUR FAVORITE ITEMS TO CHECK OUT.</p>
            </div>
          ) : (
            items.map((item) => (
              <div
                key={`${item.productId}-${item.variant || 'default'}`}
                className="flex gap-3.5 pb-4 border-b border-gray-200"
              >
                <div className="w-20 h-20 shrink-0 border border-gray-200 rounded-xs bg-white p-1 overflow-hidden flex items-center justify-center">
                  <SafeImage src={item.image} alt={item.name} className="w-full h-full object-contain" />
                </div>
                <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-[#0B1E40] leading-snug line-clamp-2">
                      {item.name}
                    </h3>
                    <div className="text-[11px] font-medium text-gray-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono">{item.sku}</span>
                      {item.variant && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.variant}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center border border-gray-300 rounded-xs bg-gray-50">
                      <button
                        type="button"
                        aria-label="DECREASE QUANTITY"
                        onClick={() => onUpdateQty(item.productId, item.variant, item.quantity - 1)}
                        className="w-7 h-7 flex items-center justify-center hover:bg-gray-200 cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-7 text-center font-mono text-xs font-bold tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label="INCREASE QUANTITY"
                        onClick={() => onUpdateQty(item.productId, item.variant, item.quantity + 1)}
                        className="w-7 h-7 flex items-center justify-center hover:bg-gray-200 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-extrabold text-[#F26522] tabular-nums">
                        {formatBDT(item.price * item.quantity)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.productId, item.variant)}
                        aria-label="REMOVE ITEM"
                        className="text-gray-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer / Coupon / Checkout */}
        {items.length > 0 && (
          <div className="p-5 border-t border-gray-200 bg-[#F8F9FA] space-y-4">
            <form onSubmit={handleCouponSubmit} className="space-y-2">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value)}
                    placeholder={couponHints ? `COUPON (${couponHints})` : 'ENTER COUPON CODE'}
                    className="w-full h-9 pl-8 pr-2.5 bg-white border border-gray-300 rounded-xs text-xs font-mono uppercase focus:border-[#F26522] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="h-9 px-3.5 bg-[#0B1E40] text-white rounded-xs text-xs font-bold hover:bg-[#F26522] transition-colors shrink-0 cursor-pointer"
                >
                  APPLY
                </button>
              </div>
              {couponMsg && (
                <p
                  className={`text-xs font-bold ${
                    couponMsg.type === 'ok' ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {couponMsg.text}
                </p>
              )}
              {appliedCoupon && (
                <div className="flex items-center justify-between text-xs bg-white border border-emerald-300 rounded-xs px-2.5 py-1.5">
                  <span className="font-bold text-emerald-700">
                    ACTIVE: {appliedCoupon.code} ({appliedCoupon.label})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onApplyCoupon(null);
                      setCouponMsg(null);
                    }}
                    className="text-red-600 font-bold hover:underline cursor-pointer"
                  >
                    REMOVE
                  </button>
                </div>
              )}
            </form>

            <div className="space-y-1.5 text-sm pt-2 border-t border-gray-200">
              <div className="flex justify-between">
                <span className="text-gray-600 font-semibold">SUBTOTAL</span>
                <span className="font-bold tabular-nums">{formatBDT(subtotal)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span className="font-semibold">DISCOUNT</span>
                  <span className="font-bold tabular-nums">−{formatBDT(discountAmount)}</span>
                </div>
              )}
              <div className="flex items-start justify-between gap-2 text-xs text-gray-600">
                <span className="shrink-0 font-semibold">DELIVERY CHARGE</span>
                <span className="text-right normal-case leading-snug">
                  <span className="font-bold text-[#0B1E40] tabular-nums">
                    ঢাকা: {effectiveDhakaCharge === 0 ? 'ফ্রি' : formatBDT(effectiveDhakaCharge)} · বাইরে:{' '}
                    {effectiveOutsideCharge === 0 ? 'ফ্রি' : formatBDT(effectiveOutsideCharge)}
                  </span>
                  <span className="block text-[10.5px] font-semibold text-[#C2410C]">
                    ডেলিভারি হতে সর্বোচ্চ ৭ দিন সময় লাগতে পারে, এর আগেও হতে পারে।
                  </span>
                </span>
              </div>
              <div className="flex justify-between text-base font-extrabold pt-2 border-t border-gray-300">
                <span>TOTAL</span>
                <span className="text-[#F26522] tabular-nums">{formatBDT(estimatedTotal)}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={onProceedCheckout}
              className="w-full py-3 bg-[#F26522] text-white rounded-sm hover:bg-[#D95316] font-extrabold text-sm transition-colors cursor-pointer"
            >
              PROCEED TO CHECKOUT
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
