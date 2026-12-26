import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ShieldCheck, Truck } from 'lucide-react';
import type { HeroSlide } from '../../types';
import { resolveBannerGradientCss } from '../../utils/bannerPresets';
import { SafeImage } from '../common/SafeImage';

interface HeroSectionProps {
  slides: HeroSlide[];
  isLoading?: boolean;
  onExplore: (category?: string) => void;
}

export function HeroSection({ slides, isLoading = false, onExplore }: HeroSectionProps) {
  const [current, setCurrent] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  const [animToggle, setAnimToggle] = useState(false);
  const [paused, setPaused] = useState(false);
  const clearTimerRef = useRef<number | null>(null);
  const safeSlides = slides.length > 0 ? slides : [];

  const transitionToSlide = useCallback(
    (nextIdx: number) => {
      if (safeSlides.length <= 1) return;
      const normalized = ((nextIdx % safeSlides.length) + safeSlides.length) % safeSlides.length;
      if (normalized === current) return;
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
      setPrev(current);
      setCurrent(normalized);
      setAnimToggle((flag) => !flag);
      clearTimerRef.current = window.setTimeout(() => {
        setPrev(null);
      }, 720);
    },
    [current, safeSlides.length]
  );

  useEffect(() => {
    return () => {
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (safeSlides.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      transitionToSlide(current + 1);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [safeSlides.length, paused, current, transitionToSlide]);

  useEffect(() => {
    if (current >= safeSlides.length && safeSlides.length > 0) {
      setCurrent(0);
      setPrev(null);
    }
  }, [safeSlides.length, current]);

  if (safeSlides.length === 0) {
    if (!isLoading) return null;
    return (
      <section className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 pt-1.5 sm:pt-2 pb-1 sm:pb-1.5">
        <div className="w-full rounded-sm border border-slate-200/80 bg-slate-200/60 h-[120px] sm:h-[240px] md:h-[300px] lg:h-[375px] xl:h-[405px]" />
      </section>
    );
  }

  const goPrev = () => {
    transitionToSlide(current - 1);
  };

  const goNext = () => {
    transitionToSlide(current + 1);
  };

  return (
    <section className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 pt-1.5 sm:pt-2 pb-1 sm:pb-1.5">
      <div
        className="group relative w-full rounded-sm overflow-hidden shadow-sm border border-orange-300/60 [contain:layout_paint]"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        {/* Seamless Right-to-Left Sliding Carousel — every slide always glides from RIGHT to LEFT */}
        <div className="relative w-full overflow-hidden h-[120px] sm:h-[240px] md:h-[300px] lg:h-[375px] xl:h-[405px]">
          {safeSlides.map((slide, idx) => {
            const isCurrent = idx === current;
            const isPrev = idx === prev;
            const isAnimating = prev !== null;
            let slideClass = 'opacity-0 pointer-events-none z-0 translate-x-full';
            if (isCurrent) {
              slideClass = isAnimating
                ? `opacity-100 z-20 will-change-transform ${animToggle ? 'ss-hero-in-a' : 'ss-hero-in-b'}`
                : 'opacity-100 z-20 translate-x-0';
            } else if (isPrev) {
              slideClass = `opacity-100 z-10 pointer-events-none will-change-transform ${
                animToggle ? 'ss-hero-out-a' : 'ss-hero-out-b'
              }`;
            }

            if (slide.fullBanner) {
              return (
                <button
                  key={slide.id}
                  type="button"
                  onClick={() => onExplore(slide.ctaCategory)}
                  aria-label={slide.title || `Banner slide ${idx + 1}`}
                  aria-hidden={!isCurrent}
                  tabIndex={isCurrent ? 0 : -1}
                  className={`absolute inset-0 w-full h-full bg-[#0B1E40] overflow-hidden cursor-pointer block focus:outline-none ${slideClass}`}
                >
                  <SafeImage
                    src={slide.image}
                    alt={slide.title || `Banner slide ${idx + 1}`}
                    eager={idx === 0 || isCurrent || isPrev}
                    className="w-full h-full block object-fill"
                  />
                </button>
              );
            }

            const partnerSlide = safeSlides[(idx + 1) % safeSlides.length];
            const bannerBg = resolveBannerGradientCss(slide.gradient, idx);
            return (
              <div
                key={slide.id}
                aria-hidden={!isCurrent}
                style={{ background: bannerBg }}
                className={`absolute inset-0 w-full h-full flex items-center overflow-hidden ${slideClass}`}
              >
                {/* Decorative warm sunburst glow */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-[radial-gradient(circle_at_72%_48%,rgba(255,244,180,0.52),transparent_56%)] pointer-events-none"
                />

                <div className="relative z-10 w-full grid grid-cols-12 items-center gap-1.5 sm:gap-5 lg:gap-6 px-2.5 sm:px-8 md:px-10 lg:px-14 py-1.5 sm:py-4 md:py-5 lg:py-7">
                  {/* Left Promotional Copy */}
                  <div className="col-span-7 flex flex-col items-start text-left space-y-0.5 sm:space-y-1.5 lg:space-y-2.5 min-w-0">
                    {slide.kicker && (
                      <span className="inline-block px-1.5 sm:px-2.5 lg:px-3 py-[2px] sm:py-1 rounded-xs sm:rounded-sm bg-black/25 text-[#FFF8DC] max-sm:text-[6px] sm:text-[10px] lg:text-xs font-extrabold tracking-wider leading-tight">
                        {slide.kicker}
                      </span>
                    )}

                    <h1 className="max-sm:text-[11px] sm:text-xl md:text-2xl lg:text-[2.15rem] font-black text-[#FFFDF5] leading-[1.08] lg:leading-[1.12] [text-shadow:0_2px_4px_rgba(0,0,0,0.3)] max-w-2xl line-clamp-2">
                      {slide.title}
                    </h1>

                    {slide.subtitle && (
                      <p className="max-sm:text-[7px] sm:text-[11px] lg:text-sm font-bold text-white/90 max-w-xl leading-snug lg:leading-relaxed [text-shadow:0_1px_2px_rgba(0,0,0,0.22)] line-clamp-1 sm:line-clamp-2">
                        {slide.subtitle}
                      </p>
                    )}

                    {/* Highlight Chips */}
                    <div className="flex flex-wrap items-center gap-1 sm:gap-2 lg:gap-2.5 pt-0.5">
                      <div className="inline-flex items-center gap-0.5 sm:gap-1.5 lg:gap-2 bg-[#FFF8EB] text-[#9E1418] px-1.5 sm:px-2.5 lg:px-3 py-[2px] sm:py-1 lg:py-1 rounded sm:rounded-lg shadow-sm lg:shadow-md border border-yellow-300 font-extrabold max-sm:text-[6px] sm:text-[9.5px] lg:text-xs whitespace-nowrap leading-tight">
                        <ShieldCheck className="w-2 h-2 sm:w-3 sm:h-3 lg:w-3.5 lg:h-3.5 shrink-0 text-[#D90429]" />
                        <span>CASH ON DELIVERY</span>
                      </div>
                      <div className="inline-flex items-center gap-0.5 sm:gap-1.5 lg:gap-2 bg-[#FFF8EB] text-[#9E1418] px-1.5 sm:px-2.5 lg:px-3 py-[2px] sm:py-1 lg:py-1 rounded sm:rounded-lg shadow-sm lg:shadow-md border border-yellow-300 font-extrabold max-sm:text-[6px] sm:text-[9.5px] lg:text-xs whitespace-nowrap leading-tight">
                        <Truck className="w-2 h-2 sm:w-3 sm:h-3 lg:w-3.5 lg:h-3.5 shrink-0 text-[#D90429]" />
                        <span>FREE NATIONWIDE DELIVERY</span>
                      </div>
                    </div>

                    <div className="pt-0.5 sm:pt-1">
                      <button
                        type="button"
                        tabIndex={isCurrent ? 0 : -1}
                        onClick={() => onExplore(slide.ctaCategory)}
                        className="inline-flex items-center gap-1 sm:gap-2 px-2.5 sm:px-5 lg:px-6 py-1 sm:py-1.5 lg:py-2 rounded-full bg-gradient-to-b from-[#FF5500] to-[#C81D25] text-white font-extrabold max-sm:text-[7.5px] sm:text-xs lg:text-sm border sm:border-2 border-[#FFD700] shadow-md lg:shadow-lg hover:scale-[1.03] active:scale-[0.99] transition-transform cursor-pointer leading-none"
                      >
                        <span>{slide.ctaLabel || 'ORDER NOW'}</span>
                        <span className="w-2.5 h-2.5 sm:w-4 sm:h-4 lg:w-5 lg:h-5 rounded-full bg-[#FFD700] text-[#9E1418] flex items-center justify-center shrink-0">
                          <ChevronRight className="w-2 h-2 sm:w-3 sm:h-3 lg:w-3.5 lg:h-3.5" strokeWidth={3} />
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Right Product Showcase Collage (Visible on Mobile, Tablet & PC) */}
                  <div className="col-span-5 flex items-center sm:items-end justify-end relative h-[88px] sm:h-[185px] md:h-[235px] lg:h-[290px] xl:h-[310px]">
                    {partnerSlide && safeSlides.length > 1 && (
                      <div className="w-[44px] h-[44px] sm:w-28 sm:h-28 md:w-36 md:h-36 lg:w-44 lg:h-44 xl:w-48 xl:h-48 rounded sm:rounded-lg overflow-hidden border sm:border-2 border-yellow-200/80 shadow-md lg:shadow-xl bg-white p-0.5 sm:p-1 rotate-[-6deg] translate-x-2 translate-y-0.5 sm:translate-x-4 md:translate-x-5 lg:translate-x-6 lg:translate-y-2 shrink-0 flex items-center justify-center">
                        <SafeImage
                          src={partnerSlide.image}
                          alt={partnerSlide.title}
                          eager={idx === 0 || isCurrent || isPrev}
                          className="w-full h-full object-contain"
                        />
                      </div>
                    )}
                    <div className="w-[66px] h-[66px] sm:w-36 sm:h-36 md:w-48 md:h-48 lg:w-56 lg:h-56 xl:w-64 xl:h-64 rounded-md sm:rounded-xl overflow-hidden border-2 sm:border-[3px] lg:border-4 border-[#FFE8A3] shadow-lg lg:shadow-2xl bg-white p-0.5 sm:p-1.5 z-10 shrink-0 flex items-center justify-center">
                      <SafeImage
                        src={slide.image}
                        alt={slide.title}
                        eager={idx === 0 || isCurrent || isPrev}
                        className="w-full h-full object-contain"
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Left / Right Slide Controls */}
        {safeSlides.length > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous slide"
              className="absolute left-1 sm:left-2.5 top-1/2 -translate-y-1/2 z-30 w-6 h-6 sm:w-9 sm:h-9 rounded-full bg-black/35 hover:bg-black/60 text-white border border-white/40 flex items-center justify-center opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5 sm:w-5 sm:h-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next slide"
              className="absolute right-1 sm:right-2.5 top-1/2 -translate-y-1/2 z-30 w-6 h-6 sm:w-9 sm:h-9 rounded-full bg-black/35 hover:bg-black/60 text-white border border-white/40 flex items-center justify-center opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5 sm:w-5 sm:h-5" />
            </button>

            {/* Bottom Center Pagination Dots */}
            <div
              className="absolute bottom-1 sm:bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 sm:gap-2"
              role="tablist"
              aria-label="Banner slides"
            >
              {safeSlides.map((slide, idx) => (
                <button
                  key={slide.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === current}
                  aria-label={`Slide ${idx + 1}`}
                  onClick={() => transitionToSlide(idx)}
                  className={`h-1.5 sm:h-2.5 rounded-full transition-all border border-white/80 cursor-pointer ${
                    idx === current
                      ? 'w-4 sm:w-7 bg-[#F26522] shadow'
                      : 'w-1.5 sm:w-2.5 bg-white/85 hover:bg-white'
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
