import { useEffect, useState, type ChangeEvent } from 'react';
import {
  Check,
  Image as ImageIcon,
  Monitor,
  Palette,
  RotateCcw,
  Save,
  Smartphone,
  Type,
  Upload,
  X,
} from 'lucide-react';
import type { LandingPageConfig, Product, SiteSettings } from '../../types';
import { parseProductVariants } from '../../utils/formatters';
import { optimizeImageFile } from '../../utils/imageOptimizer';
import { LandingPageView } from '../landing/LandingPageView';

interface LandingPageCustomizerProps {
  open: boolean;
  initialConfig: LandingPageConfig;
  isAutoNew: boolean;
  product: Product | undefined;
  allProducts: Product[];
  settings: SiteSettings;
  saving: boolean;
  onClose: () => void;
  onSave: (config: LandingPageConfig, syncSizesToProduct: boolean) => Promise<void>;
}

type ColorKey =
  | 'topBarBgColor'
  | 'topBarTextColor'
  | 'headerBgColor'
  | 'headerTextColor'
  | 'pageBgColor'
  | 'cardBgColor'
  | 'cardBorderColor'
  | 'formBgColor'
  | 'formBorderColor'
  | 'buttonBgColor'
  | 'buttonTextColor'
  | 'accentColor';

const DEFAULT_COLORS: Record<ColorKey, string> = {
  topBarBgColor: '#008000',
  topBarTextColor: '#FFFFFF',
  headerBgColor: '#FFFFFF',
  headerTextColor: '#0B1E40',
  pageBgColor: '#F7F7F7',
  cardBgColor: '#FFFFFF',
  cardBorderColor: '#F59E0B',
  formBgColor: '#FAFAFA',
  formBorderColor: '#008000',
  buttonBgColor: '#FF9800',
  buttonTextColor: '#FFFFFF',
  accentColor: '#E65100',
};

const COLOR_PRESETS: Array<{ name: string; colors: Record<ColorKey, string> }> = [
  { name: 'ক্লাসিক সবুজ', colors: { ...DEFAULT_COLORS } },
  {
    name: 'রয়্যাল নেভি',
    colors: {
      topBarBgColor: '#0B1E40',
      topBarTextColor: '#FFFFFF',
      headerBgColor: '#FFFFFF',
      headerTextColor: '#0B1E40',
      pageBgColor: '#F1F5F9',
      cardBgColor: '#FFFFFF',
      cardBorderColor: '#2563EB',
      formBgColor: '#F8FAFC',
      formBorderColor: '#0B1E40',
      buttonBgColor: '#2563EB',
      buttonTextColor: '#FFFFFF',
      accentColor: '#1D4ED8',
    },
  },
  {
    name: 'লাক্সারি মেরুন',
    colors: {
      topBarBgColor: '#6B1D2C',
      topBarTextColor: '#FFFFFF',
      headerBgColor: '#FFFDF9',
      headerTextColor: '#4A101B',
      pageBgColor: '#FAF5F2',
      cardBgColor: '#FFFFFF',
      cardBorderColor: '#C59D5F',
      formBgColor: '#FFFBF7',
      formBorderColor: '#6B1D2C',
      buttonBgColor: '#B45309',
      buttonTextColor: '#FFFFFF',
      accentColor: '#6B1D2C',
    },
  },
  {
    name: 'সানসেট অরেঞ্জ',
    colors: {
      topBarBgColor: '#EA580C',
      topBarTextColor: '#FFFFFF',
      headerBgColor: '#FFFFFF',
      headerTextColor: '#1F2937',
      pageBgColor: '#FFF7ED',
      cardBgColor: '#FFFFFF',
      cardBorderColor: '#FB923C',
      formBgColor: '#FFFFFF',
      formBorderColor: '#EA580C',
      buttonBgColor: '#16A34A',
      buttonTextColor: '#FFFFFF',
      accentColor: '#C2410C',
    },
  },
  {
    name: 'মডার্ন টিল',
    colors: {
      topBarBgColor: '#0F766E',
      topBarTextColor: '#FFFFFF',
      headerBgColor: '#FFFFFF',
      headerTextColor: '#134E4A',
      pageBgColor: '#F0FDFA',
      cardBgColor: '#FFFFFF',
      cardBorderColor: '#14B8A6',
      formBgColor: '#FFFFFF',
      formBorderColor: '#0F766E',
      buttonBgColor: '#F59E0B',
      buttonTextColor: '#111827',
      accentColor: '#0F766E',
    },
  },
  {
    name: 'মিনিমাল ডার্ক',
    colors: {
      topBarBgColor: '#111827',
      topBarTextColor: '#FFFFFF',
      headerBgColor: '#1F2937',
      headerTextColor: '#FFFFFF',
      pageBgColor: '#E5E7EB',
      cardBgColor: '#FFFFFF',
      cardBorderColor: '#111827',
      formBgColor: '#F9FAFB',
      formBorderColor: '#111827',
      buttonBgColor: '#DC2626',
      buttonTextColor: '#FFFFFF',
      accentColor: '#B91C1C',
    },
  },
];

const COLOR_FIELDS: Array<{ key: ColorKey; label: string; group: string }> = [
  { key: 'topBarBgColor', label: 'উপরের অফার বার ব্যাকগ্রাউন্ড', group: 'উপরের অংশ' },
  { key: 'topBarTextColor', label: 'উপরের অফার বার টেক্সট', group: 'উপরের অংশ' },
  { key: 'headerBgColor', label: 'টপ নেভবার (হেডার) রঙ', group: 'উপরের অংশ' },
  { key: 'headerTextColor', label: 'টপ নেভবার টেক্সট রঙ', group: 'উপরের অংশ' },
  { key: 'pageBgColor', label: 'পুরো পেজের ব্যাকগ্রাউন্ড', group: 'ব্যাকগ্রাউন্ড ও কার্ড' },
  { key: 'cardBgColor', label: 'প্রোডাক্ট কার্ড ব্যাকগ্রাউন্ড', group: 'ব্যাকগ্রাউন্ড ও কার্ড' },
  { key: 'cardBorderColor', label: 'প্রোডাক্ট কার্ড বর্ডার', group: 'ব্যাকগ্রাউন্ড ও কার্ড' },
  { key: 'formBgColor', label: 'অর্ডার ফর্ম ব্যাকগ্রাউন্ড', group: 'অর্ডার ফর্ম ও বাটন' },
  { key: 'formBorderColor', label: 'অর্ডার ফর্ম বর্ডার / সাইজ', group: 'অর্ডার ফর্ম ও বাটন' },
  { key: 'buttonBgColor', label: 'অর্ডার বাটন রঙ', group: 'অর্ডার ফর্ম ও বাটন' },
  { key: 'buttonTextColor', label: 'অর্ডার বাটন টেক্সট', group: 'অর্ডার ফর্ম ও বাটন' },
  { key: 'accentColor', label: 'দাম ও হাইলাইট রঙ', group: 'অর্ডার ফর্ম ও বাটন' },
];

const QUICK_SIZE_PRESETS = [
  { label: 'M, L, XL, XXL', sizes: ['M', 'L', 'XL', 'XXL'] },
  { label: 'S, M, L, XL', sizes: ['S', 'M', 'L', 'XL'] },
  { label: '38, 40, 42, 44', sizes: ['38', '40', '42', '44'] },
  { label: 'Free Size', sizes: ['Free Size'] },
];

function validHexOrFallback(val: string | undefined, fallback: string): string {
  if (!val) return fallback;
  return /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim() : fallback;
}

export function LandingPageCustomizer({
  open,
  initialConfig,
  isAutoNew,
  product,
  allProducts,
  settings,
  saving,
  onClose,
  onSave,
}: LandingPageCustomizerProps) {
  const [draft, setDraft] = useState<LandingPageConfig>(initialConfig);
  const [activeTab, setActiveTab] = useState<'colors' | 'media' | 'content'>('colors');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [mobilePane, setMobilePane] = useState<'edit' | 'preview'>('edit');
  const [newSizeInput, setNewSizeInput] = useState('');
  const [sizeText, setSizeText] = useState('');
  const [syncSizesToProduct, setSyncSizesToProduct] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageError, setImageError] = useState('');
  const [highlightsText, setHighlightsText] = useState('');

  useEffect(() => {
    if (!open) return;
    const baseSizes =
      Array.isArray(initialConfig.customVariants) && initialConfig.customVariants.length > 0
        ? initialConfig.customVariants
        : parseProductVariants(product?.variants);
    setDraft({
      ...initialConfig,
      customVariants: baseSizes.length > 0 ? baseSizes : undefined,
    });
    setSizeText(baseSizes.join(', '));
    setHighlightsText((initialConfig.highlights || []).join('\n'));
    setActiveTab('colors');
    setMobilePane('edit');
    setImageError('');
    setNewSizeInput('');
    setSyncSizesToProduct(false);
  }, [open, initialConfig, product?.id, product?.variants]);

  if (!open) return null;

  const setColor = (key: ColorKey, value: string) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const applyPreset = (colors: Record<ColorKey, string>) => {
    setDraft((prev) => ({ ...prev, ...colors }));
  };

  const handleResetColors = () => {
    setDraft((prev) => ({
      ...prev,
      headerBgColor: undefined,
      headerTextColor: undefined,
      topBarBgColor: undefined,
      topBarTextColor: undefined,
      pageBgColor: undefined,
      cardBgColor: undefined,
      cardBorderColor: undefined,
      formBgColor: undefined,
      formBorderColor: undefined,
      buttonBgColor: undefined,
      buttonTextColor: undefined,
      accentColor: undefined,
    }));
  };

  const applySizesList = (list: string[]) => {
    const clean = Array.from(
      new Set(list.map((s) => s.trim()).filter(Boolean))
    ).slice(0, 24);
    setSizeText(clean.join(', '));
    setDraft((prev) => ({
      ...prev,
      customVariants: clean.length > 0 ? clean : undefined,
    }));
  };

  const currentSizes = draft.customVariants || [];

  const handleAddSize = () => {
    const parts = newSizeInput
      .split(/[,،]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    applySizesList([...currentSizes, ...parts]);
    setNewSizeInput('');
  };

  const handleRemoveSize = (target: string) => {
    applySizesList(currentSizes.filter((s) => s !== target));
  };

  const handleSizeTextChange = (val: string) => {
    setSizeText(val);
    const parsed = val
      .split(/[,،]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 24);
    setDraft((prev) => ({
      ...prev,
      customVariants: parsed.length > 0 ? parsed : undefined,
    }));
  };

  const handleMainImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageError('');
    setUploadingImage(true);
    try {
      const optimized = await optimizeImageFile(file, {
        maxWidth: 720,
        maxHeight: 720,
        quality: 0.72,
        maxDataUrlLength: 90_000,
      });
      setDraft((prev) => ({ ...prev, mainImage: optimized }));
    } catch {
      setImageError('ছবি আপলোড করা যায়নি। অন্য একটি ছবি চেষ্টা করুন।');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleSaveClick = async () => {
    const highlights = highlightsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 16);
    const finalConfig: LandingPageConfig = {
      ...draft,
      headline: draft.headline.trim() || product?.name || 'SPECIAL OFFER',
      slug: draft.slug.trim() || initialConfig.slug,
      offerPrice: Math.max(0, Number(draft.offerPrice) || 0),
      regularPrice: Math.max(0, Number(draft.regularPrice) || 0),
      badgeText: draft.badgeText.trim() || 'SPECIAL OFFER',
      ctaText: draft.ctaText.trim() || 'অর্ডার কনফার্ম করুন',
      highlights,
      mainImage: draft.mainImage?.trim() || undefined,
      customVariants:
        Array.isArray(draft.customVariants) && draft.customVariants.length > 0
          ? draft.customVariants
          : undefined,
    };
    await onSave(finalConfig, syncSizesToProduct);
  };

  const colorGroups = ['উপরের অংশ', 'ব্যাকগ্রাউন্ড ও কার্ড', 'অর্ডার ফর্ম ও বাটন'];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Landing Page Customizer"
      className="fixed inset-0 z-[120] bg-[#0F172A] flex flex-col"
    >
      {/* Top Toolbar */}
      <div className="shrink-0 bg-[#1E293B] border-b border-slate-700 px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-white">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xs bg-slate-700 hover:bg-slate-600 flex items-center justify-center cursor-pointer shrink-0"
            aria-label="বন্ধ করুন"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs sm:text-sm font-black tracking-wide truncate">
                ল্যান্ডিং পেজ কাস্টমাইজার
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-xs text-[9.5px] font-black shrink-0 ${
                  isAutoNew
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                }`}
              >
                {isAutoNew ? 'AUTO LP' : 'CUSTOM LP'}
              </span>
            </div>
            <div className="text-[10.5px] text-slate-300 truncate max-w-[260px] sm:max-w-md">
              {draft.headline} · <span className="font-mono text-emerald-300">/?lp={draft.slug}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Mobile pane toggle */}
          <div className="flex lg:hidden bg-slate-800 border border-slate-600 rounded-xs p-0.5">
            <button
              type="button"
              onClick={() => setMobilePane('edit')}
              className={`px-2.5 py-1 text-[10.5px] font-extrabold rounded-xs cursor-pointer ${
                mobilePane === 'edit' ? 'bg-white text-slate-900' : 'text-slate-300'
              }`}
            >
              এডিট
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('preview')}
              className={`px-2.5 py-1 text-[10.5px] font-extrabold rounded-xs cursor-pointer ${
                mobilePane === 'preview' ? 'bg-white text-slate-900' : 'text-slate-300'
              }`}
            >
              প্রিভিউ
            </button>
          </div>

          {/* Desktop / Mobile preview switch */}
          <div className="hidden lg:flex bg-slate-800 border border-slate-600 rounded-xs p-0.5">
            <button
              type="button"
              onClick={() => setPreviewDevice('desktop')}
              title="Desktop Preview"
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10.5px] font-extrabold rounded-xs cursor-pointer ${
                previewDevice === 'desktop' ? 'bg-white text-slate-900' : 'text-slate-300'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>ডেস্কটপ</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewDevice('mobile')}
              title="Mobile Preview"
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10.5px] font-extrabold rounded-xs cursor-pointer ${
                previewDevice === 'mobile' ? 'bg-white text-slate-900' : 'text-slate-300'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>মোবাইল</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleResetColors}
            title="ডিফল্ট রঙে ফিরুন"
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-500 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-xs text-[11px] font-bold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>রঙ রিসেট</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleSaveClick}
            className="inline-flex items-center gap-1.5 px-3.5 sm:px-5 py-1.5 bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white rounded-xs text-xs font-black shadow-md cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'সেভ হচ্ছে...' : 'SAVE & PUBLISH'}</span>
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Controls Sidebar */}
        <aside
          className={`${
            mobilePane === 'edit' ? 'flex' : 'hidden'
          } lg:flex flex-col w-full lg:w-[360px] xl:w-[390px] shrink-0 bg-white border-r border-slate-300 min-h-0`}
        >
          {/* Tabs */}
          <div className="shrink-0 grid grid-cols-3 border-b border-slate-200 bg-slate-50">
            {[
              { id: 'colors' as const, label: 'রঙ', icon: Palette },
              { id: 'media' as const, label: 'ছবি ও সাইজ', icon: ImageIcon },
              { id: 'content' as const, label: 'লেখা ও দাম', icon: Type },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-black border-b-2 cursor-pointer transition-colors ${
                    active
                      ? 'border-[#059669] text-[#059669] bg-white'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab Body */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            {activeTab === 'colors' && (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-[11px] font-black text-slate-800">
                      রেডিমেড থিম (এক ক্লিকে বদলান)
                    </div>
                    <button
                      type="button"
                      onClick={handleResetColors}
                      className="text-[10.5px] font-bold text-slate-500 hover:text-red-600 cursor-pointer"
                    >
                      ডিফল্ট
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {COLOR_PRESETS.map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => applyPreset(preset.colors)}
                        className="flex items-center gap-2 p-2 border border-slate-200 hover:border-[#059669] rounded-xs bg-slate-50 hover:bg-emerald-50/40 text-left cursor-pointer"
                      >
                        <div className="flex items-center -space-x-1 shrink-0">
                          <span
                            className="w-4 h-4 rounded-full border border-white shadow-2xs"
                            style={{ backgroundColor: preset.colors.topBarBgColor }}
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-white shadow-2xs"
                            style={{ backgroundColor: preset.colors.buttonBgColor }}
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-slate-300 shadow-2xs"
                            style={{ backgroundColor: preset.colors.pageBgColor }}
                          />
                        </div>
                        <span className="text-[11px] font-extrabold text-slate-800 truncate">
                          {preset.name}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {colorGroups.map((group) => (
                  <div key={group} className="space-y-2 pt-2 border-t border-slate-200">
                    <div className="text-[11px] font-black text-slate-700">{group}</div>
                    <div className="space-y-2">
                      {COLOR_FIELDS.filter((f) => f.group === group).map((field) => {
                        const currentVal = draft[field.key] || DEFAULT_COLORS[field.key];
                        const pickerVal = validHexOrFallback(currentVal, DEFAULT_COLORS[field.key]);
                        return (
                          <div
                            key={field.key}
                            className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xs px-2.5 py-1.5"
                          >
                            <label className="text-[11px] font-bold text-slate-800 leading-tight">
                              {field.label}
                            </label>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <input
                                type="color"
                                value={pickerVal}
                                onChange={(e) => setColor(field.key, e.target.value)}
                                className="w-7 h-7 p-0 border border-slate-300 rounded-xs cursor-pointer bg-white"
                                aria-label={field.label}
                              />
                              <input
                                type="text"
                                value={currentVal}
                                onChange={(e) => setColor(field.key, e.target.value)}
                                className="w-[74px] h-7 px-1.5 border border-slate-300 rounded-xs bg-white text-[10.5px] font-mono font-bold text-slate-800 uppercase"
                                maxLength={9}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </>
            )}

            {activeTab === 'media' && (
              <>
                {/* Main Product Image */}
                <div className="space-y-2">
                  <div className="text-[11px] font-black text-slate-800">প্রোডাক্টের মূল ছবি</div>
                  <div className="flex items-center gap-3 p-2.5 border border-slate-200 bg-slate-50 rounded-xs">
                    <div className="w-20 h-20 bg-white border border-slate-300 rounded-xs overflow-hidden flex items-center justify-center shrink-0">
                      {draft.mainImage || product?.image ? (
                        <img
                          src={draft.mainImage || product?.image}
                          alt={draft.headline}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <ImageIcon className="w-6 h-6 text-slate-300" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2271B1] hover:bg-[#1A5A8E] text-white text-[11px] font-extrabold rounded-xs cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{uploadingImage ? 'আপলোড হচ্ছে...' : 'নতুন ছবি আপলোড'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleMainImageUpload}
                          className="hidden"
                        />
                      </label>
                      {product?.image && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, mainImage: product.image }))
                          }
                          className="block text-[10.5px] font-bold text-slate-600 hover:text-[#059669] cursor-pointer"
                        >
                          প্রোডাক্টের আসল ছবিতে ফিরুন
                        </button>
                      )}
                    </div>
                  </div>
                  {imageError && (
                    <div className="text-[11px] font-bold text-red-600">{imageError}</div>
                  )}
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                      অথবা ছবির লিংক (URL) দিন
                    </label>
                    <input
                      type="text"
                      value={draft.mainImage || ''}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, mainImage: e.target.value }))
                      }
                      placeholder="https://..."
                      className="w-full h-8 px-2.5 border border-slate-300 rounded-xs text-xs font-medium"
                    />
                  </div>
                </div>

                {/* Size Editor */}
                <div className="space-y-2.5 pt-3 border-t border-slate-200">
                  <div className="text-[11px] font-black text-slate-800">সাইজ / ভ্যারিয়েন্ট</div>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_SIZE_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => applySizesList(preset.sizes)}
                        className="px-2 py-1 border border-slate-300 bg-slate-50 hover:border-[#059669] hover:text-[#059669] rounded-xs text-[10.5px] font-bold cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newSizeInput}
                      onChange={(e) => setNewSizeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddSize();
                        }
                      }}
                      placeholder="নতুন সাইজ লিখুন (যেমন: 46 বা XXL)"
                      className="flex-1 h-8 px-2.5 border border-slate-300 rounded-xs text-xs font-semibold"
                    />
                    <button
                      type="button"
                      onClick={handleAddSize}
                      className="px-3 h-8 bg-[#059669] hover:bg-[#047857] text-white rounded-xs text-xs font-extrabold cursor-pointer"
                    >
                      যোগ করুন
                    </button>
                  </div>

                  {currentSizes.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 p-2 bg-slate-50 border border-slate-200 rounded-xs">
                      {currentSizes.map((s) => (
                        <span
                          key={s}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-slate-300 rounded-xs text-[11px] font-extrabold text-slate-800"
                        >
                          <span>{s}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveSize(s)}
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                            aria-label={`${s} মুছুন`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                      কমা দিয়ে সব সাইজ (M, L, XL, XXL)
                    </label>
                    <input
                      type="text"
                      value={sizeText}
                      onChange={(e) => handleSizeTextChange(e.target.value)}
                      placeholder="M, L, XL, XXL"
                      className="w-full h-8 px-2.5 border border-slate-300 rounded-xs text-xs font-semibold"
                    />
                  </div>

                  {product && (
                    <label className="flex items-start gap-2 p-2.5 bg-emerald-50 border border-emerald-200 rounded-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={syncSizesToProduct}
                        onChange={(e) => setSyncSizesToProduct(e.target.checked)}
                        className="mt-0.5 accent-[#059669]"
                      />
                      <span className="text-[11px] font-bold text-emerald-900 leading-snug">
                        প্রোডাক্টেও এই সাইজগুলো সেভ করুন (মূল স্টোরেও দেখাবে)
                      </span>
                    </label>
                  )}
                </div>
              </>
            )}

            {activeTab === 'content' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-black text-slate-800 mb-1">
                    হেডলাইন (উপরের টাইটেল)
                  </label>
                  <input
                    type="text"
                    value={draft.headline}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, headline: e.target.value }))
                    }
                    className="w-full h-9 px-2.5 border border-slate-300 rounded-xs text-xs font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-black text-slate-800 mb-1">
                    সাব-হেডলাইন / বিবরণ
                  </label>
                  <textarea
                    rows={3}
                    value={draft.subheadline}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, subheadline: e.target.value }))
                    }
                    className="w-full p-2.5 border border-slate-300 rounded-xs text-xs font-medium resize-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-black text-slate-800 mb-1">
                      অফার মূল্য (৳)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={draft.offerPrice}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          offerPrice: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full h-9 px-2.5 border border-slate-300 rounded-xs text-xs font-black tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-black text-slate-800 mb-1">
                      আগের মূল্য (৳)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={draft.regularPrice}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          regularPrice: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full h-9 px-2.5 border border-slate-300 rounded-xs text-xs font-bold tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-black text-slate-800 mb-1">
                    অফার ব্যাজ লেখা
                  </label>
                  <input
                    type="text"
                    value={draft.badgeText}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, badgeText: e.target.value }))
                    }
                    className="w-full h-9 px-2.5 border border-slate-300 rounded-xs text-xs font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-black text-slate-800 mb-1">
                    অর্ডার বাটনের লেখা
                  </label>
                  <input
                    type="text"
                    value={draft.ctaText}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, ctaText: e.target.value }))
                    }
                    placeholder="অর্ডার কনফার্ম করুন"
                    className="w-full h-9 px-2.5 border border-slate-300 rounded-xs text-xs font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-black text-slate-800 mb-1">
                    হাইলাইটস (প্রতি লাইনে একটি)
                  </label>
                  <textarea
                    rows={4}
                    value={highlightsText}
                    onChange={(e) => setHighlightsText(e.target.value)}
                    className="w-full p-2.5 border border-slate-300 rounded-xs text-xs font-medium resize-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-black text-slate-800 mb-1">
                    URL স্লাগ (লিঙ্ক)
                  </label>
                  <input
                    type="text"
                    value={draft.slug}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        slug: e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9-]+/g, '-'),
                      }))
                    }
                    className="w-full h-9 px-2.5 border border-slate-300 rounded-xs text-xs font-mono font-bold"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Sticky Footer Save */}
          <div className="shrink-0 p-3 border-t border-slate-200 bg-slate-50 flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 rounded-xs text-xs font-extrabold cursor-pointer"
            >
              বন্ধ করুন
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveClick}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white rounded-xs text-xs font-black shadow-sm cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'সেভ হচ্ছে...' : 'SAVE & PUBLISH'}</span>
            </button>
          </div>
        </aside>

        {/* Right Live Preview Pane */}
        <div
          className={`${
            mobilePane === 'preview' ? 'flex' : 'hidden'
          } lg:flex flex-1 min-w-0 min-h-0 bg-slate-800 overflow-y-auto justify-center p-2 sm:p-4`}
        >
          <div
            className={`w-full bg-white shadow-2xl overflow-y-auto rounded-xs transition-all ${
              previewDevice === 'mobile' ? 'max-w-[390px]' : 'max-w-full'
            }`}
          >
            <div className="sticky top-0 z-20 bg-emerald-950/90 text-emerald-100 text-[10.5px] font-bold px-3 py-1 flex items-center justify-between">
              <span>লাইভ প্রিভিউ (Facebook Pixel বন্ধ — কোনো ডেটা Facebook-এ যাবে না)</span>
              <span className="font-mono text-emerald-300">
                {previewDevice === 'mobile' ? '390px' : 'FULL'}
              </span>
            </div>
            <LandingPageView
              config={draft}
              product={product}
              allProducts={allProducts}
              settings={settings}
              previewMode
              onBack={onClose}
              onOpenInvoice={() => {}}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
