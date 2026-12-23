export interface BannerGradientPreset {
  id: string;
  label: string;
  code: string;
  css: string;
}

export const BANNER_GRADIENT_PRESETS: BannerGradientPreset[] = [
  {
    id: 'emerald',
    label: 'EMERALD FOREST (সবুজ বনানী)',
    code: 'from-emerald-700 via-green-800 to-teal-900',
    css: 'linear-gradient(90deg, #047857 0%, #166534 52%, #134E4A 100%)',
  },
  {
    id: 'ocean',
    label: 'DEEP OCEAN BLUE (গভীর নীল সাগর)',
    code: 'from-blue-800 via-blue-700 to-indigo-900',
    css: 'linear-gradient(90deg, #1E40AF 0%, #1D4ED8 52%, #312E81 100%)',
  },
  {
    id: 'amber',
    label: 'AMBER HARVEST SUNSET (রঙিন সোনালী)',
    code: 'from-amber-600 via-orange-600 to-yellow-600',
    css: 'linear-gradient(90deg, #D97706 0%, #EA580C 52%, #CA8A04 100%)',
  },
  {
    id: 'crimson',
    label: 'CRIMSON ROYAL (লাল রাজকীয়)',
    code: 'from-red-800 via-rose-700 to-orange-600',
    css: 'linear-gradient(90deg, #991B1B 0%, #BE123C 52%, #EA580C 100%)',
  },
  {
    id: 'violet',
    label: 'ROYAL VIOLET (বেগুনী প্রিমিয়াম)',
    code: 'from-purple-800 via-fuchsia-800 to-indigo-900',
    css: 'linear-gradient(90deg, #6B21A8 0%, #86198F 52%, #312E81 100%)',
  },
];

const DEFAULT_FALLBACK_CSS = [
  'linear-gradient(90deg, #D90429 0%, #F26522 55%, #FFC300 100%)',
  'linear-gradient(90deg, #B91C1C 0%, #EA580C 55%, #FACC15 100%)',
  'linear-gradient(90deg, #9A1B1E 0%, #D9480F 55%, #F59E0B 100%)',
];

const TW_COLOR_HEX: Record<string, string> = {
  'emerald-700': '#047857', 'emerald-800': '#065F46', 'emerald-900': '#064E3B',
  'green-700': '#15803D', 'green-800': '#166534', 'green-900': '#14532D',
  'teal-700': '#0F766E', 'teal-800': '#115E59', 'teal-900': '#134E4A',
  'blue-700': '#1D4ED8', 'blue-800': '#1E40AF', 'blue-900': '#1E3A8A',
  'indigo-700': '#4338CA', 'indigo-800': '#3730A3', 'indigo-900': '#312E81',
  'amber-500': '#F59E0B', 'amber-600': '#D97706', 'amber-700': '#B45309',
  'orange-500': '#F97316', 'orange-600': '#EA580C', 'orange-700': '#C2410C',
  'yellow-500': '#EAB308', 'yellow-600': '#CA8A04', 'yellow-400': '#FACC15',
  'red-700': '#B91C1C', 'red-800': '#991B1B', 'red-900': '#7F1D1D',
  'rose-700': '#BE123C', 'rose-800': '#9F1239', 'rose-600': '#E11D48',
  'purple-700': '#7E22CE', 'purple-800': '#6B21A8', 'purple-900': '#581C87',
  'fuchsia-700': '#A21CAF', 'fuchsia-800': '#86198F',
  'slate-800': '#1E293B', 'slate-900': '#0F172A', 'black': '#000000',
};

/**
 * Resolves either a preset code, custom CSS linear-gradient, or Tailwind from-/via-/to- string
 * into a safe, guaranteed-rendered CSS background string.
 */
export function resolveBannerGradientCss(code?: string, fallbackIdx = 0): string {
  const clean = (code || '').trim();
  if (!clean) {
    return DEFAULT_FALLBACK_CSS[fallbackIdx % DEFAULT_FALLBACK_CSS.length];
  }
  const lower = clean.toLowerCase();
  if (lower.startsWith('linear-gradient(') || lower.startsWith('radial-gradient(')) {
    return clean;
  }
  const exact = BANNER_GRADIENT_PRESETS.find((p) => p.code.toLowerCase() === lower);
  if (exact) return exact.css;

  const fromMatch = lower.match(/from-([a-z0-9-]+)/);
  const viaMatch = lower.match(/via-([a-z0-9-]+)/);
  const toMatch = lower.match(/to-([a-z0-9-]+)/);
  const fromHex = fromMatch ? TW_COLOR_HEX[fromMatch[1]] : undefined;
  const viaHex = viaMatch ? TW_COLOR_HEX[viaMatch[1]] : undefined;
  const toHex = toMatch ? TW_COLOR_HEX[toMatch[1]] : undefined;

  if (fromHex && viaHex && toHex) {
    return `linear-gradient(90deg, ${fromHex} 0%, ${viaHex} 52%, ${toHex} 100%)`;
  }
  if (fromHex && toHex) {
    return `linear-gradient(90deg, ${fromHex} 0%, ${toHex} 100%)`;
  }
  return DEFAULT_FALLBACK_CSS[fallbackIdx % DEFAULT_FALLBACK_CSS.length];
}
