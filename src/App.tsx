/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Headphones, RotateCcw, ShieldCheck, Truck } from 'lucide-react';
import { AboutPage } from './components/about/AboutPage';
import { CartDrawer } from './components/cart/CartDrawer';
import { CheckoutModal } from './components/cart/CheckoutModal';
import { AnnouncementNoticeBar } from './components/common/AnnouncementNoticeBar';
import { BkashPaymentModal } from './components/common/BkashPaymentModal';
import { PaginationBar } from './components/common/PaginationBar';
import { FloatingWhatsAppButton } from './components/common/WhatsAppButton';
import { ContactPage } from './components/contact/ContactPage';
import { LandingPageView } from './components/landing/LandingPageView';
import { AutoNoticeModal } from './components/layout/AutoNoticeModal';
import { Footer } from './components/layout/Footer';
import { GlobalTopNoticeBar } from './components/layout/GlobalTopNoticeBar';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { Navbar } from './components/layout/Navbar';
import { CategoryStrip } from './components/marketplace/CategoryStrip';
import { HeroSection } from './components/marketplace/HeroSection';
import { ProductDetailPage } from './components/product/ProductDetailPage';
import { ProductGrid } from './components/product/ProductGrid';
import { ShopPage } from './components/shop/ShopPage';
import { TrackingPage } from './components/tracking/TrackingPage';
import { AccountModal } from './components/user/AccountModal';
import { VendorHub } from './components/vendor/VendorHub';
import { WishlistDrawer } from './components/wishlist/WishlistDrawer';

// Keep only heavy PDF/image invoice generator split & silently prefetched after first paint
const loadInvoiceReportModal = () =>
  import('./components/invoice/InvoiceReportModal').then((m) => ({ default: m.InvoiceReportModal }));
const InvoiceReportModal = lazy(loadInvoiceReportModal);
const FIREBASE_CUSTOMER_TOKEN = '__firebase_customer__';
import { DEFAULT_USER_PROFILE } from './defaults/mockData';
import type {
  ActivePage,
  CartItem,
  Category,
  CouponDefinition,
  CustomerUser,
  LandingPageConfig,
  Order,
  Product,
  SiteSettings,
  SpecialOfferSettings,
} from './types';
import { loadMyOrdersFromFirestore, signOutAdminFromFirebase } from './utils/firebase';
import { readJsonSafe } from './utils/http';
import { extractLocalCustomerUserId, isLocalCustomerToken } from './utils/localAuth';
import {
  CATEGORIES_READY_EVENT,
  getCategories,
  hasLiveCategoriesResolved,
  subscribeCategories,
} from './utils/categoryManager';
import { getCoupons, subscribeCoupons } from './utils/couponsManager';
import { getDiscountedPrice } from './utils/formatters';
import {
  buildAutoLandingPageForProduct,
  getLandingPages,
  resolveProductLandingPage,
  subscribeLandingPages,
} from './utils/landingPagesManager';
import { getOrders, subscribeOrders } from './utils/ordersManager';
import {
  addProductReview,
  getProducts,
  hasLiveProductsResolved,
  preloadImageUrls,
  PRODUCTS_READY_EVENT,
  subscribeProducts,
} from './utils/productsManager';
import {
  setFacebookPixelSuppressed,
  syncFacebookPixel,
  trackFbAddToCart,
  trackFbPageView,
  trackFbSearch,
} from './utils/facebookPixel';
import {
  getSiteSettings,
  isSiteSettingsAuthoritative,
  subscribeSiteSettings,
} from './utils/siteSettings';
import {
  getSpecialOffers,
  hasLiveOffersResolved,
  OFFERS_READY_EVENT,
  subscribeSpecialOffers,
} from './utils/specialOfferManager';
import {
  MAIN_WEBSITE_TRACKING_HEADLINE,
  MAIN_WEBSITE_TRACKING_SLUG,
  trackLandingEvent,
} from './utils/trackingManager';

const CART_KEY = 'bt-cart-v1';
const WISHLIST_KEY = 'bt-wishlist-v1';
const USER_KEY = 'bt-user-profile-v1';
const RECENT_KEY = 'bt-recently-viewed-v1';
const HOME_PAGE_SIZE = 50;
const HOME_CATEGORY_ROTATION_MS = 10 * 60 * 1000; // Rotate home category every 10 minutes

export default function App() {
  const [settings, setSettings] = useState<SiteSettings>(() => getSiteSettings());
  const [products, setProducts] = useState<Product[]>(() => getProducts());
  const [categories, setCategories] = useState<Category[]>(() => getCategories());
  const [coupons, setCoupons] = useState<CouponDefinition[]>(() => getCoupons());
  const [landingPages, setLandingPages] = useState<LandingPageConfig[]>(() => getLandingPages());
  const [orders, setOrders] = useState<Order[]>(() => getOrders());
  const [offers, setOffers] = useState<SpecialOfferSettings>(() => getSpecialOffers());
  const [offersResolved, setOffersResolved] = useState<boolean>(() => hasLiveOffersResolved());
  const [productsResolved, setProductsResolved] = useState<boolean>(() => hasLiveProductsResolved());
  const [categoriesResolved, setCategoriesResolved] = useState<boolean>(() =>
    hasLiveCategoriesResolved()
  );

  const [activePage, setActivePage] = useState<ActivePage>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('lp')) return 'landing';
    const prodSku = params.get('product');
    if (prodSku) {
      if (params.get('view') === 'landing') return 'landing';
      const hit = getProducts().find((p) => p.sku.toLowerCase() === prodSku.toLowerCase());
      if (hit?.directToLanding) return 'landing';
      return 'product';
    }
    return 'home';
  });
  const [activeLandingId, setActiveLandingId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const lpSlug = params.get('lp');
    const pages = getLandingPages();
    if (lpSlug) {
      const hit = pages.find((lp) => lp.slug.toLowerCase() === lpSlug.toLowerCase());
      if (hit) return hit.id;
    }
    const prodSku = params.get('product');
    if (prodSku) {
      const hit = getProducts().find((p) => p.sku.toLowerCase() === prodSku.toLowerCase());
      if (hit && (params.get('view') === 'landing' || hit.directToLanding)) {
        const resolved = resolveProductLandingPage(hit, pages);
        return resolved.isAuto ? null : resolved.config.id;
      }
    }
    return pages[0]?.id || null;
  });
  const [autoLandingProductId, setAutoLandingProductId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const prodSku = params.get('product');
    if (prodSku) {
      const hit = getProducts().find((p) => p.sku.toLowerCase() === prodSku.toLowerCase());
      if (hit && (params.get('view') === 'landing' || hit.directToLanding)) {
        const resolved = resolveProductLandingPage(hit, getLandingPages());
        return resolved.isAuto ? hit.id : null;
      }
    }
    return null;
  });
  const [homePage, setHomePage] = useState(1);
  const [shopCategory, setShopCategory] = useState<string>('all');
  const [headerSearch, setHeaderSearch] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(CART_KEY);
      return raw ? (JSON.parse(raw) as CartItem[]) : [];
    } catch {
      return [];
    }
  });
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(WISHLIST_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  // Strictly isolated per-user session (Bearer token lives ONLY in React memory, never localStorage)
  const [customerToken, setCustomerToken] = useState<string | null>(null);
  const [customerUser, setCustomerUser] = useState<CustomerUser | null>(null);
  const [customerOrders, setCustomerOrders] = useState<Order[]>([]);
  const [appliedCoupon, setAppliedCoupon] = useState<CouponDefinition | null>(null);

  const userProfile = customerUser
    ? {
        name: customerUser.name,
        phone: customerUser.phone,
        email: customerUser.email,
        address: customerUser.address,
        city: customerUser.city,
      }
    : DEFAULT_USER_PROFILE;

  // Clear any legacy shared profile saved in localStorage so nobody sees a previous user's data
  useEffect(() => {
    try {
      localStorage.removeItem(USER_KEY);
    } catch {
      // ignore
    }
  }, []);

  const fetchMyOrders = useCallback(async (tokenOverride?: string | null) => {
    const tok = tokenOverride ?? customerToken;
    if (!tok) {
      setCustomerOrders([]);
      return;
    }
    if (tok === FIREBASE_CUSTOMER_TOKEN) {
      try {
        const myOrders = await loadMyOrdersFromFirestore();
        setCustomerOrders(myOrders);
      } catch {
        // Keep current orders if offline
      }
      return;
    }
    if (isLocalCustomerToken(tok)) {
      const localUid = extractLocalCustomerUserId(tok);
      setCustomerOrders(localUid ? getOrders().filter((o) => o.userId === localUid) : []);
      return;
    }
    try {
      const res = await fetch('/api/auth/my-orders', {
        headers: { Authorization: `Bearer ${tok}` },
        cache: 'no-store',
      });
      if (res.status === 401) {
        setCustomerToken(null);
        setCustomerUser(null);
        setCustomerOrders([]);
        return;
      }
      const parsed = await readJsonSafe<{ orders?: Order[] }>(res);
      if (parsed.ok && parsed.data) {
        setCustomerOrders(Array.isArray(parsed.data.orders) ? parsed.data.orders : []);
      }
    } catch {
      // Offline keep current own orders
    }
  }, [customerToken]);

  const handleCustomerAuthenticated = useCallback(
    (token: string, user: CustomerUser) => {
      setCustomerToken(token);
      setCustomerUser(user);
      setCustomerOrders([]);
      void fetchMyOrders(token);
      showToast(`WELCOME, ${user.name}!`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fetchMyOrders]
  );

  const handleCustomerLogout = useCallback(async () => {
    const tok = customerToken;
    setCustomerToken(null);
    setCustomerUser(null);
    setCustomerOrders([]);
    if (tok === FIREBASE_CUSTOMER_TOKEN) {
      try {
        await signOutAdminFromFirebase();
      } catch {
        // ignore
      }
    } else if (tok && !isLocalCustomerToken(tok)) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tok}` },
        });
      } catch {
        // ignore network error on logout
      }
    }
    setFeedbackToast('SIGNED OUT SAFELY.');
    setTimeout(() => setFeedbackToast(''), 2200);
  }, [customerToken]);

  const [noticeBarDismissed, setNoticeBarDismissed] = useState(false);
  const [offerModalOpen, setOfferModalOpen] = useState(false);
  const [activeProductId, setActiveProductId] = useState<string | null>(() => {
    const prodSku = new URLSearchParams(window.location.search).get('product');
    if (prodSku) {
      const hit = getProducts().find((p) => p.sku.toLowerCase() === prodSku.toLowerCase());
      if (hit) return hit.id;
    }
    return null;
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [directOrderItems, setDirectOrderItems] = useState<CartItem[] | null>(null);
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminPreviewHidden, setAdminPreviewHidden] = useState(false);
  const adminPreviewHiddenRef = useRef(false);
  adminPreviewHiddenRef.current = adminPreviewHidden;
  const [adminRequestedSection, setAdminRequestedSection] = useState<{
    section: 'landing';
    nonce: number;
  } | null>(null);
  const adminBackHandlerRef = useRef<(() => boolean) | null>(null);
  const registerAdminBackHandler = useCallback((handler: (() => boolean) | null) => {
    adminBackHandlerRef.current = handler;
  }, []);
  // Clear any legacy persisted admin-open flag & silently prefetch lightweight routes after first paint
  useEffect(() => {
    try {
      sessionStorage.removeItem('ss-admin-panel-open-v1');
      sessionStorage.removeItem('ss-admin-session-token-v1');
      sessionStorage.removeItem('ss-admin-session-name-v1');
      sessionStorage.removeItem('ss-admin-firebase-active-v1');
      sessionStorage.removeItem('ss-admin-active-section-v1');
    } catch {
      // Ignore storage errors
    }
    const prefetchHeavy = () => {
      void loadInvoiceReportModal();
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const timerId = window.setTimeout(() => {
      if (typeof w.requestIdleCallback === 'function') {
        w.requestIdleCallback(prefetchHeavy, { timeout: 2500 });
      } else {
        prefetchHeavy();
      }
    }, 1500);
    return () => window.clearTimeout(timerId);
  }, []);
  const [paymentModalMethod, setPaymentModalMethod] = useState<'bkash' | 'nagad' | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);
  const [feedbackToast, setFeedbackToast] = useState('');

  useEffect(() => {
    const handleOffersReady = () => setOffersResolved(true);
    const handleProductsReady = () => {
      setProducts(getProducts());
      setProductsResolved(true);
    };
    const handleCategoriesReady = () => setCategoriesResolved(true);
    window.addEventListener(OFFERS_READY_EVENT, handleOffersReady);
    window.addEventListener(PRODUCTS_READY_EVENT, handleProductsReady);
    window.addEventListener(CATEGORIES_READY_EVENT, handleCategoriesReady);
    const unsubs = [
      subscribeSiteSettings(setSettings),
      subscribeProducts(setProducts),
      subscribeCategories(setCategories),
      subscribeCoupons(setCoupons),
      subscribeLandingPages(setLandingPages),
      subscribeOrders(setOrders),
      subscribeSpecialOffers(setOffers),
    ];
    return () => {
      window.removeEventListener(OFFERS_READY_EVENT, handleOffersReady);
      window.removeEventListener(PRODUCTS_READY_EVENT, handleProductsReady);
      window.removeEventListener(CATEGORIES_READY_EVENT, handleCategoriesReady);
      unsubs.forEach((fn) => fn());
    };
  }, []);

  // Preload hero slides & all first-page product photos (up to 50) in parallel with async decoding
  useEffect(() => {
    const heroUrls = offers.heroSlides.slice(0, 2).map((s) => s.image);
    const topProductUrls = products.slice(0, HOME_PAGE_SIZE).map((p) => p.image);
    void preloadImageUrls([...heroUrls, ...topProductUrls], HOME_PAGE_SIZE + 2);
  }, [offers.heroSlides, products]);

  // Track main website visits & exits (guarded to once per session, skipped for admin dashboard or standalone landing pages)
  const siteVisitLoggedRef = useRef(false);
  const siteOrderedRef = useRef(false);
  const siteExitLoggedRef = useRef(false);
  useEffect(() => {
    const onWebsiteOrder = () => {
      siteOrderedRef.current = true;
    };
    window.addEventListener('bt-website-order-placed', onWebsiteOrder);
    return () => window.removeEventListener('bt-website-order-placed', onWebsiteOrder);
  }, []);

  useEffect(() => {
    if (activePage === 'landing' || adminOpen) return;
    if (!siteVisitLoggedRef.current) {
      const storageKey = 'ss-main-site-visit-logged';
      let alreadyLogged = false;
      try {
        alreadyLogged = sessionStorage.getItem(storageKey) === '1';
        if (!alreadyLogged) sessionStorage.setItem(storageKey, '1');
      } catch {
        // ignore storage errors
      }
      siteVisitLoggedRef.current = true;
      if (!alreadyLogged) {
        trackLandingEvent({
          slug: MAIN_WEBSITE_TRACKING_SLUG,
          headline: MAIN_WEBSITE_TRACKING_HEADLINE,
          type: 'visit',
        });
      }
    }

    const handlePageHide = () => {
      if (!siteOrderedRef.current && !siteExitLoggedRef.current) {
        siteExitLoggedRef.current = true;
        trackLandingEvent({
          slug: MAIN_WEBSITE_TRACKING_SLUG,
          headline: MAIN_WEBSITE_TRACKING_HEADLINE,
          type: 'exit',
        });
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, [activePage, adminOpen]);

  const userNavigatedFromUrlRef = useRef(false);

  // Sync URL query params (?lp=slug or ?product=SKU) when IndexedDB/Firestore hydrates
  useEffect(() => {
    if (userNavigatedFromUrlRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const lpSlug = params.get('lp');
    if (lpSlug && landingPages.length > 0) {
      const hit = landingPages.find((lp) => lp.slug.toLowerCase() === lpSlug.toLowerCase());
      if (hit) {
        setActiveLandingId(hit.id);
        setActivePage('landing');
      }
    }
  }, [landingPages]);

  useEffect(() => {
    if (userNavigatedFromUrlRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const prodSku = params.get('product');
    const wantsLanding = params.get('view') === 'landing';
    if (prodSku && products.length > 0) {
      const hit = products.find((p) => p.sku.toLowerCase() === prodSku.toLowerCase());
      if (hit) {
        if (wantsLanding || hit.directToLanding) {
          const resolved = resolveProductLandingPage(hit, landingPages);
          if (resolved.isAuto) {
            setAutoLandingProductId(hit.id);
          } else {
            setAutoLandingProductId(null);
            setActiveLandingId(resolved.config.id);
          }
          setActiveProductId(hit.id);
          setActivePage('landing');
        } else if (!activeProductId) {
          setAutoLandingProductId(null);
          setActiveProductId(hit.id);
          setActivePage('product');
        }
      }
    }
  }, [products, landingPages, activeProductId]);

  useEffect(() => {
    const brandName = (settings.siteName || '').trim() || 'SS SMART DELIVERY';
    const customSeoTitle = (settings.seoTitle || '').trim();
    const isDefaultSsTitle =
      brandName.toUpperCase() !== 'SS SMART DELIVERY' &&
      /ss\s*smart\s*delivery/i.test(customSeoTitle);
    const title =
      customSeoTitle && !isDefaultSsTitle
        ? customSeoTitle
        : settings.tagline
          ? `${brandName} — ${settings.tagline}`
          : brandName;
    const desc = (settings.seoDescription || '').trim() || settings.description || '';
    const keywords = (settings.seoKeywords || '').trim();
    document.title = title;

    const upsertMeta = (selector: string, attrs: Record<string, string>, content: string) => {
      if (!content) return;
      let el = document.querySelector(selector) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement('meta');
        Object.entries(attrs).forEach(([k, v]) => el!.setAttribute(k, v));
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    upsertMeta('meta[name="description"]', { name: 'description' }, desc);
    upsertMeta('meta[name="keywords"]', { name: 'keywords' }, keywords);
    upsertMeta('meta[property="og:site_name"]', { property: 'og:site_name' }, brandName);
    upsertMeta('meta[property="og:title"]', { property: 'og:title' }, title);
    upsertMeta('meta[property="og:description"]', { property: 'og:description' }, desc);

    // Sync browser tab favicon dynamically from uploaded faviconUrl (or custom logoUrl)
    const iconHref = (settings.faviconUrl || '').trim() || (settings.logoUrl || '').trim();
    if (iconHref) {
      let iconEl = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
      if (!iconEl) {
        iconEl = document.createElement('link');
        iconEl.rel = 'icon';
        document.head.appendChild(iconEl);
      }
      iconEl.href = iconHref;
      if (/^data:image\/([^;]+);/i.test(iconHref)) {
        const mime = iconHref.match(/^data:(image\/[^;]+);/i)?.[1];
        if (mime) iconEl.type = mime;
      } else {
        iconEl.removeAttribute('type');
      }
    }
  }, [
    settings.seoTitle,
    settings.seoKeywords,
    settings.seoDescription,
    settings.siteName,
    settings.siteNameEn,
    settings.tagline,
    settings.description,
    settings.faviconUrl,
    settings.logoUrl,
  ]);

  useEffect(() => {
    const brandColor = settings.primaryColor || '#F26522';
    document.documentElement.style.setProperty('--color-market-orange', brandColor);
  }, [settings.primaryColor]);

  // Suppress passive Meta Pixel tracking while the owner is working inside the Admin Panel
  const isPixelAdminSuppressed = Boolean(adminOpen && !adminPreviewHidden);
  useEffect(() => {
    setFacebookPixelSuppressed(isPixelAdminSuppressed);
  }, [isPixelAdminSuppressed]);

  // Dynamically load/initialize Meta (Facebook) Pixel when activated in Admin Settings
  useEffect(() => {
    syncFacebookPixel(
      Boolean(settings.metaPixelEnabled),
      settings.metaPixelId,
      isSiteSettingsAuthoritative()
    );
  }, [settings.metaPixelEnabled, settings.metaPixelId]);

  const firstPageViewRef = useRef(true);
  useEffect(() => {
    if (firstPageViewRef.current) {
      firstPageViewRef.current = false;
      return;
    }
    if (isPixelAdminSuppressed) return;
    const timer = window.setTimeout(() => {
      trackFbPageView();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activePage, activeProductId, activeLandingId, autoLandingProductId, isPixelAdminSuppressed]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota or blocked storage errors
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(WISHLIST_KEY, JSON.stringify(wishlistIds));
    } catch {
      // Ignore storage quota or blocked storage errors
    }
  }, [wishlistIds]);

  useEffect(() => {
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recentlyViewedIds.slice(0, 12)));
    } catch {
      // Ignore storage quota or blocked storage errors
    }
  }, [recentlyViewedIds]);

  // Product updates automatically flow through productMap.get(activeProductId)

  // Auto welcome/10%-off popup disabled so it never interrupts shoppers on any browser.

  const showToast = useCallback((message: string) => {
    setFeedbackToast(message);
    setTimeout(() => setFeedbackToast(''), 2200);
  }, []);

  type HistoryNavState = {
    btNav: true;
    page: ActivePage;
    category: string;
    search: string;
    productSku: string | null;
    productId: string | null;
    lpSlug: string | null;
    lpId: string | null;
    btOverlay?: boolean;
  };

  const buildHistoryUrl = useCallback(
    (page: ActivePage, lpSlug: string | null, productSku: string | null) => {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('lp');
        url.searchParams.delete('product');
        url.searchParams.delete('view');
        if (page === 'landing' && lpSlug) {
          url.searchParams.set('lp', lpSlug);
        } else if (page === 'landing' && productSku) {
          url.searchParams.set('product', productSku);
          url.searchParams.set('view', 'landing');
        } else if (page === 'product' && productSku) {
          url.searchParams.set('product', productSku);
        }
        return url.toString();
      } catch {
        return window.location.href;
      }
    },
    []
  );

  const pushNavHistory = useCallback(
    (next: {
      page: ActivePage;
      category?: string;
      search?: string;
      productSku?: string | null;
      productId?: string | null;
      lpSlug?: string | null;
      lpId?: string | null;
    }): boolean => {
      try {
        const state: HistoryNavState = {
          btNav: true,
          page: next.page,
          category: next.category ?? 'all',
          search: next.search ?? '',
          productSku: next.productSku ?? null,
          productId: next.productId ?? null,
          lpSlug: next.lpSlug ?? null,
          lpId: next.lpId ?? null,
        };
        const cur = window.history.state as Partial<HistoryNavState> | null;
        if (
          cur?.btNav &&
          !cur.btOverlay &&
          cur.page === state.page &&
          cur.category === state.category &&
          cur.search === state.search &&
          cur.productSku === state.productSku &&
          cur.lpSlug === state.lpSlug
        ) {
          return false;
        }
        window.history.pushState(
          state,
          '',
          buildHistoryUrl(state.page, state.lpSlug, state.productSku)
        );
        return true;
      } catch {
        // Ignore history API restrictions in embedded frames
        return false;
      }
    },
    [buildHistoryUrl]
  );

  const overlaysStateRef = useRef({
    invoiceOrder: false,
    checkoutOpen: false,
    cartOpen: false,
    wishlistOpen: false,
    accountOpen: false,
    adminOpen: false,
    adminPreviewHidden: false,
    offerModalOpen: false,
    bkashModalOpen: false,
  });
  overlaysStateRef.current = {
    invoiceOrder: Boolean(invoiceOrder),
    checkoutOpen,
    cartOpen,
    wishlistOpen,
    accountOpen,
    adminOpen,
    adminPreviewHidden,
    offerModalOpen,
    bkashModalOpen: Boolean(paymentModalMethod),
  };

  const landingPagesRef = useRef(landingPages);
  landingPagesRef.current = landingPages;
  const productsRef = useRef(products);
  productsRef.current = products;

  const historyInitializedRef = useRef(false);
  const lastOverlayOpenRef = useRef(false);
  const directLandingNeedsGuardRef = useRef(false);
  const internalHistoryDepthRef = useRef(0);
  const activePageRef = useRef<ActivePage>(activePage);
  activePageRef.current = activePage;
  const shopCategoryRef = useRef<string>(shopCategory);
  shopCategoryRef.current = shopCategory;
  const submittedSearchRef = useRef<string>(submittedSearch);
  submittedSearchRef.current = submittedSearch;
  const navPageStackRef = useRef<
    { page: ActivePage; category: string; search: string; productId: string | null; productSku: string | null }[]
  >([]);
  const activeLandingIdRef = useRef<string | null>(activeLandingId);
  activeLandingIdRef.current = activeLandingId;
  const activeProductIdRef = useRef<string | null>(activeProductId);
  activeProductIdRef.current = activeProductId;
  const autoLandingProductIdRef = useRef<string | null>(autoLandingProductId);
  autoLandingProductIdRef.current = autoLandingProductId;

  const pushPrevPageSnapshot = useCallback(() => {
    const curPage = activePageRef.current;
    if (curPage === 'landing') return;
    const curProdId = curPage === 'product' ? activeProductIdRef.current : null;
    const curProd = curProdId ? productsRef.current.find((p) => p.id === curProdId) : null;
    const entry = {
      page: curPage,
      category: curPage === 'shop' ? shopCategoryRef.current : 'all',
      search: curPage === 'shop' ? submittedSearchRef.current : '',
      productId: curProdId,
      productSku: curProd?.sku || null,
    };
    const stack = navPageStackRef.current;
    const last = stack[stack.length - 1];
    if (
      last &&
      last.page === entry.page &&
      last.category === entry.category &&
      last.search === entry.search &&
      last.productId === entry.productId
    ) {
      return;
    }
    stack.push(entry);
    if (stack.length > 20) stack.shift();
  }, []);

  // Keep a direct ?lp= or ?product= link's initial history entry untouched until the first real
  // user gesture so Chromium's History Manipulation Intervention does NOT skip Home on Back.
  useEffect(() => {
    if (historyInitializedRef.current) return;
    historyInitializedRef.current = true;
    try {
      const params = new URLSearchParams(window.location.search);
      const lpSlug = params.get('lp');
      const prodSku = params.get('product');
      const homeState: HistoryNavState = {
        btNav: true,
        page: 'home',
        category: 'all',
        search: '',
        productSku: null,
        productId: null,
        lpSlug: null,
        lpId: null,
      };
      if (lpSlug || prodSku) {
        const landingUrl = window.location.href;
        const targetState: HistoryNavState = lpSlug
          ? {
              ...homeState,
              page: 'landing',
              lpSlug,
              lpId: activeLandingIdRef.current,
            }
          : activePageRef.current === 'landing'
            ? {
                ...homeState,
                page: 'landing',
                productSku: prodSku,
                productId: activeProductIdRef.current || autoLandingProductIdRef.current,
                lpId: activeLandingIdRef.current,
              }
            : {
                ...homeState,
                page: 'product',
                productSku: prodSku,
                productId: activeProductIdRef.current,
              };
        // Immediately place a Home entry behind the landing page so pressing Back never exits right away
        window.history.replaceState(homeState, '', buildHistoryUrl('home', null, null));
        window.history.pushState(targetState, '', landingUrl);
        directLandingNeedsGuardRef.current = true;
        internalHistoryDepthRef.current = 1;
      } else {
        directLandingNeedsGuardRef.current = false;
        internalHistoryDepthRef.current = 0;
        setAutoLandingProductId(null);
        setShopCategory('all');
        setHeaderSearch('');
        setSubmittedSearch('');
        setActivePage('home');
        window.history.replaceState(homeState, '', buildHistoryUrl('home', null, null));
      }
    } catch {
      // Ignore history API restrictions in embedded frames
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Arm a user-gesture-backed Home entry behind direct landing/product URLs on first interaction
  useEffect(() => {
    const armDirectBackEntry = (event: Event) => {
      if (!directLandingNeedsGuardRef.current) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-landing-back="true"]')) return;
      const curPage = activePageRef.current;
      if (curPage !== 'landing' && curPage !== 'product') {
        directLandingNeedsGuardRef.current = false;
        return;
      }
      directLandingNeedsGuardRef.current = false;
      try {
        const params = new URLSearchParams(window.location.search);
        const lpSlug = params.get('lp');
        const prodSku = params.get('product');
        if (!lpSlug && !prodSku) return;
        const landingUrl = window.location.href;
        const homeState: HistoryNavState = {
          btNav: true,
          page: 'home',
          category: 'all',
          search: '',
          productSku: null,
          productId: null,
          lpSlug: null,
          lpId: null,
        };
        const targetState: HistoryNavState = lpSlug
          ? {
              ...homeState,
              page: 'landing',
              lpSlug,
              lpId: activeLandingIdRef.current,
            }
          : curPage === 'landing'
            ? {
                ...homeState,
                page: 'landing',
                productSku: prodSku,
                productId: activeProductIdRef.current || autoLandingProductIdRef.current,
                lpId: activeLandingIdRef.current,
              }
            : {
                ...homeState,
                page: 'product',
                productSku: prodSku,
                productId: activeProductIdRef.current,
              };
        window.history.replaceState(homeState, '', buildHistoryUrl('home', null, null));
        window.history.pushState(targetState, '', landingUrl);
        internalHistoryDepthRef.current = 1;
      } catch {
        // Ignore history API restrictions in embedded frames
      }
    };

    const opts: AddEventListenerOptions = { capture: true, passive: true };
    window.addEventListener('click', armDirectBackEntry, opts);
    window.addEventListener('pointerup', armDirectBackEntry, opts);
    window.addEventListener('touchend', armDirectBackEntry, opts);
    window.addEventListener('keydown', armDirectBackEntry, opts);
    return () => {
      window.removeEventListener('click', armDirectBackEntry, true);
      window.removeEventListener('pointerup', armDirectBackEntry, true);
      window.removeEventListener('touchend', armDirectBackEntry, true);
      window.removeEventListener('keydown', armDirectBackEntry, true);
    };
  }, [buildHistoryUrl]);

  // Push a history entry when opening a drawer/modal so mobile Back closes it first
  const anyOverlayOpen =
    Boolean(invoiceOrder) ||
    checkoutOpen ||
    cartOpen ||
    wishlistOpen ||
    accountOpen ||
    (adminOpen && !adminPreviewHidden) ||
    offerModalOpen ||
    Boolean(paymentModalMethod);

  useEffect(() => {
    if (anyOverlayOpen && !lastOverlayOpenRef.current) {
      try {
        const cur = (window.history.state as Partial<HistoryNavState> | null) || {};
        if (!cur.btOverlay) {
          window.history.pushState(
            { ...cur, btNav: true, btOverlay: true },
            '',
            window.location.href
          );
        }
      } catch {
        // Ignore history API restrictions in embedded frames
      }
    }
    lastOverlayOpenRef.current = anyOverlayOpen;
  }, [anyOverlayOpen]);

  // Handle mobile/browser Back button: close open overlay first, otherwise step back page by page
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const ov = overlaysStateRef.current;
      if (ov.invoiceOrder) {
        setInvoiceOrder(null);
        return;
      }
      if (ov.checkoutOpen) {
        setCheckoutOpen(false);
        return;
      }
      if (ov.cartOpen) {
        setCartOpen(false);
        return;
      }
      if (ov.wishlistOpen) {
        setWishlistOpen(false);
        return;
      }
      if (ov.accountOpen) {
        setAccountOpen(false);
        return;
      }
      if (ov.adminOpen && !ov.adminPreviewHidden) {
        if (adminBackHandlerRef.current?.()) {
          return;
        }
        setAdminPreviewHidden(false);
        setAdminOpen(false);
        return;
      }
      if (ov.offerModalOpen) {
        setOfferModalOpen(false);
        return;
      }
      if (ov.bkashModalOpen) {
        setPaymentModalMethod(null);
        return;
      }
      if (ov.adminOpen && ov.adminPreviewHidden && activePageRef.current === 'landing') {
        directLandingNeedsGuardRef.current = false;
        userNavigatedFromUrlRef.current = true;
        setAutoLandingProductId(null);
        setActiveLandingId(null);
        setActivePage('home');
        setAdminPreviewHidden(false);
        setAdminRequestedSection({ section: 'landing', nonce: Date.now() });
        try {
          window.history.replaceState(
            {
              btNav: true,
              btOverlay: true,
              page: 'home',
              category: 'all',
              search: '',
              productSku: null,
              productId: null,
              lpSlug: null,
              lpId: null,
            },
            '',
            buildHistoryUrl('home', null, null)
          );
        } catch {
          // Ignore history API restrictions in embedded frames
        }
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }

      const state = event.state as Partial<HistoryNavState> | null;
      if (internalHistoryDepthRef.current > 0) internalHistoryDepthRef.current -= 1;
      if (navPageStackRef.current.length > 0) navPageStackRef.current.pop();
      directLandingNeedsGuardRef.current = false;
      userNavigatedFromUrlRef.current = true;
      if (state?.btNav) {
        const nextPage: ActivePage = state.page || 'home';
        if (nextPage === 'landing') {
          const hit = state.lpId
            ? landingPagesRef.current.find((lp) => lp.id === state.lpId)
            : state.lpSlug
              ? landingPagesRef.current.find(
                  (lp) => lp.slug.toLowerCase() === state.lpSlug!.toLowerCase()
                )
              : null;
          if (hit) {
            setAutoLandingProductId(null);
            setActiveLandingId(hit.id);
          } else if (state.productId || state.productSku) {
            const pHit = state.productId
              ? productsRef.current.find((p) => p.id === state.productId)
              : productsRef.current.find(
                  (p) => p.sku.toLowerCase() === state.productSku!.toLowerCase()
                );
            if (pHit) {
              const resolved = resolveProductLandingPage(pHit, landingPagesRef.current);
              if (resolved.isAuto) {
                setAutoLandingProductId(pHit.id);
              } else {
                setAutoLandingProductId(null);
                setActiveLandingId(resolved.config.id);
              }
            }
          }
        } else if (nextPage === 'product') {
          setAutoLandingProductId(null);
          const hit = state.productId
            ? productsRef.current.find((p) => p.id === state.productId)
            : state.productSku
              ? productsRef.current.find(
                  (p) => p.sku.toLowerCase() === state.productSku!.toLowerCase()
                )
              : null;
          if (hit) setActiveProductId(hit.id);
        } else {
          setAutoLandingProductId(null);
          if (nextPage === 'shop') {
            setShopCategory(state.category || 'all');
            setHeaderSearch(state.search || '');
            setSubmittedSearch(state.search || '');
          }
        }
        setActivePage(nextPage);
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }

      // If user pressed Back from a standalone landing page and hit an unknown/non-btNav entry,
      // always return to the main storefront Home page instead of leaving or re-opening the landing page.
      if (activePageRef.current === 'landing') {
        const homeState: HistoryNavState = {
          btNav: true,
          page: 'home',
          category: 'all',
          search: '',
          productSku: null,
          productId: null,
          lpSlug: null,
          lpId: null,
        };
        setAutoLandingProductId(null);
        setActiveLandingId(null);
        setActiveProductId(null);
        setActivePage('home');
        try {
          window.history.replaceState(homeState, '', buildHistoryUrl('home', null, null));
        } catch {
          // Ignore history API restrictions in embedded frames
        }
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }

      // Fallback: inspect URL query parameters
      const params = new URLSearchParams(window.location.search);
      const lpSlug = params.get('lp');
      const prodSku = params.get('product');
      const wantsLanding = params.get('view') === 'landing';
      if (lpSlug) {
        setAutoLandingProductId(null);
        const hit = landingPagesRef.current.find(
          (lp) => lp.slug.toLowerCase() === lpSlug.toLowerCase()
        );
        if (hit) setActiveLandingId(hit.id);
        setActivePage('landing');
      } else if (prodSku) {
        const hit = productsRef.current.find(
          (p) => p.sku.toLowerCase() === prodSku.toLowerCase()
        );
        if (hit) {
          setActiveProductId(hit.id);
          if (wantsLanding || hit.directToLanding) {
            const resolved = resolveProductLandingPage(hit, landingPagesRef.current);
            if (resolved.isAuto) {
              setAutoLandingProductId(hit.id);
            } else {
              setAutoLandingProductId(null);
              setActiveLandingId(resolved.config.id);
            }
            setActivePage('landing');
          } else {
            setAutoLandingProductId(null);
            setActivePage('product');
          }
        } else {
          setAutoLandingProductId(null);
          setActivePage(wantsLanding ? 'landing' : 'product');
        }
      } else {
        setAutoLandingProductId(null);
        setActivePage('home');
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback(
    (page: ActivePage, category = 'all') => {
      userNavigatedFromUrlRef.current = true;
      directLandingNeedsGuardRef.current = false;
      pushPrevPageSnapshot();
      let nextSearch = submittedSearch;
      if (page === 'shop') {
        setShopCategory(category);
        if (category !== 'all') {
          setSubmittedSearch('');
          setHeaderSearch('');
          nextSearch = '';
        }
      }
      setAutoLandingProductId(null);
      setActivePage(page);
      if (
        pushNavHistory({
          page,
          category: page === 'shop' ? category : 'all',
          search: page === 'shop' ? nextSearch : '',
        })
      ) {
        internalHistoryDepthRef.current += 1;
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [pushNavHistory, pushPrevPageSnapshot, submittedSearch]
  );

  const handleLandingBack = useCallback(() => {
    userNavigatedFromUrlRef.current = true;
    directLandingNeedsGuardRef.current = false;
    // If an authenticated admin opened this landing page as a preview from the Admin Panel,
    // return directly to the Landing Pages Create/Manage screen without logging them out.
    if (adminPreviewHiddenRef.current) {
      setAutoLandingProductId(null);
      setActiveLandingId(null);
      setActivePage('home');
      setAdminPreviewHidden(false);
      setAdminRequestedSection({ section: 'landing', nonce: Date.now() });
      try {
        window.history.replaceState(
          {
            btNav: true,
            btOverlay: true,
            page: 'home',
            category: 'all',
            search: '',
            productSku: null,
            productId: null,
            lpSlug: null,
            lpId: null,
          },
          '',
          buildHistoryUrl('home', null, null)
        );
      } catch {
        // Ignore history API restrictions in embedded frames
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    // Never call window.history.back() on the X/Back button — always return cleanly inside
    // the storefront (Shop/Product/Home) so closing a landing page can never exit the website.
    const prev = navPageStackRef.current.pop();
    const targetPage: ActivePage = prev && prev.page !== 'landing' ? prev.page : 'home';
    const targetCategory = targetPage === 'shop' ? prev?.category || 'all' : 'all';
    const targetSearch = targetPage === 'shop' ? prev?.search || '' : '';
    const targetProdId = targetPage === 'product' ? prev?.productId || null : null;
    const targetProdSku = targetPage === 'product' ? prev?.productSku || null : null;

    setAutoLandingProductId(null);
    setActiveLandingId(null);
    if (targetPage === 'shop') {
      setShopCategory(targetCategory);
      setHeaderSearch(targetSearch);
      setSubmittedSearch(targetSearch);
    } else if (targetPage === 'product' && targetProdId) {
      setActiveProductId(targetProdId);
    } else {
      setActiveProductId(null);
    }
    setActivePage(targetPage);

    const prevState: HistoryNavState = {
      btNav: true,
      page: targetPage,
      category: targetCategory,
      search: targetSearch,
      productSku: targetProdSku,
      productId: targetProdId,
      lpSlug: null,
      lpId: null,
    };
    const nextUrl = buildHistoryUrl(targetPage, null, targetProdSku);
    try {
      // Keep a Home guard behind target page so a subsequent Back click stays inside the store
      if (internalHistoryDepthRef.current === 0) {
        window.history.pushState(prevState, '', nextUrl);
        internalHistoryDepthRef.current = 1;
      } else {
        window.history.replaceState(prevState, '', nextUrl);
      }
    } catch {
      // Ignore history API restrictions in embedded frames
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [buildHistoryUrl]);

  const handleHeaderSearchSubmit = (q: string) => {
    userNavigatedFromUrlRef.current = true;
    directLandingNeedsGuardRef.current = false;
    pushPrevPageSnapshot();
    const clean = q.trim();
    if (clean.length >= 2) {
      trackFbSearch(clean);
    }
    setAutoLandingProductId(null);
    setSubmittedSearch(clean);
    setShopCategory('all');
    setActivePage('shop');
    if (pushNavHistory({ page: 'shop', category: 'all', search: clean })) {
      internalHistoryDepthRef.current += 1;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleSelectSubcategory = (categorySlug: string, subcategoryName: string) => {
    userNavigatedFromUrlRef.current = true;
    directLandingNeedsGuardRef.current = false;
    pushPrevPageSnapshot();
    setAutoLandingProductId(null);
    setShopCategory(categorySlug);
    setHeaderSearch(subcategoryName);
    setSubmittedSearch(subcategoryName);
    setActivePage('shop');
    if (pushNavHistory({ page: 'shop', category: categorySlug, search: subcategoryName })) {
      internalHistoryDepthRef.current += 1;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handlePreviewLandingPage = (pageId: string, fromAdmin = false) => {
    userNavigatedFromUrlRef.current = true;
    directLandingNeedsGuardRef.current = false;
    pushPrevPageSnapshot();
    const target = landingPages.find((lp) => lp.id === pageId);
    setAutoLandingProductId(null);
    setActiveLandingId(pageId);
    if (fromAdmin) {
      // Keep VendorHub mounted (hidden) so the admin session stays active when returning
      setAdminPreviewHidden(true);
    } else {
      setAdminPreviewHidden(false);
      setAdminOpen(false);
    }
    setActivePage('landing');
    if (
      pushNavHistory({
        page: 'landing',
        lpSlug: target?.slug || null,
        lpId: pageId,
      })
    ) {
      internalHistoryDepthRef.current += 1;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenProduct = useCallback(
    (prod: Product) => {
      userNavigatedFromUrlRef.current = true;
      directLandingNeedsGuardRef.current = false;
      pushPrevPageSnapshot();
      setActiveProductId(prod.id);
      setRecentlyViewedIds((prev) => [prod.id, ...prev.filter((id) => id !== prod.id)].slice(0, 12));
      if (prod.directToLanding) {
        const resolved = resolveProductLandingPage(prod, landingPagesRef.current);
        if (resolved.isAuto) {
          setAutoLandingProductId(prod.id);
        } else {
          setAutoLandingProductId(null);
          setActiveLandingId(resolved.config.id);
        }
        setActivePage('landing');
        if (
          pushNavHistory({
            page: 'landing',
            productSku: prod.sku,
            productId: prod.id,
            lpId: resolved.isAuto ? null : resolved.config.id,
          })
        ) {
          internalHistoryDepthRef.current += 1;
        }
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }
      setAutoLandingProductId(null);
      setActivePage('product');
      if (
        pushNavHistory({
          page: 'product',
          productSku: prod.sku,
          productId: prod.id,
        })
      ) {
        internalHistoryDepthRef.current += 1;
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [pushNavHistory, pushPrevPageSnapshot]
  );

  const handleAddToCart = useCallback(
    (product: Product, quantity = 1, variant?: string) => {
      const finalPrice = getDiscountedPrice(product.price, product.discountPercent, product.salePrice);
      const chosenVariant = variant || product.variants?.[0];
      setCart((prev) => {
        const existingIdx = prev.findIndex(
          (item) => item.productId === product.id && item.variant === chosenVariant
        );
        if (existingIdx >= 0) {
          const next = [...prev];
          next[existingIdx] = {
            ...next[existingIdx],
            quantity: Math.min(product.stock || 99, next[existingIdx].quantity + quantity),
          };
          return next;
        }
        return [
          ...prev,
          {
            productId: product.id,
            sku: product.sku,
            name: product.name,
            nameEn: product.nameEn,
            price: finalPrice,
            originalPrice: product.price,
            discountPercent: product.discountPercent,
            image: product.image,
            variant: chosenVariant,
            quantity,
            dhakaDeliveryCharge: product.dhakaDeliveryCharge,
            outsideDeliveryCharge: product.outsideDeliveryCharge,
          },
        ];
      });
      trackFbAddToCart({
        id: product.id,
        name: product.name,
        price: finalPrice,
        quantity,
      });
      showToast(`ADDED "${product.name}" TO CART`);
    },
    [showToast]
  );

  const handleDirectOrder = useCallback(
    (product: Product, quantity = 1, variant?: string) => {
      if (product.directToLanding && activePage !== 'product') {
        userNavigatedFromUrlRef.current = true;
        directLandingNeedsGuardRef.current = false;
        pushPrevPageSnapshot();
        const resolved = resolveProductLandingPage(product, landingPagesRef.current);
        setActiveProductId(product.id);
        if (resolved.isAuto) {
          setAutoLandingProductId(product.id);
        } else {
          setAutoLandingProductId(null);
          setActiveLandingId(resolved.config.id);
        }
        setActivePage('landing');
        if (
          pushNavHistory({
            page: 'landing',
            productSku: product.sku,
            productId: product.id,
            lpId: resolved.isAuto ? null : resolved.config.id,
          })
        ) {
          internalHistoryDepthRef.current += 1;
        }
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }
      const finalPrice = getDiscountedPrice(product.price, product.discountPercent, product.salePrice);
      const chosenVariant = variant || product.variants?.[0];
      trackFbAddToCart({
        id: product.id,
        name: product.name,
        price: finalPrice,
        quantity,
      });
      setDirectOrderItems([
        {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          nameEn: product.nameEn,
          price: finalPrice,
          originalPrice: product.price,
          discountPercent: product.discountPercent,
          image: product.image,
          variant: chosenVariant,
          quantity,
          dhakaDeliveryCharge: product.dhakaDeliveryCharge,
          outsideDeliveryCharge: product.outsideDeliveryCharge,
        },
      ]);
      setCheckoutOpen(true);
    },
    [activePage, pushNavHistory, pushPrevPageSnapshot]
  );

  const handleUpdateCartQty = (productId: string, variant: string | undefined, qty: number) => {
    if (qty <= 0) {
      handleRemoveCartItem(productId, variant);
      return;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId && item.variant === variant
          ? { ...item, quantity: qty }
          : item
      )
    );
  };

  const handleRemoveCartItem = (productId: string, variant: string | undefined) => {
    setCart((prev) =>
      prev.filter((item) => !(item.productId === productId && item.variant === variant))
    );
  };

  const handleToggleWishlist = useCallback(
    (productId: string) => {
      setWishlistIds((prev) => {
        const exists = prev.includes(productId);
        showToast(exists ? 'REMOVED FROM WISHLIST' : 'SAVED TO WISHLIST');
        return exists ? prev.filter((id) => id !== productId) : [...prev, productId];
      });
    },
    [showToast]
  );

  const handleOrderConfirmed = (order: Order) => {
    if (directOrderItems) {
      setDirectOrderItems(null);
    } else {
      setCart([]);
    }
    setAppliedCoupon(null);
    if (customerToken) {
      setCustomerOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
    }
    showToast(`ORDER ${order.id} CONFIRMED!`);
  };

  const handleAddReview = (productId: string, author: string, rating: number, comment: string) => {
    addProductReview(productId, { author, rating, comment });
    showToast('REVIEW SUBMITTED!');
  };

  const cartCount = useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart]);
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const wishlistProducts = useMemo(
    () => wishlistIds.map((id) => productMap.get(id)).filter((p): p is Product => Boolean(p)),
    [wishlistIds, productMap]
  );
  const recentlyViewedProducts = useMemo(
    () =>
      recentlyViewedIds
        .map((id) => productMap.get(id))
        .filter((p): p is Product => Boolean(p))
        .slice(0, 6),
    [recentlyViewedIds, productMap]
  );

  // Always show recently uploaded products serially (newest first) on the Home page
  const latestProducts = useMemo(() => {
    const copy = products.slice();
    copy.sort((a, b) => {
      const bt = Date.parse(b.createdAt || '') || 0;
      const at = Date.parse(a.createdAt || '') || 0;
      return bt - at;
    });
    return copy;
  }, [products]);

  // Track current 10-minute wall-clock slot so home page rotates categories automatically even across reloads
  const [rotationSlot, setRotationSlot] = useState<number>(() =>
    Math.floor(Date.now() / HOME_CATEGORY_ROTATION_MS)
  );

  useEffect(() => {
    let timeoutId: number | null = null;
    const syncSlotAndScheduleNext = () => {
      const now = Date.now();
      const nextSlot = Math.floor(now / HOME_CATEGORY_ROTATION_MS);
      setRotationSlot((prev) => (prev === nextSlot ? prev : nextSlot));
      const msUntilNextBoundary =
        HOME_CATEGORY_ROTATION_MS - (now % HOME_CATEGORY_ROTATION_MS) + 100;
      timeoutId = window.setTimeout(syncSlotAndScheduleNext, msUntilNextBoundary);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timeoutId !== null) window.clearTimeout(timeoutId);
        syncSlotAndScheduleNext();
      }
    };

    syncSlotAndScheduleNext();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Build non-empty category buckets (strictly skip any category with 0 products)
  const nonEmptyHomeCategories = useMemo(() => {
    const norm = (value: string) => (value || '').trim().toLowerCase();
    const matchedProductIds = new Set<string>();
    const groups: { key: string; slug: string; label: string; products: Product[] }[] = [];

    for (const cat of categories) {
      const slugKey = norm(cat.slug);
      const nameKey = norm(cat.name);
      if (!slugKey && !nameKey) continue;
      const items = latestProducts.filter((p) => {
        const pCat = norm(p.category);
        if (!pCat) return false;
        return (slugKey && pCat === slugKey) || (nameKey && pCat === nameKey);
      });
      if (items.length === 0) continue;
      for (const item of items) matchedProductIds.add(item.id);
      groups.push({
        key: slugKey || nameKey,
        slug: cat.slug || cat.name,
        label: cat.name || cat.slug,
        products: items,
      });
    }

    // Include any product categories that aren't explicitly listed in the categories array
    const extraMap = new Map<string, { slug: string; label: string; products: Product[] }>();
    for (const p of latestProducts) {
      if (matchedProductIds.has(p.id)) continue;
      const rawCat = (p.category || '').trim();
      const key = norm(rawCat);
      if (!key) continue;
      const existing = extraMap.get(key);
      if (existing) {
        existing.products.push(p);
      } else {
        extraMap.set(key, { slug: rawCat, label: rawCat, products: [p] });
      }
    }
    for (const [key, group] of extraMap.entries()) {
      if (group.products.length > 0) {
        groups.push({ key, slug: group.slug, label: group.label, products: group.products });
      }
    }

    return groups;
  }, [categories, latestProducts]);

  const rotatedHomeCategories = useMemo(() => {
    if (nonEmptyHomeCategories.length <= 1) return nonEmptyHomeCategories;
    const offset =
      ((rotationSlot % nonEmptyHomeCategories.length) + nonEmptyHomeCategories.length) %
      nonEmptyHomeCategories.length;
    return [
      ...nonEmptyHomeCategories.slice(offset),
      ...nonEmptyHomeCategories.slice(0, offset),
    ];
  }, [nonEmptyHomeCategories, rotationSlot]);

  const activeHomeCategory = rotatedHomeCategories[0] || null;

  // Reset pagination to page 1 when the 10-minute rotation advances to the next top category
  useEffect(() => {
    setHomePage(1);
  }, [activeHomeCategory?.key]);

  const activeHomeProducts = activeHomeCategory ? activeHomeCategory.products : latestProducts;

  // When a single category is shown, paginate up to 50 items per page
  const homeTotalPages = Math.max(1, Math.ceil(activeHomeProducts.length / HOME_PAGE_SIZE));
  const safeHomePage = Math.min(homePage, homeTotalPages);
  const homeProducts = useMemo(() => {
    const start = (safeHomePage - 1) * HOME_PAGE_SIZE;
    return activeHomeProducts.slice(start, start + HOME_PAGE_SIZE);
  }, [activeHomeProducts, safeHomePage]);

  const handleHomePageChange = (page: number) => {
    setHomePage(page);
    const el = document.getElementById('home-catalog-top');
    if (el) el.scrollIntoView({ behavior: 'auto', block: 'start' });
    else window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const autoLandingProduct = autoLandingProductId
    ? productMap.get(autoLandingProductId) || null
    : null;
  const activeLanding = useMemo(() => {
    if (autoLandingProduct) {
      const existing = landingPages.find(
        (lp) => lp.productId === autoLandingProduct.id && lp.active !== false
      );
      if (existing) return existing;
      return buildAutoLandingPageForProduct(autoLandingProduct);
    }
    return (
      landingPages.find((lp) => lp.id === activeLandingId) ||
      landingPages.find((lp) => lp.active !== false) ||
      landingPages[0] ||
      null
    );
  }, [autoLandingProduct, landingPages, activeLandingId]);

  const activeLandingProduct = activeLanding ? productMap.get(activeLanding.productId) : undefined;
  const activeProduct = activeProductId ? productMap.get(activeProductId) || null : null;
  const isStandaloneLanding = activePage === 'landing';

  return (
    <div
      className={`min-h-screen flex flex-col text-[#1F2937] ${
        isStandaloneLanding ? 'bg-[#F7F7F7]' : 'bg-[#EEF2F7] pb-14 md:pb-0'
      }`}
    >
      {!isStandaloneLanding && settings.showNoticeBar && !noticeBarDismissed && (
        <GlobalTopNoticeBar
          settings={settings}
          onDismiss={() => setNoticeBarDismissed(true)}
          onOpenOffer={() => setOfferModalOpen(true)}
        />
      )}

      {!isStandaloneLanding && (
        <Navbar
          settings={settings}
          categories={categories}
          products={products}
          activePage={activePage}
          cartCount={cartCount}
          wishlistCount={wishlistIds.length}
          searchQuery={headerSearch}
          onSearchChange={setHeaderSearch}
          onSearchSubmit={handleHeaderSearchSubmit}
          onNavigate={navigate}
          onSelectSubcategory={handleSelectSubcategory}
          onOpenLandingPage={
            activeLanding ? () => handlePreviewLandingPage(activeLanding.id, false) : undefined
          }
          onOpenCart={() => setCartOpen(true)}
          onOpenWishlist={() => setWishlistOpen(true)}
          onOpenAccount={() => setAccountOpen(true)}
          accountName={customerUser?.name || null}
          onOpenAdmin={() => {
            setAdminPreviewHidden(false);
            setAdminRequestedSection(null);
            setAdminOpen(true);
          }}
        />
      )}

      {!isStandaloneLanding && settings.announcementTopEnabled && settings.announcementTopText?.trim() && (
        <div className="pt-1.5">
          <AnnouncementNoticeBar
            badge={settings.announcementBadge}
            text={settings.announcementTopText}
          />
        </div>
      )}

      {feedbackToast && (
        <div
          role="status"
          className="fixed bottom-16 md:bottom-8 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 bg-[#0B1E40] text-white rounded-sm shadow-lg text-xs font-bold whitespace-nowrap no-print"
        >
          {feedbackToast}
        </div>
      )}

      <main className="flex-1">
        {activePage === 'home' && (
          <>
            <HeroSection
              slides={offers.heroSlides}
              isLoading={!offersResolved}
              onExplore={(cat) => navigate('shop', cat || 'all')}
            />

            {settings.showCategoryStrip !== false && categories.length > 0 ? (
              <CategoryStrip
                categories={categories}
                products={products}
                activeCategoryKey={activeHomeCategory?.key}
                onSelectCategory={(catSlug) => navigate('shop', catSlug || 'all')}
              />
            ) : (
              !categoriesResolved && (
                <section
                  aria-hidden="true"
                  className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 pt-2 pb-1"
                >
                  <div className="flex overflow-hidden gap-1.5 md:gap-2 pb-0.5">
                    {Array.from({ length: 8 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="bg-white rounded-[4px] border border-[#E5E7EB] w-[88px] sm:w-[104px] shrink-0 md:w-auto md:min-w-0 md:flex-1 md:shrink overflow-hidden"
                      >
                        <div className="w-full h-[64px] sm:h-[76px] lg:h-[90px] bg-slate-100" />
                        <div className="h-[26px] px-2 flex items-center justify-center">
                          <div className="h-2.5 w-3/4 bg-slate-100 rounded-xs" />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )
            )}

            {settings.announcementMiddleEnabled && settings.announcementMiddleText?.trim() && (
              <div className="pt-1.5">
                <AnnouncementNoticeBar
                  badge={settings.announcementBadge}
                  text={settings.announcementMiddleText}
                />
              </div>
            )}

            {/* Home Catalog — Shows ALL non-empty categories; which category appears on top rotates automatically */}
            <div id="home-catalog-top" className="scroll-mt-24 space-y-2">
              {!productsResolved ? (
                <ProductGrid
                  kicker="LOADING LATEST"
                  title="LATEST PRODUCTS"
                  products={[]}
                  wishlistIds={wishlistIds}
                  gridCols={settings.gridCols}
                  isLoading={true}
                  onQuickView={handleOpenProduct}
                  onAddToCart={(prod) => handleAddToCart(prod, 1)}
                  onOrderNow={(prod) => handleDirectOrder(prod, 1)}
                  onToggleWishlist={handleToggleWishlist}
                  onViewAll={() => navigate('shop', 'all')}
                />
              ) : rotatedHomeCategories.length > 1 ? (
                rotatedHomeCategories.map((catGroup, idx) => (
                  <ProductGrid
                    key={catGroup.key}
                    kicker={idx === 0 ? 'FEATURED CATEGORY' : 'CATEGORY COLLECTION'}
                    title={`${catGroup.label} (${catGroup.products.length})`}
                    products={catGroup.products.slice(0, HOME_PAGE_SIZE)}
                    wishlistIds={wishlistIds}
                    gridCols={settings.gridCols}
                    isLoading={false}
                    onQuickView={handleOpenProduct}
                    onAddToCart={(prod) => handleAddToCart(prod, 1)}
                    onOrderNow={(prod) => handleDirectOrder(prod, 1)}
                    onToggleWishlist={handleToggleWishlist}
                    onViewAll={() => navigate('shop', catGroup.slug)}
                  />
                ))
              ) : (
                <>
                  <ProductGrid
                    kicker={activeHomeCategory ? 'CATEGORY SHOWCASE' : 'RECENTLY UPLOADED'}
                    title={
                      activeHomeCategory
                        ? `${activeHomeCategory.label} (${activeHomeCategory.products.length})`
                        : productsResolved || products.length > 0
                          ? `LATEST PRODUCTS (${products.length})`
                          : 'LATEST PRODUCTS'
                    }
                    products={homeProducts}
                    wishlistIds={wishlistIds}
                    gridCols={settings.gridCols}
                    isLoading={!productsResolved && products.length === 0}
                    onQuickView={handleOpenProduct}
                    onAddToCart={(prod) => handleAddToCart(prod, 1)}
                    onOrderNow={(prod) => handleDirectOrder(prod, 1)}
                    onToggleWishlist={handleToggleWishlist}
                    onViewAll={() => navigate('shop', activeHomeCategory?.slug || 'all')}
                  />

                  {(productsResolved || activeHomeProducts.length > 0) && (
                    <div className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 pb-4">
                      <div className="glass-surface rounded-sm px-3 sm:px-4">
                        <PaginationBar
                          currentPage={safeHomePage}
                          totalItems={activeHomeProducts.length}
                          pageSize={HOME_PAGE_SIZE}
                          onPageChange={handleHomePageChange}
                        />
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Recently Viewed Products */}
            {recentlyViewedProducts.length > 0 && (
              <ProductGrid
                kicker="YOUR BROWSING HISTORY"
                title="RECENTLY VIEWED"
                products={recentlyViewedProducts}
                wishlistIds={wishlistIds}
                gridCols={settings.gridCols}
                onQuickView={handleOpenProduct}
                onAddToCart={(prod) => handleAddToCart(prod, 1)}
                onOrderNow={(prod) => handleDirectOrder(prod, 1)}
                onToggleWishlist={handleToggleWishlist}
              />
            )}
          </>
        )}

        {activePage === 'shop' && (
          <ShopPage
            products={products}
            categories={categories}
            wishlistIds={wishlistIds}
            initialCategory={shopCategory}
            initialQuery={submittedSearch}
            gridCols={settings.gridCols}
            isLoading={!productsResolved}
            onQuickView={handleOpenProduct}
            onAddToCart={(p) => handleAddToCart(p, 1)}
            onOrderNow={(p) => handleDirectOrder(p, 1)}
            onToggleWishlist={handleToggleWishlist}
          />
        )}

        {activePage === 'product' && (
          activeProduct ? (
            <ProductDetailPage
              product={activeProduct}
              allProducts={products}
              wishlistIds={wishlistIds}
              settings={settings}
              onBack={() => navigate('home')}
              onSelectCategory={(catSlug) => navigate('shop', catSlug)}
              onSelectProduct={handleOpenProduct}
              onAddToCart={handleAddToCart}
              onDirectOrder={handleDirectOrder}
              onToggleWishlist={handleToggleWishlist}
              onAddReview={handleAddReview}
            />
          ) : (
            <div className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 py-12 text-center">
              <div className="glass-surface rounded-sm p-10 max-w-md mx-auto space-y-3">
                <p className="text-base font-extrabold text-[#0B1E40]">
                  {productsResolved ? 'PRODUCT NOT FOUND' : 'LOADING PRODUCT...'}
                </p>
                {productsResolved && (
                  <button
                    type="button"
                    onClick={() => navigate('shop', 'all')}
                    className="px-5 py-2.5 bg-[#F26522] hover:bg-[#D95316] text-white rounded-sm text-xs font-extrabold cursor-pointer"
                  >
                    BACK TO SHOP
                  </button>
                )}
              </div>
            </div>
          )
        )}

        {activePage === 'landing' && (
          activeLanding ? (
            <LandingPageView
              config={activeLanding}
              product={activeLandingProduct}
              allProducts={products}
              settings={settings}
              customerToken={customerToken}
              standalone
              onBack={handleLandingBack}
              onOpenInvoice={setInvoiceOrder}
              onSelectProduct={handleOpenProduct}
            />
          ) : (
            <div className="min-h-screen bg-[#F7F7F7] px-3 sm:px-6 pt-6">
              <div className="max-w-6xl mx-auto bg-white border-[3px] border-[#F59E0B] rounded-xs p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 animate-pulse">
                <div className="lg:col-span-6 space-y-3">
                  <div className="w-full aspect-square bg-gray-200 rounded-xs" />
                  <div className="flex gap-2">
                    <div className="w-14 h-14 bg-gray-200 rounded-xs" />
                    <div className="w-14 h-14 bg-gray-200 rounded-xs" />
                    <div className="w-14 h-14 bg-gray-200 rounded-xs" />
                  </div>
                </div>
                <div className="lg:col-span-6 space-y-3">
                  <div className="h-7 w-2/3 bg-gray-200 rounded-xs" />
                  <div className="h-10 bg-gray-100 rounded-xs" />
                  <div className="h-10 bg-gray-100 rounded-xs" />
                  <div className="h-16 bg-gray-100 rounded-xs" />
                  <div className="h-12 bg-amber-200/70 rounded-xs" />
                </div>
              </div>
            </div>
          )
        )}

        {activePage === 'track' && (
          <TrackingPage orders={orders} onOpenInvoice={setInvoiceOrder} />
        )}

        {activePage === 'about' && (
          <AboutPage settings={settings} onExploreShop={() => navigate('shop', 'all')} />
        )}

        {activePage === 'contact' && (
          <ContactPage settings={settings} />
        )}
      </main>

      {!isStandaloneLanding && settings.announcementBottomEnabled && settings.announcementBottomText?.trim() && (
        <div className="pb-3 pt-1">
          <AnnouncementNoticeBar
            badge={settings.announcementBadge}
            text={settings.announcementBottomText}
          />
        </div>
      )}

      {!isStandaloneLanding && (
        <>
          {/* High-Trust E-Commerce Service Bar right above Footer */}
          <section className="w-full max-w-[1340px] mx-auto px-3 sm:px-5 pt-4 pb-1 no-print">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5">
              {[
                { icon: Truck, title: 'NATIONWIDE DELIVERY', sub: 'MAX 7 DAYS (MAY ARRIVE EARLIER)' },
                { icon: ShieldCheck, title: 'CASH ON DELIVERY', sub: 'PAY AFTER INSPECTION' },
                { icon: RotateCcw, title: '7-DAY EASY RETURN', sub: 'HASSLE-FREE EXCHANGE' },
                { icon: Headphones, title: '24/7 SUPPORT', sub: 'CALL & WHATSAPP HELP' },
              ].map(({ icon: Icon, title, sub }) => (
                <div
                  key={title}
                  className="glass-surface rounded-sm px-2.5 py-2 flex items-center gap-2"
                >
                  <div className="w-8 h-8 rounded-sm bg-orange-50/90 border border-orange-200/60 text-[#F26522] flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 leading-tight">
                    <div className="text-[11px] font-extrabold text-[#0B1E40] truncate">{title}</div>
                    <div className="text-[9px] font-semibold text-gray-500 truncate">{sub}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <Footer
            settings={settings}
            onNavigate={(p) => navigate(p)}
            onOpenAccount={() => setAccountOpen(true)}
            onOpenBkash={() => setPaymentModalMethod('bkash')}
            onOpenNagad={() => setPaymentModalMethod('nagad')}
          />
        </>
      )}

      {!isStandaloneLanding && (
        <MobileBottomNav
          activePage={activePage}
          cartCount={cartCount}
          wishlistCount={wishlistIds.length}
          onNavigate={navigate}
          onOpenCart={() => setCartOpen(true)}
          onOpenWishlist={() => setWishlistOpen(true)}
        />
      )}

      {!isStandaloneLanding && offerModalOpen && (
        <AutoNoticeModal
          open={offerModalOpen}
          offers={offers}
          onClose={() => setOfferModalOpen(false)}
          onShopNow={() => navigate('shop', 'all')}
        />
      )}

      {/* Product view renders as a full page inside <main> */}

      {cartOpen && (
        <CartDrawer
          open={cartOpen}
          items={cart}
          settings={settings}
          coupons={coupons}
          appliedCoupon={appliedCoupon}
          onClose={() => setCartOpen(false)}
          onUpdateQty={handleUpdateCartQty}
          onRemoveItem={handleRemoveCartItem}
          onApplyCoupon={setAppliedCoupon}
          onProceedCheckout={() => {
            setDirectOrderItems(null);
            setCartOpen(false);
            setCheckoutOpen(true);
          }}
        />
      )}

      {checkoutOpen && (
        <CheckoutModal
          key={customerUser?.id || 'guest'}
          open={checkoutOpen}
          items={directOrderItems ?? cart}
          allProducts={products}
          settings={settings}
          user={userProfile}
          customerToken={customerToken}
          appliedCoupon={appliedCoupon}
          onClose={() => {
            setCheckoutOpen(false);
            setDirectOrderItems(null);
          }}
          onOrderConfirmed={handleOrderConfirmed}
          onOpenInvoice={(order) => {
            setCheckoutOpen(false);
            setDirectOrderItems(null);
            setInvoiceOrder(order);
          }}
        />
      )}

      {wishlistOpen && (
        <WishlistDrawer
          open={wishlistOpen}
          products={wishlistProducts}
          onClose={() => setWishlistOpen(false)}
          onRemove={handleToggleWishlist}
          onMoveToCart={(product) => {
            handleAddToCart(product, 1);
            handleToggleWishlist(product.id);
          }}
        />
      )}

      {accountOpen && (
        <AccountModal
          open={accountOpen}
          customerToken={customerToken}
          customerUser={customerUser}
          customerOrders={customerOrders}
          onClose={() => setAccountOpen(false)}
          onAuthenticated={handleCustomerAuthenticated}
          onProfileUpdated={setCustomerUser}
          onLogout={() => void handleCustomerLogout()}
          onRefreshOrders={() => void fetchMyOrders()}
          onOpenInvoice={setInvoiceOrder}
        />
      )}

      {adminOpen && (
        <VendorHub
          open={adminOpen}
          hidden={adminPreviewHidden}
          requestedSection={adminRequestedSection}
          orders={orders}
          products={products}
          categories={categories}
          coupons={coupons}
          landingPages={landingPages}
          settings={settings}
          offers={offers}
          onClose={() => {
            setAdminPreviewHidden(false);
            setAdminRequestedSection(null);
            setAdminOpen(false);
          }}
          onOpenInvoice={setInvoiceOrder}
          onPreviewLandingPage={(pageId) => handlePreviewLandingPage(pageId, true)}
          registerBackHandler={registerAdminBackHandler}
        />
      )}

      {invoiceOrder && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <div className="bg-white rounded-sm px-6 py-4 text-xs font-extrabold text-[#0B1E40] shadow-xl">
                INVOICE PREPARING...
              </div>
            </div>
          }
        >
          <InvoiceReportModal
            order={invoiceOrder}
            settings={settings}
            onClose={() => setInvoiceOrder(null)}
          />
        </Suspense>
      )}

      {paymentModalMethod && (
        <BkashPaymentModal
          open={Boolean(paymentModalMethod)}
          method={paymentModalMethod}
          settings={settings}
          onClose={() => setPaymentModalMethod(null)}
          onSubmitted={(m) =>
            showToast(
              `${m === 'nagad' ? 'Nagad' : 'bKash'} পেমেন্ট তথ্য সফলভাবে পাঠানো হয়েছে!`
            )
          }
        />
      )}

      <FloatingWhatsAppButton settings={settings} raiseAboveSupport={false} />
    </div>
  );
}
