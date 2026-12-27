import { useEffect, useMemo, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import type { Category, Product, StoreGridColumns } from '../../types';
import { getDiscountedPrice } from '../../utils/formatters';
import { PaginationBar } from '../common/PaginationBar';
import { PremiumCard } from '../product/PremiumCard';

interface ShopPageProps {
  products: Product[];
  categories: Category[];
  wishlistIds: string[];
  initialCategory?: string;
  initialQuery?: string;
  gridCols?: StoreGridColumns;
  initialSearchOpen?: boolean;
  isLoading?: boolean;
  onQuickView: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onOrderNow?: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
  onFetchProducts?: (params: { page: number; limit: number; category: string; query: string; onlyInStock: boolean; minPrice: string; maxPrice: string; sort: SortKey }) => Promise<{ products: Product[]; total: number }>;
}

type SortKey = 'newest' | 'price-asc' | 'price-desc' | 'discount';

const SHOP_PAGE_SIZE = 100;

const GRID_COL_CLASSES: Record<StoreGridColumns, string> = {
  4: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5',
  6: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6',
};

export function ShopPage({
  products,
  categories,
  wishlistIds,
  initialCategory = 'all',
  initialQuery = '',
  gridCols = 6,
  isLoading = false,
  onQuickView,
  onAddToCart,
  onOrderNow,
  onToggleWishlist,
  onFetchProducts,
}: ShopPageProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory || 'all');
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [serverProducts, setServerProducts] = useState<Product[]>([]);
  const [serverTotal, setServerTotal] = useState(0);
  const [serverLoading, setServerLoading] = useState(false);

  useEffect(() => {
    setSelectedCategory(initialCategory || 'all');
    setCurrentPage(1);
  }, [initialCategory]);

  useEffect(() => {
    setSearchQuery(initialQuery);
    setCurrentPage(1);
  }, [initialQuery]);

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedCategory, sortBy, onlyInStock, minPrice, maxPrice]);

  useEffect(() => {
    if (!onFetchProducts) return;
    let active = true;
    setServerLoading(true);
    onFetchProducts({
      page: currentPage,
      limit: SHOP_PAGE_SIZE,
      category: selectedCategory === 'all' ? '' : selectedCategory,
      query: searchQuery.trim(),
      onlyInStock,
      minPrice,
      maxPrice,
      sort: sortBy,
    }).then((result) => {
      if (!active) return;
      setServerProducts(result.products);
      setServerTotal(result.total);
    }).catch(() => {
      if (!active) return;
      setServerProducts([]);
      setServerTotal(0);
    }).finally(() => {
      if (active) setServerLoading(false);
    });
    return () => { active = false; };
  }, [onFetchProducts, currentPage, selectedCategory, searchQuery, onlyInStock, minPrice, maxPrice, sortBy]);

  const wishlistSet = useMemo(() => new Set(wishlistIds), [wishlistIds]);

  const clearSearch = () => {
    setSearchQuery('');
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const minP = minPrice !== '' ? Number(minPrice) : null;
    const maxP = maxPrice !== '' ? Number(maxPrice) : null;

    const list: Product[] = [];
    for (let i = 0; i < products.length; i += 1) {
      const p = products[i];
      if (selectedCategory !== 'all' && p.category !== selectedCategory) continue;
      if (onlyInStock && p.stock <= 0) continue;

      if (q) {
        const hit =
          (p.subcategory || '').toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.nameEn.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          (p.tags || []).some((t) => t.toLowerCase().includes(q));
        if (!hit) continue;
      }

      if (minP !== null || maxP !== null) {
        const price = getDiscountedPrice(p.price, p.discountPercent);
        if (minP !== null && !Number.isNaN(minP) && price < minP) continue;
        if (maxP !== null && !Number.isNaN(maxP) && price > maxP) continue;
      }

      list.push(p);
    }

    if (sortBy === 'price-asc') {
      list.sort(
        (a, b) =>
          getDiscountedPrice(a.price, a.discountPercent) -
          getDiscountedPrice(b.price, b.discountPercent)
      );
    } else if (sortBy === 'price-desc') {
      list.sort(
        (a, b) =>
          getDiscountedPrice(b.price, b.discountPercent) -
          getDiscountedPrice(a.price, a.discountPercent)
      );
    } else if (sortBy === 'discount') {
      list.sort((a, b) => (b.discountPercent || 0) - (a.discountPercent || 0));
    } else {
      list.sort(
        (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
      );
    }

    return list;
  }, [products, selectedCategory, searchQuery, sortBy, onlyInStock, minPrice, maxPrice]);

  const totalCount = onFetchProducts ? serverTotal : filteredProducts.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / SHOP_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const visibleProducts = useMemo(() => {
    if (onFetchProducts) return serverProducts;
    const start = (safePage - 1) * SHOP_PAGE_SIZE;
    return filteredProducts.slice(start, start + SHOP_PAGE_SIZE);
  }, [onFetchProducts, serverProducts, filteredProducts, safePage]);

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeCategoryObj = categories.find((c) => c.slug === selectedCategory);

  return (
    <div className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 py-1.5 sm:py-2">
      {/* Compact Header */}
      <div className="mb-1.5 pb-1.5 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h1 className="text-base sm:text-lg font-extrabold text-[#0B1E40]">
            {activeCategoryObj ? activeCategoryObj.name : 'ALL PRODUCTS'}
          </h1>
          <span className="text-[10.5px] font-bold text-[#F26522]">
            {activeCategoryObj ? activeCategoryObj.nameEn : 'COMPLETE CATALOG'}
          </span>
          {searchQuery.trim() && (
            <button
              type="button"
              onClick={clearSearch}
              className="inline-flex items-center gap-1 px-2 py-0.5 bg-orange-50 border border-[#F26522] text-[#C2410C] rounded-xs text-[10.5px] font-bold cursor-pointer"
            >
              <span>“{searchQuery.trim()}”</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
        <div className="text-[11px] font-bold text-gray-600 tabular-nums">
          {totalCount.toLocaleString()} PRODUCTS · 100 PER PAGE
        </div>
      </div>

      {/* Compact Filter Controls (Uses Top Navbar Search Bar) */}
      <div className="glass-surface rounded-sm px-2.5 py-2 mb-2">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2">
          {/* Category Filter Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar overscroll-x-contain pb-0.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-3 py-1.5 text-[11px] font-bold border rounded-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                selectedCategory === 'all'
                  ? 'border-[#0B1E40] bg-[#0B1E40] text-white'
                  : 'border-gray-300 bg-white text-gray-700 hover:border-[#F26522] hover:text-[#F26522]'
              }`}
            >
              ALL CATEGORIES
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.slug)}
                className={`px-3 py-1.5 text-[11px] font-bold border rounded-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedCategory === cat.slug
                    ? 'border-[#F26522] bg-[#F26522] text-white'
                    : 'border-gray-300 bg-white text-gray-700 hover:border-[#F26522] hover:text-[#F26522]'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {/* Price Range, Stock & Sort */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="inline-flex items-center gap-1 text-[11px]">
              <input
                type="number"
                min={0}
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                placeholder="MIN ৳"
                className="w-20 h-8 px-2 border border-gray-300 rounded-xs text-[11px] font-bold tabular-nums focus:border-[#F26522] focus:outline-none"
              />
              <span className="text-gray-400">–</span>
              <input
                type="number"
                min={0}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="MAX ৳"
                className="w-20 h-8 px-2 border border-gray-300 rounded-xs text-[11px] font-bold tabular-nums focus:border-[#F26522] focus:outline-none"
              />
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-gray-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyInStock}
                onChange={(e) => setOnlyInStock(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#F26522]"
              />
              <span>IN STOCK</span>
            </label>

            <div className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-gray-400" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                aria-label="Sort"
                className="h-8 px-2 bg-white border border-gray-300 rounded-xs text-[11px] font-bold focus:border-[#F26522] focus:outline-none cursor-pointer"
              >
                <option value="newest">NEWEST</option>
                <option value="price-asc">PRICE: LOW → HIGH</option>
                <option value="price-desc">PRICE: HIGH → LOW</option>
                <option value="discount">BIGGEST DISCOUNT</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Product Grid (Max 100 DOM nodes rendered per page) */}
      {visibleProducts.length === 0 ? (
        (isLoading || serverLoading) ? (
          <div className={`grid ${GRID_COL_CLASSES[gridCols] || GRID_COL_CLASSES[6]} gap-2.5 sm:gap-3`}>
            {Array.from({ length: gridCols === 4 ? 8 : gridCols === 5 ? 10 : 12 }).map((_, idx) => (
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
          <div className="glass-surface rounded-sm p-12 text-center space-y-3">
            <p className="text-lg font-bold text-[#0B1E40]">NO PRODUCTS MATCH YOUR FILTER</p>
            <p className="text-xs text-gray-500">TRY ANOTHER CATEGORY OR RESET YOUR SEARCH.</p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setOnlyInStock(false);
                setMinPrice('');
                setMaxPrice('');
                clearSearch();
              }}
              className="mt-2 px-5 py-2.5 bg-[#F26522] text-white rounded-sm text-xs font-extrabold hover:bg-[#D95316] transition-colors cursor-pointer"
            >
              RESET FILTERS
            </button>
          </div>
        )
      ) : (
        <>
          <div className={`grid ${GRID_COL_CLASSES[gridCols] || GRID_COL_CLASSES[6]} gap-2.5 sm:gap-3`}>
            {visibleProducts.map((product, idx) => (
              <PremiumCard
                key={product.id}
                product={product}
                isWishlisted={wishlistSet.has(product.id)}
                eager={idx < 12}
                onQuickView={onQuickView}
                onAddToCart={onAddToCart}
                onOrderNow={onOrderNow}
                onToggleWishlist={onToggleWishlist}
              />
            ))}
          </div>

          <div className="mt-3 glass-surface rounded-sm px-3">
            <PaginationBar
              currentPage={safePage}
              totalItems={totalCount}
              pageSize={SHOP_PAGE_SIZE}
              onPageChange={handlePageChange}
            />
          </div>
        </>
      )}
    </div>
  );
}
