import { useMemo } from 'react';
import type { Product, StoreGridColumns } from '../../types';
import { PremiumCard } from './PremiumCard';

interface ProductGridProps {
  title?: string;
  kicker?: string;
  products: Product[];
  wishlistIds: string[];
  gridCols?: StoreGridColumns;
  isLoading?: boolean;
  onQuickView: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onOrderNow?: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
  onViewAll?: () => void;
}

const GRID_COL_CLASSES: Record<StoreGridColumns, string> = {
  4: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5',
  6: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6',
};

export function ProductGrid({
  title,
  kicker,
  products,
  wishlistIds,
  gridCols = 6,
  isLoading = false,
  onQuickView,
  onAddToCart,
  onOrderNow,
  onToggleWishlist,
  onViewAll,
}: ProductGridProps) {
  const wishlistSet = useMemo(() => new Set(wishlistIds), [wishlistIds]);
  const skeletonCount = gridCols === 4 ? 8 : gridCols === 5 ? 10 : 12;

  return (
    <section className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 py-2 sm:py-2.5">
      {(title || kicker) && (
        <div className="flex items-center justify-between gap-4 mb-2">
          <div>
            {kicker && (
              <div className="text-[10px] font-extrabold text-[#F26522] tracking-wider">
                {kicker}
              </div>
            )}
            {title && (
              <h2 className="text-base sm:text-lg font-extrabold text-[#0B1E40]">{title}</h2>
            )}
          </div>
          {onViewAll && (
            <button
              type="button"
              onClick={onViewAll}
              className="text-xs font-extrabold text-[#F26522] hover:underline cursor-pointer shrink-0"
            >
              VIEW ALL →
            </button>
          )}
        </div>
      )}

      {products.length === 0 ? (
        isLoading ? (
          <div className={`grid ${GRID_COL_CLASSES[gridCols] || GRID_COL_CLASSES[6]} gap-2.5 sm:gap-3`}>
            {Array.from({ length: skeletonCount }).map((_, idx) => (
              <div
                key={idx}
                className="bg-white border border-gray-200 rounded-sm overflow-hidden"
              >
                <div className="aspect-square bg-slate-100" />
                <div className="p-2.5 space-y-2">
                  <div className="h-3 bg-slate-100 rounded-xs w-4/5" />
                  <div className="h-3 bg-slate-100 rounded-xs w-2/5" />
                  <div className="h-7 bg-slate-100 rounded-xs w-full mt-1" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-white border border-gray-200 rounded-sm p-10 text-center text-sm text-gray-500">
            NO PRODUCTS FOUND.
          </div>
        )
      ) : (
        <div className={`grid ${GRID_COL_CLASSES[gridCols] || GRID_COL_CLASSES[6]} gap-2.5 sm:gap-3`}>
          {products.map((product, idx) => (
            <PremiumCard
              key={product.id}
              product={product}
              isWishlisted={wishlistSet.has(product.id)}
              eager={idx < 50}
              priority={idx < 12 ? 'high' : 'auto'}
              onQuickView={onQuickView}
              onAddToCart={onAddToCart}
              onOrderNow={onOrderNow}
              onToggleWishlist={onToggleWishlist}
            />
          ))}
        </div>
      )}
    </section>
  );
}
