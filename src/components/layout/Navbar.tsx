import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Flame,
  Heart,
  Home,
  Menu,
  Search,
  ShoppingBag,
  Store,
  Truck,
  User,
  X,
} from 'lucide-react';
import type { ActivePage, Category, Product, SiteSettings } from '../../types';
import { BrandLogo } from '../common/BrandLogo';

interface NavbarProps {
  settings: SiteSettings;
  categories: Category[];
  products?: Product[];
  activePage: ActivePage;
  cartCount: number;
  wishlistCount: number;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  onNavigate: (page: ActivePage, category?: string) => void;
  onSelectSubcategory?: (categorySlug: string, subcategoryName: string) => void;
  onOpenLandingPage?: () => void;
  onOpenCart: () => void;
  onOpenWishlist: () => void;
  onOpenAccount: () => void;
  accountName?: string | null;
  onOpenAdmin?: () => void;
}

export function Navbar({
  settings,
  categories,
  products = [],
  activePage,
  cartCount,
  wishlistCount,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onNavigate,
  onSelectSubcategory,
  onOpenLandingPage,
  onOpenCart,
  onOpenWishlist,
  onOpenAccount,
  accountName,
  onOpenAdmin,
}: NavbarProps) {
  const [catMenuOpen, setCatMenuOpen] = useState(false);
  const [expandedCatIds, setExpandedCatIds] = useState<string[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  // Close menus on outside click or Escape
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setCatMenuOpen(false);
        setMoreOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCatMenuOpen(false);
        setMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  // Precompute fast category counts once per products update (O(N), zero lag on big catalogs)
  const { categoryCountMap, productsByCategoryKey } = useMemo(() => {
    const counts = new Map<string, number>();
    const grouped = new Map<string, Product[]>();
    for (let i = 0; i < products.length; i += 1) {
      const p = products[i];
      const rawKey = (p.category || '').trim().toLowerCase();
      if (!rawKey) continue;
      counts.set(rawKey, (counts.get(rawKey) || 0) + 1);
      const bucket = grouped.get(rawKey);
      if (bucket) {
        bucket.push(p);
      } else {
        grouped.set(rawKey, [p]);
      }
    }
    return { categoryCountMap: counts, productsByCategoryKey: grouped };
  }, [products]);

  const getCategoryProducts = (catSlug: string, catName: string): Product[] => {
    const sKey = (catSlug || '').trim().toLowerCase();
    const nKey = (catName || '').trim().toLowerCase();
    const bySlug = sKey ? productsByCategoryKey.get(sKey) || [] : [];
    const byName = nKey && nKey !== sKey ? productsByCategoryKey.get(nKey) || [] : [];
    return byName.length > 0 ? [...bySlug, ...byName] : bySlug;
  };

  const getCategoryCount = (catSlug: string, catName: string): number => {
    const sKey = (catSlug || '').trim().toLowerCase();
    const nKey = (catName || '').trim().toLowerCase();
    return (
      (sKey ? categoryCountMap.get(sKey) || 0 : 0) +
      (nKey && nKey !== sKey ? categoryCountMap.get(nKey) || 0 : 0)
    );
  };

  const expandedSubCounts = useMemo(() => {
    const result = new Map<string, Map<string, number>>();
    if (expandedCatIds.length === 0) return result;
    for (let c = 0; c < categories.length; c += 1) {
      const cat = categories[c];
      if (!expandedCatIds.includes(cat.id)) continue;
      const subs = cat.subcategories || [];
      if (subs.length === 0) continue;
      const catProducts = getCategoryProducts(cat.slug, cat.name);
      const subMap = new Map<string, number>();
      if (catProducts.length === 0) {
        for (let s = 0; s < subs.length; s += 1) {
          subMap.set(subs[s], 0);
        }
      } else {
        for (let s = 0; s < subs.length; s += 1) {
          const sub = subs[s];
          const q = sub.trim().toLowerCase();
          if (!q) {
            subMap.set(sub, 0);
            continue;
          }
          let count = 0;
          for (let i = 0; i < catProducts.length; i += 1) {
            const p = catProducts[i];
            const hit =
              (p.subcategory || '').trim().toLowerCase() === q ||
              (p.subcategory || '').toLowerCase().includes(q) ||
              p.name.toLowerCase().includes(q) ||
              p.nameEn.toLowerCase().includes(q) ||
              p.sku.toLowerCase().includes(q) ||
              p.category.toLowerCase().includes(q) ||
              p.description.toLowerCase().includes(q) ||
              (p.tags || []).some((t) => t.toLowerCase().includes(q));
            if (hit) count += 1;
          }
          subMap.set(sub, count);
        }
      }
      result.set(cat.id, subMap);
    }
    return result;
  }, [categories, expandedCatIds, productsByCategoryKey]);

  const toggleExpandCategory = (catId: string) => {
    setExpandedCatIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    onSearchSubmit(searchQuery);
  };

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 glass-header no-print"
    >
      {/* Row 1: Logo + Home + Shop + Search + Compact Utility Buttons */}
      <div className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 h-12 sm:h-[54px] flex items-center justify-between gap-2 sm:gap-2.5 lg:gap-3">
        {/* Logo, Home & Shop */}
        <div className="flex items-center gap-2.5 sm:gap-3.5 lg:gap-4 shrink-0">
          <button
            type="button"
            onClick={() => (onOpenAdmin ? onOpenAdmin() : onNavigate('home'))}
            title={settings.siteName}
            className="flex items-center cursor-pointer shrink-0 hover:opacity-90 transition-opacity select-none focus:outline-none"
          >
            <BrandLogo
              name={settings.siteName}
              logoUrl={settings.logoUrl}
              tagline={settings.tagline}
              variant="dark"
              size="md"
            />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('home')}
            aria-label="HOME"
            title="HOME"
            className={`inline-flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-0 py-1 sm:py-0 rounded-xs border sm:border-0 text-xs font-bold tracking-wide uppercase whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              activePage === 'home'
                ? 'text-[#F26522] border-[#F26522]/40 bg-orange-50 sm:bg-transparent'
                : 'text-[#0B1E40] border-gray-200 hover:text-[#F26522]'
            }`}
          >
            <Home className="w-4 h-4" strokeWidth={2.2} />
            <span className="hidden sm:inline">HOME</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('shop', 'all')}
            className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-bold tracking-wide uppercase whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              activePage === 'shop' ? 'text-[#F26522]' : 'text-[#0B1E40] hover:text-[#F26522]'
            }`}
          >
            <Store className="w-4 h-4" strokeWidth={2.2} />
            <span>SHOP</span>
          </button>
        </div>

        {/* Center Wide Orange-Bordered Search Bar */}
        <form
          onSubmit={handleSearch}
          className="hidden md:flex flex-1 max-w-xl h-8 border-2 border-[#F26522] rounded-sm overflow-hidden bg-white focus-within:ring-2 focus-within:ring-[#F26522]/25"
        >
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="SEARCH PRODUCTS BY NAME, MODEL OR SKU..."
            className="flex-1 px-3 text-xs font-semibold text-gray-800 placeholder:text-gray-400 focus:outline-none bg-transparent min-w-0"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="px-2 text-gray-400 hover:text-gray-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="submit"
            aria-label="Search"
            className="w-10 bg-[#F26522] hover:bg-[#D95316] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <Search className="w-4 h-4" strokeWidth={2.5} />
          </button>
        </form>

        {/* Right Compact Utility Buttons (Moved TRACK ORDER & WISHLIST here!) */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('track')}
            className={`hidden sm:inline-flex h-8 px-2 border rounded-sm transition-colors items-center gap-1 cursor-pointer shrink-0 text-[10.5px] font-bold whitespace-nowrap ${
              activePage === 'track'
                ? 'border-[#F26522] bg-orange-50 text-[#F26522]'
                : 'border-gray-300 bg-white text-[#0B1E40] hover:border-[#F26522] hover:text-[#F26522]'
            }`}
            title="TRACK ORDER"
          >
            <Truck className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">TRACK ORDER</span>
          </button>

          <button
            type="button"
            onClick={onOpenWishlist}
            className="hidden sm:inline-flex h-8 px-2 border border-gray-300 rounded-sm bg-white hover:border-[#F26522] hover:text-[#F26522] transition-colors items-center gap-1 cursor-pointer shrink-0 text-[10.5px] font-bold text-[#0B1E40] whitespace-nowrap"
            title="WISHLIST"
          >
            <Heart className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">WISHLIST</span>
            <span className="min-w-[17px] h-[17px] px-1 bg-gray-100 text-[#0B1E40] text-[10px] font-extrabold rounded-sm tabular-nums flex items-center justify-center">
              {wishlistCount}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenAccount}
            className="h-8 px-2 border border-gray-300 rounded-sm bg-white hover:border-[#F26522] transition-colors flex items-center gap-1.5 text-left cursor-pointer shrink-0"
            title={accountName ? `ACCOUNT: ${accountName}` : 'SIGN IN / SIGN UP'}
          >
            <User className="w-3.5 h-3.5 text-[#0B1E40] shrink-0" />
            <div className="hidden xl:block leading-none">
              <div className="text-[9px] text-gray-500 font-semibold">
                {accountName ? 'MY ACCOUNT' : 'WELCOME'}
              </div>
              <div className="text-[10.5px] font-bold text-[#0B1E40] whitespace-nowrap max-w-[92px] truncate">
                {accountName ? accountName.split(' ')[0] : 'SIGN IN'}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenCart}
            className="h-8 px-2 border border-gray-300 rounded-sm bg-white hover:border-[#F26522] transition-colors flex items-center gap-1 cursor-pointer shrink-0"
            title="SHOPPING CART"
          >
            <ShoppingBag className="w-3.5 h-3.5 text-[#0B1E40] shrink-0" />
            <span className="hidden sm:inline text-[10.5px] font-bold text-[#0B1E40]">CART</span>
            <span className="min-w-[18px] h-[18px] px-1 bg-[#F26522] text-white text-[10px] font-extrabold rounded-sm tabular-nums flex items-center justify-center">
              {cartCount}
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Search Bar */}
      <form onSubmit={handleSearch} className="md:hidden px-3 pb-1.5 bg-white">
        <div className="flex h-8 border-2 border-[#F26522] rounded-sm overflow-hidden bg-white/95">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="SEARCH PRODUCTS..."
            className="flex-1 px-3 text-xs font-semibold text-gray-800 focus:outline-none min-w-0 bg-transparent"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="px-2 text-gray-400"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="submit"
            aria-label="Search"
            className="w-10 bg-[#F26522] text-white flex items-center justify-center shrink-0"
          >
            <Search className="w-4 h-4" />
          </button>
        </div>
      </form>

      {/* Row 2: Clean Glossy Category Strip with Dedicated SHOP Link */}
      <div className="bg-white/95 border-t border-slate-200 relative">
        <div className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 h-8 flex items-center gap-3 text-[11px] sm:text-[12px]">
          <nav className="flex items-center gap-3 sm:gap-4 lg:gap-5 overflow-x-auto no-scrollbar w-full">
            {/* ALL CATEGORIES Accordion Trigger */}
            <button
              type="button"
              onClick={() => {
                setCatMenuOpen((p) => !p);
                setMoreOpen(false);
              }}
              aria-expanded={catMenuOpen}
              className={`inline-flex items-center gap-1.5 font-extrabold whitespace-nowrap cursor-pointer transition-colors shrink-0 ${
                catMenuOpen ? 'text-[#F26522]' : 'text-[#0B1E40] hover:text-[#F26522]'
              }`}
            >
              <Menu className="w-4 h-4" />
              <span>ALL CATEGORIES</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${catMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('shop', 'all')}
              className={`inline-flex items-center gap-1 font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activePage === 'shop'
                  ? 'text-[#F26522]'
                  : 'text-[#0B1E40] hover:text-[#F26522]'
              }`}
            >
              <Store className="w-3.5 h-3.5" />
              <span>SHOP</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('shop', 'all')}
              className="inline-flex items-center gap-1 font-bold text-[#1F2937] hover:text-[#F26522] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Flame className="w-3.5 h-3.5 text-[#F26522] fill-[#F26522]" />
              <span>SUPERDEALS</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('shop', 'all')}
              className="font-semibold text-gray-700 hover:text-[#F26522] whitespace-nowrap shrink-0 cursor-pointer"
            >
              SPECIAL OFFERS
            </button>

            {categories.slice(0, 5).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => onNavigate('shop', cat.slug)}
                className="font-semibold text-gray-700 hover:text-[#F26522] whitespace-nowrap shrink-0 cursor-pointer hidden md:inline-block"
              >
                {cat.name}
              </button>
            ))}

            {/* More Dropdown */}
            <button
              type="button"
              onClick={() => {
                setMoreOpen((p) => !p);
                setCatMenuOpen(false);
              }}
              className="inline-flex items-center gap-1 font-semibold text-gray-700 hover:text-[#F26522] whitespace-nowrap cursor-pointer shrink-0 ml-auto sm:ml-0"
            >
              <span>MORE</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </nav>
        </div>

        {/* ALL CATEGORIES Dropdown: Main Categories with Arrow-Click Subcategory Expand */}
        {catMenuOpen && (
          <div className="absolute left-0 right-0 sm:left-3 sm:right-auto lg:left-6 top-full w-full sm:w-[360px] bg-white border border-gray-200 shadow-2xl rounded-b-md z-50 max-h-[75vh] overflow-y-auto">
            <div className="px-4 py-2.5 bg-[#0B1E40] text-white flex items-center justify-between text-xs font-extrabold sticky top-0 z-10">
              <span>MAIN CATEGORIES ({categories.length})</span>
              <button
                type="button"
                onClick={() => setCatMenuOpen(false)}
                aria-label="Close categories"
                className="p-0.5 hover:text-[#F26522] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="divide-y divide-gray-100">
              {categories.map((cat) => {
                const subs = cat.subcategories || [];
                const isExpanded = expandedCatIds.includes(cat.id);
                const prodCount = getCategoryCount(cat.slug, cat.name);
                const subCountsForCat = expandedSubCounts.get(cat.id);

                return (
                  <div key={cat.id} className="bg-white">
                    <div className="flex items-center justify-between hover:bg-orange-50/60 transition-colors">
                      <button
                        type="button"
                        onClick={() => {
                          onNavigate('shop', cat.slug);
                          setCatMenuOpen(false);
                        }}
                        className="flex-1 px-4 py-3 text-left text-[13px] font-bold text-[#0B1E40] hover:text-[#F26522] flex items-center justify-between gap-2 cursor-pointer min-w-0"
                      >
                        <span className="truncate">{cat.name}</span>
                        <span className="text-[11px] font-bold text-gray-400 tabular-nums shrink-0">
                          ({prodCount})
                        </span>
                      </button>

                      {subs.length > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExpandCategory(cat.id);
                          }}
                          aria-label={isExpanded ? 'Collapse subcategories' : 'Expand subcategories'}
                          aria-expanded={isExpanded}
                          className={`w-11 h-11 flex items-center justify-center border-l border-gray-100 cursor-pointer transition-colors shrink-0 ${
                            isExpanded
                              ? 'bg-[#F26522] text-white'
                              : 'text-gray-500 hover:bg-orange-100 hover:text-[#F26522]'
                          }`}
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4" strokeWidth={2.5} />
                          ) : (
                            <ChevronRight className="w-4 h-4" strokeWidth={2.5} />
                          )}
                        </button>
                      )}
                    </div>

                    {isExpanded && subs.length > 0 && (
                      <div className="bg-[#F8FAFC] border-t border-gray-100 px-4 py-2 space-y-1">
                        {subs.map((sub) => {
                          const subCount = subCountsForCat?.get(sub) ?? 0;
                          return (
                            <button
                              key={sub}
                              type="button"
                              onClick={() => {
                                if (onSelectSubcategory) {
                                  onSelectSubcategory(cat.slug, sub);
                                } else {
                                  onNavigate('shop', cat.slug);
                                }
                                setCatMenuOpen(false);
                              }}
                              className="w-full py-2 px-3 rounded-xs text-left text-xs font-semibold text-gray-700 hover:bg-white hover:text-[#F26522] flex items-center justify-between gap-2 transition-colors cursor-pointer"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#F26522] shrink-0" />
                                <span className="truncate">{sub}</span>
                              </span>
                              <span className="text-[11px] font-bold text-gray-400 tabular-nums shrink-0">
                                ({subCount})
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  onNavigate('shop', 'all');
                  setCatMenuOpen(false);
                }}
                className="w-full px-4 py-3 text-center text-xs font-extrabold text-[#F26522] bg-orange-50/50 hover:bg-orange-50 cursor-pointer"
              >
                VIEW ALL PRODUCTS →
              </button>
            </div>
          </div>
        )}

        {/* More Dropdown Panel */}
        {moreOpen && (
          <div className="absolute right-4 sm:right-auto sm:left-[420px] top-full w-48 bg-white border border-gray-200 shadow-lg rounded-b-sm py-1.5 z-50">
            {[
              { id: 'contact' as ActivePage, label: 'CONTACT' },
              { id: 'track' as ActivePage, label: 'TRACK ORDER' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  setMoreOpen(false);
                }}
                className="w-full px-4 py-2 text-left text-xs font-bold text-gray-700 hover:bg-orange-50 hover:text-[#F26522] cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </header>
  );
}
