import type { Category } from '../../types';
import { SafeImage } from '../common/SafeImage';

interface CategoryCloudProps {
  categories: Category[];
  onSelectCategory: (slug: string) => void;
}

export function CategoryCloud({ categories, onSelectCategory }: CategoryCloudProps) {
  return (
    <section className="w-full px-3 sm:px-5 lg:px-6 py-12 sm:py-16">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 pb-4 border-b border-black/20">
        <div>
          <p className="text-xs font-semibold text-[#8B1E2D] mb-1">BY CATEGORY</p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#141210]">
            OUR CRAFT COLLECTIONS
          </h2>
        </div>
        <p className="text-sm text-[#5C554C]">DIRECT FROM ARTISANS IN RUPGANJ, TANGAIL, JASHORE &amp; DHAMRAI</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-5">
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => onSelectCategory(cat.slug)}
            className="group text-left bg-[#FAF7F0] border-2 border-black hover:-translate-y-0.5 hover:shadow-[4px_4px_0px_#141210] transition-all flex flex-col cursor-pointer"
          >
            <div className="aspect-[4/3] w-full overflow-hidden border-b-2 border-black bg-white p-1.5 flex items-center justify-center">
              <SafeImage
                src={cat.image}
                alt={cat.name}
                className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
              />
            </div>
            <div className="p-3.5 flex-1 flex flex-col justify-between gap-1">
              <div className="font-display text-base font-semibold text-[#141210] group-hover:text-[#8B1E2D] transition-colors leading-snug">
                {cat.name}
              </div>
              <div className="text-xs text-[#5C554C] line-clamp-1">{cat.subtitle}</div>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
