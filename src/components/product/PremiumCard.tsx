import { memo } from 'react';
import { Heart, ShoppingBag, ShoppingCart } from 'lucide-react';
import type { Product } from '../../types';
import { formatBDT, getDiscountedPrice } from '../../utils/formatters';
import { SafeImage } from '../common/SafeImage';

interface PremiumCardProps {
  product: Product;
  isWishlisted: boolean;
  onQuickView: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onOrderNow?: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
  eager?: boolean;
  priority?: 'high' | 'auto';
}

export const PremiumCard = memo(function PremiumCard({
  product,
  isWishlisted,
  onQuickView,
  onAddToCart,
  onOrderNow,
  onToggleWishlist,
  eager = false,
  priority,
}: PremiumCardProps) {
  const finalPrice = getDiscountedPrice(product.price, product.discountPercent, product.salePrice);
  const hasDiscount = Boolean(
    (typeof product.salePrice === 'number' && product.salePrice > 0 && product.salePrice < product.price) ||
      (product.discountPercent && product.discountPercent > 0)
  );
  const displayDiscountPercent =
    product.discountPercent && product.discountPercent > 0
      ? product.discountPercent
      : hasDiscount && product.price > 0
        ? Math.max(1, Math.min(90, Math.round(((product.price - finalPrice) / product.price) * 100)))
        : 0;
  const outOfStock = product.stock <= 0;

  return (
    <article className="group glass-card rounded-sm overflow-hidden flex flex-col hover:border-[#F26522]/70 transition-colors duration-150">
      {/* Square Product Image + Top-Left Orange Discount Tag */}
      <div className="relative aspect-square w-full bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => onQuickView(product)}
          className="w-full h-full flex items-center justify-center p-2 cursor-pointer"
          aria-label={product.name}
        >
          <SafeImage
            src={product.image}
            alt={product.name}
            eager={eager}
            priority={priority}
            className="w-full h-full object-contain md:group-hover:scale-105 md:transition-transform md:duration-300"
          />
        </button>

        {hasDiscount && !outOfStock && displayDiscountPercent > 0 && (
          <span className="absolute top-1.5 left-1.5 bg-[#F26522] text-white text-[10px] font-bold px-1.5 py-0.5 leading-none rounded-[2px] tabular-nums">
            -{displayDiscountPercent}%
          </span>
        )}
        {outOfStock && (
          <span className="absolute top-1.5 left-1.5 bg-gray-900 text-white text-[10px] font-bold px-1.5 py-0.5 leading-none rounded-[2px]">
            STOCK OUT
          </span>
        )}

        {/* Wishlist toggle */}
        <button
          type="button"
          onClick={() => onToggleWishlist(product.id)}
          aria-label="Toggle wishlist"
          className={`absolute top-1.5 right-1.5 w-7 h-7 rounded-full border flex items-center justify-center transition-colors shadow-xs cursor-pointer ${
            isWishlisted
              ? 'bg-[#F26522] border-[#F26522] text-white opacity-100'
              : 'bg-white border-gray-200 text-gray-600 hover:text-[#F26522] sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'
          }`}
        >
          <Heart className="w-3.5 h-3.5" fill={isWishlisted ? 'currentColor' : 'none'} />
        </button>

        {/* Quick add icon */}
        {!outOfStock && (
          <button
            type="button"
            onClick={() => onAddToCart(product)}
            aria-label="Add to cart"
            className="absolute bottom-1.5 right-1.5 w-7 h-7 sm:w-8 sm:h-8 rounded-sm bg-white border border-gray-200 text-[#0B1E40] hover:bg-[#F26522] hover:text-white hover:border-[#F26522] flex items-center justify-center sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-colors shadow-sm cursor-pointer"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Product Details */}
      <div className="p-2 sm:p-2.5 flex-1 flex flex-col justify-between gap-1.5">
        <h3 className="text-[12px] sm:text-[13px] font-semibold text-[#1F2937] leading-snug line-clamp-2 min-h-[2.2rem]">
          <button
            type="button"
            onClick={() => onQuickView(product)}
            className="text-left hover:text-[#F26522] transition-colors cursor-pointer"
          >
            {product.name}
          </button>
        </h3>

        <div className="space-y-1.5 mt-auto">
          <div className="space-y-0.5">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[13px] sm:text-sm font-bold text-[#F26522] tabular-nums whitespace-nowrap">
                {formatBDT(finalPrice)}
              </span>
              <span className="text-[9px] sm:text-[10px] text-gray-400 truncate max-w-[82px]">
                {product.category}
              </span>
            </div>
            {hasDiscount && (
              <div className="text-[10px] sm:text-[11px] text-gray-400 line-through tabular-nums leading-none">
                {formatBDT(product.price)}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={outOfStock}
            onClick={() => (onOrderNow ? onOrderNow(product) : onQuickView(product))}
            className={`w-full h-7 rounded-[2px] text-[10.5px] sm:text-[11px] font-extrabold tracking-wide inline-flex items-center justify-center gap-1 transition-colors ${
              outOfStock
                ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                : 'bg-[#F26522] hover:bg-[#D95316] active:scale-[0.99] text-white cursor-pointer'
            }`}
          >
            {!outOfStock && <ShoppingBag className="w-3 h-3 shrink-0" />}
            <span>{outOfStock ? 'STOCK OUT' : 'ORDER NOW'}</span>
          </button>
        </div>
      </div>
    </article>
  );
});
