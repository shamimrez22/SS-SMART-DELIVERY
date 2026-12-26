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
  const { visibleCategories, fallbackImagesByCategory } = useMemo(() => {
    const counts = new Map<string, number>();
    const map = new Map<string, string>();
    for (const p of products) {
      const key = (p.category || '').trim().toLowerCase();
      if (!key) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
      if (p.image && !map.has(key)) {
        map.set(key, p.image);
      }
    }
    const filtered = categories.filter((cat) => {
      const slugKey = (cat.slug || '').trim().toLowerCase();
      const nameKey = (cat.name || '').trim().toLowerCase();
      const count = (slugKey ? counts.get(slugKey) || 0 : 0) +
        (nameKey && nameKey !== slugKey ? counts.get(nameKey) || 0 : 0);
      return count > 0;
    });
    return { visibleCategories: filtered, fallbackImagesByCategory: map };
  }, [categories, products]);

  if (visibleCategories.length === 0) return null;

  const normalizedActive = (activeCategoryKey || '').trim().toLowerCase();

  return (
    <section
      aria-label="Shop by category"
      className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 pt-1.5 pb-0.5"
    >
      <div className="flex overflow-x-auto no-scrollbar overscroll-x-contain gap-1.5 pb-0.5 [contain:layout_paint]">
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
              className={`group bg-white rounded-[3px] overflow-hidden transition-colors hover:shadow-sm cursor-pointer text-center shrink-0 w-[94px] sm:w-[104px] lg:w-[114px] flex flex-col border ${
                isActive
                  ? 'border-[#F26522] ring-1 ring-[#F26522]/40'
                  : 'border-[#E5E7EB] hover:border-[#F26522]'
              }`}
            >
              <div className="w-full h-[54px] sm:h-[60px] lg:h-[64px] overflow-hidden bg-[#F8FAFC] flex items-center justify-center">
                {imageSrc ? (
                  <SafeImage
                    src={imageSrc}
                    alt={cat.name}
                    className="w-full h-full object-cover md:group-hover:scale-105 md:transition-transform md:duration-300"
                  />
                ) : (
                  <LayoutGrid className="w-5 h-5 text-gray-300" />
                )}
              </div>
              <span
                className={`px-1 py-1 text-[10px] sm:text-[10.5px] font-bold transition-colors truncate normal-case leading-tight block ${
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
