import { DEFAULT_VENDORS, STORE_IMAGES } from '../../data/mockData';
import type { SiteSettings } from '../../types';
import { SafeImage } from '../common/SafeImage';

interface AboutPageProps {
  settings: SiteSettings;
  onExploreShop: () => void;
}

export function AboutPage({ settings, onExploreShop }: AboutPageProps) {
  return (
    <div className="w-full px-3 sm:px-5 lg:px-6 py-10 sm:py-14 space-y-14">
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch bg-white border border-gray-200 rounded-sm p-6 sm:p-10">
        <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
          <p className="text-xs font-extrabold text-[#F26522] tracking-wider">OUR HERITAGE &amp; STORY</p>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-[#0B1E40] leading-tight">
            {settings.siteName} — DIRECT FROM ARTISANS TO YOUR HOME
          </h1>
          <p className="text-sm sm:text-base text-gray-600 leading-relaxed">{settings.description}</p>
          <div className="pt-2 text-xs sm:text-sm font-semibold text-gray-500">
            FOUNDER: <strong className="text-[#0B1E40]">{settings.ownerName}</strong> · ADDRESS:{' '}
            {settings.address}
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={onExploreShop}
              className="px-6 py-3 bg-[#F26522] text-white rounded-sm text-sm font-extrabold hover:bg-[#D95316] transition-colors cursor-pointer"
            >
              EXPLORE COLLECTION
            </button>
          </div>
        </div>
        <div className="lg:col-span-6 border border-gray-200 rounded-sm overflow-hidden bg-gray-100 min-h-[300px]">
          <SafeImage
            src={STORE_IMAGES.heroJamdani}
            alt="BANGLAR TAAT JAMDANI WORKSHOP"
            className="w-full h-full object-cover"
          />
        </div>
      </section>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        {[
          { value: '45+', label: 'ACTIVE ARTISAN FAMILIES' },
          { value: '4', label: 'HERITAGE CRAFT DISTRICTS' },
          { value: '100%', label: 'AUTHENTIC HANDMADE GOODS' },
          { value: '64', label: 'DISTRICTS WITH CASH ON DELIVERY' },
        ].map((stat) => (
          <div key={stat.label} className="bg-white border border-gray-200 rounded-sm p-6 space-y-1">
            <div className="text-3xl sm:text-4xl font-black text-[#F26522] tabular-nums">
              {stat.value}
            </div>
            <div className="text-xs font-bold text-[#0B1E40]">{stat.label}</div>
          </div>
        ))}
      </section>

      <section className="space-y-5">
        <div>
          <p className="text-xs font-extrabold text-[#F26522] mb-1">OUR PARTNERS</p>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0B1E40]">
            ARTISAN CLUSTERS &amp; WEAVER GUILDS
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {DEFAULT_VENDORS.map((vendor) => (
            <div key={vendor.id} className="bg-white border border-gray-200 rounded-sm p-5 space-y-2">
              <div className="text-xs text-[#F26522] font-extrabold">EST. {vendor.since}</div>
              <h3 className="text-base font-extrabold text-[#0B1E40]">{vendor.name}</h3>
              <div className="text-xs font-semibold text-gray-500">{vendor.location}</div>
              <p className="text-xs text-gray-600 pt-1">{vendor.specialty}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
