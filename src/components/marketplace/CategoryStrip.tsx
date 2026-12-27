import { useMemo } from 'react';
import { LayoutGrid } from 'lucide-react';
import type { Category, Product } from '../../types';
import { SafeImage } from '../common/SafeImage';

interface CategoryStripProps {
  categories: Category[];
  products: Product[];
  activeCategoryKey?: string;
  onSelectCategory: (categorySlug: string) => void;
}

export function CategoryStrip({
  categories,
  products,
  activeCategoryKey,
  onSelectCategory,
}: CategoryStripProps) {
  const fallbackImagesByCategory = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      const key = (p.category || '').trim().toLowerCase();
      if (!key || map.has(key) || !p.image) continue;
      map.set(key, p.image);
    }
    return map;
  }, [products]);

  const visibleCategories = categories;

  if (visibleCategories.length === 0) return null;

  const normalizedActive = (activeCategoryKey || '').trim().toLowerCase();

  const fitsSingleRow = visibleCategories.length <= 8;

  return (
    <section
      aria-label="Shop by category"
      className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 pt-2 pb-1"
    >
      <div className="flex overflow-x-auto no-scrollbar overscroll-x-contain gap-1.5 md:gap-2 pb-0.5 [contain:layout_paint]">
        {visibleCategories.map((cat) => {
          const slugKey = (cat.slug || '').trim().toLowerCase();
          const nameKey = (cat.name || '').trim().toLowerCase();
          const isActive =
            Boolean(normalizedActive) &&
            (normalizedActive === slugKey || normalizedActive === nameKey);
          const imageSrc =
            (cat.image || '').trim() ||
            fallbackImagesByCategory.get(slugKey) ||
            fallbackImagesByCategory.get(nameKey) ||
            '';

          return (
            <button
              key={cat.id || cat.slug}
              type="button"
              onClick={() => onSelectCategory(cat.slug || cat.name)}
              className={`group bg-white rounded-[4px] overflow-hidden transition-colors hover:shadow-sm cursor-pointer text-center flex flex-col border w-[88px] sm:w-[104px] shrink-0 ${
                fitsSingleRow
                  ? 'md:w-auto md:min-w-0 md:flex-1 md:shrink'
                  : 'md:w-[calc((100%-56px)/8)] md:shrink-0'
              } ${
                isActive
                  ? 'border-[#F26522] ring-1 ring-[#F26522]/40'
                  : 'border-[#E5E7EB] hover:border-[#F26522]'
              }`}
            >
              <div className="w-full h-[64px] sm:h-[76px] lg:h-[90px] overflow-hidden bg-white p-1 flex items-center justify-center">
                {imageSrc ? (
                  <SafeImage
                    src={imageSrc}
                    alt={cat.name}
                    eager
                    className="w-full h-full object-contain md:group-hover:scale-105 md:transition-transform md:duration-300"
                  />
                ) : (
                  <LayoutGrid className="w-6 h-6 text-gray-300" />
                )}
              </div>
              <span
                className={`px-1.5 py-1.5 text-[10px] sm:text-[10.5px] lg:text-[11px] font-bold transition-colors truncate normal-case leading-tight block ${
                  isActive
                    ? 'text-[#F26522]'
                    : 'text-[#111827] group-hover:text-[#F26522]'
                }`}
              >
                {cat.name}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
