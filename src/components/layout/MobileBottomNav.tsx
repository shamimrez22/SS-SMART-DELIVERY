import { Heart, Home, ShoppingBag, Store, Truck } from 'lucide-react';
import type { ActivePage } from '../../types';

interface MobileBottomNavProps {
  activePage: ActivePage;
  cartCount: number;
  wishlistCount: number;
  onNavigate: (page: ActivePage, category?: string) => void;
  onOpenCart: () => void;
  onOpenWishlist: () => void;
}

export function MobileBottomNav({
  activePage,
  cartCount,
  wishlistCount,
  onNavigate,
  onOpenCart,
  onOpenWishlist,
}: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Mobile quick navigation"
      className="fixed bottom-0 left-0 right-0 z-30 md:hidden bg-white border-t border-gray-200 shadow-[0_-2px_10px_rgba(15,23,42,0.08)] grid grid-cols-5 h-14 no-print transform-gpu"
    >
      <button
        type="button"
        onClick={() => onNavigate('home')}
        className={`flex flex-col items-center justify-center gap-0.5 text-[9px] font-extrabold cursor-pointer ${
          activePage === 'home' ? 'text-[#F26522]' : 'text-gray-600'
        }`}
      >
        <Home className="w-4 h-4" />
        <span>HOME</span>
      </button>

      <button
        type="button"
        onClick={() => onNavigate('shop', 'all')}
        className={`flex flex-col items-center justify-center gap-0.5 text-[9px] font-extrabold cursor-pointer ${
          activePage === 'shop' ? 'text-[#F26522]' : 'text-gray-600'
        }`}
      >
        <Store className="w-4 h-4" />
        <span>SHOP</span>
      </button>

      <button
        type="button"
        onClick={() => onNavigate('track')}
        className={`flex flex-col items-center justify-center gap-0.5 text-[9px] font-extrabold cursor-pointer ${
          activePage === 'track' ? 'text-[#F26522]' : 'text-gray-600'
        }`}
      >
        <Truck className="w-4 h-4" />
        <span>TRACK</span>
      </button>

      <button
        type="button"
        onClick={onOpenWishlist}
        className="relative flex flex-col items-center justify-center gap-0.5 text-[9px] font-extrabold text-gray-600 cursor-pointer"
      >
        <Heart className="w-4 h-4" />
        <span>SAVED</span>
        {wishlistCount > 0 && (
          <span className="absolute top-1.5 right-3.5 min-w-[15px] h-[15px] px-0.5 bg-[#0B1E40] text-white text-[9px] rounded-full flex items-center justify-center tabular-nums">
            {wishlistCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={onOpenCart}
        className="relative flex flex-col items-center justify-center gap-0.5 text-[9px] font-extrabold text-gray-600 cursor-pointer"
      >
        <ShoppingBag className="w-4 h-4" />
        <span>CART</span>
        {cartCount > 0 && (
          <span className="absolute top-1.5 right-3.5 min-w-[15px] h-[15px] px-0.5 bg-[#F26522] text-white text-[9px] rounded-full flex items-center justify-center tabular-nums">
            {cartCount}
          </span>
        )}
      </button>
    </nav>
  );
}
