import { Heart, ShoppingBag, Trash2, X } from 'lucide-react';
import type { Product } from '../../types';
import { formatBDT, getDiscountedPrice } from '../../utils/formatters';
import { SafeImage } from '../common/SafeImage';

interface WishlistDrawerProps {
  open: boolean;
  products: Product[];
  onClose: () => void;
  onRemove: (productId: string) => void;
  onMoveToCart: (product: Product) => void;
}

export function WishlistDrawer({
  open,
  products,
  onClose,
  onRemove,
  onMoveToCart,
}: WishlistDrawerProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 sm:backdrop-blur-[2px] overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-label="WISHLIST"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full bg-white border-l border-gray-200 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between bg-[#F8F9FA]">
          <div className="flex items-center gap-2">
            <Heart className="w-5 h-5 text-[#F26522]" />
            <h2 className="text-lg font-extrabold text-[#0B1E40]">
              WISHLIST ({products.length})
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

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {products.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 gap-3">
              <Heart className="w-10 h-10 text-gray-300" strokeWidth={1.5} />
              <p className="text-base font-extrabold text-[#0B1E40]">
                YOUR WISHLIST IS EMPTY
              </p>
              <p className="text-xs text-gray-500">
                CLICK THE HEART ICON ON ANY PRODUCT TO SAVE IT HERE.
              </p>
            </div>
          ) : (
            products.map((product) => (
              <div key={product.id} className="flex gap-3.5 pb-4 border-b border-gray-200">
                <div className="w-20 h-20 shrink-0 border border-gray-200 rounded-xs bg-white p-1 overflow-hidden flex items-center justify-center">
                  <SafeImage src={product.image} alt={product.name} className="w-full h-full object-contain" />
                </div>
                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div>
                    <h3 className="text-xs font-bold text-[#0B1E40] line-clamp-2 leading-snug">
                      {product.name}
                    </h3>
                    <div className="text-sm font-extrabold text-[#F26522] tabular-nums mt-0.5">
                      {formatBDT(getDiscountedPrice(product.price, product.discountPercent, product.salePrice))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      type="button"
                      disabled={product.stock <= 0}
                      onClick={() => onMoveToCart(product)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 bg-[#0B1E40] text-white rounded-xs text-xs font-bold hover:bg-[#F26522] disabled:bg-gray-300 cursor-pointer"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      <span>MOVE TO CART</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(product.id)}
                      aria-label="REMOVE"
                      className="w-8 h-8 border border-gray-300 rounded-xs flex items-center justify-center text-gray-500 hover:text-red-600 hover:border-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
