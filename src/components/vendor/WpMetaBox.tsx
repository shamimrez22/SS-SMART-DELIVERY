import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface WpMetaBoxProps {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  headerRight?: ReactNode;
  noPadding?: boolean;
  className?: string;
}

export function WpMetaBox({
  title,
  children,
  defaultOpen = true,
  headerRight,
  noPadding = false,
  className = '',
}: WpMetaBoxProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section
      className={`bg-white border border-[#94A3B8] shadow-[0_1px_2px_rgba(15,23,42,0.06)] rounded-xs ${className}`}
    >
      <div className="min-h-[38px] px-3.5 py-1.5 border-b border-[#CBD5E1] bg-[#F8FAFC] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((p) => !p)}
          className="flex-1 flex items-center justify-between gap-2 text-left cursor-pointer group"
          aria-expanded={open}
        >
          <h3 className="text-[12.5px] font-black text-[#0F172A] tracking-wide group-hover:text-[#007562] transition-colors">
            {title}
          </h3>
          <span className="text-[#0F172A] group-hover:text-[#007562] shrink-0">
            {open ? <ChevronUp className="w-4 h-4" strokeWidth={2.5} /> : <ChevronDown className="w-4 h-4" strokeWidth={2.5} />}
          </span>
        </button>
        {headerRight && <div className="shrink-0 pl-2">{headerRight}</div>}
      </div>

      {open && <div className={noPadding ? '' : 'p-3 sm:p-4'}>{children}</div>}
    </section>
  );
}
