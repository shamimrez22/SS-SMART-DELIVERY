import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Search, SlidersHorizontal, Wand2, X } from 'lucide-react';
import type { Category, Product, StoreGridColumns } from '../../types';
import { getDiscountedPrice } from '../../utils/formatters';
import { isBackendUnavailable, readJsonSafe } from '../../utils/http';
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
  onQuickView: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onOrderNow?: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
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
  onQuickView,
  onAddToCart,
  onOrderNow,
  onToggleWishlist,
}: ShopPageProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory || 'all');
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const [aiMatchedIds, setAiMatchedIds] = useState<string[] | null>(null);
  const [aiSummary, setAiSummary] = useState('');
  const [aiError, setAiError] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  // Debounce search so huge catalogs never stutter on every keystroke
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery);
      setCurrentPage(1);
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedCategory, sortBy, onlyInStock, minPrice, maxPrice, aiMatchedIds]);

  const wishlistSet = useMemo(() => new Set(wishlistIds), [wishlistIds]);

  const handleAiSearch = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setAiLoading(true);
    setAiError('');
    setAiSummary('');

    try {
      const res = await fetch('/api/ai-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          catalog: products.slice(0, 200).map((p) => ({
            id: p.id,
            sku: p.sku,
            name: p.name,
            nameEn: p.nameEn,
            category: p.category,
            price: getDiscountedPrice(p.price, p.discountPercent),
            discountPercent: p.discountPercent || 0,
            description: p.description,
            stock: p.stock,
          })),
        }),
      });
      const parsed = await readJsonSafe<{
        productIds?: string[];
        summary?: string;
        error?: string;
      }>(res);
      if (isBackendUnavailable(parsed)) {
        throw new Error('লাইভ সার্ভারে স্মার্ট সার্চ API চালু নেই। সাধারণ সার্চ বক্স ব্যবহার করুন।');
      }
      if (!parsed.ok || !parsed.data) {
        throw new Error(parsed.error || parsed.data?.error || 'SMART SEARCH IS TEMPORARILY UNAVAILABLE.');
      }
      setAiMatchedIds(Array.isArray(parsed.data.productIds) ? parsed.data.productIds : []);
      setAiSummary(parsed.data.summary || '');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'SMART SEARCH FAILED.');
      setAiMatchedIds(null);
    } finally {
      setAiLoading(false);
    }
  };

  const clearAiSearch = () => {
    setAiMatchedIds(null);
    setAiSummary('');
    setAiError('');
    setSearchQuery('');
    setDebouncedQuery('');
  };

  const filteredProducts = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const minP = minPrice !== '' ? Number(minPrice) : null;
    const maxP = maxPrice !== '' ? Number(maxPrice) : null;
    const aiOrderMap = aiMatchedIds !== null ? new Map(aiMatchedIds.map((id, idx) => [id, idx])) : null;

    const list: Product[] = [];
    for (let i = 0; i < products.length; i += 1) {
      const p = products[i];
      if (aiOrderMap && !aiOrderMap.has(p.id)) continue;
      if (selectedCategory !== 'all' && p.category !== selectedCategory) continue;
      if (onlyInStock && p.stock <= 0) continue;

      if (!aiOrderMap && q) {
        const hit =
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

    if (aiOrderMap) {
      list.sort((a, b) => (aiOrderMap.get(a.id) ?? 999) - (aiOrderMap.get(b.id) ?? 999));
    } else if (sortBy === 'price-asc') {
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
  }, [products, selectedCategory, debouncedQuery, sortBy, onlyInStock, minPrice, maxPrice, aiMatchedIds]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / SHOP_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const visibleProducts = useMemo(() => {
    const start = (safePage - 1) * SHOP_PAGE_SIZE;
    return filteredProducts.slice(start, start + SHOP_PAGE_SIZE);
  }, [filteredProducts, safePage]);

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeCategoryObj = categories.find((c) => c.slug === selectedCategory);

  return (
    <div className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 py-2.5 sm:py-3">
      {/* Header */}
      <div className="mb-2.5 pb-2 border-b border-gray-200 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold text-[#F26522] mb-0.5">
            {activeCategoryObj ? activeCategoryObj.nameEn : 'COMPLETE CATALOG'}
          </p>
          <h1 className="text-lg sm:text-xl font-extrabold text-[#0B1E40]">
            {activeCategoryObj ? activeCategoryObj.name : 'ALL PRODUCTS'}
          </h1>
          {activeCategoryObj?.promoBanner && (
            <p className="text-xs text-gray-500 mt-0.5">{activeCategoryObj.promoBanner}</p>
          )}
        </div>
        <div className="text-xs font-bold text-gray-600 tabular-nums">
          {filteredProducts.length} PRODUCTS · 100 PER PAGE
        </div>
      </div>

      {/* Search & Controls */}
      <div className="glass-surface rounded-sm p-2.5 sm:p-3 mb-3 space-y-2">
        <form onSubmit={handleAiSearch} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (aiMatchedIds !== null) setAiMatchedIds(null);
              }}
              placeholder="SEARCH BY NAME, SKU OR CATEGORY..."
              className="w-full h-9 pl-9 pr-9 bg-white border-2 border-[#F26522] rounded-sm text-xs font-semibold focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={clearAiSearch}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={aiLoading || !searchQuery.trim()}
            className="h-9 px-4 bg-[#F26522] text-white rounded-sm text-xs font-extrabold inline-flex items-center justify-center gap-1.5 hover:bg-[#D95316] disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>{aiLoading ? 'SEARCHING...' : 'SMART SEARCH'}</span>
          </button>
        </form>

        {aiSummary && (
          <div className="flex items-start justify-between gap-3 bg-[#F4F1EA] border border-black/20 px-3 py-2 text-xs text-[#141210]">
            <span>{aiSummary}</span>
            <button
              type="button"
              onClick={clearAiSearch}
              className="text-xs font-bold text-[#8B1E2D] underline shrink-0 cursor-pointer"
            >
              RESET
            </button>
          </div>
        )}
        {aiError && (
          <div className="bg-[#FDF1F2] border border-[#8B1E2D] px-3 py-2 text-xs font-semibold text-[#8B1E2D]">
            {aiError}
          </div>
        )}

        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2 pt-2 border-t border-gray-100">
          {/* Category Filter Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 min-w-0 flex-1">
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
              clearAiSearch();
            }}
            className="mt-2 px-5 py-2.5 bg-[#F26522] text-white rounded-sm text-xs font-extrabold hover:bg-[#D95316] transition-colors cursor-pointer"
          >
            RESET FILTERS
          </button>
        </div>
      ) : (
        <>
          <div className={`grid ${GRID_COL_CLASSES[gridCols] || GRID_COL_CLASSES[6]} gap-2.5 sm:gap-3`}>
            {visibleProducts.map((product) => (
              <PremiumCard
                key={product.id}
                product={product}
                isWishlisted={wishlistSet.has(product.id)}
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
              totalItems={filteredProducts.length}
              pageSize={SHOP_PAGE_SIZE}
              onPageChange={handlePageChange}
            />
          </div>
        </>
      )}
    </div>
  );
}
