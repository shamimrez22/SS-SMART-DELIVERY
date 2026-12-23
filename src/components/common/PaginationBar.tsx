import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationBarProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  className?: string;
}

function buildPageTokens(current: number, totalPages: number): (number | 'ellipsis')[] {
  if (totalPages <= 10) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const tokens: (number | 'ellipsis')[] = [];
  if (current <= 6) {
    for (let i = 1; i <= Math.min(8, totalPages - 2); i++) tokens.push(i);
    tokens.push('ellipsis', totalPages - 1, totalPages);
    return tokens;
  }
  if (current >= totalPages - 5) {
    tokens.push(1, 2, 'ellipsis');
    for (let i = Math.max(3, totalPages - 7); i <= totalPages; i++) tokens.push(i);
    return tokens;
  }
  tokens.push(1, 2, 'ellipsis', current - 2, current - 1, current, current + 1, current + 2, 'ellipsis', totalPages - 1, totalPages);
  return tokens;
}

export function PaginationBar({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  className = '',
}: PaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const start = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);
  const tokens = buildPageTokens(safePage, totalPages);

  return (
    <div
      className={`flex flex-col sm:flex-row items-center justify-between gap-3 py-3 ${className}`}
      role="navigation"
      aria-label="Pagination"
    >
      <div className="text-xs sm:text-[13px] font-semibold text-gray-600 tabular-nums whitespace-nowrap">
        SHOWING <span className="font-bold text-[#0B1E40]">{start}</span> TO{' '}
        <span className="font-bold text-[#0B1E40]">{end}</span> OF{' '}
        <span className="font-bold text-[#0B1E40]">{totalItems}</span> RESULTS
      </div>

      <div className="max-w-full overflow-x-auto pb-0.5">
        <div className="inline-flex items-center border border-gray-300 rounded-md overflow-hidden bg-white shadow-xs divide-x divide-gray-300">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="Previous page"
            className="h-9 w-9 flex items-center justify-center text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          {tokens.map((tok, idx) =>
            tok === 'ellipsis' ? (
              <span
                key={`el-${idx}`}
                className="h-9 min-w-[36px] px-2 flex items-center justify-center text-xs font-bold text-gray-500 select-none bg-white shrink-0"
              >
                ...
              </span>
            ) : (
              <button
                key={tok}
                type="button"
                onClick={() => onPageChange(tok)}
                aria-current={tok === safePage ? 'page' : undefined}
                className={`h-9 min-w-[38px] px-2.5 flex items-center justify-center text-xs font-bold tabular-nums transition-colors cursor-pointer shrink-0 ${
                  tok === safePage
                    ? 'bg-gray-200 text-[#0B1E40] font-black'
                    : 'bg-white text-gray-700 hover:bg-gray-50 hover:text-[#F26522]'
                }`}
              >
                {tok}
              </button>
            )
          )}

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="Next page"
            className="h-9 w-9 flex items-center justify-center text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
