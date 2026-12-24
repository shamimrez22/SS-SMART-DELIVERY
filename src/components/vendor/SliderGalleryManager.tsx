import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Edit3,
  Image as ImageIcon,
  Megaphone,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { Category, HeroSlide, SpecialOfferSettings } from '../../types';
import { BANNER_GRADIENT_PRESETS, resolveBannerGradientCss } from '../../utils/bannerPresets';
import { formatFirestoreErrorForToast } from '../../utils/firebase';
import { optimizeImageFile } from '../../utils/imageOptimizer';
import { saveSpecialOffersAsync } from '../../utils/specialOfferManager';
import { SafeImage } from '../common/SafeImage';

interface SliderGalleryManagerProps {
  authToken?: string;
  offersDraft: SpecialOfferSettings;
  categories: Category[];
  onChangeOffers: (next: SpecialOfferSettings) => void;
  onToast: (msg: string) => void;
}

const EMPTY_BANNER_FORM = {
  title: '',
  kicker: '',
  subtitle: '',
  ctaLabel: 'ORDER NOW',
  ctaCategory: '',
  image: '',
  gradient: BANNER_GRADIENT_PRESETS[0].code,
  fullBanner: true,
};

export function SliderGalleryManager({
  authToken,
  offersDraft,
  categories,
  onChangeOffers,
  onToast,
}: SliderGalleryManagerProps) {
  const [formOpen, setFormOpen] = useState(true);
  const [editingSlideId, setEditingSlideId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ ...EMPTY_BANNER_FORM });
  const [uploading, setUploading] = useState(false);

  const resetForm = () => {
    setEditingSlideId(null);
    setDraft({ ...EMPTY_BANNER_FORM });
  };

  const handleBrowseBanner = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const optimized = await optimizeImageFile(file, {
        maxWidth: 1400,
        maxHeight: 620,
        quality: 0.78,
        maxDataUrlLength: 380_000,
      });
      setDraft((prev) => ({
        ...prev,
        image: optimized,
        fullBanner: true,
      }));
      onToast('FULL BANNER IMAGE LOADED! CLICK SAVE & PUBLISH BANNER.');
    } catch {
      onToast('BANNER UPLOAD FAILED. TRY A SMALLER IMAGE.');
    } finally {
      setUploading(false);
    }
    e.target.value = '';
  };

  const handleSaveBanner = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.fullBanner && !draft.title.trim()) {
      onToast('PLEASE ENTER A BANNER HEADING OR ENABLE FULL BANNER IMAGE MODE.');
      return;
    }
    if (draft.fullBanner && !draft.image.trim()) {
      onToast('PLEASE UPLOAD OR PASTE A FULL BANNER IMAGE FIRST.');
      return;
    }

    const slidePayload: HeroSlide = {
      id: editingSlideId || `slide-${Date.now()}`,
      title: draft.title.trim() || 'SPECIAL OFFER BANNER',
      kicker: draft.kicker.trim(),
      subtitle: draft.subtitle.trim(),
      ctaLabel: draft.ctaLabel.trim() || 'ORDER NOW',
      ctaCategory: draft.ctaCategory || undefined,
      image: draft.image.trim(),
      gradient: draft.gradient.trim() || BANNER_GRADIENT_PRESETS[0].code,
      fullBanner: Boolean(draft.fullBanner),
    };

    const nextSlides = editingSlideId
      ? offersDraft.heroSlides.map((s) => (s.id === editingSlideId ? slidePayload : s))
      : [slidePayload, ...offersDraft.heroSlides];

    const nextOffers: SpecialOfferSettings = {
      ...offersDraft,
      heroSlides: nextSlides,
    };
    const isEditing = Boolean(editingSlideId);
    onChangeOffers(nextOffers);
    resetForm();
    const status = await saveSpecialOffersAsync(nextOffers, authToken);
    if (status.cloudSynced || status.serverSynced) {
      onToast(
        isEditing
          ? 'BANNER UPDATED & LIVE EVERYWHERE!'
          : 'NEW BANNER PUBLISHED LIVE EVERYWHERE!'
      );
    } else {
      onToast(
        status.error
          ? `CLOUD SYNC FAILED: ${formatFirestoreErrorForToast(status.error)}`
          : 'SAVED LOCALLY — LOGIN TO LIVE CLOUD/SERVER TO SYNC ALL DEVICES.'
      );
    }
  };

  const handleEditSlide = (slide: HeroSlide) => {
    setEditingSlideId(slide.id);
    setDraft({
      title: slide.title || '',
      kicker: slide.kicker || '',
      subtitle: slide.subtitle || '',
      ctaLabel: slide.ctaLabel || 'ORDER NOW',
      ctaCategory: slide.ctaCategory || '',
      image: slide.image || '',
      gradient: slide.gradient || BANNER_GRADIENT_PRESETS[0].code,
      fullBanner: Boolean(slide.fullBanner),
    });
    setFormOpen(true);
  };

  const handleDeleteSlide = async (slideId: string) => {
    if (offersDraft.heroSlides.length <= 1) {
      onToast('AT LEAST 1 SLIDE BANNER IS REQUIRED.');
      return;
    }
    const nextOffers: SpecialOfferSettings = {
      ...offersDraft,
      heroSlides: offersDraft.heroSlides.filter((s) => s.id !== slideId),
    };
    onChangeOffers(nextOffers);
    if (editingSlideId === slideId) resetForm();
    const status = await saveSpecialOffersAsync(nextOffers, authToken);
    if (status.cloudSynced || status.serverSynced) {
      onToast('BANNER REMOVED & SYNCED LIVE EVERYWHERE!');
    } else {
      onToast(
        status.error
          ? `CLOUD SYNC FAILED: ${formatFirestoreErrorForToast(status.error)}`
          : 'SAVED LOCALLY — LOGIN TO LIVE CLOUD/SERVER TO SYNC ALL DEVICES.'
      );
    }
  };

  const handleMoveSlide = async (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= offersDraft.heroSlides.length) return;
    const list = [...offersDraft.heroSlides];
    const [moved] = list.splice(idx, 1);
    list.splice(targetIdx, 0, moved);
    const nextOffers: SpecialOfferSettings = { ...offersDraft, heroSlides: list };
    onChangeOffers(nextOffers);
    const status = await saveSpecialOffersAsync(nextOffers, authToken);
    if (!status.cloudSynced && !status.serverSynced) {
      onToast(
        status.error
          ? `CLOUD SYNC FAILED: ${formatFirestoreErrorForToast(status.error)}`
          : 'SAVED LOCALLY — LOGIN TO LIVE CLOUD/SERVER TO SYNC ALL DEVICES.'
      );
    }
  };

  const previewBg = resolveBannerGradientCss(draft.gradient, 0);

  return (
    <div className="space-y-5">
      {/* Top Section Header matching reference */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FAF8F3] border border-[#CBD5E1] px-4 py-3.5 rounded-xs">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-black text-[#0F172A] tracking-tight leading-tight">
            HOME STATIC &amp; SLIDEWAY BANNERS
          </h2>
          <p className="text-xs font-semibold text-[#64748B] mt-0.5">
            DEFINE PROMOTIONS, DAILY UPDATES, AND DISCOUNT CAMPAIGNS THAT ROLL IN THE TOP SLOT OF THE HOMEPAGE.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (formOpen && !editingSlideId) {
              setFormOpen(false);
            } else {
              resetForm();
              setFormOpen(true);
            }
          }}
          className="px-4 py-2.5 bg-[#00966B] hover:bg-[#007A57] text-white text-xs font-black rounded-xs inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
        >
          {formOpen ? <X className="w-4 h-4" strokeWidth={2.8} /> : <Plus className="w-4 h-4" strokeWidth={2.8} />}
          <span>{formOpen ? 'DISMISS FORM' : 'NEW BANNER'}</span>
        </button>
      </div>

      {/* Maroon-Header Bilingual Banner Entry Form */}
      {formOpen && (
        <form
          onSubmit={handleSaveBanner}
          className="bg-[#FAF8F3] border-2 border-[#0F172A] shadow-sm overflow-hidden"
        >
          {/* Deep Maroon Header Strip */}
          <div className="bg-[#8B1E2D] text-white px-4 sm:px-5 py-2.5 flex items-center justify-between gap-2">
            <div className="text-xs sm:text-sm font-black tracking-wide flex items-center gap-2">
              <Plus className="w-4 h-4 shrink-0" strokeWidth={3} />
              <span>
                {editingSlideId
                  ? 'EDIT HOME SLIDER BANNER (স্লাইড ব্যানার সম্পাদনা)'
                  : 'CONFIGURE NEW HOME SLIDER BANNER (নতুন স্লাইড ব্যানার এন্ট্রি)'}
              </span>
            </div>
            {editingSlideId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-[11px] font-black bg-white/15 hover:bg-white/25 px-2.5 py-1 rounded-xs cursor-pointer"
              >
                + NEW BANNER
              </button>
            )}
          </div>

          <div className="p-4 sm:p-6 space-y-4">
            {/* Row 1: Heading & Badge */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-black text-[#0F172A] mb-1.5">
                  BANNER HEADING / TITLE (প্রধান শিরোনাম)
                </label>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                  placeholder="E.G. 100% ORIGINAL, BEST QUALITY DEALS"
                  className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-bold text-[#0F172A] placeholder:text-[#6B7280] focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-black text-[#0F172A] mb-1.5">
                  BADGE TAG / BADGE TEXT (ছোট ব্যাজ লেখা)
                </label>
                <input
                  type="text"
                  value={draft.kicker}
                  onChange={(e) => setDraft((p) => ({ ...p, kicker: e.target.value }))}
                  placeholder="E.G. SPECIAL PROMOTION"
                  className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-bold text-[#0F172A] placeholder:text-[#6B7280] focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
                />
              </div>
            </div>

            {/* Row 2: Description Subtitle */}
            <div>
              <label className="block text-[11px] font-black text-[#0F172A] mb-1.5">
                DESCRIPTION SUBTITLE (উপ-শিরোনাম বা অফার বর্ণনা)
              </label>
              <input
                type="text"
                value={draft.subtitle}
                onChange={(e) => setDraft((p) => ({ ...p, subtitle: e.target.value }))}
                placeholder="E.G. PREMIUM PRODUCTS DELIVERED DIRECTLY TO YOUR DOORSTEP ACROSS ALL 64 DISTRICTS."
                className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-bold text-[#0F172A] placeholder:text-[#6B7280] focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
              />
            </div>

            {/* Row 3: Banner Image Asset (Left dashed upload box + Right URL & options) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <div>
                <label className="block text-[11px] font-black text-[#0F172A] mb-1.5">
                  BANNER IMAGE ASSET (ব্যানার চিত্র ফাইল/লিঙ্ক)
                </label>
                <label className="w-full min-h-[116px] border-2 border-dashed border-[#0F172A] bg-[#F3F4F6] hover:bg-white rounded-xs flex flex-col items-center justify-center p-4 text-center cursor-pointer transition-colors">
                  <ImageIcon className="w-7 h-7 text-[#0F172A] mb-1.5" strokeWidth={2} />
                  <span className="text-xs font-black text-[#0F172A]">
                    {uploading ? 'OPTIMIZING BANNER...' : 'BROWSE LOCAL BANNER'}
                  </span>
                  <span className="text-[11px] font-semibold text-[#64748B] mt-0.5">
                    (মোবাইল ও কম্পিউটারের ছবি আপলোড করুন · 1600×550 PX)
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleBrowseBanner}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-black text-[#0F172A] mb-1.5">
                    IMAGE WEB ADDRESS URL (ছবির বিকল্প ওয়েব লিঙ্ক)
                  </label>
                  <input
                    type="url"
                    value={draft.image.startsWith('data:') ? '' : draft.image}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        image: e.target.value,
                        fullBanner: e.target.value.trim() ? true : p.fullBanner,
                      }))
                    }
                    placeholder={
                      draft.image.startsWith('data:')
                        ? 'UPLOADED IMAGE READY (OR PASTE NEW LINK...)'
                        : 'OR PASTE BACKGROUND LINK DIRECTLY...'
                    }
                    className="normal-case w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs font-bold text-[#0F172A] placeholder:text-[#6B7280] focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={draft.ctaLabel}
                    onChange={(e) => setDraft((p) => ({ ...p, ctaLabel: e.target.value }))}
                    placeholder="BUTTON TEXT (E.G. ORDER NOW)"
                    className="h-9 px-2.5 bg-[#E5E7EB] border border-[#0F172A] text-xs font-bold focus:bg-white focus:outline-none"
                  />
                  <select
                    value={draft.ctaCategory}
                    onChange={(e) => setDraft((p) => ({ ...p, ctaCategory: e.target.value }))}
                    aria-label="Banner destination category"
                    className="h-9 px-2.5 bg-[#E5E7EB] border border-[#0F172A] text-xs font-bold focus:bg-white focus:outline-none"
                  >
                    <option value="">LINK: ALL PRODUCTS</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.slug}>
                        LINK: {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="inline-flex items-center gap-2 px-3 py-1.5 bg-white border border-[#0F172A] rounded-xs cursor-pointer text-xs font-extrabold text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={draft.fullBanner}
                    onChange={(e) => setDraft((p) => ({ ...p, fullBanner: e.target.checked }))}
                    className="w-4 h-4 accent-[#8B1E2D] cursor-pointer"
                  />
                  <span>FULL BANNER IMAGE ONLY (পুরো ব্যানার ইমেজ)</span>
                </label>
              </div>
            </div>

            {/* Row 4: Gradient Theme Input + Colorful Preset Buttons */}
            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-black text-[#0F172A] mb-1.5">
                  TAILWIND CSS GRADIENT THEME (ব্যাকগ্রাউন্ড থিম কোড)
                </label>
                <input
                  type="text"
                  value={draft.gradient}
                  onChange={(e) => setDraft((p) => ({ ...p, gradient: e.target.value }))}
                  placeholder="FROM-EMERALD-700 VIA-GREEN-800 TO-TEAL-900"
                  className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] font-mono text-xs font-bold text-[#0F172A] focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-black text-[#0F172A]">
                  OR CHOOSE A PROFESSIONAL HIGH-VISIBILITY PRESET:
                </div>
                <div className="flex flex-wrap gap-2">
                  {BANNER_GRADIENT_PRESETS.map((preset) => {
                    const selected = draft.gradient.trim().toLowerCase() === preset.code.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({ ...p, gradient: preset.code, fullBanner: false }))
                        }
                        style={{ background: preset.css }}
                        className={`px-3.5 py-2 text-[11px] font-black text-white rounded-xs cursor-pointer transition-transform hover:scale-[1.02] ${
                          selected
                            ? 'ring-2 ring-offset-2 ring-[#F59E0B] border-2 border-[#FEF08A]'
                            : 'border border-[#0F172A]/60'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Row 5: Live Client View Banner Preview */}
            <div className="border-2 border-[#0F172A] bg-[#F3F4F6] p-3 space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-black text-[#0F172A]">
                <Megaphone className="w-4 h-4 text-[#8B1E2D]" />
                <span>BANNER PREVIEW ACCORDING TO USER CLIENT VIEW (স্লাইডারের লাইভ ভিউ প্রিভিউ)</span>
              </div>

              {draft.fullBanner ? (
                <div className="w-full border border-[#0F172A] bg-[#0B1E40] overflow-hidden relative">
                  {draft.image ? (
                    <SafeImage
                      src={draft.image}
                      alt={draft.title || 'Preview'}
                      className="w-full h-auto block max-h-[380px] object-contain mx-auto"
                    />
                  ) : (
                    <div className="w-full h-[180px] flex items-center justify-center text-xs font-bold text-white/75">
                      UPLOAD OR PASTE A FULL BANNER IMAGE TO PREVIEW
                    </div>
                  )}
                </div>
              ) : (
                <div
                  style={{ background: previewBg }}
                  className="w-full min-h-[180px] sm:min-h-[220px] border border-[#0F172A] px-5 sm:px-8 py-5 flex items-center justify-between gap-4 overflow-hidden relative"
                >
                  <div className="space-y-2 text-white max-w-xl z-10">
                    {draft.kicker && (
                      <span className="inline-block px-2.5 py-0.5 bg-black/25 rounded-xs text-[10px] font-extrabold text-[#FFF8DC]">
                        {draft.kicker}
                      </span>
                    )}
                    <div className="text-lg sm:text-2xl font-black leading-tight drop-shadow-xs">
                      {draft.title || 'YOUR BANNER HEADLINE HERE'}
                    </div>
                    {draft.subtitle && (
                      <div className="text-xs font-semibold text-white/90 line-clamp-2">
                        {draft.subtitle}
                      </div>
                    )}
                    <div className="pt-1">
                      <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-gradient-to-b from-[#FF5500] to-[#C81D25] border border-[#FFD700] text-white text-xs font-black">
                        <span>{draft.ctaLabel || 'ORDER NOW'}</span>
                        <ChevronRight className="w-3.5 h-3.5" strokeWidth={3} />
                      </span>
                    </div>
                  </div>

                  <div className="hidden sm:flex w-36 h-36 rounded-lg overflow-hidden border-2 border-[#FFE8A3] bg-white shrink-0 shadow-lg items-center justify-center p-1">
                    {draft.image ? (
                      <SafeImage
                        src={draft.image}
                        alt={draft.title || 'Preview'}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-[10px] font-bold text-white/80 text-center px-2">
                        BANNER PHOTO
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Submit Bar */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              {editingSlideId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-4 py-2.5 border border-[#0F172A] bg-white text-xs font-black text-[#0F172A] cursor-pointer"
                >
                  CANCEL EDIT
                </button>
              )}
              <button
                type="submit"
                className="px-6 py-2.5 bg-[#007562] hover:bg-[#005C4D] text-white text-xs sm:text-sm font-black inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Check className="w-4 h-4" strokeWidth={3} />
                <span>{editingSlideId ? 'UPDATE & PUBLISH BANNER' : 'SAVE & PUBLISH BANNER'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Existing Active Banners List */}
      <div className="bg-white border-2 border-[#0F172A] overflow-hidden">
        <div className="bg-[#0F172A] text-white px-4 py-2.5 text-xs font-black tracking-wide">
          ACTIVE HOMEPAGE SLIDER BANNERS ({offersDraft.heroSlides.length})
        </div>
        <div className="divide-y divide-[#CBD5E1]">
          {offersDraft.heroSlides.map((slide, idx) => (
            <div
              key={slide.id}
              className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3.5 hover:bg-[#F8FAFC]"
            >
              <div
                style={slide.fullBanner ? undefined : { background: resolveBannerGradientCss(slide.gradient, idx) }}
                className="w-full sm:w-44 h-20 border border-[#94A3B8] rounded-xs overflow-hidden shrink-0 flex items-center justify-between px-2.5 relative"
              >
                {slide.fullBanner ? (
                  <SafeImage
                    src={slide.image}
                    alt={slide.title || `Slide ${idx + 1}`}
                    className="w-full h-full object-contain absolute inset-0 bg-[#0B1E40]"
                  />
                ) : (
                  <>
                    <span className="text-[10px] font-black text-white line-clamp-2 z-10 pr-2">
                      {slide.title}
                    </span>
                    {slide.image && (
                      <div className="w-12 h-12 rounded-xs overflow-hidden border border-white/70 bg-white p-0.5 shrink-0 z-10">
                        <SafeImage src={slide.image} alt={slide.title} className="w-full h-full object-contain" />
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs sm:text-sm font-black text-[#0F172A] truncate">
                    {slide.title || `SLIDE ${idx + 1}`}
                  </span>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-black rounded-xs ${
                      slide.fullBanner
                        ? 'bg-[#007562] text-white'
                        : 'bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]'
                    }`}
                  >
                    {slide.fullBanner ? 'FULL BANNER IMAGE' : 'GRADIENT + TEXT'}
                  </span>
                </div>
                {slide.kicker && (
                  <div className="text-[11px] font-bold text-[#64748B] truncate">{slide.kicker}</div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleMoveSlide(idx, -1)}
                  disabled={idx === 0}
                  title="MOVE UP"
                  className="w-8 h-8 border border-[#94A3B8] bg-white hover:bg-[#F1F5F9] disabled:opacity-40 rounded-xs flex items-center justify-center cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleMoveSlide(idx, 1)}
                  disabled={idx === offersDraft.heroSlides.length - 1}
                  title="MOVE DOWN"
                  className="w-8 h-8 border border-[#94A3B8] bg-white hover:bg-[#F1F5F9] disabled:opacity-40 rounded-xs flex items-center justify-center cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleEditSlide(slide)}
                  title="EDIT BANNER"
                  className="h-8 px-2.5 border border-[#2563EB] bg-[#EFF6FF] hover:bg-[#2563EB] text-[#1D4ED8] hover:text-white rounded-xs text-[11px] font-black inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>EDIT</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSlide(slide.id)}
                  title="DELETE BANNER"
                  className="w-8 h-8 border border-[#EF4444] bg-[#FEF2F2] hover:bg-[#DC2626] text-[#B91C1C] hover:text-white rounded-xs flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
