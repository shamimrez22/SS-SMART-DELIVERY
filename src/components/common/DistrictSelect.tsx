import { forwardRef, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';

export interface BangladeshDistrict {
  en: string;
  bn: string;
  aliases?: string[];
}

export const BANGLADESH_DISTRICTS: BangladeshDistrict[] = [
  // Dhaka Division (13)
  { en: 'Dhaka', bn: 'ঢাকা', aliases: ['dhk', 'daka'] },
  { en: 'Faridpur', bn: 'ফরিদপুর' },
  { en: 'Gazipur', bn: 'গাজীপুর', aliases: ['gajipur', 'gazipure'] },
  { en: 'Gopalganj', bn: 'গোপালগঞ্জ', aliases: ['gopalgonj'] },
  { en: 'Kishoreganj', bn: 'কিশোরগঞ্জ', aliases: ['kishoregonj', 'kishorganj'] },
  { en: 'Madaripur', bn: 'মাদারীপুর' },
  { en: 'Manikganj', bn: 'মানিকগঞ্জ', aliases: ['manikgonj'] },
  { en: 'Munshiganj', bn: 'মুন্সীগঞ্জ', aliases: ['munshigonj'] },
  { en: 'Narayanganj', bn: 'নারায়ণগঞ্জ', aliases: ['narayangonj', 'narayonganj'] },
  { en: 'Narsingdi', bn: 'নরসিংদী', aliases: ['narshingdi'] },
  { en: 'Rajbari', bn: 'রাজবাড়ী', aliases: ['rajbary'] },
  { en: 'Shariatpur', bn: 'শরীয়তপুর', aliases: ['shoriotpur'] },
  { en: 'Tangail', bn: 'টাঙ্গাইল', aliases: ['tangyl'] },

  // Chattogram Division (11)
  { en: 'Bandarban', bn: 'বান্দরবান' },
  { en: 'Brahmanbaria', bn: 'ব্রাহ্মণবাড়িয়া', aliases: ['bbaria', 'b-baria', 'bramhonbaria'] },
  { en: 'Chandpur', bn: 'চাঁদপুর' },
  { en: 'Chattogram', bn: 'চট্টগ্রাম', aliases: ['chittagong', 'ctg', 'chattagram'] },
  { en: 'Cumilla', bn: 'কুমিল্লা', aliases: ['comilla', 'kumilla'] },
  { en: "Cox's Bazar", bn: 'কক্সবাজার', aliases: ['coxsbazar', 'cox bazar', 'coxs bazar'] },
  { en: 'Feni', bn: 'ফেনী', aliases: ['pheni'] },
  { en: 'Khagrachhari', bn: 'খাগড়াছড়ি', aliases: ['khagrachori', 'khagrachari'] },
  { en: 'Lakshmipur', bn: 'লক্ষ্মীপুর', aliases: ['laxmipur', 'lokkhipur'] },
  { en: 'Noakhali', bn: 'নোয়াখালী', aliases: ['noakali'] },
  { en: 'Rangamati', bn: 'রাঙ্গামাটি' },

  // Rajshahi Division (8)
  { en: 'Bogura', bn: 'বগুড়া', aliases: ['bogra'] },
  { en: 'Chapainawabganj', bn: 'চাঁপাইনবাবগঞ্জ', aliases: ['nawabganj', 'chapai', 'nobabganj'] },
  { en: 'Joypurhat', bn: 'জয়পুরহাট' },
  { en: 'Naogaon', bn: 'নওগাঁ', aliases: ['naoga', 'nowgaon'] },
  { en: 'Natore', bn: 'নাটোর', aliases: ['nator'] },
  { en: 'Pabna', bn: 'পাবনা' },
  { en: 'Rajshahi', bn: 'রাজশাহী', aliases: ['raj'] },
  { en: 'Sirajganj', bn: 'সিরাজগঞ্জ', aliases: ['sirajgonj'] },

  // Khulna Division (10)
  { en: 'Bagerhat', bn: 'বাগেরহাট' },
  { en: 'Chuadanga', bn: 'চুয়াডাঙ্গা' },
  { en: 'Jashore', bn: 'যশোর', aliases: ['jessore', 'jossore'] },
  { en: 'Jhenaidah', bn: 'ঝিনাইদহ', aliases: ['jhenidah', 'jhinaidah'] },
  { en: 'Khulna', bn: 'খুলনা' },
  { en: 'Kushtia', bn: 'কুষ্টিয়া', aliases: ['kustia'] },
  { en: 'Magura', bn: 'মাগুরা' },
  { en: 'Meherpur', bn: 'মেহেরপুর' },
  { en: 'Narail', bn: 'নড়াইল', aliases: ['norail'] },
  { en: 'Satkhira', bn: 'সাতক্ষীরা' },

  // Barishal Division (6)
  { en: 'Barguna', bn: 'বরগুনা' },
  { en: 'Barishal', bn: 'বরিশাল', aliases: ['barisal'] },
  { en: 'Bhola', bn: 'ভোলা' },
  { en: 'Jhalokati', bn: 'ঝালকাঠি', aliases: ['jhalakathi', 'jhalokathi'] },
  { en: 'Patuakhali', bn: 'পটুয়াখালী' },
  { en: 'Pirojpur', bn: 'পিরোজপুর' },

  // Sylhet Division (4)
  { en: 'Habiganj', bn: 'হবিগঞ্জ', aliases: ['hobiganj', 'habigonj'] },
  { en: 'Moulvibazar', bn: 'মৌলভীবাজার', aliases: ['maulvibazar', 'moulovibazar'] },
  { en: 'Sunamganj', bn: 'সুনামগঞ্জ', aliases: ['sunamgonj'] },
  { en: 'Sylhet', bn: 'সিলেট', aliases: ['sylet', 'silet'] },

  // Rangpur Division (8)
  { en: 'Dinajpur', bn: 'দিনাজপুর' },
  { en: 'Gaibandha', bn: 'গাইবান্ধা' },
  { en: 'Kurigram', bn: 'কুড়িগ্রাম' },
  { en: 'Lalmonirhat', bn: 'লালমনিরহাট' },
  { en: 'Nilphamari', bn: 'নীলফামারী', aliases: ['nilfamari'] },
  { en: 'Panchagarh', bn: 'পঞ্চগড়', aliases: ['ponchogor'] },
  { en: 'Rangpur', bn: 'রংপুর', aliases: ['rongpur'] },
  { en: 'Thakurgaon', bn: 'ঠাকুরগাঁও' },

  // Mymensingh Division (4)
  { en: 'Jamalpur', bn: 'জামালপুর' },
  { en: 'Mymensingh', bn: 'ময়মনসিংহ', aliases: ['mymensing', 'moymonsingh'] },
  { en: 'Netrokona', bn: 'নেত্রকোণা', aliases: ['netrakona'] },
  { en: 'Sherpur', bn: 'শেরপুর' },
];

export function formatDistrictLabel(d: BangladeshDistrict): string {
  return `${d.bn} (${d.en})`;
}

function normalizeSearchToken(val: string): string {
  return (val || '')
    .trim()
    .toLowerCase()
    .replace(/\u09df/g, '\u09af\u09bc')
    .replace(/\u09dc/g, '\u09a1\u09bc')
    .replace(/\u09dd/g, '\u09a2\u09bc');
}

function matchDistricts(query: string): BangladeshDistrict[] {
  const q = normalizeSearchToken(query);
  if (!q) {
    return [...BANGLADESH_DISTRICTS].sort((a, b) => a.en.localeCompare(b.en));
  }

  // If the user already has a full selected value like "ঢাকা (Dhaka)", show all options when reopening
  const isExactSelected = BANGLADESH_DISTRICTS.some(
    (d) =>
      normalizeSearchToken(formatDistrictLabel(d)) === q ||
      normalizeSearchToken(d.bn) === q ||
      normalizeSearchToken(d.en) === q
  );
  if (isExactSelected) {
    const matching = BANGLADESH_DISTRICTS.filter(
      (d) =>
        normalizeSearchToken(formatDistrictLabel(d)) === q ||
        normalizeSearchToken(d.bn) === q ||
        normalizeSearchToken(d.en) === q
    );
    const rest = BANGLADESH_DISTRICTS.filter((d) => !matching.includes(d)).sort((a, b) =>
      a.en.localeCompare(b.en)
    );
    return [...matching, ...rest];
  }

  const prefixMatches: BangladeshDistrict[] = [];
  const containsMatches: BangladeshDistrict[] = [];

  for (const d of BANGLADESH_DISTRICTS) {
    const enN = normalizeSearchToken(d.en);
    const bnN = normalizeSearchToken(d.bn);
    const aliasesN = (d.aliases || []).map(normalizeSearchToken);

    const startsWith =
      enN.startsWith(q) || bnN.startsWith(q) || aliasesN.some((a) => a.startsWith(q));
    if (startsWith) {
      prefixMatches.push(d);
      continue;
    }
    const contains =
      enN.includes(q) || bnN.includes(q) || aliasesN.some((a) => a.includes(q));
    if (contains) {
      containsMatches.push(d);
    }
  }

  prefixMatches.sort((a, b) => a.en.localeCompare(b.en));
  containsMatches.sort((a, b) => a.en.localeCompare(b.en));
  return [...prefixMatches, ...containsMatches];
}

interface DistrictSelectProps {
  value: string;
  onChange: (value: string) => void;
  name?: string;
  placeholder?: string;
  invalid?: boolean;
  className?: string;
  compact?: boolean;
  enterKeyHint?: 'next' | 'done' | 'search' | 'enter' | 'go' | 'previous' | 'send';
}

export const DistrictSelect = forwardRef<HTMLInputElement, DistrictSelectProps>(
  function DistrictSelect(
    {
      value,
      onChange,
      name = 'district_select',
      placeholder = 'জেলা সিলেক্ট করুন / লিখুন',
      invalid = false,
      className = '',
      compact = false,
      enterKeyHint = 'next',
    },
    ref
  ) {
    const [open, setOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(0);
    const containerRef = useRef<HTMLDivElement>(null);
    const inputInnerRef = useRef<HTMLInputElement | null>(null);
    const listRef = useRef<HTMLUListElement>(null);

    const filtered = useMemo(() => matchDistricts(value), [value]);

    useEffect(() => {
      setActiveIndex(0);
    }, [value, open]);

    useEffect(() => {
      if (!open) return;
      const handleOutside = (e: MouseEvent | TouchEvent) => {
        if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
          setOpen(false);
        }
      };
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('touchstart', handleOutside);
      return () => {
        document.removeEventListener('mousedown', handleOutside);
        document.removeEventListener('touchstart', handleOutside);
      };
    }, [open]);

    useEffect(() => {
      if (!open || !listRef.current) return;
      const activeEl = listRef.current.children[activeIndex] as HTMLElement | undefined;
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }, [activeIndex, open]);

    const setMergedRef = (el: HTMLInputElement | null) => {
      inputInnerRef.current = el;
      if (typeof ref === 'function') {
        ref(el);
      } else if (ref) {
        ref.current = el;
      }
    };

    const handleSelect = (d: BangladeshDistrict) => {
      onChange(formatDistrictLabel(d));
      setOpen(false);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        setOpen(true);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === 'Enter' && open && filtered.length > 0) {
        e.preventDefault();
        handleSelect(filtered[activeIndex] || filtered[0]);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    const heightClass = compact ? 'h-9 text-xs' : 'h-10 text-sm';

    return (
      <div ref={containerRef} className="relative w-full">
        <div className="relative">
          <input
            ref={setMergedRef}
            type="text"
            name={name}
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            aria-invalid={invalid}
            autoComplete="nope"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            data-lpignore="true"
            data-1p-ignore="true"
            data-bwignore="true"
            data-form-type="other"
            enterKeyHint={enterKeyHint}
            value={value}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            onChange={(e) => {
              onChange(e.target.value);
              if (!open) setOpen(true);
            }}
            placeholder={placeholder}
            className={`normal-case w-full ${heightClass} pl-2.5 pr-12 rounded-xs font-semibold focus:outline-none transition-colors border ${className}`}
          />
          <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
            {value && (
              <button
                type="button"
                tabIndex={-1}
                aria-label="Clear district"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange('');
                  setOpen(true);
                  inputInnerRef.current?.focus();
                }}
                className="w-5 h-5 flex items-center justify-center text-gray-400 hover:text-gray-700 cursor-pointer rounded-full"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              aria-label="Toggle district list"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setOpen((prev) => {
                  const next = !prev;
                  if (next) inputInnerRef.current?.focus();
                  return next;
                });
              }}
              className="w-5 h-5 flex items-center justify-center text-gray-500 hover:text-[#0B1E40] cursor-pointer"
            >
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
        </div>

        {open && (
          <ul
            ref={listRef}
            role="listbox"
            className="absolute left-0 right-0 z-50 mt-1 max-h-56 overflow-y-auto bg-white border border-gray-300 rounded-xs shadow-lg divide-y divide-gray-100 overscroll-contain"
          >
            {filtered.length === 0 ? (
              <li className="px-3 py-2.5 text-xs font-semibold text-gray-500 normal-case">
                কোনো জেলা পাওয়া যায়নি — প্রথম অক্ষর লিখে খুঁজুন
              </li>
            ) : (
              filtered.map((d, idx) => {
                const label = formatDistrictLabel(d);
                const isSelected = value === label || value === d.bn || value === d.en;
                const isHighlighted = idx === activeIndex;
                return (
                  <li
                    key={d.en}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelect(d);
                    }}
                    className={`px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer normal-case transition-colors ${
                      isSelected
                        ? 'bg-emerald-50 text-[#065F46] font-extrabold'
                        : isHighlighted
                          ? 'bg-orange-50 text-[#0B1E40] font-bold'
                          : 'text-[#1F2937] font-semibold hover:bg-gray-50'
                    }`}
                  >
                    <span className="truncate">{label}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" />}
                  </li>
                );
              })
            )}
          </ul>
        )}
      </div>
    );
  }
);
