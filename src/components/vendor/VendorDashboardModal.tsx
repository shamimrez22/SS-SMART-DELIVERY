import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Camera,
  Check,
  Cloud,
  Copy,
  Database,
  DollarSign,
  Download,
  ExternalLink,
  FolderKanban,
  Gauge,
  Image as ImageIcon,
  Layers,
  Link2,
  Lock,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  MessageSquare,
  Package,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Share2,
  ShoppingBag,
  Sliders,
  Tag,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { DEFAULT_SITE_SETTINGS } from '../../defaults/mockData';
import type {
  Category,
  CouponDefinition,
  LandingPageConfig,
  Order,
  PaymentMessage,
  Product,
  SiteSettings,
  SpecialOfferSettings,
  StoreGridColumns,
} from '../../types';
import { getAdminAuthBearerToken } from '../../utils/adminAuthToken';
import { exportFullStoreBackup, restoreFullStoreBackup } from '../../utils/backupManager';
import { getCategories, saveCategoriesAsync } from '../../utils/categoryManager';
import { saveCouponsAsync } from '../../utils/couponsManager';
import { formatBDT, getDiscountedPrice, parseProductVariants } from '../../utils/formatters';
import { optimizeImageFile } from '../../utils/imageOptimizer';
import {
  buildAutoLandingPageForProduct,
  ensureUniqueLandingSlug,
  pushLandingPagesToServer,
  saveLandingPagesAsync,
} from '../../utils/landingPagesManager';
import { LandingPageCustomizer } from './LandingPageCustomizer';
import { isBackendUnavailable, readJsonSafe } from '../../utils/http';
import {
  LOCAL_ADMIN_TOKEN,
  syncLocalAdminFromServerLogin,
  updateLocalAdminAccount,
} from '../../utils/localAuth';
import {
  buildGoogleAppsScriptCode,
  cleanOrderEmailTarget,
  isValidOrderEmailTarget,
  sendTestOrderEmail,
} from '../../utils/orderEmailNotification';
import {
  applyAuthoritativeOrders,
  hasAuthoritativeOrdersSnapshot,
  setOrdersCloudAuthoritative,
  syncAdminOrdersFromServer,
} from '../../utils/ordersManager';
import {
  applyAuthoritativePaymentMessages,
  getPaymentMessages,
  subscribePaymentMessages,
  syncAdminPaymentMessagesFromServer,
} from '../../utils/paymentMessagesManager';
import {
  deleteProductOnServer,
  pushProductsToServer,
  saveProducts,
  upsertProductOnServer,
} from '../../utils/productsManager';
import { subscribeRealtimeEvent } from '../../utils/realtimeSync';
import {
  getLandingPageUrl,
  getProductAutoLandingUrl,
  slugifyText,
} from '../../utils/scaledStore';
import {
  ADMIN_FIREBASE_EMAIL,
  checkSiteSettingsDocExists,
  fetchPaymentMessagesFromFirestore,
  formatFirestoreErrorForToast,
  getCurrentFirebaseUser,
  hasFirebasePasswordProvider,
  isVerifiedFirebaseAdmin,
  signInAdminWithGoogle,
  signOutAdminFromFirebase,
  subscribeAdminOrdersFromFirestore,
  subscribeFirebaseAuth,
  subscribePaymentMessagesFromFirestore,
  syncAllStoreDataToFirestore,
  updateAdminFirebaseCredentials,
} from '../../utils/firebase';
import {
  extractFacebookPixelId,
  isFacebookPixelScriptBlocked,
  sendTestFacebookPixelEvent,
  syncFacebookPixel,
} from '../../utils/facebookPixel';
import {
  getSiteSettings,
  saveSiteSettingsAsync,
  SITE_SETTINGS_STORAGE_KEY,
} from '../../utils/siteSettings';
import {
  getSpecialOffers,
  saveSpecialOffersAsync,
} from '../../utils/specialOfferManager';
import { downloadWebsiteSkillFile } from '../../utils/skillFileGenerator';
import type { User as FirebaseUser } from 'firebase/auth';
import { AnnouncementNoticeBar } from '../common/AnnouncementNoticeBar';
import { BrandLogo } from '../common/BrandLogo';
import { PaginationBar } from '../common/PaginationBar';
import { SafeImage } from '../common/SafeImage';
import { AdminOverviewPanel } from './AdminOverviewPanel';
import { DatabaseStatusView } from './DatabaseStatusView';
import { FacebookPostModal } from './FacebookPostModal';
import { OrdersManagementView } from './OrdersManagementView';
import { PaymentMessagesView } from './PaymentMessagesView';
import { SliderGalleryManager } from './SliderGalleryManager';
import { TrackingDashboardView } from './TrackingDashboardView';
import { WpMetaBox } from './WpMetaBox';

interface VendorDashboardModalProps {
  authToken: string;
  adminUsername: string;
  onAdminUsernameChange: (username: string) => void;
  orders: Order[];
  products: Product[];
  categories: Category[];
  coupons: CouponDefinition[];
  landingPages: LandingPageConfig[];
  settings: SiteSettings;
  offers: SpecialOfferSettings;
  onClose: () => void;
  onLogout: () => void;
  onOpenInvoice: (order: Order) => void;
  onPreviewLandingPage: (pageId: string) => void;
  registerBackHandler?: (handler: (() => boolean) | null) => void;
  requestedSection?: { section: AdminSection; nonce: number } | null;
}

export type AdminSection =
  | 'overview'
  | 'monetize'
  | 'categories'
  | 'sliders'
  | 'theme'
  | 'verify'
  | 'products'
  | 'orders'
  | 'messages'
  | 'landing'
  | 'tracking'
  | 'database';

const THEME_SWATCHES = [
  { name: 'Marketplace Orange', hex: '#F26522' },
  { name: 'Bengal Maroon', hex: '#8B1E2D' },
  { name: 'Emerald Teal', hex: '#007562' },
  { name: 'Midnight Navy', hex: '#0B1E40' },
];

export function VendorDashboardModal({
  authToken,
  adminUsername,
  onAdminUsernameChange,
  orders,
  products,
  categories,
  coupons,
  landingPages,
  settings,
  offers,
  onClose,
  onLogout,
  onOpenInvoice,
  onPreviewLandingPage,
  registerBackHandler,
  requestedSection,
}: VendorDashboardModalProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const sectionStackRef = useRef<AdminSection[]>(['overview']);
  const [stackDepth, setStackDepth] = useState(1);
  const pushedHistoryCountRef = useRef(0);
  const sectionRef = useRef<AdminSection>('overview');
  sectionRef.current = section;
  const mobileSidebarOpenRef = useRef(false);
  mobileSidebarOpenRef.current = mobileSidebarOpen;

  const navigateToSection = useCallback((next: AdminSection) => {
    setMobileSidebarOpen(false);
    if (next === sectionRef.current) return;
    const prevStack = sectionStackRef.current;
    const nextStack =
      prevStack.length >= 25
        ? ['overview' as AdminSection, ...prevStack.slice(-23), next]
        : [...prevStack, next];
    sectionStackRef.current = nextStack;
    setStackDepth(nextStack.length);
    setSection(next);
    try {
      const cur = (window.history.state as Record<string, unknown> | null) || {};
      window.history.pushState(
        { ...cur, btNav: true, btOverlay: true, btAdminSection: next },
        '',
        window.location.href
      );
      pushedHistoryCountRef.current += 1;
    } catch {
      // Ignore history API restrictions in embedded frames
    }
  }, []);

  const stepBack = useCallback((): boolean => {
    if (mobileSidebarOpenRef.current) {
      setMobileSidebarOpen(false);
      return true;
    }
    if (sectionStackRef.current.length > 1) {
      sectionStackRef.current = sectionStackRef.current.slice(0, -1);
      const prev = sectionStackRef.current[sectionStackRef.current.length - 1] || 'overview';
      if (pushedHistoryCountRef.current > 0) pushedHistoryCountRef.current -= 1;
      setStackDepth(sectionStackRef.current.length);
      setSection(prev);
      return true;
    }
    if (sectionRef.current !== 'overview') {
      sectionStackRef.current = ['overview'];
      setStackDepth(1);
      setSection('overview');
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    if (!registerBackHandler) return;
    registerBackHandler(stepBack);
    return () => registerBackHandler(null);
  }, [registerBackHandler, stepBack]);

  useEffect(() => {
    if (!requestedSection) return;
    const target = requestedSection.section;
    setMobileSidebarOpen(false);
    setSection(target);
    if (sectionStackRef.current[sectionStackRef.current.length - 1] !== target) {
      const nextStack =
        target === 'overview'
          ? (['overview'] as AdminSection[])
          : (['overview', target] as AdminSection[]);
      sectionStackRef.current = nextStack;
      setStackDepth(nextStack.length);
    }
  }, [requestedSection]);

  const handleHeaderBackClick = () => {
    if (sectionStackRef.current.length > 1) {
      if (pushedHistoryCountRef.current > 0) {
        try {
          window.history.back();
          return;
        } catch {
          // Fall back to local stack pop
        }
      }
      stepBack();
      return;
    }
    onClose();
  };
  const [toast, setToast] = useState('');
  const [paymentMessages, setPaymentMessages] = useState<PaymentMessage[]>(() =>
    getPaymentMessages()
  );
  const [prodSearch, setProdSearch] = useState('');
  const [prodPage, setProdPage] = useState(1);
  const [lpSearch, setLpSearch] = useState('');
  const [lpPage, setLpPage] = useState(1);
  const [copiedLpId, setCopiedLpId] = useState<string | null>(null);

  const [settingsDraft, setSettingsDraft] = useState<SiteSettings>(settings);
  const [sendingTestOrderEmail, setSendingTestOrderEmail] = useState(false);
  const [categoriesDraft, setCategoriesDraft] = useState<Category[]>(categories);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryImage, setNewCategoryImage] = useState('');
  const [subCategoryInputs, setSubCategoryInputs] = useState<Record<string, string>>({});
  const [offersDraft, setOffersDraft] = useState<SpecialOfferSettings>(offers);

  // Keep admin panel drafts synced in real time when another browser/device updates Firestore
  const settingsKeyRef = useRef(JSON.stringify(settings));
  useEffect(() => {
    const nextKey = JSON.stringify(settings);
    if (nextKey !== settingsKeyRef.current) {
      settingsKeyRef.current = nextKey;
      setSettingsDraft(settings);
    }
  }, [settings]);

  const categoriesKeyRef = useRef(JSON.stringify(categories));
  useEffect(() => {
    const nextKey = JSON.stringify(categories);
    if (nextKey !== categoriesKeyRef.current) {
      categoriesKeyRef.current = nextKey;
      setCategoriesDraft(categories);
    }
  }, [categories]);

  const offersKeyRef = useRef(JSON.stringify(offers));
  useEffect(() => {
    const nextKey = JSON.stringify(offers);
    if (nextKey !== offersKeyRef.current) {
      offersKeyRef.current = nextKey;
      setOffersDraft(offers);
    }
  }, [offers]);

  // Admin Login Credentials update form state
  const [credCurrentPassword, setCredCurrentPassword] = useState('');
  const [credNewUsername, setCredNewUsername] = useState(adminUsername);
  const [credNewPassword, setCredNewPassword] = useState('');
  const [credSaving, setCredSaving] = useState(false);
  const [credMessage, setCredMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleUpdateCredentials = async (e: FormEvent) => {
    e.preventDefault();
    setCredMessage(null);
    setCredSaving(true);
    try {
      if (firebaseUser && isVerifiedFirebaseAdmin(firebaseUser)) {
        const res = await updateAdminFirebaseCredentials({
          currentPassword: credCurrentPassword,
          newEmail: credNewUsername.trim(),
          newPassword: credNewPassword.trim(),
        });
        if (!res.emailVerificationSent && credNewUsername.trim()) {
          onAdminUsernameChange(credNewUsername.trim().toLowerCase());
        }
        setCredCurrentPassword('');
        setCredNewPassword('');
        setCredMessage({ type: 'ok', text: res.message });
        showToast('Admin Gmail/Password updated!');
        return;
      }

      if (!credCurrentPassword.trim()) {
        setCredMessage({ type: 'err', text: 'বর্তমান পাসওয়ার্ড লিখুন।' });
        return;
      }

      if (authToken === LOCAL_ADMIN_TOKEN || !authToken) {
        const localRes = await updateLocalAdminAccount(
          credCurrentPassword.trim(),
          credNewUsername.trim(),
          credNewPassword.trim()
        );
        if (!localRes.ok) throw new Error(localRes.error || 'Could not update credentials.');
        if (localRes.username) {
          onAdminUsernameChange(localRes.username);
          setCredNewUsername(localRes.username);
        }
        setCredCurrentPassword('');
        setCredNewPassword('');
        setCredMessage({ type: 'ok', text: 'Gmail ও পাসওয়ার্ড সফলভাবে আপডেট হয়েছে!' });
        showToast('Admin login credentials updated!');
        return;
      }

      const res = await fetch('/api/admin/credentials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          currentPassword: credCurrentPassword.trim(),
          newUsername: credNewUsername.trim(),
          newPassword: credNewPassword.trim(),
        }),
      });
      const parsed = await readJsonSafe<{ username?: string; error?: string }>(res);
      if (isBackendUnavailable(parsed)) {
        const localRes = await updateLocalAdminAccount(
          credCurrentPassword.trim(),
          credNewUsername.trim(),
          credNewPassword.trim()
        );
        if (!localRes.ok) throw new Error(localRes.error || 'Could not update credentials.');
        if (localRes.username) {
          onAdminUsernameChange(localRes.username);
          setCredNewUsername(localRes.username);
        }
        setCredCurrentPassword('');
        setCredNewPassword('');
        setCredMessage({ type: 'ok', text: 'Gmail ও পাসওয়ার্ড সফলভাবে আপডেট হয়েছে!' });
        showToast('Admin login credentials updated!');
        return;
      }
      if (!parsed.ok) throw new Error(parsed.error || parsed.data?.error || 'Could not update credentials.');
      const nextUser = parsed.data?.username || credNewUsername.trim() || adminUsername;
      const nextPass = credNewPassword.trim() || credCurrentPassword.trim();
      void syncLocalAdminFromServerLogin(nextUser, nextPass);
      if (parsed.data?.username) {
        onAdminUsernameChange(parsed.data.username);
        setCredNewUsername(parsed.data.username);
      }
      setCredCurrentPassword('');
      setCredNewPassword('');
      setCredMessage({ type: 'ok', text: 'Gmail ও পাসওয়ার্ড সফলভাবে আপডেট হয়েছে!' });
      showToast('Admin login credentials updated!');
    } catch (err) {
      setCredMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Update failed.',
      });
    } finally {
      setCredSaving(false);
    }
  };

  // Auto-refresh Admin Panel every 2 minutes (120s) without logging out or clearing forms
  const AUTO_REFRESH_INTERVAL_SEC = 120;
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const [autoRefreshLeft, setAutoRefreshLeft] = useState(AUTO_REFRESH_INTERVAL_SEC);
  const [isRefreshingAdmin, setIsRefreshingAdmin] = useState(false);

  const hasServerToken = Boolean(authToken && authToken !== LOCAL_ADMIN_TOKEN);

  const runAdminLiveRefresh = async (silent = true) => {
    setIsRefreshingAdmin(true);
    try {
      if (hasServerToken) {
        await syncAdminOrdersFromServer(authToken);
      }
      window.dispatchEvent(new CustomEvent('bt-admin-auto-refresh'));
      if (!silent) showToast('Admin data refreshed live!');
    } finally {
      setIsRefreshingAdmin(false);
      setAutoRefreshLeft(AUTO_REFRESH_INTERVAL_SEC);
    }
  };

  // Track whether fresh server-confirmed orders are loaded so stale cached rows never flash
  const [ordersSyncReady, setOrdersSyncReady] = useState<boolean>(() =>
    hasAuthoritativeOrdersSnapshot()
  );

  // Publish local funnels/products to server & pull latest customer orders when admin logs in
  useEffect(() => {
    if (!hasServerToken) return;
    let active = true;
    void syncAdminOrdersFromServer(authToken).finally(() => {
      if (active) setOrdersSyncReady(true);
    });
    if (landingPages.length > 0) void pushLandingPagesToServer(landingPages, authToken);
    if (products.length > 0) void pushProductsToServer(products, authToken);
    return () => {
      active = false;
    };
    // Run once per admin login token
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken, hasServerToken]);

  useEffect(() => {
    if (!authToken || !autoRefreshEnabled) return;
    const interval = window.setInterval(() => {
      setAutoRefreshLeft((prev) => {
        if (prev <= 1) {
          void runAdminLiveRefresh(true);
          return AUTO_REFRESH_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken, autoRefreshEnabled]);

  // --- Firebase Cloud Sync & Facebook Post AI Modal ---
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() =>
    getCurrentFirebaseUser()
  );
  const [syncingFirebase, setSyncingFirebase] = useState(false);
  const [fbPostTarget, setFbPostTarget] = useState<LandingPageConfig | null>(null);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((u) => setFirebaseUser(u));
    return unsub;
  }, []);

  const firebaseAdminConnected = isVerifiedFirebaseAdmin(firebaseUser);
  const hasServerSession = Boolean(authToken && authToken !== LOCAL_ADMIN_TOKEN);
  const liveSyncReady = hasServerSession || firebaseAdminConnected;

  // One-time auto-heal: if siteSettings/global doesn't exist in Firestore yet, push this admin browser's saved settings immediately
  const autoSyncedSettingsRef = useRef(false);
  useEffect(() => {
    if (!firebaseAdminConnected || autoSyncedSettingsRef.current) return;
    autoSyncedSettingsRef.current = true;
    void checkSiteSettingsDocExists()
      .then((exists) => {
        if (exists) return;
        let hasLocal = false;
        try {
          hasLocal = Boolean(localStorage.getItem(SITE_SETTINGS_STORAGE_KEY));
        } catch {
          hasLocal = false;
        }
        if (!hasLocal) return;
        void saveSiteSettingsAsync(getSiteSettings(), authToken);
      })
      .catch(() => {});
  }, [firebaseAdminConnected, authToken]);

  // Live Firestore orders subscription when verified Google Admin is connected
  useEffect(() => {
    if (!firebaseAdminConnected) {
      setOrdersCloudAuthoritative(false);
      return;
    }
    setOrdersCloudAuthoritative(true);
    const unsub = subscribeAdminOrdersFromFirestore(
      (remoteOrders, serverConfirmed) => {
        if (serverConfirmed) {
          applyAuthoritativeOrders(remoteOrders);
          setOrdersSyncReady(true);
        } else if (hasAuthoritativeOrdersSnapshot()) {
          applyAuthoritativeOrders(remoteOrders);
        }
      },
      (err) => {
        setOrdersSyncReady(true);
        console.warn('Orders live sync paused:', err.message);
      }
    );
    return () => {
      unsub();
      setOrdersCloudAuthoritative(false);
    };
  }, [firebaseAdminConnected]);

  // Keep local payment messages synced and subscribe live to Firestore when verified Admin is signed in
  useEffect(() => {
    const unsubLocal = subscribePaymentMessages(setPaymentMessages);
    if (!firebaseAdminConnected) {
      return () => {
        unsubLocal();
      };
    }
    const unsubCloud = subscribePaymentMessagesFromFirestore(
      (remoteMsgs) => {
        applyAuthoritativePaymentMessages(remoteMsgs);
      },
      (err) => {
        console.warn('Payment messages live sync paused:', err.message);
      }
    );
    return () => {
      unsubLocal();
      unsubCloud();
    };
  }, [firebaseAdminConnected]);

  // Instant SSE sync for orders & payment verification messages (works via Supabase/server even if Firestore hits quota)
  useEffect(() => {
    void syncAdminOrdersFromServer(authToken, true);
    void syncAdminPaymentMessagesFromServer(authToken);
    const unsubOrdersPing = subscribeRealtimeEvent('ordersPing', () => {
      void syncAdminOrdersFromServer(authToken, true);
    });
    const unsubMessagesPing = subscribeRealtimeEvent('messagesPing', () => {
      void syncAdminPaymentMessagesFromServer(authToken);
    });
    return () => {
      unsubOrdersPing();
      unsubMessagesPing();
    };
  }, [authToken, firebaseAdminConnected]);

  const pushAllDataNow = async () => {
    setSyncingFirebase(true);
    try {
      const res = await syncAllStoreDataToFirestore({
        products,
        landingPages,
        settings,
        categories,
        coupons,
        offers,
      });
      showToast(
        `LIVE Cloud synced everywhere! (${res.products} products, ${res.landingPages} landing pages, ${res.categories} categories, ${res.coupons} coupons, ${res.slides} banners)`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cloud sync failed.');
    } finally {
      setSyncingFirebase(false);
    }
  };

  const handleToggleFirebaseCloud = async () => {
    if (firebaseUser) {
      await signOutAdminFromFirebase();
      showToast('Firebase cloud disconnected.');
      return;
    }
    try {
      const u = await signInAdminWithGoogle();
      if (isVerifiedFirebaseAdmin(u)) {
        // Immediately push all changes made in this browser so every other browser updates right away
        await pushAllDataNow();
      } else {
        showToast(`Signed in as ${u.email}. Use admin Gmail for cloud writes.`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Firebase Google sign-in cancelled.');
    }
  };

  const handleSyncAllToFirebase = async () => {
    if (!firebaseAdminConnected) {
      await handleToggleFirebaseCloud();
      return;
    }
    await pushAllDataNow();
  };

  const handleAutoCreateLandingPageFromProduct = (
    prod: Product,
    openFbModal = false,
    productPool: Product[] = products
  ) => {
    const offerPrice = getDiscountedPrice(prod.price, prod.discountPercent, prod.salePrice);
    const disc =
      prod.discountPercent && prod.discountPercent > 0
        ? prod.discountPercent
        : prod.price > 0 && offerPrice < prod.price
          ? Math.max(1, Math.min(90, Math.round(((prod.price - offerPrice) / prod.price) * 100)))
          : 0;
    const dhakaDel =
      typeof prod.dhakaDeliveryCharge === 'number'
        ? prod.dhakaDeliveryCharge
        : settings.dhakaDeliveryCharge;
    const outsideDel =
      typeof prod.outsideDeliveryCharge === 'number'
        ? prod.outsideDeliveryCharge
        : settings.outsideDeliveryCharge;
    const sameCatRelated = productPool
      .filter((item) => item.id !== prod.id && item.category === prod.category)
      .slice(0, 4)
      .map((item) => item.id);

    const highlights = [
      prod.material ? `MATERIAL: ${prod.material}` : '100% PREMIUM QUALITY GUARANTEED',
      prod.origin ? `ORIGIN: ${prod.origin}` : 'FAST NATIONWIDE HOME DELIVERY',
      prod.unit ? `UNIT / SIZE: ${prod.unit}` : '',
      prod.postId ? `SKU: ${prod.sku} · POST ID: ${prod.postId}` : `SKU: ${prod.sku}`,
      dhakaDel === 0 && outsideDel === 0
        ? 'FREE DELIVERY ALL OVER BANGLADESH'
        : `DELIVERY: DHAKA ${dhakaDel === 0 ? 'FREE' : `৳${dhakaDel}`} · OUTSIDE ${outsideDel === 0 ? 'FREE' : `৳${outsideDel}`}`,
      'CASH ON DELIVERY — INSPECT BEFORE PAYING',
      '7-DAY EASY RETURN & EXCHANGE POLICY',
    ].filter(Boolean);

    const existing = landingPages.find((lp) => lp.productId === prod.id);
    if (existing) {
      const updated: LandingPageConfig = {
        ...existing,
        headline: prod.name,
        subheadline:
          prod.description ||
          `${prod.name} — Order now with Cash On Delivery and fast nationwide shipping.`,
        mainImage: prod.image || existing.mainImage,
        relatedCategory: prod.category || existing.relatedCategory,
        relatedProductIds:
          sameCatRelated.length > 0 ? sameCatRelated : existing.relatedProductIds,
        offerPrice: Math.max(0, offerPrice),
        regularPrice: Math.max(offerPrice, prod.price),
        badgeText: disc > 0 ? `${disc}% SPECIAL DISCOUNT` : 'SPECIAL OFFER',
        highlights,
        ctaText: 'অর্ডার করুন — CASH ON DELIVERY',
        active: true,
      };
      const nextPages = [
        updated,
        ...landingPages.filter((lp) => lp.id !== existing.id),
      ];
      navigateToSection('landing');
      setLpPage(1);
      if (openFbModal) setFbPostTarget(updated);
      void saveLandingPagesAsync(nextPages, authToken).then((status) => {
        showToast(
          status.cloudSynced || status.serverSynced
            ? `Landing page synced LIVE everywhere! /?lp=${updated.slug}`
            : 'Landing page saved locally — connect Live Cloud to sync all devices!'
        );
      });
      return updated;
    }

    const uniqueSlug = ensureUniqueLandingSlug(prod.nameEn || prod.name || prod.sku, landingPages);
    const created: LandingPageConfig = {
      id: `lp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      slug: uniqueSlug,
      headline: prod.name,
      subheadline:
        prod.description ||
        `${prod.name} — Order now with Cash On Delivery and fast nationwide shipping.`,
      productId: prod.id,
      mainImage: prod.image || undefined,
      relatedCategory: prod.category || undefined,
      relatedProductIds: sameCatRelated.length > 0 ? sameCatRelated : undefined,
      offerPrice: Math.max(0, offerPrice),
      regularPrice: Math.max(offerPrice, prod.price),
      badgeText: disc > 0 ? `${disc}% SPECIAL DISCOUNT` : 'SPECIAL OFFER',
      highlights,
      ctaText: 'অর্ডার করুন — CASH ON DELIVERY',
      active: true,
      createdAt: new Date().toISOString(),
    };
    navigateToSection('landing');
    setLpPage(1);
    if (openFbModal) setFbPostTarget(created);
    void saveLandingPagesAsync([created, ...landingPages], authToken).then((status) => {
      showToast(
        status.cloudSynced || status.serverSynced
          ? `Full Landing Page LIVE everywhere! Link: /?lp=${uniqueSlug}`
          : 'Landing page saved locally — connect Live Cloud to sync all devices!'
      );
    });
    return created;
  };

  // Coupon creator draft
  const [couponDraft, setCouponDraft] = useState<CouponDefinition>({
    code: '',
    label: '',
    type: 'percent',
    value: 10,
    minOrder: 500,
    active: true,
  });

  // Landing Page creator / editor draft
  const [editingLpId, setEditingLpId] = useState<string | null>(null);
  const [lpRelatedSearch, setLpRelatedSearch] = useState('');
  const [lpSizeDrafts, setLpSizeDrafts] = useState<Record<string, string>>({});
  const [lpSavingSizeId, setLpSavingSizeId] = useState<string | null>(null);
  const [customizingLp, setCustomizingLp] = useState<{
    config: LandingPageConfig;
    isAutoNew: boolean;
  } | null>(null);
  const [savingCustomLp, setSavingCustomLp] = useState(false);
  const [autoLpSearch, setAutoLpSearch] = useState('');
  const [lpDraft, setLpDraft] = useState({
    headline: '',
    subheadline: '',
    slug: '',
    productId: products[0]?.id || '',
    mainImage: '',
    relatedCategory: '',
    relatedProductIds: [] as string[],
    offerPrice: products[0]
      ? getDiscountedPrice(products[0].price, products[0].discountPercent, products[0].salePrice)
      : 1500,
    regularPrice: products[0]?.price || 1500,
    badgeText: 'LIMITED TIME SPECIAL OFFER',
    highlightsText: '100% AUTHENTIC PREMIUM QUALITY\nINSPECT BEFORE PAYMENT ON DELIVERY\nFAST NATIONWIDE DELIVERY',
    ctaText: 'ORDER NOW — CASH ON DELIVERY',
  });

  useEffect(() => {
    if (!editingLpId && !lpDraft.productId && products.length > 0) {
      const first = products[0];
      setLpDraft((prev) => ({
        ...prev,
        productId: first.id,
        offerPrice: getDiscountedPrice(first.price, first.discountPercent, first.salePrice),
        regularPrice: first.price,
      }));
    }
  }, [editingLpId, lpDraft.productId, products]);

  const filteredLpRelatedProducts = useMemo(() => {
    const q = lpRelatedSearch.trim().toLowerCase();
    const base = products.filter((p) => p.id !== lpDraft.productId);
    const matches = !q
      ? base
      : base.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q)
        );
    // Keep already-selected items visible near the top when not searching
    if (!q && lpDraft.relatedProductIds.length > 0) {
      const selectedSet = new Set(lpDraft.relatedProductIds);
      return [
        ...matches.filter((p) => selectedSet.has(p.id)),
        ...matches.filter((p) => !selectedSet.has(p.id)),
      ].slice(0, 80);
    }
    return matches.slice(0, 80);
  }, [products, lpRelatedSearch, lpDraft.productId, lpDraft.relatedProductIds]);

  const ADMIN_LIST_PAGE_SIZE = 25;

  const filteredAdminProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [products, prodSearch]);

  const safeProdPage = Math.min(
    prodPage,
    Math.max(1, Math.ceil(filteredAdminProducts.length / ADMIN_LIST_PAGE_SIZE))
  );
  const visibleAdminProducts = useMemo(() => {
    const start = (safeProdPage - 1) * ADMIN_LIST_PAGE_SIZE;
    return filteredAdminProducts.slice(start, start + ADMIN_LIST_PAGE_SIZE);
  }, [filteredAdminProducts, safeProdPage]);

  const filteredLandingPages = useMemo(() => {
    const q = lpSearch.trim().toLowerCase();
    if (!q) return landingPages;
    return landingPages.filter(
      (lp) =>
        lp.headline.toLowerCase().includes(q) ||
        lp.slug.toLowerCase().includes(q) ||
        lp.productId.toLowerCase().includes(q)
    );
  }, [landingPages, lpSearch]);

  const safeLpPage = Math.min(
    lpPage,
    Math.max(1, Math.ceil(filteredLandingPages.length / ADMIN_LIST_PAGE_SIZE))
  );
  const visibleLandingPages = useMemo(() => {
    const start = (safeLpPage - 1) * ADMIN_LIST_PAGE_SIZE;
    return filteredLandingPages.slice(start, start + ADMIN_LIST_PAGE_SIZE);
  }, [filteredLandingPages, safeLpPage]);

  const handleCopyLpLink = async (lp: LandingPageConfig) => {
    const url = getLandingPageUrl(lp.slug);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLpId(lp.id);
      showToast('Landing page link copied!');
      setTimeout(() => setCopiedLpId(null), 1600);
    } catch {
      showToast(url);
    }
  };

  const handleDuplicateLandingPage = async (lp: LandingPageConfig) => {
    const uniqueSlug = ensureUniqueLandingSlug(`${lp.slug}-copy`, landingPages);
    const cloned: LandingPageConfig = {
      ...lp,
      id: `lp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      slug: uniqueSlug,
      headline: `${lp.headline} (COPY)`,
      createdAt: new Date().toISOString(),
    };
    const status = await saveLandingPagesAsync([cloned, ...landingPages], authToken);
    showToast(
      status.cloudSynced || status.serverSynced
        ? 'Landing page duplicated & synced LIVE everywhere!'
        : 'Duplicated locally — login to Live Cloud to sync all devices!'
    );
  };

  // Product editor draft (matches user's exact Define New Product Record layout)
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodDraft, setProdDraft] = useState({
    sku: '',
    postId: '',
    name: '',
    nameEn: '',
    category: categories[0]?.slug || 'JAMDANI & SAREES',
    subcategory: '',
    unit: '1 PCS',
    sellingPrice: '',
    beforeDiscountPrice: '',
    dhakaDeliveryCharge: '',
    outsideDeliveryCharge: '',
    stock: '50',
    material: '',
    origin: '',
    variantsText: '',
    description: '',
    descriptionEn: '',
    careInstructions: '',
    image: '',
    directToLanding: false,
  });

  const prodFormRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (categories.length === 0 || editingProdId) return;
    setProdDraft((prev) => {
      const target = prev.category.trim().toLowerCase();
      const matched = categories.find(
        (c) =>
          c.slug.trim().toLowerCase() === target ||
          c.name.trim().toLowerCase() === target
      );
      if (matched) return prev;
      return {
        ...prev,
        category: categories[0].slug,
        subcategory: '',
      };
    });
  }, [categories, editingProdId]);
  const [aiDescLoading, setAiDescLoading] = useState(false);
  const [aiDescError, setAiDescError] = useState('');
  const [enableCustomDelivery, setEnableCustomDelivery] = useState(false);
  const [copiedProdId, setCopiedProdId] = useState<string | null>(null);
  const [copiedFormLp, setCopiedFormLp] = useState(false);
  const [lastSavedAutoLp, setLastSavedAutoLp] = useState<{
    name: string;
    sku: string;
    url: string;
  } | null>(null);
  const [extraColors, setExtraColors] = useState<
    { id: string; colorLabel: string; image: string }[]
  >([]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
  };

  // --- Product Handlers ---
  const resetProdForm = () => {
    setEditingProdId(null);
    setProdDraft({
      sku: `SS-${Math.floor(1000 + Math.random() * 9000)}`,
      postId: '',
      name: '',
      nameEn: '',
      category: categories[0]?.slug || 'JAMDANI & SAREES',
      subcategory: '',
      unit: '1 PCS',
      sellingPrice: '',
      beforeDiscountPrice: '',
      dhakaDeliveryCharge: '',
      outsideDeliveryCharge: '',
      stock: '50',
      material: '',
      origin: '',
      variantsText: '',
      description: '',
      descriptionEn: '',
      careInstructions: '',
      image: '',
      directToLanding: false,
    });
    setEnableCustomDelivery(false);
    setExtraColors([]);
    setAiDescError('');
  };

  const handleEditProduct = (p: Product) => {
    const latest = products.find((item) => item.id === p.id) || p;
    setEditingProdId(latest.id);
    const hasDiscount = Boolean(
      (typeof latest.salePrice === 'number' && latest.salePrice > 0 && latest.salePrice < latest.price) ||
        (latest.discountPercent && latest.discountPercent > 0)
    );
    const finalSell = hasDiscount
      ? getDiscountedPrice(latest.price, latest.discountPercent, latest.salePrice)
      : latest.price;
    const hasCustomDel =
      typeof latest.dhakaDeliveryCharge === 'number' || typeof latest.outsideDeliveryCharge === 'number';
    setEnableCustomDelivery(hasCustomDel);
    setExtraColors([]);
    const matchedCat = categories.find(
      (c) =>
        c.slug.trim().toLowerCase() === latest.category.trim().toLowerCase() ||
        c.name.trim().toLowerCase() === latest.category.trim().toLowerCase()
    );
    setProdDraft({
      sku: latest.sku,
      postId: latest.postId || '',
      name: latest.name,
      nameEn: latest.nameEn || latest.name,
      category: matchedCat ? matchedCat.slug : latest.category,
      subcategory: latest.subcategory || '',
      unit: latest.unit || '1 PCS',
      sellingPrice: String(finalSell),
      beforeDiscountPrice: hasDiscount ? String(latest.price) : '',
      dhakaDeliveryCharge:
        typeof latest.dhakaDeliveryCharge === 'number' ? String(latest.dhakaDeliveryCharge) : '',
      outsideDeliveryCharge:
        typeof latest.outsideDeliveryCharge === 'number' ? String(latest.outsideDeliveryCharge) : '',
      stock: String(latest.stock),
      material: latest.material || '',
      origin: latest.origin || '',
      variantsText: (latest.variants || []).join(', '),
      description: latest.description || '',
      descriptionEn: latest.descriptionEn || '',
      careInstructions: latest.careInstructions || '',
      image: latest.image || '',
      directToLanding: Boolean(latest.directToLanding),
    });
    setAiDescError('');
    showToast(`এডিট হচ্ছে: ${latest.name}`);
    window.setTimeout(() => {
      prodFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  };

  const handleExtraColorImageUpload = async (
    rowId: string,
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const optimized = await optimizeImageFile(file, {
        maxWidth: 560,
        maxHeight: 560,
        quality: 0.68,
        maxDataUrlLength: 48_000,
        fitSquare: true,
      });
      setExtraColors((prev) =>
        prev.map((row) => (row.id === rowId ? { ...row, image: optimized } : row))
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'COULD NOT PROCESS IMAGE.');
    }
    e.target.value = '';
  };

  const handleBulkColorImagesUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    let mainFilled = Boolean(prodDraft.image.trim());
    const addedRows: { id: string; colorLabel: string; image: string }[] = [];
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      try {
        const optimized = await optimizeImageFile(file, {
          maxWidth: 560,
          maxHeight: 560,
          quality: 0.68,
          maxDataUrlLength: 48_000,
          fitSquare: true,
        });
        if (!mainFilled) {
          setProdDraft((prev) => ({ ...prev, image: optimized }));
          mainFilled = true;
        } else {
          addedRows.push({
            id: `clr-${Date.now()}-${i}-${Math.floor(Math.random() * 1000)}`,
            colorLabel: '',
            image: optimized,
          });
        }
      } catch {
        // skip unreadable file
      }
    }
    if (addedRows.length > 0) {
      setExtraColors((prev) => [...prev, ...addedRows]);
    }
    showToast(`ADDED ${files.length} PHOTO(S) AS SEPARATE PRODUCT CARDS.`);
    e.target.value = '';
  };

  const handleProductImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const optimized = await optimizeImageFile(file, {
        maxWidth: 560,
        maxHeight: 560,
        quality: 0.68,
        maxDataUrlLength: 48_000,
        fitSquare: true,
      });
      setProdDraft((prev) => ({ ...prev, image: optimized }));
      setAiDescError('');
      showToast('Image auto-fitted & compressed!');
    } catch (err) {
      setAiDescError(err instanceof Error ? err.message : 'Image upload failed.');
    }
    e.target.value = '';
  };

  const handleGenerateAiDescription = async () => {
    if (!prodDraft.name.trim()) {
      setAiDescError('Enter product name first.');
      return;
    }
    setAiDescLoading(true);
    setAiDescError('');
    try {
      const token = await getAdminAuthBearerToken(authToken);
      const res = await fetch('/api/ai-vendor-describe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          name: prodDraft.name,
          category: prodDraft.category,
          material: prodDraft.material,
          price: Number(prodDraft.sellingPrice) || 0,
        }),
      });
      const parsed = await readJsonSafe<{
        descriptionBn?: string;
        descriptionEn?: string;
        careInstructions?: string;
        error?: string;
      }>(res);
      if (!parsed.ok || !parsed.data) throw new Error(parsed.error || parsed.data?.error || 'Could not generate AI copy.');
      setProdDraft((prev) => ({
        ...prev,
        description: parsed.data?.descriptionBn || prev.description,
        descriptionEn: parsed.data?.descriptionEn || prev.descriptionEn,
        careInstructions: parsed.data?.careInstructions || prev.careInstructions,
      }));
      showToast('AI description generated.');
    } catch (err) {
      setAiDescError(err instanceof Error ? err.message : 'AI service error.');
    } finally {
      setAiDescLoading(false);
    }
  };

  const persistProductFromDraft = (): { saved: Product; nextList: Product[] } | null => {
    if (!prodDraft.name.trim()) {
      setAiDescError('PRODUCT NAME (পণ্যের নাম) লিখুন।');
      return null;
    }
    const sellingNum = Math.max(0, Number(prodDraft.sellingPrice) || 0);
    const beforeNum = Math.max(0, Number(prodDraft.beforeDiscountPrice) || 0);
    const hasBeforeDiscount = beforeNum > sellingNum && sellingNum > 0;
    const computedPrice = hasBeforeDiscount ? Math.round(beforeNum) : Math.round(sellingNum);
    const computedSalePrice = hasBeforeDiscount ? Math.round(sellingNum) : undefined;
    const computedDiscount = hasBeforeDiscount
      ? Math.max(1, Math.min(90, Math.round(((beforeNum - sellingNum) / beforeNum) * 100)))
      : 0;
    const stockNum = Math.max(0, Math.round(Number(prodDraft.stock) || 0));
    const mainImageInput = prodDraft.image.trim();
    const validExtraColors = extraColors.filter((row) => row.image.trim().length > 0);
    if (!mainImageInput && validExtraColors.length === 0) {
      setAiDescError('প্রোডাক্টের ছবি আপলোড করুন বা ইমেজ লিংক দিন!');
      return null;
    }
    const promotedExtra = !mainImageInput && validExtraColors.length > 0 ? validExtraColors[0] : null;
    const finalImage = mainImageInput || promotedExtra!.image.trim();

    const variants = parseProductVariants(prodDraft.variantsText).slice(0, 24);

    const dhakaDelNum =
      enableCustomDelivery &&
      prodDraft.dhakaDeliveryCharge.trim() !== '' &&
      Number.isFinite(Number(prodDraft.dhakaDeliveryCharge))
        ? Math.max(0, Math.round(Number(prodDraft.dhakaDeliveryCharge)))
        : undefined;
    const outsideDelNum =
      enableCustomDelivery &&
      prodDraft.outsideDeliveryCharge.trim() !== '' &&
      Number.isFinite(Number(prodDraft.outsideDeliveryCharge))
        ? Math.max(0, Math.round(Number(prodDraft.outsideDeliveryCharge)))
        : undefined;

    // Block duplicate non-empty SKU (blank SKU is allowed and auto-generated uniquely).
    const trimmedInputSku = prodDraft.sku.trim();
    if (trimmedInputSku) {
      const normalizedInputSku = trimmedInputSku.toLowerCase();
      const duplicateBySku = products.find(
        (p) => p.id !== editingProdId && (p.sku || '').trim().toLowerCase() === normalizedInputSku
      );
      if (duplicateBySku) {
        const msg = `এই SKU (${trimmedInputSku}) দিয়ে আগেই "${duplicateBySku.name}" প্রোডাক্ট আছে! ডাবল SKU অ্যাড করা যাবে না।`;
        setAiDescError(msg);
        showToast(msg);
        return null;
      }
    }

    if (editingProdId) {
      let updatedProduct: Product | null = null;
      const nextList = products.map((p) => {
        if (p.id !== editingProdId) return p;
        const preservedExtras = Array.isArray(p.gallery)
          ? p.gallery.filter((g) => g && g !== p.image && g !== finalImage)
          : [];
        const mergedGallery = [finalImage, ...preservedExtras].slice(0, 8);
        const trimmedName = prodDraft.name.trim();
        const nextNameEn =
          prodDraft.nameEn.trim() ||
          (trimmedName === p.name ? p.nameEn : trimmedName) ||
          trimmedName;
        updatedProduct = {
          ...p,
          sku: prodDraft.sku.trim() || p.sku,
          postId: prodDraft.postId.trim() || undefined,
          name: trimmedName,
          nameEn: nextNameEn,
          category: prodDraft.category || p.category,
          subcategory: prodDraft.subcategory.trim() || undefined,
          unit: prodDraft.unit.trim() || p.unit || undefined,
          price: computedPrice,
          discountPercent: computedDiscount,
          salePrice: computedSalePrice,
          dhakaDeliveryCharge: dhakaDelNum,
          outsideDeliveryCharge: outsideDelNum,
          stock: stockNum,
          material: prodDraft.material.trim() || undefined,
          origin: prodDraft.origin.trim() || undefined,
          variants: variants.length > 0 ? variants : undefined,
          description: prodDraft.description.trim() || p.description,
          descriptionEn: prodDraft.descriptionEn.trim() || undefined,
          careInstructions: prodDraft.careInstructions.trim() || undefined,
          image: finalImage,
          gallery: mergedGallery,
          directToLanding: Boolean(prodDraft.directToLanding),
        };
        return updatedProduct;
      });
      if (updatedProduct) {
        const savedProd: Product = updatedProduct;
        saveProducts(nextList, authToken, { skipServerPush: true });
        // Keep linked landing page prices & auto discount badges synced with the updated product price
        const linkedLps = landingPages.filter((lp) => lp.productId === savedProd.id);
        if (linkedLps.length > 0) {
          const syncedOffer = getDiscountedPrice(
            savedProd.price,
            savedProd.discountPercent,
            savedProd.salePrice
          );
          const syncedDisc =
            savedProd.price > syncedOffer && savedProd.price > 0
              ? Math.max(
                  1,
                  Math.min(90, Math.round(((savedProd.price - syncedOffer) / savedProd.price) * 100))
                )
              : 0;
          let lpChanged = false;
          const nextLandingPages = landingPages.map((lp) => {
            if (lp.productId !== savedProd.id) return lp;
            const rawBadge = (lp.badgeText || '').trim();
            const isAutoBadge =
              !rawBadge ||
              /^\d+%\s*SPECIAL\s*DISCOUNT$/i.test(rawBadge) ||
              /^SPECIAL\s*OFFER$/i.test(rawBadge);
            const nextBadge = isAutoBadge
              ? syncedDisc > 0
                ? `${syncedDisc}% SPECIAL DISCOUNT`
                : 'SPECIAL OFFER'
              : lp.badgeText;
            const nextRegular = Math.max(syncedOffer, savedProd.price);
            if (
              lp.offerPrice !== syncedOffer ||
              lp.regularPrice !== nextRegular ||
              lp.badgeText !== nextBadge
            ) {
              lpChanged = true;
              return {
                ...lp,
                offerPrice: Math.max(0, syncedOffer),
                regularPrice: nextRegular,
                badgeText: nextBadge,
              };
            }
            return lp;
          });
          if (lpChanged) {
            void saveLandingPagesAsync(nextLandingPages, authToken);
          }
        }
        void upsertProductOnServer(savedProd, authToken).then((res) => {
          showToast(
            res.cloudSynced
              ? 'Product updated LIVE on ALL devices & browsers!'
              : 'Cloud sync failed. Product was not published to other devices.'
          );
        });
        return { saved: savedProd, nextList };
      }
      return null;
    }

    const existingSkuSet = new Set(
      products.map((p) => (p.sku || '').trim().toLowerCase()).filter(Boolean)
    );
    const generateUniqueAutoSku = (): string => {
      let candidate = `SS-${Math.floor(1000 + Math.random() * 9000)}`;
      let attempts = 0;
      while (existingSkuSet.has(candidate.toLowerCase()) && attempts < 200) {
        candidate = `SS-${Math.floor(1000 + Math.random() * 9000)}`;
        attempts += 1;
      }
      if (existingSkuSet.has(candidate.toLowerCase())) {
        candidate = `SS-${Date.now().toString().slice(-6)}`;
      }
      return candidate;
    };
    const baseSku = trimmedInputSku || generateUniqueAutoSku();
    const baseName = prodDraft.name.trim();
    const baseNameEn = prodDraft.nameEn.trim() || baseName;
    const remainingExtras = promotedExtra ? validExtraColors.slice(1) : validExtraColors;
    const entries: { colorLabel: string; image: string }[] = [
      { colorLabel: promotedExtra ? promotedExtra.colorLabel.trim() : '', image: finalImage },
      ...remainingExtras.map((row) => ({
        colorLabel: row.colorLabel.trim(),
        image: row.image.trim(),
      })),
    ];
    const nowTs = Date.now();
    const createdProducts: Product[] = entries.map((entry, idx) => {
      const displayName = entry.colorLabel ? `${baseName} - ${entry.colorLabel}` : baseName;
      const displayNameEn = entry.colorLabel ? `${baseNameEn} - ${entry.colorLabel}` : baseNameEn;
      let entrySku = idx === 0 ? baseSku : `${baseSku}-${idx + 1}`;
      if (idx > 0) {
        let suffix = idx + 1;
        while (existingSkuSet.has(entrySku.toLowerCase())) {
          suffix += 1;
          entrySku = `${baseSku}-${suffix}`;
        }
      }
      existingSkuSet.add(entrySku.toLowerCase());
      return {
        id: `ss-${nowTs + idx}-${Math.floor(Math.random() * 1000)}`,
        sku: entrySku,
        postId: prodDraft.postId.trim() || undefined,
        name: displayName,
        nameEn: displayNameEn,
        category: prodDraft.category,
        subcategory: prodDraft.subcategory.trim() || undefined,
        unit: prodDraft.unit.trim() || undefined,
        price: computedPrice,
        discountPercent: computedDiscount,
        salePrice: computedSalePrice,
        dhakaDeliveryCharge: dhakaDelNum,
        outsideDeliveryCharge: outsideDelNum,
        stock: stockNum,
        material: prodDraft.material.trim() || undefined,
        origin: prodDraft.origin.trim() || undefined,
        variants: variants.length > 0 ? variants : undefined,
        description: prodDraft.description.trim() || displayName,
        descriptionEn: prodDraft.descriptionEn.trim() || undefined,
        careInstructions: prodDraft.careInstructions.trim() || undefined,
        image: entry.image,
        gallery: [entry.image],
        featured: true,
        directToLanding: Boolean(prodDraft.directToLanding),
        rating: 5,
        reviews: [],
        vendorId: 'v-rupgonj',
        createdAt: new Date(nowTs + idx).toISOString(),
      };
    });
    const nextList = [...createdProducts, ...products];
    saveProducts(nextList, authToken, { skipServerPush: true });
    void Promise.all(createdProducts.map((item) => upsertProductOnServer(item, authToken))).then(
      (results) => {
        const syncedCount = results.filter((r) => r.cloudSynced).length;
        if (syncedCount === createdProducts.length) {
          showToast(
            createdProducts.length > 1
              ? `Published ${createdProducts.length} separate color cards LIVE to ALL devices!`
              : 'Published LIVE to ALL devices & browsers!'
          );
        } else {
          showToast(
            `Cloud synced ${syncedCount}/${createdProducts.length} product cards. Please check connection.`
          );
        }
      }
    );
    return { saved: createdProducts[0], nextList };
  };

  const handleSaveProduct = (e: FormEvent) => {
    e.preventDefault();
    const res = persistProductFromDraft();
    if (!res) return;
    setLastSavedAutoLp({
      name: res.saved.name,
      sku: res.saved.sku,
      url: getProductAutoLandingUrl(res.saved.sku),
    });
    resetProdForm();
  };

  const handleSaveProductAndCreateLanding = () => {
    const res = persistProductFromDraft();
    if (!res) return;
    handleAutoCreateLandingPageFromProduct(res.saved, false, res.nextList);
    resetProdForm();
  };

  const handleAdjustStock = (id: string, delta: number) => {
    const existingProduct = products.find((p) => p.id === id);
    const updatedProduct: Product | null = existingProduct
      ? { ...existingProduct, stock: Math.max(0, existingProduct.stock + delta) }
      : null;
    if (updatedProduct) {
      void upsertProductOnServer(updatedProduct, authToken).then((res) => {
        if (!res.cloudSynced) {
          showToast('Cloud sync failed. Stock was not published to other devices.');
        }
      });
    }
  };

  // --- Categories CRUD (Name + Photo Manager) ---
  const handleNewCategoryImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const optimized = await optimizeImageFile(file, {
        maxWidth: 360,
        maxHeight: 360,
        quality: 0.72,
        maxDataUrlLength: 42_000,
      });
      setNewCategoryImage(optimized);
      showToast('ক্যাটাগরির ছবি রেডি! ADD CATEGORY চাপুন।');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Image upload failed.');
    }
    e.target.value = '';
  };

  const handleCategoryImageUpload = async (
    catId: string,
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const optimized = await optimizeImageFile(file, {
        maxWidth: 360,
        maxHeight: 360,
        quality: 0.72,
        maxDataUrlLength: 42_000,
      });
      const next = categoriesDraft.map((c) =>
        c.id === catId ? { ...c, image: optimized } : c
      );
      setCategoriesDraft(next);
      const status = await saveCategoriesAsync(next, authToken);
      showToast(
        status.cloudSynced || status.serverSynced
          ? 'ক্যাটাগরির ছবি লাইভ আপডেট হয়েছে!'
          : 'ক্যাটাগরির ছবি লোকাল সেভ হয়েছে — সব ডিভাইসে সিঙ্ক করতে Live Cloud কানেক্ট করুন!'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Image upload failed.');
    }
    e.target.value = '';
  };

  const handleRemoveCategoryImage = async (catId: string) => {
    const next = categoriesDraft.map((c) =>
      c.id === catId ? { ...c, image: '' } : c
    );
    setCategoriesDraft(next);
    const status = await saveCategoriesAsync(next, authToken);
    showToast(
      status.cloudSynced || status.serverSynced
        ? 'ক্যাটাগরির ছবি রিমুভ হয়ে লাইভ আপডেট হয়েছে!'
        : 'ক্যাটাগরির ছবি রিমুভ হয়েছে (লোকাল)!'
    );
  };

  const handleAddCategory = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    const cleanName = newCategoryName.trim().toUpperCase();
    if (!cleanName) {
      showToast('PLEASE ENTER A CATEGORY NAME.');
      return;
    }
    const newCat: Category = {
      id: `cat-${Date.now()}`,
      slug: cleanName,
      name: cleanName,
      nameEn: cleanName,
      subtitle: '',
      image: newCategoryImage.trim(),
      promoBanner: '',
      subcategories: [],
    };
    const next = [...categoriesDraft, newCat];
    setCategoriesDraft(next);
    setNewCategoryName('');
    setNewCategoryImage('');
    const status = await saveCategoriesAsync(next, authToken);
    showToast(
      status.cloudSynced || status.serverSynced
        ? `Category "${cleanName}" synced LIVE to all browsers!`
        : `Category "${cleanName}" saved on THIS browser only — connect Live Cloud!`
    );
  };

  const handleAddSubcategory = async (catId: string) => {
    const raw = (subCategoryInputs[catId] || '').trim();
    if (!raw) {
      showToast('সাব-ক্যাটাগরির নাম লিখুন।');
      return;
    }
    const items = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length === 0) return;

    const next = categoriesDraft.map((c) => {
      if (c.id !== catId) return c;
      const existing = Array.isArray(c.subcategories) ? c.subcategories : [];
      const seen = new Set(existing.map((s) => s.toLowerCase()));
      const merged = [...existing];
      for (const item of items) {
        if (merged.length >= 30) break;
        const key = item.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      }
      return { ...c, subcategories: merged };
    });

    setCategoriesDraft(next);
    setSubCategoryInputs((prev) => ({ ...prev, [catId]: '' }));
    const status = await saveCategoriesAsync(next, authToken);
    showToast(
      status.cloudSynced || status.serverSynced
        ? 'সাব-ক্যাটাগরি লাইভ আপডেট হয়েছে!'
        : 'সাব-ক্যাটাগরি সেভ হয়েছে — সব ডিভাইসে সিঙ্ক করতে Live Cloud কানেক্ট করুন!'
    );
  };

  const handleRemoveSubcategory = async (catId: string, subIndex: number) => {
    const next = categoriesDraft.map((c) => {
      if (c.id !== catId) return c;
      const existing = Array.isArray(c.subcategories) ? c.subcategories : [];
      return { ...c, subcategories: existing.filter((_, i) => i !== subIndex) };
    });
    setCategoriesDraft(next);
    const status = await saveCategoriesAsync(next, authToken);
    showToast(
      status.cloudSynced || status.serverSynced
        ? 'সাব-ক্যাটাগরি ডিলিট হয়ে লাইভ আপডেট হয়েছে!'
        : 'সাব-ক্যাটাগরি ডিলিট হয়েছে (লোকাল)!'
    );
  };

  // --- Coupons CRUD ---
  const handleAddCoupon = async (e: FormEvent) => {
    e.preventDefault();
    const code = couponDraft.code.trim().toUpperCase();
    if (!code) return;
    const next: CouponDefinition[] = [
      {
        code,
        label:
          couponDraft.label.trim() ||
          (couponDraft.type === 'free_shipping'
            ? 'Free Shipping'
            : `${couponDraft.value}% Off`),
        type: couponDraft.type,
        value: Math.max(0, Number(couponDraft.value) || 0),
        minOrder: Math.max(0, Number(couponDraft.minOrder) || 0),
        active: true,
      },
      ...coupons.filter((c) => c.code !== code),
    ];
    setCouponDraft({ code: '', label: '', type: 'percent', value: 10, minOrder: 500, active: true });
    const status = await saveCouponsAsync(next, authToken);
    showToast(
      status.cloudSynced || status.serverSynced
        ? `Coupon ${code} synced LIVE to all browsers!`
        : `Coupon ${code} saved on THIS browser only — connect Live Cloud!`
    );
  };

  const handleToggleCoupon = async (code: string) => {
    const status = await saveCouponsAsync(
      coupons.map((c) => (c.code === code ? { ...c, active: c.active === false ? true : false } : c)),
      authToken
    );
    showToast(
      status.cloudSynced || status.serverSynced
        ? `Coupon ${code} updated LIVE on all devices!`
        : `Saved on THIS browser only — connect Live Cloud!`
    );
  };

  const handleDeleteCoupon = async (code: string) => {
    const status = await saveCouponsAsync(
      coupons.filter((c) => c.code !== code),
      authToken
    );
    showToast(
      status.cloudSynced || status.serverSynced
        ? `Coupon ${code} deleted LIVE on all devices!`
        : `Deleted locally — connect Live Cloud to sync all devices!`
    );
  };

  // --- Landing Pages CRUD (Unlimited with Guaranteed Unique Auto Links) ---
  const handleLpMainImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await optimizeImageFile(file, {
        maxWidth: 720,
        maxHeight: 720,
        quality: 0.72,
        maxDataUrlLength: 90_000,
      });
      setLpDraft((l) => ({ ...l, mainImage: dataUrl }));
      showToast('Landing page main image ready — click Save/Publish!');
    } catch {
      showToast('Could not process image file.');
    }
    e.target.value = '';
  };

  const handleBrandLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await optimizeImageFile(file, {
        maxWidth: 420,
        maxHeight: 160,
        quality: 0.85,
        maxDataUrlLength: 220_000,
        preserveAlpha: true,
      });
      setSettingsDraft((s) => ({ ...s, logoUrl: dataUrl }));
      showToast('নতুন লোগো লোড হয়েছে — সেভ বাটনে ক্লিক করে পুরো সাইটে লাইভ করুন!');
    } catch {
      showToast('লোগো ইমেজটি প্রসেস করা যায়নি। PNG/JPG/WEBP ফাইল দিন।');
    }
    e.target.value = '';
  };

  const handleBrandFaviconUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await optimizeImageFile(file, {
        maxWidth: 128,
        maxHeight: 128,
        quality: 0.88,
        maxDataUrlLength: 100_000,
        fitSquare: true,
        preserveAlpha: true,
      });
      setSettingsDraft((s) => ({ ...s, faviconUrl: dataUrl }));
      showToast('নতুন Favicon লোড হয়েছে — সেভ বাটনে ক্লিক করে লাইভ করুন!');
    } catch {
      showToast('Favicon ইমেজটি প্রসেস করা যায়নি।');
    }
    e.target.value = '';
  };

  const handleToggleLpRelatedProduct = (productId: string) => {
    setLpDraft((prev) => {
      const exists = prev.relatedProductIds.includes(productId);
      if (exists) {
        return {
          ...prev,
          relatedProductIds: prev.relatedProductIds.filter((id) => id !== productId),
        };
      }
      if (prev.relatedProductIds.length >= 8) {
        showToast('Maximum 8 related products allowed (4 + 4 grid).');
        return prev;
      }
      return {
        ...prev,
        relatedProductIds: [...prev.relatedProductIds, productId],
      };
    });
  };

  const handleMoveLpRelatedProduct = (productId: string, dir: -1 | 1) => {
    setLpDraft((prev) => {
      const list = [...prev.relatedProductIds];
      const idx = list.indexOf(productId);
      const targetIdx = idx + dir;
      if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return prev;
      const [item] = list.splice(idx, 1);
      list.splice(targetIdx, 0, item);
      return { ...prev, relatedProductIds: list };
    });
  };

  const handleSaveBottomProductSizes = async (prod: Product, rawSizes: string) => {
    const cleanVariants = parseProductVariants(rawSizes).slice(0, 24);
    const updatedProduct: Product = {
      ...prod,
      variants: cleanVariants.length > 0 ? cleanVariants : undefined,
    };
    setLpSavingSizeId(prod.id);
    try {
      const res = await upsertProductOnServer(updatedProduct, authToken);
      setLpSizeDrafts((prev) => ({ ...prev, [prod.id]: cleanVariants.join(', ') }));
      showToast(
        res.cloudSynced
          ? `"${prod.name}" sizes saved LIVE (${cleanVariants.join(', ') || 'Cleared'})!`
          : 'Could not sync sizes to cloud — please check admin sign-in.'
      );
    } finally {
      setLpSavingSizeId(null);
    }
  };

  const resetLpDraft = () => {
    setEditingLpId(null);
    setLpRelatedSearch('');
    setLpDraft({
      headline: '',
      subheadline: '',
      slug: '',
      productId: products[0]?.id || '',
      mainImage: '',
      relatedCategory: '',
      relatedProductIds: [],
      offerPrice: products[0]
        ? getDiscountedPrice(products[0].price, products[0].discountPercent, products[0].salePrice)
        : 1500,
      regularPrice: products[0]?.price || 1500,
      badgeText: 'LIMITED TIME SPECIAL OFFER',
      highlightsText:
        '100% AUTHENTIC PREMIUM QUALITY\nINSPECT BEFORE PAYMENT ON DELIVERY\nFAST NATIONWIDE DELIVERY',
      ctaText: 'ORDER NOW — CASH ON DELIVERY',
    });
  };

  const handleEditLandingPage = (lp: LandingPageConfig) => {
    setEditingLpId(lp.id);
    setLpRelatedSearch('');
    setLpDraft({
      headline: lp.headline,
      subheadline: lp.subheadline,
      slug: lp.slug,
      productId: lp.productId,
      mainImage: lp.mainImage || '',
      relatedCategory: lp.relatedCategory || '',
      relatedProductIds: Array.isArray(lp.relatedProductIds) ? lp.relatedProductIds.slice(0, 8) : [],
      offerPrice: lp.offerPrice,
      regularPrice: lp.regularPrice,
      badgeText: lp.badgeText,
      highlightsText: (lp.highlights || []).join('\n'),
      ctaText: lp.ctaText,
    });
    showToast(`Editing: ${lp.headline}`);
  };

  const openLpCustomizerForConfig = (lp: LandingPageConfig) => {
    setCustomizingLp({ config: lp, isAutoNew: false });
  };

  const openLpCustomizerForProduct = (prod: Product) => {
    const existing = landingPages.find((lp) => lp.productId === prod.id && lp.active !== false);
    if (existing) {
      setCustomizingLp({ config: existing, isAutoNew: false });
      return;
    }
    const autoDraft = buildAutoLandingPageForProduct(prod);
    const sameCatRelated = products
      .filter((item) => item.id !== prod.id && item.category === prod.category)
      .slice(0, 4)
      .map((item) => item.id);
    const docId = `lp-${prod.id}`.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 120);
    setCustomizingLp({
      config: {
        ...autoDraft,
        id: docId,
        slug: ensureUniqueLandingSlug(autoDraft.slug, landingPages),
        relatedProductIds: sameCatRelated.length > 0 ? sameCatRelated : undefined,
      },
      isAutoNew: true,
    });
  };

  const handleSaveCustomizedLp = async (
    finalConfig: LandingPageConfig,
    syncSizesToProduct: boolean
  ) => {
    setSavingCustomLp(true);
    try {
      const otherPages = landingPages.filter((lp) => lp.id !== finalConfig.id);
      const uniqueSlug = ensureUniqueLandingSlug(
        finalConfig.slug || finalConfig.headline,
        otherPages,
        finalConfig.id
      );
      const cleaned: LandingPageConfig = {
        ...finalConfig,
        slug: uniqueSlug,
        active: true,
      };
      const exists = landingPages.some((lp) => lp.id === cleaned.id);
      const nextPages = exists
        ? landingPages.map((lp) => (lp.id === cleaned.id ? cleaned : lp))
        : [cleaned, ...landingPages];

      const status = await saveLandingPagesAsync(nextPages, authToken);

      if (syncSizesToProduct && cleaned.productId) {
        const linked = products.find((p) => p.id === cleaned.productId);
        if (linked) {
          const updatedProd: Product = {
            ...linked,
            variants:
              Array.isArray(cleaned.customVariants) && cleaned.customVariants.length > 0
                ? cleaned.customVariants
                : undefined,
          };
          await upsertProductOnServer(updatedProd, authToken);
        }
      }

      setCustomizingLp(null);
      showToast(
        status.cloudSynced || status.serverSynced
          ? `কাস্টমাইজ করা ল্যান্ডিং পেজ LIVE সেভ হয়েছে! /?lp=${uniqueSlug}`
          : 'লোকালি সেভ হয়েছে — সব ডিভাইসে সিঙ্ক করতে Live Cloud সংযোগ দিন।'
      );
    } finally {
      setSavingCustomLp(false);
    }
  };

  const handleCreateLandingPage = async (e: FormEvent) => {
    e.preventDefault();
    if (!lpDraft.headline.trim()) return;
    const otherPages = editingLpId
      ? landingPages.filter((x) => x.id !== editingLpId)
      : landingPages;
    const uniqueSlug = ensureUniqueLandingSlug(
      lpDraft.slug.trim() || lpDraft.headline.trim(),
      otherPages
    );
    const cleanRelatedIds = lpDraft.relatedProductIds
      .filter((id) => id && id !== lpDraft.productId)
      .slice(0, 8);
    const highlights = lpDraft.highlightsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    if (editingLpId) {
      const updatedList = landingPages.map((existing) =>
        existing.id === editingLpId
          ? {
              ...existing,
              slug: uniqueSlug,
              headline: lpDraft.headline.trim(),
              subheadline:
                lpDraft.subheadline.trim() ||
                'ORDER WITH ZERO ADVANCE PAYMENT — CASH ON DELIVERY.',
              productId: lpDraft.productId || products[0]?.id || '',
              mainImage: lpDraft.mainImage.trim() || undefined,
              relatedCategory: lpDraft.relatedCategory.trim() || undefined,
              relatedProductIds: cleanRelatedIds.length > 0 ? cleanRelatedIds : undefined,
              offerPrice: Math.max(0, Number(lpDraft.offerPrice) || 0),
              regularPrice: Math.max(0, Number(lpDraft.regularPrice) || 0),
              badgeText: lpDraft.badgeText.trim() || 'SPECIAL OFFER',
              highlights,
              ctaText: lpDraft.ctaText.trim() || 'ORDER NOW',
            }
          : existing
      );
      resetLpDraft();
      const status = await saveLandingPagesAsync(updatedList, authToken);
      showToast(
        status.cloudSynced || status.serverSynced
          ? `Updated LIVE everywhere! Link: /?lp=${uniqueSlug}`
          : `Saved locally — connect Live Cloud to sync all devices!`
      );
      return;
    }

    const created: LandingPageConfig = {
      id: `lp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      slug: uniqueSlug,
      headline: lpDraft.headline.trim(),
      subheadline: lpDraft.subheadline.trim() || 'ORDER WITH ZERO ADVANCE PAYMENT — CASH ON DELIVERY.',
      productId: lpDraft.productId || products[0]?.id || '',
      mainImage: lpDraft.mainImage.trim() || undefined,
      relatedCategory: lpDraft.relatedCategory.trim() || undefined,
      relatedProductIds: cleanRelatedIds.length > 0 ? cleanRelatedIds : undefined,
      offerPrice: Math.max(0, Number(lpDraft.offerPrice) || 0),
      regularPrice: Math.max(0, Number(lpDraft.regularPrice) || 0),
      badgeText: lpDraft.badgeText.trim() || 'SPECIAL OFFER',
      highlights,
      ctaText: lpDraft.ctaText.trim() || 'ORDER NOW',
      active: true,
      createdAt: new Date().toISOString(),
    };
    resetLpDraft();
    setLpPage(1);
    const status = await saveLandingPagesAsync([created, ...landingPages], authToken);
    showToast(
      status.cloudSynced || status.serverSynced
        ? `Published LIVE everywhere! Link: /?lp=${uniqueSlug}`
        : `Saved locally — connect Live Cloud to sync all devices!`
    );
  };

  // --- Full Backup Restore ---
  const handleRestoreBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await restoreFullStoreBackup(file, authToken);
      setSettingsDraft(getSiteSettings());
      setCategoriesDraft(getCategories());
      setOffersDraft(getSpecialOffers());
      showToast(
        res.cloudSynced
          ? 'Full store backup restored LIVE to all devices!'
          : 'Backup restored locally — connect Live Cloud to sync all devices!'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid backup file.');
    }
    e.target.value = '';
  };

  const selectSection = (s: AdminSection) => {
    navigateToSection(s);
  };

  const SIDEBAR_ITEMS: { label: string; target: AdminSection; icon: typeof Gauge; isPrimary?: boolean; isMessages?: boolean }[] = [
    { label: 'MAIN DASHBOARD', target: 'overview', icon: Gauge },
    { label: 'PRODUCTS', target: 'products', icon: Package },
    { label: 'MONETIZE SETUP', target: 'monetize', icon: DollarSign },
    { label: 'CATEGORY SETUP', target: 'categories', icon: FolderKanban },
    { label: 'SLIDER GALLERY', target: 'sliders', icon: Layers },
    { label: 'THEME & LAYOUT', target: 'theme', icon: Palette },
    { label: 'SETTING & VERIFY', target: 'verify', icon: Sliders },
    { label: 'TRACKING', target: 'tracking', icon: Activity },
    { label: 'DATABASE', target: 'database', icon: Database },
    { label: 'MESSAGE', target: 'messages', icon: MessageSquare, isMessages: true },
    { label: 'E-COMMERCE', target: 'orders', icon: ShoppingBag, isPrimary: true },
  ];

  const NUMBERED_TABS: { id: AdminSection; label: string }[] = [
    { id: 'products', label: '1. PRODUCTS' },
    { id: 'orders', label: '2. ORDERS' },
    { id: 'categories', label: '3. CATEGORIES' },
    { id: 'verify', label: '4. SETTINGS' },
    { id: 'landing', label: '5. LANDING PAGES' },
    { id: 'messages', label: '6. MESSAGE' },
  ];

  const pendingOrdersCount = orders.filter((o) => o.status === 'Pending').length;
  const hasNewOrders = pendingOrdersCount > 0;
  const unreadMessagesCount = paymentMessages.filter((m) => m.status !== 'Verified').length;

  const totalRevenue = orders
    .filter((o) => o.status !== 'Canceled')
    .reduce((sum, o) => sum + o.total, 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#F8FAFC] flex overflow-hidden no-print"
      role="dialog"
      aria-modal="true"
      aria-label="E-Commerce Management Admin Panel"
    >
      {/* Left Emerald-Teal Sidebar matching screenshot */}
      <aside
        className={`${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:translate-x-0 fixed lg:static inset-y-0 left-0 z-40 w-60 bg-[#007562] text-white flex flex-col transition-transform duration-200 shrink-0 shadow-lg lg:shadow-none`}
      >
        <div className="h-16 px-3.5 flex items-center justify-between gap-2 border-b border-white/10 shrink-0">
          <BrandLogo
            name={settings.siteName}
            logoUrl={settings.logoUrl}
            tagline={settings.tagline}
            variant="light"
            size="sm"
          />
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            className="lg:hidden p-1 text-white/80 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto no-scrollbar px-3 py-2.5 space-y-1">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const isEcommerceGroup =
              item.isPrimary && (section === 'orders' || section === 'landing');
            const active = isEcommerceGroup || (!item.isPrimary && section === item.target);
            const shouldGlow = Boolean(item.isPrimary && hasNewOrders);
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => selectSection(item.target)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xs text-[13px] font-extrabold tracking-wide uppercase transition-colors cursor-pointer ${
                  shouldGlow
                    ? active
                      ? 'bg-[#FEF3C7] text-[#92400E] border-2 border-[#F59E0B] font-black new-order-glow'
                      : 'bg-[#F59E0B] text-[#0F172A] border-2 border-[#FDE68A] font-black new-order-glow'
                    : active
                      ? 'bg-white text-[#007562] font-black shadow-sm'
                      : 'text-white/95 hover:bg-white/15 hover:text-white'
                } ${item.isPrimary ? 'mt-1.5' : ''}`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-[17px] h-[17px] shrink-0" strokeWidth={2.4} />
                  <span className="truncate">{item.label}</span>
                </span>
                {shouldGlow && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-[#DC2626] text-white text-[10px] font-black shrink-0 tabular-nums">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                    {pendingOrdersCount}
                  </span>
                )}
                {item.isMessages && unreadMessagesCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-[#E2136E] text-white text-[10px] font-black shrink-0 tabular-nums">
                    {unreadMessagesCount}
                  </span>
                )}
              </button>
            );
          })}

          <div className="pt-3 pb-1 px-3 text-[11.5px] font-black tracking-wider uppercase text-white/80">
            STORE OVERVIEW
          </div>
          <div className="px-3 py-2 text-[12.5px] font-extrabold uppercase tracking-wide text-white/95 space-y-1.5 border-t border-white/15">
            <button
              type="button"
              onClick={() => selectSection('orders')}
              className={`w-full flex justify-between items-center rounded-xs transition-colors cursor-pointer ${
                hasNewOrders
                  ? 'px-2 py-1.5 -mx-2 bg-[#F59E0B]/25 border border-[#FCD34D] text-[#FEF3C7] new-order-glow'
                  : 'hover:text-white'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {hasNewOrders && (
                  <span className="w-2 h-2 rounded-full bg-[#FDE047] animate-ping shrink-0" />
                )}
                <span>ORDERS</span>
              </span>
              <span className={`font-mono font-black ${hasNewOrders ? 'text-[#FEF08A]' : 'text-white'}`}>
                {orders.length}
                {hasNewOrders ? ` (${pendingOrdersCount} NEW)` : ''}
              </span>
            </button>
            <div className="flex justify-between">
              <span>PRODUCTS</span>
              <span className="font-mono font-black text-white">{products.length}</span>
            </div>
            <div className="flex justify-between">
              <span>COUPONS</span>
              <span className="font-mono font-black text-white">
                {coupons.filter((c) => c.active !== false).length}
              </span>
            </div>
            <div className="flex justify-between">
              <span>REVENUE</span>
              <span className="font-mono font-black text-[#FFE08A]">
                {formatBDT(totalRevenue)}
              </span>
            </div>
          </div>
        </nav>

        <div className="p-3 border-t border-white/15 space-y-2 shrink-0">
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xs text-[13px] font-extrabold uppercase tracking-wide text-white/95 hover:bg-white/15 cursor-pointer"
          >
            <LogOut className="w-4 h-4" strokeWidth={2.3} />
            <span>SIGN OUT</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xs bg-[#005C4D] hover:bg-[#0B3D2E] text-[13px] font-black uppercase tracking-wide text-white cursor-pointer"
          >
            <span>BACK TO STOREFRONT</span>
          </button>
        </div>
      </aside>

      {/* Right Main White Workspace — Ultra-Compact Top Header so Orders Fit Clearly */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-white">
        <header className="px-3 sm:px-5 py-2 border-b border-[#CBD5E1] bg-white shrink-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                aria-label="Open menu"
                className="lg:hidden p-1.5 border border-[#94A3B8] rounded-xs text-[#0F172A] cursor-pointer"
              >
                <Menu className="w-4 h-4" strokeWidth={2.4} />
              </button>
              <button
                type="button"
                onClick={handleHeaderBackClick}
                aria-label={stackDepth > 1 ? 'Go back to previous section' : 'Exit Admin Panel'}
                title={stackDepth > 1 ? 'আগের পেজে যান' : 'অ্যাডমিন প্যানেল থেকে বের হন'}
                className="p-1.5 border border-[#94A3B8] rounded-xs bg-white text-[#0F172A] hover:bg-[#007562] hover:text-white hover:border-[#007562] cursor-pointer transition-colors shrink-0 inline-flex items-center gap-1 text-[11px] font-extrabold"
              >
                <ArrowLeft className="w-4 h-4" strokeWidth={2.4} />
                <span className="hidden sm:inline">{stackDepth > 1 ? 'BACK' : 'EXIT'}</span>
              </button>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-black text-[#0F172A] leading-none truncate uppercase">
                  E-COMMERCE MANAGEMENT
                </h1>
                <p className="hidden sm:block text-[10px] font-bold text-[#64748B] mt-0.5 truncate uppercase">
                  PRODUCTS · ORDERS · CATEGORIES · SETTINGS · UNLIMITED FUNNELS
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 overflow-x-auto order-3 lg:order-2 w-full lg:w-auto pt-1.5 lg:pt-0">
              {NUMBERED_TABS.map((tab) => {
                const active = section === tab.id;
                const glowOrdersTab = tab.id === 'orders' && hasNewOrders;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => navigateToSection(tab.id)}
                    className={`px-2.5 py-1.5 text-[11px] font-extrabold uppercase rounded-xs border transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                      glowOrdersTab
                        ? active
                          ? 'border-[#D97706] bg-[#F59E0B] text-[#0F172A] new-order-glow'
                          : 'border-[#F59E0B] bg-[#FEF3C7] text-[#92400E] new-order-glow'
                        : active
                          ? 'border-[#007562] bg-[#007562] text-white'
                          : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#334155] hover:text-[#0F172A] hover:border-[#007562]'
                    }`}
                  >
                    {glowOrdersTab && (
                      <span className="w-2 h-2 rounded-full bg-[#DC2626] animate-ping shrink-0" />
                    )}
                    <span>{tab.label}</span>
                    {glowOrdersTab && (
                      <span className="px-1 bg-[#DC2626] text-white rounded-xs text-[10px] font-black tabular-nums">
                        {pendingOrdersCount}
                      </span>
                    )}
                    {tab.id === 'messages' && unreadMessagesCount > 0 && (
                      <span className="px-1.5 bg-[#E2136E] text-white rounded-xs text-[10px] font-black tabular-nums">
                        {unreadMessagesCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 order-2 lg:order-3 shrink-0">
              <button
                type="button"
                onClick={() => void runAdminLiveRefresh(false)}
                title="Refresh orders & tracking now (auto-refreshes every 2 minutes)"
                className="inline-flex items-center gap-1.5 h-8 px-2 border border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#007562] hover:text-[#007562] text-[#0F172A] rounded-xs text-[10.5px] font-extrabold cursor-pointer tabular-nums"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRefreshingAdmin ? 'animate-spin text-[#007562]' : ''}`}
                />
                <span className="hidden sm:inline">
                  {autoRefreshEnabled
                    ? `${Math.floor(autoRefreshLeft / 60)}:${String(autoRefreshLeft % 60).padStart(2, '0')}`
                    : 'REFRESH'}
                </span>
              </button>
              <label
                title="Auto refresh every 2 minutes"
                className="hidden sm:inline-flex items-center gap-1 h-8 px-2 border border-[#CBD5E1] bg-white rounded-xs text-[10px] font-extrabold text-[#334155] cursor-pointer select-none"
              >
                <input
                  type="checkbox"
                  checked={autoRefreshEnabled}
                  onChange={(e) => {
                    setAutoRefreshEnabled(e.target.checked);
                    if (e.target.checked) setAutoRefreshLeft(AUTO_REFRESH_INTERVAL_SEC);
                  }}
                  className="w-3.5 h-3.5 accent-[#007562]"
                />
                <span>2M AUTO</span>
              </label>
              <button
                type="button"
                onClick={() => void (firebaseAdminConnected ? handleSyncAllToFirebase() : handleToggleFirebaseCloud())}
                disabled={syncingFirebase}
                title={
                  firebaseAdminConnected
                    ? `Firebase Admin authenticated (${firebaseUser?.email}). Each global change must still be confirmed by Firestore.`
                    : hasServerSession
                      ? 'Server session active. Cross-device publishing still requires a confirmed shared-cloud save.'
                      : 'Connect the verified Firebase Admin account for shared-cloud publishing'
                }
                className={`inline-flex items-center gap-1 h-8 px-2 border rounded-xs text-[10px] font-extrabold cursor-pointer shrink-0 ${
                  liveSyncReady
                    ? 'border-[#007562] bg-[#E8FAF0] text-[#005C4D]'
                    : 'border-[#F59E0B] bg-[#FEF3C7] text-[#92400E]'
                }`}
              >
                <Cloud className={`w-3.5 h-3.5 ${syncingFirebase ? 'animate-pulse' : ''}`} />
                <span className="hidden md:inline">
                  {syncingFirebase
                    ? 'SYNCING...'
                    : firebaseAdminConnected
                      ? 'FIREBASE AUTH'
                      : hasServerSession
                        ? 'LIVE SYNC'
                        : 'CONNECT DB'}
                </span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close dashboard"
                className="p-1.5 border border-[#94A3B8] rounded-xs bg-white text-[#0F172A] hover:bg-[#0F172A] hover:text-white cursor-pointer transition-colors shrink-0"
              >
                <X className="w-4 h-4" strokeWidth={2.5} />
              </button>
            </div>
          </div>
        </header>

        {!firebaseAdminConnected && (
          <div className="bg-[#FEF3C7] border-b border-[#F59E0B] text-[#78350F] px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs font-extrabold shrink-0">
            <span className="leading-snug">
              {hasServerSession
                ? '⚠️ গ্লোবাল লাইভ ক্লাউড কানেক্টেড নয় — সব ব্রাউজার, মোবাইল ও ডোমেইনে সেকেন্ডে আপডেট পাঠাতে একবার কানেক্ট করুন।'
                : '⚠️ এই হোস্টিংয়ে ব্যাকএন্ড সার্ভার চালু নেই — এখন পরিবর্তনগুলো শুধু এই ব্রাউজারে সেভ হচ্ছে। সব ডিভাইস ও ব্রাউজারে সাথে সাথে আপডেট দেখাতে কানেক্ট করুন।'}
            </span>
            <button
              type="button"
              onClick={() => void handleToggleFirebaseCloud()}
              disabled={syncingFirebase}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#B45309] hover:bg-[#92400E] text-white rounded-xs text-[11px] font-black cursor-pointer shrink-0 disabled:opacity-60"
            >
              <Cloud className={`w-3.5 h-3.5 ${syncingFirebase ? 'animate-pulse' : ''}`} />
              <span>{syncingFirebase ? 'SYNCING ALL...' : 'CONNECT & SYNC LIVE CLOUD'}</span>
            </button>
          </div>
        )}

        {toast && !/quota\s*limit\s*exceeded|quota\s*exceeded|enable\s*billing|resource[-_ ]exhausted/i.test(toast) && (() => {
          const isWarning = /THIS browser only|locally|failed|error|connect Live Cloud|LOGIN TO LIVE/i.test(
            toast
          );
          return (
            <div
              className={`px-4 py-1.5 text-xs font-extrabold flex items-center justify-center gap-2 shrink-0 ${
                isWarning ? 'bg-[#B45309] text-white' : 'bg-[#007562] text-white'
              }`}
            >
              <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={3} />
              <span>{toast}</span>
            </div>
          );
        })()}

        <main className="admin-crisp flex-1 overflow-y-auto overscroll-contain bg-[#E2E8F0] p-1.5 sm:p-2">
          <div className="w-full">
            {/* Main Dashboard Analytics */}
            {section === 'overview' && (
              <AdminOverviewPanel
                orders={orders}
                products={products}
                onGoToSection={(s) => navigateToSection(s as AdminSection)}
              />
            )}

            {/* Orders Management Table — compact, full height without redundant header bar */}
            {section === 'orders' && (
              <OrdersManagementView
                authToken={authToken}
                firebaseAdminConnected={firebaseAdminConnected}
                ordersLoading={!ordersSyncReady && (firebaseAdminConnected || hasServerToken)}
                orders={orders}
                products={products}
                settings={settings}
                onOpenInvoice={onOpenInvoice}
                onToast={showToast}
              />
            )}

            {/* bKash Payment Verification Messages */}
            {section === 'messages' && (
              <PaymentMessagesView
                messages={paymentMessages}
                firebaseAdminConnected={firebaseAdminConnected}
                onRefresh={
                  firebaseAdminConnected
                    ? async () => {
                        const latest = await fetchPaymentMessagesFromFirestore();
                        applyAuthoritativePaymentMessages(latest);
                      }
                    : undefined
                }
                onToast={showToast}
              />
            )}

            {/* Landing Page Visitor / Order / Exit Tracking */}
            {section === 'tracking' && (
              <TrackingDashboardView
                authToken={authToken}
                landingPages={landingPages}
                onToast={showToast}
              />
            )}

            {/* Firebase Live Database Monitor, Quota & GitHub Backup */}
            {section === 'database' && (
              <DatabaseStatusView
                syncing={syncingFirebase}
                firebaseAdminConnected={firebaseAdminConnected}
                adminEmail={firebaseUser?.email || adminUsername || undefined}
                products={products}
                orders={orders}
                landingPages={landingPages}
                categories={categories}
                coupons={coupons}
                paymentMessages={paymentMessages}
                settings={settings}
                offers={offers}
                onSyncAll={pushAllDataNow}
                onToast={showToast}
              />
            )}

            {/* 1. Products — Clean Bilingual Product Record Form matching user screenshot */}
            {section === 'products' && (
              <div className="space-y-5">
                <form
                  ref={prodFormRef}
                  onSubmit={handleSaveProduct}
                  className="bg-[#FAF8F3] border-2 border-[#0F172A] shadow-sm overflow-hidden scroll-mt-4"
                >
                  {/* Deep Maroon Header Strip */}
                  <div className="bg-[#8B1E2D] text-white px-4 sm:px-5 py-2.5 flex items-center justify-between gap-2">
                    <div className="text-xs sm:text-sm font-black tracking-wide flex items-center gap-2">
                      <Plus className="w-4 h-4 shrink-0" strokeWidth={3} />
                      <span>
                        {editingProdId
                          ? 'EDIT PRODUCT RECORD (পণ্য সম্পাদনা)'
                          : 'DEFINE NEW PRODUCT RECORD (নতুন পণ্য বিবরণ)'}
                      </span>
                    </div>
                    {editingProdId && (
                      <button
                        type="button"
                        onClick={resetProdForm}
                        className="text-[11px] font-black bg-white/15 hover:bg-white/25 px-2.5 py-1 rounded-xs cursor-pointer"
                      >
                        + NEW PRODUCT
                      </button>
                    )}
                  </div>

                  <div className="p-4 sm:p-6 space-y-4">
                    {aiDescError && (
                      <div className="bg-[#FCF0F1] border-l-4 border-[#8B1E2D] text-[#1D2327] text-xs font-bold p-2.5">
                        {aiDescError}
                      </div>
                    )}

                    {/* Row 1: Product Name + Category + Subcategory */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-[11px] sm:text-xs font-black text-[#0F172A] mb-1.5">
                          PRODUCT NAME (পণ্যের নাম) *
                        </label>
                        <input
                          type="text"
                          required
                          value={prodDraft.name}
                          onChange={(e) => setProdDraft((p) => ({ ...p, name: e.target.value }))}
                          placeholder="যেমন: প্রিমিয়াম কটন হুডি / Premium Cotton Hoodie"
                          className="normal-case w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-bold text-[#0F172A] placeholder:text-[#6B7280] focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] sm:text-xs font-black text-[#0F172A] mb-1.5">
                          CATEGORY (ক্যাটাগরি)
                        </label>
                        <select
                          value={prodDraft.category}
                          onChange={(e) => {
                            const nextSlug = e.target.value;
                            const nextCat = categories.find(
                              (c) =>
                                c.slug.trim().toLowerCase() === nextSlug.trim().toLowerCase() ||
                                c.name.trim().toLowerCase() === nextSlug.trim().toLowerCase()
                            );
                            const nextSubs = Array.isArray(nextCat?.subcategories)
                              ? nextCat.subcategories
                              : [];
                            setProdDraft((p) => ({
                              ...p,
                              category: nextSlug,
                              subcategory: nextSubs.includes(p.subcategory) ? p.subcategory : '',
                            }));
                          }}
                          className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-bold text-[#0F172A] focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
                        >
                          {prodDraft.category &&
                            !categories.some(
                              (c) =>
                                c.slug.trim().toLowerCase() === prodDraft.category.trim().toLowerCase() ||
                                c.name.trim().toLowerCase() === prodDraft.category.trim().toLowerCase()
                            ) && (
                              <option value={prodDraft.category}>{prodDraft.category}</option>
                            )}
                          {categories.map((c) => (
                            <option key={c.id} value={c.slug}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] sm:text-xs font-black text-[#0F172A] mb-1.5">
                          SUBCATEGORY (সাব-ক্যাটাগরি)
                        </label>
                        {(() => {
                          const selectedCat =
                            categories.find(
                              (c) =>
                                c.slug.trim().toLowerCase() === prodDraft.category.trim().toLowerCase() ||
                                c.name.trim().toLowerCase() === prodDraft.category.trim().toLowerCase()
                            ) || categories[0];
                          const baseSubs = Array.isArray(selectedCat?.subcategories)
                            ? selectedCat.subcategories
                            : [];
                          const hasCustomExistingSub =
                            Boolean(prodDraft.subcategory.trim()) &&
                            !baseSubs.some(
                              (sub) =>
                                sub.trim().toLowerCase() === prodDraft.subcategory.trim().toLowerCase()
                            );
                          const availableSubs = hasCustomExistingSub
                            ? [prodDraft.subcategory.trim(), ...baseSubs]
                            : baseSubs;
                          return (
                            <select
                              value={prodDraft.subcategory}
                              onChange={(e) =>
                                setProdDraft((p) => ({ ...p, subcategory: e.target.value }))
                              }
                              disabled={availableSubs.length === 0}
                              className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-bold text-[#0F172A] focus:bg-white focus:border-[#007562] focus:outline-none disabled:opacity-60"
                            >
                              {availableSubs.length === 0 ? (
                                <option value="">সাব-ক্যাটাগরি নেই</option>
                              ) : (
                                <>
                                  <option value="">— সাব-ক্যাটাগরি সিলেক্ট করুন —</option>
                                  {availableSubs.map((sub) => (
                                    <option key={sub} value={sub}>
                                      {sub}
                                    </option>
                                  ))}
                                </>
                              )}
                            </select>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Row 2: Unit + SKU + Optional Post ID (Reselling) */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-[11px] sm:text-xs font-black text-[#0F172A] mb-1.5">
                          UNIT (একক)
                        </label>
                        <input
                          type="text"
                          value={prodDraft.unit}
                          onChange={(e) => setProdDraft((p) => ({ ...p, unit: e.target.value }))}
                          placeholder="E.G. 1 KG, 1 PCS, 500 GM"
                          className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-bold text-[#0F172A] placeholder:text-[#6B7280] focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] sm:text-xs font-black text-[#0F172A] mb-1.5">
                          SKU (কোড)
                        </label>
                        {(() => {
                          const typedSku = prodDraft.sku.trim().toLowerCase();
                          const dup = typedSku
                            ? products.find(
                                (p) =>
                                  p.id !== editingProdId &&
                                  (p.sku || '').trim().toLowerCase() === typedSku
                              )
                            : undefined;
                          return (
                            <>
                              <input
                                type="text"
                                value={prodDraft.sku}
                                onChange={(e) => {
                                  setProdDraft((p) => ({ ...p, sku: e.target.value }));
                                  if (aiDescError && aiDescError.includes('SKU')) {
                                    setAiDescError('');
                                  }
                                }}
                                placeholder="E.G. 35226"
                                className={`w-full h-10 px-3 border text-xs sm:text-sm font-bold font-mono text-[#0F172A] placeholder:text-[#6B7280] focus:bg-white focus:outline-none ${
                                  dup
                                    ? 'bg-red-50 border-red-600 focus:border-red-600'
                                    : 'bg-[#E5E7EB] border-[#0F172A] focus:border-[#007562]'
                                }`}
                              />
                              {dup && (
                                <p className="mt-1 text-[10.5px] font-bold text-red-600">
                                  এই SKU দিয়ে আগেই &ldquo;{dup.name}&rdquo; আছে!
                                </p>
                              )}
                            </>
                          );
                        })()}
                      </div>
                      <div>
                        <label className="block text-[11px] sm:text-xs font-black text-[#0F172A] mb-1.5">
                          POST ID (ঐচ্ছিক - রিসেলিং)
                        </label>
                        <input
                          type="text"
                          value={prodDraft.postId}
                          onChange={(e) => setProdDraft((p) => ({ ...p, postId: e.target.value }))}
                          placeholder="E.G. 1793991266 (BLANK = HIDE)"
                          className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-bold font-mono text-[#0F172A] placeholder:text-[#6B7280] focus:bg-white focus:border-[#007562] focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Main Split: Left Inputs (8 cols) + Right Dashed Live Stamp Preview (4 cols) */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch pt-1">
                      <div className="lg:col-span-8 space-y-4">
                        {/* Price / Before Discount / Stock Density */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                          <div>
                            <label className="block text-[11px] sm:text-xs font-black text-[#0F172A] mb-1.5">
                              SELLING PRICE - ৳ (বিক্রয় মূল্য) *
                            </label>
                            <input
                              type="number"
                              required
                              min={0}
                              value={prodDraft.sellingPrice}
                              onChange={(e) =>
                                setProdDraft((p) => ({ ...p, sellingPrice: e.target.value }))
                              }
                              placeholder="E.G. 699"
                              className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-black text-[#0F172A] tabular-nums focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] sm:text-xs font-black text-[#0F172A] mb-1.5">
                              BEFORE DISCOUNT - ৳ (পূর্বমূল্য)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={prodDraft.beforeDiscountPrice}
                              onChange={(e) =>
                                setProdDraft((p) => ({
                                  ...p,
                                  beforeDiscountPrice: e.target.value,
                                }))
                              }
                              placeholder="E.G. 1000"
                              className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-bold text-[#0F172A] tabular-nums focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] sm:text-xs font-black text-[#0F172A] mb-1.5">
                              STOCK DENSITY (স্টক পরিমাণ)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={prodDraft.stock}
                              onChange={(e) =>
                                setProdDraft((p) => ({ ...p, stock: e.target.value }))
                              }
                              className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-black text-[#0F172A] tabular-nums focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
                            />
                          </div>
                        </div>

                        {/* Per-Product Custom Delivery Charge Tick-Mark Toggle */}
                        <div className="space-y-2.5">
                          <label className="inline-flex items-center gap-2 px-3 py-2 bg-[#F8FAFC] border border-[#0F172A] rounded-xs cursor-pointer select-none hover:bg-[#ECFDF5] transition-colors">
                            <input
                              type="checkbox"
                              checked={enableCustomDelivery}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setEnableCustomDelivery(checked);
                                if (!checked) {
                                  setProdDraft((p) => ({
                                    ...p,
                                    dhakaDeliveryCharge: '',
                                    outsideDeliveryCharge: '',
                                  }));
                                }
                              }}
                              className="w-4 h-4 accent-[#007562] cursor-pointer"
                            />
                            <span className="text-[11px] sm:text-xs font-black text-[#0F172A]">
                              কাস্টম ডেলিভারি চার্জ সেট করুন (টিক দিলে ইনপুট বক্স দেখাবে)
                            </span>
                          </label>

                          {enableCustomDelivery && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-0.5">
                              <div>
                                <label className="block text-[11px] sm:text-xs font-black text-[#0F172A] mb-1.5">
                                  DELIVERY CHARGE DHAKA - ৳ (ঢাকার ভিতরে)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={prodDraft.dhakaDeliveryCharge}
                                  onChange={(e) =>
                                    setProdDraft((p) => ({
                                      ...p,
                                      dhakaDeliveryCharge: e.target.value,
                                    }))
                                  }
                                  placeholder={`DEFAULT: ৳${settings.dhakaDeliveryCharge} (0 = FREE)`}
                                  className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-bold text-[#0F172A] tabular-nums focus:bg-white focus:border-[#007562] focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] sm:text-xs font-black text-[#0F172A] mb-1.5">
                                  DELIVERY CHARGE OUTSIDE - ৳ (ঢাকার বাইরে)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={prodDraft.outsideDeliveryCharge}
                                  onChange={(e) =>
                                    setProdDraft((p) => ({
                                      ...p,
                                      outsideDeliveryCharge: e.target.value,
                                    }))
                                  }
                                  placeholder={`DEFAULT: ৳${settings.outsideDeliveryCharge} (0 = FREE)`}
                                  className="w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-bold text-[#0F172A] tabular-nums focus:bg-white focus:border-[#007562] focus:outline-none"
                                />
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Product Photo URL + Browse */}
                        <div>
                          <label className="block text-[11px] sm:text-xs font-black text-[#0F172A] mb-1.5">
                            PRODUCT PHOTO (পণ্যের ছবি)
                          </label>
                          <div className="flex items-stretch gap-2">
                            <input
                              type="text"
                              value={prodDraft.image}
                              onChange={(e) =>
                                setProdDraft((p) => ({ ...p, image: e.target.value }))
                              }
                              placeholder="PASTE IMAGE URL HERE..."
                              className="flex-1 min-w-0 h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-semibold text-[#0F172A] placeholder:text-[#6B7280] focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
                            />
                            <label className="h-10 px-5 bg-[#E5E7EB] hover:bg-[#0F172A] hover:text-white border-2 border-[#0F172A] text-[#0F172A] text-xs font-black inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors">
                              <span>BROWSE</span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={handleProductImageUpload}
                                className="hidden"
                              />
                            </label>
                          </div>
                        </div>

                        {/* Bulk Add Same Product in Different Colors (Each shows as its own SEPARATE card!) */}
                        {!editingProdId && (
                          <div className="border-2 border-dashed border-[#007562] bg-[#ECFDF5]/60 rounded-xs p-3 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="text-[11px] sm:text-xs font-black text-[#065F46]">
                                একই পণ্যের অন্য কালার যোগ করুন (আলাদা আলাদা কার্ডে দেখাবে)
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <label className="px-2.5 py-1 bg-[#007562] hover:bg-[#005C4D] text-white text-[10.5px] font-black rounded-xs cursor-pointer transition-colors">
                                  <span>+ একসাথে অনেক ছবি</span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    multiple
                                    onChange={(e) => void handleBulkColorImagesUpload(e)}
                                    className="hidden"
                                  />
                                </label>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExtraColors((prev) => [
                                      ...prev,
                                      {
                                        id: `clr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                                        colorLabel: '',
                                        image: '',
                                      },
                                    ])
                                  }
                                  className="px-2.5 py-1 bg-white hover:bg-[#0F172A] hover:text-white border border-[#0F172A] text-[#0F172A] text-[10.5px] font-black rounded-xs cursor-pointer transition-colors"
                                >
                                  + আরও কালার রো
                                </button>
                              </div>
                            </div>

                            {extraColors.length === 0 ? (
                              <p className="text-[10.5px] font-semibold text-[#065F46]/90">
                                দাম, সাইজ, বিবরণ সব একই রেখে শুধু ছবি/কালার আলাদা করে একসাথে অনেকগুলো আলাদা প্রোডাক্ট কার্ড তৈরি করতে উপরের বাটনে ক্লিক করুন।
                              </p>
                            ) : (
                              <div className="space-y-2">
                                {extraColors.map((row, idx) => (
                                  <div
                                    key={row.id}
                                    className="bg-white border border-[#0F172A]/40 rounded-xs p-2 flex flex-col sm:flex-row sm:items-center gap-2"
                                  >
                                    <div className="w-11 h-11 shrink-0 border border-[#CBD5E1] bg-gray-50 flex items-center justify-center overflow-hidden rounded-xs">
                                      {row.image ? (
                                        <SafeImage
                                          src={row.image}
                                          alt={row.colorLabel || `Color ${idx + 2}`}
                                          className="w-full h-full object-contain"
                                        />
                                      ) : (
                                        <ImageIcon className="w-4 h-4 text-gray-400" />
                                      )}
                                    </div>
                                    <input
                                      type="text"
                                      value={row.colorLabel}
                                      onChange={(e) =>
                                        setExtraColors((prev) =>
                                          prev.map((item) =>
                                            item.id === row.id
                                              ? { ...item, colorLabel: e.target.value }
                                              : item
                                          )
                                        )
                                      }
                                      placeholder="কালার নাম (ঐচ্ছিক, যেমন: Red / কালো)"
                                      className="normal-case sm:w-44 h-9 px-2.5 bg-[#F8FAFC] border border-[#94A3B8] text-xs font-bold text-[#0F172A] focus:outline-none focus:border-[#007562]"
                                    />
                                    <input
                                      type="text"
                                      value={row.image}
                                      onChange={(e) =>
                                        setExtraColors((prev) =>
                                          prev.map((item) =>
                                            item.id === row.id
                                              ? { ...item, image: e.target.value }
                                              : item
                                          )
                                        )
                                      }
                                      placeholder="ছবির লিংক পেস্ট করুন..."
                                      className="normal-case flex-1 min-w-0 h-9 px-2.5 bg-[#F8FAFC] border border-[#94A3B8] text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#007562]"
                                    />
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <label className="h-9 px-2.5 bg-[#E2E8F0] hover:bg-[#0F172A] hover:text-white border border-[#0F172A] text-[10.5px] font-black inline-flex items-center justify-center cursor-pointer transition-colors">
                                        <span>BROWSE</span>
                                        <input
                                          type="file"
                                          accept="image/*"
                                          onChange={(e) => void handleExtraColorImageUpload(row.id, e)}
                                          className="hidden"
                                        />
                                      </label>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExtraColors((prev) =>
                                            prev.filter((item) => item.id !== row.id)
                                          )
                                        }
                                        aria-label="Remove color"
                                        className="w-9 h-9 bg-[#FEF2F2] hover:bg-[#DC2626] text-[#B91C1C] hover:text-white border border-[#EF4444] flex items-center justify-center cursor-pointer transition-colors"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                                <p className="text-[10.5px] font-black text-[#007562]">
                                  মোট আলাদা কার্ড তৈরি হবে:{' '}
                                  {1 + extraColors.filter((r) => r.image.trim().length > 0).length} টি
                                </p>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Description */}
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <label className="block text-[11px] sm:text-xs font-black text-[#0F172A]">
                              DESCRIPTION (সংক্ষিপ্ত বিবরণ)
                            </label>
                            <button
                              type="button"
                              disabled={aiDescLoading}
                              onClick={handleGenerateAiDescription}
                              className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#007562] hover:bg-[#005C4D] text-white text-[10px] font-bold disabled:opacity-50 cursor-pointer"
                            >
                              <Wand2 className="w-3 h-3" />
                              <span>{aiDescLoading ? 'WRITING...' : 'AI WRITE'}</span>
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={prodDraft.description}
                            onChange={(e) =>
                              setProdDraft((p) => ({ ...p, description: e.target.value }))
                            }
                            placeholder="বাংলায় বা ইংরেজিতে পণ্যের বিবরণ লিখুন / Write details in Bangla or English..."
                            className="normal-case w-full px-3 py-2 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-semibold text-[#0F172A] placeholder:text-[#6B7280] focus:bg-white focus:border-[#8B1E2D] focus:outline-none resize-y"
                          />
                        </div>

                        {/* Product Sizes: Checkmark Quick-Select + Comma-Separated Custom Input */}
                        {(() => {
                          const quickSizes = [
                            'S',
                            'M',
                            'L',
                            'XL',
                            'XXL',
                            '3XL',
                            '28',
                            '30',
                            '32',
                            '34',
                            '36',
                            '38',
                            '40',
                            '42',
                            '44',
                            'FREE SIZE',
                          ];
                          const parsedSizes = parseProductVariants(prodDraft.variantsText);
                          const selectedLower = new Set(parsedSizes.map((s) => s.toLowerCase()));
                          const toggleSize = (size: string) => {
                            const lower = size.toLowerCase();
                            const nextList = selectedLower.has(lower)
                              ? parsedSizes.filter((s) => s.toLowerCase() !== lower)
                              : [...parsedSizes, size];
                            setProdDraft((p) => ({ ...p, variantsText: nextList.join(', ') }));
                          };
                          return (
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="block text-[11px] sm:text-xs font-black text-[#0F172A]">
                                  PRODUCT SIZES (টিকমার্ক দিয়ে সিলেক্ট করুন বা কমা দিয়ে লিখুন)
                                </label>
                                {parsedSizes.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setProdDraft((p) => ({ ...p, variantsText: '' }))
                                    }
                                    className="text-[10px] font-black text-[#8B1E2D] hover:underline cursor-pointer"
                                  >
                                    CLEAR ALL ({parsedSizes.length})
                                  </button>
                                )}
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                {quickSizes.map((size) => {
                                  const checked = selectedLower.has(size.toLowerCase());
                                  return (
                                    <button
                                      key={size}
                                      type="button"
                                      aria-pressed={checked}
                                      onClick={() => toggleSize(size)}
                                      className={`normal-case inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold border-2 rounded-xs cursor-pointer transition-colors ${
                                        checked
                                          ? 'bg-[#007562] text-white border-[#007562]'
                                          : 'bg-white text-[#0F172A] border-[#94A3B8] hover:border-[#007562]'
                                      }`}
                                    >
                                      <span
                                        className={`w-3.5 h-3.5 rounded-[2px] border flex items-center justify-center shrink-0 ${
                                          checked
                                            ? 'bg-white text-[#007562] border-white'
                                            : 'border-[#64748B] bg-white'
                                        }`}
                                      >
                                        {checked && <Check className="w-2.5 h-2.5" strokeWidth={3.5} />}
                                      </span>
                                      <span>{size}</span>
                                    </button>
                                  );
                                })}
                              </div>

                              <input
                                type="text"
                                value={prodDraft.variantsText}
                                onChange={(e) =>
                                  setProdDraft((p) => ({ ...p, variantsText: e.target.value }))
                                }
                                placeholder="অন্য সাইজ কমা দিয়ে লিখুন, যেমন: S, M, L, XL বা 38, 40, 42"
                                className="normal-case w-full h-10 px-3 bg-[#E5E7EB] border border-[#0F172A] text-xs sm:text-sm font-semibold text-[#0F172A] placeholder:text-[#6B7280] focus:bg-white focus:border-[#8B1E2D] focus:outline-none"
                              />
                              <p className="text-[11px] font-bold text-[#007562]">
                                উপরের বক্সে টিকমার্ক দিয়ে সাইজ বাছাই করুন, অথবা নিজের মতো কমা (,) দিয়ে লিখুন।
                              </p>
                            </div>
                          );
                        })()}
                      </div>

                      {/* Right Column: Live Stamp Preview Dashed Box */}
                      <div className="lg:col-span-4 border-2 border-dashed border-[#0F172A] bg-[#F3EFE6] p-3.5 flex flex-col">
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-black text-[#0F172A] tracking-wide">
                            <Camera className="w-3.5 h-3.5 shrink-0" />
                            <span>LIVE STAMP PREVIEW</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {editingProdId && !prodDraft.image.trim() && (
                              <button
                                type="button"
                                onClick={() => {
                                  const orig = products.find((x) => x.id === editingProdId);
                                  if (orig?.image) {
                                    setProdDraft((p) => ({ ...p, image: orig.image }));
                                  }
                                }}
                                className="text-[10px] font-black text-[#007562] hover:underline cursor-pointer"
                              >
                                আগের ছবি ফিরিয়ে আনুন
                              </button>
                            )}
                            {prodDraft.image.trim() && (
                              <button
                                type="button"
                                onClick={() => setProdDraft((p) => ({ ...p, image: '' }))}
                                className="text-[10px] font-black text-[#8B1E2D] hover:underline cursor-pointer"
                              >
                                CLEAR
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex-1 min-h-[210px] border-2 border-[#0F172A] bg-white p-2 overflow-hidden flex items-center justify-center">
                          {prodDraft.image.trim() ? (
                            <SafeImage
                              src={prodDraft.image}
                              alt="LIVE PRODUCT PREVIEW"
                              className="w-full h-full object-contain max-h-[260px]"
                            />
                          ) : (
                            <div className="text-center px-4 py-6 text-[#374151] space-y-1.5">
                              <ImageIcon className="w-9 h-9 mx-auto opacity-65" strokeWidth={1.7} />
                              <div className="text-[11px] font-black tracking-wide">
                                AWAITING PRODUCT LINK
                              </div>
                              <div className="text-[10.5px] font-semibold text-[#4B5563]">
                                (ছবির প্রিভিউ এখানে লাইভ দেখা যাবে)
                              </div>
                            </div>
                          )}
                        </div>
                        <p className="text-[10px] font-semibold text-[#57534E] text-center mt-2">
                          যেকোনো সাইজের ছবি অটো স্কয়ার ফিট ও হালকা হবে
                        </p>
                      </div>
                    </div>

                    {/* Auto-Generated Landing Page Link + Direct-to-Landing Option */}
                    <div
                      className={`border-2 p-3.5 sm:p-4 space-y-3 transition-colors ${
                        prodDraft.directToLanding
                          ? 'bg-[#ECFDF5] border-[#007562]'
                          : 'bg-[#F8FAFC] border-[#CBD5E1]'
                      }`}
                    >
                      {/* Instant Auto Landing Link (No need to save in Landing Pages tab!) */}
                      <div className="bg-white border border-[#007562]/40 p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-[11px] font-black text-[#007562] tracking-wide">
                            AUTO LANDING PAGE LINK (সেভ করার সাথে সাথেই রেডি)
                          </div>
                          <div className="text-[11px] font-mono font-bold text-[#0F172A] break-all normal-case">
                            {prodDraft.sku.trim()
                              ? getProductAutoLandingUrl(prodDraft.sku.trim())
                              : 'SKU লিখলে বা প্রোডাক্ট সেভ করলে অটো ল্যান্ডিং লিংক তৈরি হবে'}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!prodDraft.sku.trim()}
                          onClick={async () => {
                            if (!prodDraft.sku.trim()) return;
                            try {
                              await navigator.clipboard.writeText(
                                getProductAutoLandingUrl(prodDraft.sku.trim())
                              );
                              setCopiedFormLp(true);
                              showToast('Auto Landing Page Link copied!');
                              setTimeout(() => setCopiedFormLp(false), 1600);
                            } catch {
                              showToast('Could not copy link.');
                            }
                          }}
                          className={`h-8 px-3 shrink-0 text-[10.5px] font-black inline-flex items-center justify-center gap-1.5 border ${
                            prodDraft.sku.trim()
                              ? 'bg-[#007562] hover:bg-[#005C4D] text-white border-[#007562] cursor-pointer'
                              : 'bg-gray-100 text-gray-400 border-gray-300 cursor-not-allowed'
                          }`}
                        >
                          {copiedFormLp ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedFormLp ? 'COPIED!' : 'COPY LANDING'}</span>
                        </button>
                      </div>

                      <label className="flex items-start gap-3 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={Boolean(prodDraft.directToLanding)}
                          onChange={(e) =>
                            setProdDraft((p) => ({
                              ...p,
                              directToLanding: e.target.checked,
                            }))
                          }
                          className="mt-0.5 w-5 h-5 accent-[#007562] shrink-0 cursor-pointer"
                        />
                        <div className="space-y-1 min-w-0">
                          <div className="text-xs sm:text-[13px] font-black text-[#0F172A] leading-snug">
                            ডাইরেক্ট ল্যান্ডিং পেজ মোড (ওয়েবসাইটে ক্লিক করলেও ল্যান্ডিং পেজ খুলবে)
                          </div>
                          <p className="text-[11px] font-semibold text-[#334155] leading-relaxed normal-case">
                            উপরের <strong className="text-[#007562]">AUTO LANDING PAGE LINK</strong> কপি
                            করে Facebook বা যেকোনো জায়গায় দিলে Landing Pages ট্যাবে সেভ না করলেও
                            সরাসরি এই প্রোডাক্টের ল্যান্ডিং পেজ খুলবে এবং Back করলে ওয়েবসাইটে ফিরে
                            আসবে। আর এই টিক দিলে ওয়েবসাইটের Order Now / সাধারণ প্রোডাক্ট লিংকেও
                            সরাসরি ল্যান্ডিং পেজ খুলবে।
                          </p>
                        </div>
                      </label>

                      {lastSavedAutoLp && (
                        <div className="bg-[#DCFCE7] border border-[#16A34A] p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-[11px] font-black text-[#166534]">
                              সেভ হয়েছে: {lastSavedAutoLp.name} (SKU: {lastSavedAutoLp.sku})
                            </div>
                            <div className="text-[10.5px] font-mono font-bold text-[#14532D] break-all normal-case">
                              {lastSavedAutoLp.url}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(lastSavedAutoLp.url);
                                  showToast('Auto Landing Link copied — paste in Facebook!');
                                } catch {
                                  showToast('Could not copy link.');
                                }
                              }}
                              className="h-8 px-3 bg-[#15803D] hover:bg-[#166534] text-white text-[10.5px] font-black inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              <span>COPY LANDING</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setLastSavedAutoLp(null)}
                              className="h-8 w-8 border border-[#16A34A]/50 text-[#166534] hover:bg-white inline-flex items-center justify-center cursor-pointer"
                              aria-label="Close saved link banner"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Action Bar */}
                    <div className="pt-3 border-t border-[#D6D3CD] flex flex-wrap items-center justify-between gap-3">
                      <span className="text-[11px] font-bold text-[#57534E]">
                        সর্বশেষ আপডেট সরাসরি ওয়েবসাইটে লাইভ সেভ হবে।
                      </span>
                      <div className="flex items-center gap-2.5">
                        {editingProdId && (
                          <button
                            type="button"
                            onClick={resetProdForm}
                            className="h-10 px-4 border-2 border-[#0F172A] bg-white hover:bg-gray-100 text-[#0F172A] text-xs font-black cursor-pointer"
                          >
                            CANCEL
                          </button>
                        )}
                        <button
                          type="submit"
                          className="h-10 px-6 bg-[#8B1E2D] hover:bg-[#6E1622] text-white text-xs sm:text-sm font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Plus className="w-4 h-4" strokeWidth={3} />
                          <span>
                            {editingProdId
                              ? 'UPDATE PRODUCT (আপডেট করুন)'
                              : 'ADD PRODUCT (পণ্য যোগ করুন)'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveProductAndCreateLanding}
                          className="h-10 px-4 bg-[#007562] hover:bg-[#005C4D] text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Link2 className="w-4 h-4" />
                          <span>LANDING PAGE</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </form>

                {/* All Products Paginated Table Meta-Box (Zero-Hang for Huge Catalogs) */}
                <WpMetaBox
                  title={`ALL PRODUCTS (${filteredAdminProducts.length})`}
                  noPadding
                  headerRight={
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={prodSearch}
                        onChange={(e) => {
                          setProdSearch(e.target.value);
                          setProdPage(1);
                        }}
                        placeholder="SEARCH SKU / NAME..."
                        className="h-7 w-40 sm:w-52 pl-7 pr-2 border border-[#94A3B8] rounded-xs bg-white text-[11px] font-bold"
                      />
                    </div>
                  }
                >
                  <div className="divide-y divide-[#DCDCDE]">
                    {visibleAdminProducts.map((p) => (
                      <div key={p.id} className="p-2.5 sm:p-3 flex flex-wrap sm:flex-nowrap items-center gap-3 hover:bg-[#F6F7F7]">
                        <div className="w-12 h-12 border border-[#C3C4C7] bg-white p-0.5 overflow-hidden shrink-0 flex items-center justify-center">
                          <SafeImage src={p.image} alt={p.name} className="w-full h-full object-contain" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="text-[13px] font-extrabold text-[#0F172A] truncate">{p.name}</div>
                            {p.directToLanding && (
                              <span className="shrink-0 px-1.5 py-0.5 bg-[#007562] text-white text-[9px] font-black tracking-wide rounded-[2px]">
                                DIRECT LANDING
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] font-bold text-[#475569] font-mono">
                            SKU: {p.sku}
                            {p.postId ? ` · POST ID: ${p.postId}` : ''} · {p.category}
                          </div>
                          <div className="text-[12px] font-black text-[#EA580C] tabular-nums">
                            {(() => {
                              const sellPrice = getDiscountedPrice(p.price, p.discountPercent, p.salePrice);
                              const hasOff = sellPrice < p.price;
                              return (
                                <>
                                  <span>{formatBDT(sellPrice)}</span>
                                  {hasOff && (
                                    <span className="ml-1.5 text-[10.5px] font-semibold text-gray-500 line-through">
                                      {formatBDT(p.price)}
                                    </span>
                                  )}
                                  {p.discountPercent ? ` (-${p.discountPercent}%)` : ''}
                                </>
                              );
                            })()}
                            {(typeof p.dhakaDeliveryCharge === 'number' ||
                              typeof p.outsideDeliveryCharge === 'number') && (
                              <span className="ml-2 text-[10px] font-bold text-[#007562]">
                                · DEL:{' '}
                                {typeof p.dhakaDeliveryCharge === 'number'
                                  ? p.dhakaDeliveryCharge === 0
                                    ? 'FREE'
                                    : `৳${p.dhakaDeliveryCharge}`
                                  : `৳${settings.dhakaDeliveryCharge}`}
                                /
                                {typeof p.outsideDeliveryCharge === 'number'
                                  ? p.outsideDeliveryCharge === 0
                                    ? 'FREE'
                                    : `৳${p.outsideDeliveryCharge}`
                                  : `৳${settings.outsideDeliveryCharge}`}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 border border-[#8C8F94] px-1 py-0.5 bg-white text-xs">
                          <button
                            type="button"
                            onClick={() => handleAdjustStock(p.id, -1)}
                            className="w-5 h-5 font-bold hover:bg-[#F0F0F1] cursor-pointer"
                          >
                            −
                          </button>
                          <span className="font-mono w-7 text-center tabular-nums">{p.stock}</span>
                          <button
                            type="button"
                            onClick={() => handleAdjustStock(p.id, 1)}
                            className="w-5 h-5 font-bold hover:bg-[#F0F0F1] cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(getProductAutoLandingUrl(p.sku));
                                setCopiedProdId(p.id);
                                showToast('Auto Landing Page Link copied — ready for Facebook!');
                                setTimeout(() => setCopiedProdId(null), 1600);
                              } catch {
                                showToast('Could not copy link.');
                              }
                            }}
                            title="COPY AUTO LANDING PAGE LINK (NO NEED TO SAVE IN LANDING PAGES TAB)"
                            className="px-2 py-1 border border-[#EA580C] bg-[#FFF7ED] text-[#C2410C] hover:bg-[#EA580C] hover:text-white text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedProdId === p.id ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedProdId === p.id ? 'COPIED' : 'COPY LANDING'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openLpCustomizerForProduct(p)}
                            title="OPEN VISUAL CUSTOMIZER (COLOR, IMAGE, SIZE)"
                            className="px-2 py-1 border border-[#7C3AED] bg-[#F5F3FF] text-[#6D28D9] hover:bg-[#7C3AED] hover:text-white text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Palette className="w-3 h-3" />
                            <span>CUSTOMIZE LP</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAutoCreateLandingPageFromProduct(p, false)}
                            title="SAVE AS CUSTOM AD CAMPAIGN IN LANDING PAGES TAB"
                            className="px-2 py-1 border border-[#007562] bg-[#E8FAF0] text-[#005C4D] hover:bg-[#007562] hover:text-white text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Link2 className="w-3 h-3" />
                            <span>LANDING PAGE</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEditProduct(p)}
                            className="px-2.5 py-1 border border-[#2271B1] text-[#2271B1] bg-white hover:bg-[#2271B1] hover:text-white text-[11px] font-bold cursor-pointer"
                          >
                            EDIT
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (editingProdId === p.id) {
                                resetProdForm();
                              }
                              const res = await deleteProductOnServer(p.id, authToken);
                              showToast(
                                res.cloudSynced
                                  ? 'Product removed LIVE from all devices!'
                                  : 'Cloud sync failed. Product was not removed from other devices.'
                              );
                            }}
                            className="w-7 h-7 border border-[#C3C4C7] bg-white text-[#50575E] hover:text-[#D63638] hover:border-[#D63638] flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="px-3 border-t border-[#CBD5E1] bg-[#F8FAFC]">
                    <PaginationBar
                      currentPage={safeProdPage}
                      totalItems={filteredAdminProducts.length}
                      pageSize={ADMIN_LIST_PAGE_SIZE}
                      onPageChange={setProdPage}
                    />
                  </div>
                </WpMetaBox>
              </div>
            )}

            {/* Monetize Setup — WordPress Meta-Boxes */}
            {section === 'monetize' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <form onSubmit={handleAddCoupon} className="lg:col-span-5">
                  <WpMetaBox
                    title="CREATE DISCOUNT COUPON"
                    headerRight={<Tag className="w-4 h-4 text-[#007562]" />}
                  >
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="col-span-2">
                        <label className="block font-bold text-[#1D2327] mb-1">COUPON CODE *</label>
                        <input
                          type="text"
                          required
                          value={couponDraft.code}
                          onChange={(e) => setCouponDraft((c) => ({ ...c, code: e.target.value.toUpperCase() }))}
                          placeholder="WINTER20"
                          className="w-full h-9 px-2.5 border border-[#8C8F94] font-mono uppercase bg-white"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block font-bold text-[#1D2327] mb-1">LABEL / NOTE</label>
                        <input
                          type="text"
                          value={couponDraft.label}
                          onChange={(e) => setCouponDraft((c) => ({ ...c, label: e.target.value }))}
                          placeholder="20% WINTER DISCOUNT"
                          className="w-full h-9 px-2.5 border border-[#8C8F94] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-[#1D2327] mb-1">TYPE</label>
                        <select
                          value={couponDraft.type}
                          onChange={(e) =>
                            setCouponDraft((c) => ({
                              ...c,
                              type: e.target.value as 'percent' | 'free_shipping',
                            }))
                          }
                          className="w-full h-9 px-2 border border-[#8C8F94] bg-white"
                        >
                          <option value="percent">PERCENT (%)</option>
                          <option value="free_shipping">FREE SHIPPING</option>
                        </select>
                      </div>
                      <div>
                        <label className="block font-bold text-[#1D2327] mb-1">VALUE (%)</label>
                        <input
                          type="number"
                          min={0}
                          max={90}
                          value={couponDraft.value}
                          onChange={(e) =>
                            setCouponDraft((c) => ({ ...c, value: Number(e.target.value) }))
                          }
                          className="w-full h-9 px-2.5 border border-[#8C8F94] bg-white tabular-nums"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block font-bold text-[#1D2327] mb-1">MIN ORDER (৳)</label>
                        <input
                          type="number"
                          min={0}
                          value={couponDraft.minOrder}
                          onChange={(e) =>
                            setCouponDraft((c) => ({ ...c, minOrder: Number(e.target.value) }))
                          }
                          className="w-full h-9 px-2.5 border border-[#8C8F94] bg-white tabular-nums"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      className="w-full mt-4 py-2.5 bg-[#007562] hover:bg-[#005C4D] text-white text-xs font-bold cursor-pointer"
                    >
                      PUBLISH COUPON
                    </button>
                  </WpMetaBox>
                </form>

                <div className="lg:col-span-7">
                  <WpMetaBox title={`ACTIVE & SAVED COUPONS (${coupons.length})`} noPadding>
                    <div className="divide-y divide-[#DCDCDE]">
                      {coupons.map((c) => {
                        const active = c.active !== false;
                        return (
                          <div
                            key={c.code}
                            className="p-4 flex items-center justify-between gap-4 hover:bg-[#F6F7F7]"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-base font-extrabold text-[#007562]">
                                  {c.code}
                                </span>
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 ${
                                    active
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-gray-100 text-gray-500 border border-gray-200'
                                  }`}
                                >
                                  {active ? 'ACTIVE' : 'PAUSED'}
                                </span>
                              </div>
                              <div className="text-[13px] font-bold text-[#334155] mt-1">
                                {c.label} · MIN ORDER: {formatBDT(c.minOrder)}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleToggleCoupon(c.code)}
                                className="px-3 py-1.5 border border-[#C3C4C7] bg-white text-xs font-bold hover:bg-[#F0F0F1] cursor-pointer"
                              >
                                {active ? 'PAUSE' : 'ENABLE'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCoupon(c.code)}
                                className="w-8 h-8 border border-[#C3C4C7] bg-white text-[#50575E] hover:text-[#D63638] flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </WpMetaBox>
                </div>
              </div>
            )}

            {/* 3. Category Setup — Name, Photo & Subcategories Manager */}
            {section === 'categories' && (
              <div className="space-y-4">
                <WpMetaBox title="CATEGORIES MANAGER (নাম ও ছবি)">
                  <div className="mb-3 p-2.5 sm:p-3 rounded-xs border-2 border-[#007562]/35 bg-[#F0FDF9] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={settingsDraft.showCategoryStrip !== false}
                        onChange={async (e) => {
                          const checked = e.target.checked;
                          const next = { ...settingsDraft, showCategoryStrip: checked };
                          setSettingsDraft(next);
                          const status = await saveSiteSettingsAsync(next, authToken);
                          showToast(
                            status.cloudSynced || status.serverSynced
                              ? checked
                                ? 'হোম পেজে স্লাইড বারের নিচে ক্যাটাগরি চালু করা হয়েছে!'
                                : 'হোম পেজে স্লাইড বারের নিচে ক্যাটাগরি বন্ধ করা হয়েছে!'
                              : status.error
                                ? `Cloud sync failed: ${formatFirestoreErrorForToast(status.error)}`
                                : 'Saved on THIS browser only — connect Live Cloud!'
                          );
                        }}
                        className="w-4.5 h-4.5 accent-[#007562] cursor-pointer shrink-0"
                      />
                      <span className="normal-case text-xs sm:text-[13px] font-extrabold text-[#0B3D2E] leading-snug">
                        স্লাইড বারের নিচে ক্যাটাগরি শো করাও
                        <span className="block text-[10.5px] font-semibold text-[#065F46]/80">
                          {settingsDraft.showCategoryStrip !== false
                            ? 'চালু আছে — হোম পেজে স্লাইডারের নিচে ক্যাটাগরি দেখাবে'
                            : 'বন্ধ আছে — হোম পেজে স্লাইডারের নিচে ক্যাটাগরি দেখাবে না'}
                        </span>
                      </span>
                    </label>
                    <span
                      className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-[3px] text-[10px] font-black tracking-wide self-start sm:self-center shrink-0 ${
                        settingsDraft.showCategoryStrip !== false
                          ? 'bg-[#007562] text-white'
                          : 'bg-[#CBD5E1] text-[#334155]'
                      }`}
                    >
                      {settingsDraft.showCategoryStrip !== false ? 'VISIBLE' : 'HIDDEN'}
                    </span>
                  </div>

                  <form onSubmit={handleAddCategory} className="space-y-2.5">
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <input
                        type="text"
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        placeholder="NEW CATEGORY NAME (যেমন: SHIRT, HOODIE, SAREE)..."
                        className="flex-1 h-10 px-3 border-2 border-[#0F172A] bg-white text-xs sm:text-sm font-bold focus:border-[#007562] focus:outline-none"
                      />
                      <label className="h-10 px-3.5 border-2 border-dashed border-[#007562] bg-emerald-50 hover:bg-emerald-100 text-[#007562] text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors">
                        <Upload className="w-4 h-4" />
                        <span>{newCategoryImage ? 'CHANGE PHOTO' : 'ADD PHOTO'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleNewCategoryImageUpload(e)}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="submit"
                        className="h-10 px-5 bg-[#007562] hover:bg-[#005C4D] text-white text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Plus className="w-4 h-4" strokeWidth={3} />
                        <span>ADD CATEGORY</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const status = await saveCategoriesAsync(categoriesDraft, authToken);
                          showToast(
                            status.cloudSynced || status.serverSynced
                              ? 'Categories synced LIVE to all browsers!'
                              : 'Categories saved on THIS browser only — connect Live Cloud!'
                          );
                        }}
                        className="h-10 px-5 border-2 border-[#0F172A] bg-white hover:bg-[#F1F5F9] text-[#0F172A] text-xs font-black cursor-pointer shrink-0"
                      >
                        SAVE ALL
                      </button>
                    </div>

                    {/* Optional image preview or URL paste for the new category */}
                    <div className="flex items-center gap-2">
                      {newCategoryImage && (
                        <div className="relative w-16 h-10 rounded-xs overflow-hidden border border-[#CBD5E1] bg-white shrink-0">
                          <img
                            src={newCategoryImage}
                            alt="New category preview"
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => setNewCategoryImage('')}
                            aria-label="Remove new category photo"
                            className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" strokeWidth={3} />
                          </button>
                        </div>
                      )}
                      <input
                        type="url"
                        value={newCategoryImage.startsWith('data:') ? '' : newCategoryImage}
                        onChange={(e) => setNewCategoryImage(e.target.value)}
                        placeholder="অথবা ছবির লিংক (URL) এখানে পেস্ট করুন (ঐচ্ছিক)..."
                        className="normal-case flex-1 h-8 px-2.5 border border-[#CBD5E1] bg-white text-[11px] font-semibold focus:border-[#007562] focus:outline-none"
                      />
                    </div>
                  </form>
                </WpMetaBox>

                <WpMetaBox title={`ALL CATEGORIES (${categoriesDraft.length})`}>
                  {categoriesDraft.length === 0 ? (
                    <div className="py-8 text-center text-xs font-bold text-[#64748B]">
                      NO CATEGORIES YET. ADD A CATEGORY NAME ABOVE.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                      {categoriesDraft.map((cat, idx) => {
                        const subs = Array.isArray(cat.subcategories) ? cat.subcategories : [];
                        return (
                          <div
                            key={cat.id}
                            className="p-2.5 border border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#007562] transition-colors space-y-2.5 rounded-xs"
                          >
                            {/* Category row */}
                            <div className="flex items-center gap-2">
                              <span className="w-7 h-7 bg-[#0F172A] text-white text-[11px] font-black flex items-center justify-center shrink-0 tabular-nums">
                                {idx + 1}
                              </span>
                              <input
                                type="text"
                                value={cat.name}
                                onChange={(e) =>
                                  setCategoriesDraft((prev) =>
                                    prev.map((c) =>
                                      c.id === cat.id
                                        ? {
                                            ...c,
                                            name: e.target.value,
                                            nameEn: e.target.value,
                                            slug: e.target.value,
                                          }
                                        : c
                                    )
                                  )
                                }
                                placeholder="CATEGORY NAME"
                                className="normal-case flex-1 min-w-0 h-9 px-2.5 border border-[#94A3B8] bg-white text-xs font-extrabold focus:border-[#007562] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  const next = categoriesDraft.filter((c) => c.id !== cat.id);
                                  setCategoriesDraft(next);
                                  const status = await saveCategoriesAsync(next, authToken);
                                  showToast(
                                    status.cloudSynced || status.serverSynced
                                      ? 'Category deleted LIVE from all devices!'
                                      : 'Deleted locally — connect Live Cloud to sync all devices!'
                                  );
                                }}
                                aria-label={`Delete ${cat.name}`}
                                className="w-9 h-9 flex items-center justify-center text-[#DC2626] hover:bg-[#FEE2E2] border border-transparent hover:border-[#FCA5A5] cursor-pointer shrink-0 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>

                            {/* Category photo control row */}
                            <div className="flex items-center gap-2 pl-9">
                              <div className="w-20 h-14 p-0.5 rounded-xs overflow-hidden border border-[#CBD5E1] bg-white flex items-center justify-center shrink-0">
                                {cat.image ? (
                                  <img
                                    src={cat.image}
                                    alt={cat.name}
                                    className="w-full h-full object-contain"
                                  />
                                ) : (
                                  <ImageIcon className="w-5 h-5 text-slate-300" />
                                )}
                              </div>
                              <div className="flex-1 min-w-0 space-y-1">
                                <div className="flex items-center gap-1.5">
                                  <label className="h-7 px-2.5 bg-[#007562] hover:bg-[#005C4D] text-white text-[10px] font-black rounded-xs inline-flex items-center gap-1 cursor-pointer transition-colors">
                                    <Camera className="w-3 h-3" />
                                    <span>{cat.image ? 'ছবি পরিবর্তন' : 'ছবি যোগ করুন'}</span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      onChange={(e) => void handleCategoryImageUpload(cat.id, e)}
                                      className="hidden"
                                    />
                                  </label>
                                  {cat.image && (
                                    <button
                                      type="button"
                                      onClick={() => void handleRemoveCategoryImage(cat.id)}
                                      className="h-7 px-2 border border-[#FCA5A5] bg-white hover:bg-[#FEE2E2] text-[#DC2626] text-[10px] font-extrabold rounded-xs cursor-pointer"
                                    >
                                      মুছুন
                                    </button>
                                  )}
                                </div>
                                <input
                                  type="url"
                                  value={cat.image?.startsWith('data:') ? '' : cat.image || ''}
                                  onChange={(e) =>
                                    setCategoriesDraft((prev) =>
                                      prev.map((c) =>
                                        c.id === cat.id ? { ...c, image: e.target.value } : c
                                      )
                                    )
                                  }
                                  placeholder="অথবা ছবির URL দিন (তারপর SAVE ALL)"
                                  className="normal-case w-full h-6.5 px-2 border border-[#CBD5E1] bg-white text-[10px] font-semibold focus:border-[#007562] focus:outline-none rounded-xs"
                                />
                              </div>
                            </div>

                            {/* Subcategories under this category */}
                            <div className="border-t border-[#E2E8F0] pt-2 pl-9 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-extrabold text-[#475569] uppercase tracking-wider">
                                  Subcategories ({subs.length}/30)
                                </span>
                              </div>

                              {subs.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {subs.map((sub, subIdx) => (
                                    <span
                                      key={`${cat.id}-sub-${subIdx}-${sub}`}
                                      className="normal-case inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-white border border-[#94A3B8] text-[11px] font-bold text-[#0F172A]"
                                    >
                                      <span>{sub}</span>
                                      <button
                                        type="button"
                                        onClick={() => void handleRemoveSubcategory(cat.id, subIdx)}
                                        aria-label={`Remove ${sub}`}
                                        className="text-[#DC2626] hover:bg-[#FEE2E2] rounded-full p-0.5 cursor-pointer"
                                      >
                                        <X className="w-3 h-3" strokeWidth={2.8} />
                                      </button>
                                    </span>
                                  ))}
                                </div>
                              )}

                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={subCategoryInputs[cat.id] || ''}
                                  onChange={(e) =>
                                    setSubCategoryInputs((prev) => ({
                                      ...prev,
                                      [cat.id]: e.target.value,
                                    }))
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleAddSubcategory(cat.id);
                                    }
                                  }}
                                  placeholder="সাব-ক্যাটাগরি (কমা দিয়ে একাধিক)..."
                                  className="normal-case flex-1 min-w-0 h-8 px-2 border border-[#CBD5E1] bg-white text-[11px] font-semibold focus:border-[#007562] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleAddSubcategory(cat.id)}
                                  className="h-8 px-2.5 bg-[#007562] hover:bg-[#005C4D] text-white text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer shrink-0 rounded-xs"
                                >
                                  <Plus className="w-3 h-3" strokeWidth={3} />
                                  <span>ADD</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </WpMetaBox>
              </div>
            )}

            {/* Slider Gallery — Maroon Bilingual Banner Manager */}
            {section === 'sliders' && (
              <SliderGalleryManager
                authToken={authToken}
                offersDraft={offersDraft}
                categories={categories}
                onChangeOffers={setOffersDraft}
                onToast={showToast}
              />
            )}

            {/* Theme & Layout — WordPress Meta-Boxes */}
            {section === 'theme' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 max-w-5xl items-start">
                <div className="lg:col-span-7 space-y-4">
                  <WpMetaBox title="PRIMARY BRAND ACCENT COLOR">
                    <div className="flex flex-wrap gap-3">
                      {THEME_SWATCHES.map((sw) => {
                        const active = (settingsDraft.primaryColor || '#F26522') === sw.hex;
                        return (
                          <button
                            key={sw.hex}
                            type="button"
                            onClick={async () => {
                              const next = { ...settingsDraft, primaryColor: sw.hex };
                              setSettingsDraft(next);
                              const status = await saveSiteSettingsAsync(next, authToken);
                              showToast(
                                status.cloudSynced || status.serverSynced
                                  ? `Theme color synced LIVE to all devices!`
                                  : status.error
                                    ? `Cloud sync failed: ${formatFirestoreErrorForToast(status.error)}`
                                    : 'Saved on THIS browser only — connect Live Cloud!'
                              );
                            }}
                            className={`flex items-center gap-2 px-3 py-2 border-2 text-xs font-bold cursor-pointer ${
                              active ? 'border-[#1D2327] bg-[#F6F7F7]' : 'border-[#DCDCDE] bg-white'
                            }`}
                          >
                            <span
                              className="w-4 h-4 border border-black/15"
                              style={{ backgroundColor: sw.hex }}
                            />
                            <span>{sw.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </WpMetaBox>

                  <WpMetaBox title="DESKTOP PRODUCT GRID COLUMNS">
                    <div className="flex flex-wrap gap-2">
                      {([4, 5, 6] as StoreGridColumns[]).map((cols) => (
                        <button
                          key={cols}
                          type="button"
                          onClick={async () => {
                            const next = { ...settingsDraft, gridCols: cols };
                            setSettingsDraft(next);
                            const status = await saveSiteSettingsAsync(next, authToken);
                            showToast(
                              status.cloudSynced || status.serverSynced
                                ? `${cols}-column layout synced LIVE to all devices!`
                                : status.error
                                  ? `Cloud sync failed: ${formatFirestoreErrorForToast(status.error)}`
                                  : 'Saved on THIS browser only — connect Live Cloud!'
                            );
                          }}
                          className={`px-4 py-2 border-2 text-xs font-bold cursor-pointer ${
                            (settingsDraft.gridCols || 6) === cols
                              ? 'border-[#007562] bg-emerald-50 text-[#007562]'
                              : 'border-[#DCDCDE] bg-white text-[#50575E]'
                          }`}
                        >
                          {cols} COLUMNS
                        </button>
                      ))}
                    </div>
                  </WpMetaBox>
                </div>

                <div className="lg:col-span-5 space-y-4">
                  <WpMetaBox title="DISPLAY TOGGLES & PUBLISH">
                    <div className="space-y-3 text-xs font-bold text-[#1D2327]">
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settingsDraft.showNoticeBar}
                          onChange={async (e) => {
                            const next = { ...settingsDraft, showNoticeBar: e.target.checked };
                            setSettingsDraft(next);
                            const status = await saveSiteSettingsAsync(next, authToken);
                            showToast(
                              status.cloudSynced || status.serverSynced
                                ? 'Top bar updated LIVE on all devices!'
                                : status.error
                                  ? `Cloud sync failed: ${formatFirestoreErrorForToast(status.error)}`
                                  : 'Saved on THIS browser only — connect Live Cloud!'
                            );
                          }}
                          className="w-4 h-4 accent-[#007562]"
                        />
                        <span>SHOW TOP HELPLINE BAR</span>
                      </label>
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settingsDraft.showLiveSupport !== false}
                          onChange={async (e) => {
                            const next = { ...settingsDraft, showLiveSupport: e.target.checked };
                            setSettingsDraft(next);
                            const status = await saveSiteSettingsAsync(next, authToken);
                            showToast(
                              status.cloudSynced || status.serverSynced
                                ? 'Live support toggle updated LIVE on all devices!'
                                : status.error
                                  ? `Cloud sync failed: ${formatFirestoreErrorForToast(status.error)}`
                                  : 'Saved on THIS browser only — connect Live Cloud!'
                            );
                          }}
                          className="w-4 h-4 accent-[#007562]"
                        />
                        <span>SHOW FLOATING LIVE SUPPORT</span>
                      </label>
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={offersDraft.popupEnabled}
                          onChange={async (e) => {
                            const next = { ...offersDraft, popupEnabled: e.target.checked };
                            setOffersDraft(next);
                            const status = await saveSpecialOffersAsync(next, authToken);
                            showToast(
                              status.cloudSynced || status.serverSynced
                                ? 'Coupon popup updated LIVE on all devices!'
                                : 'Saved on THIS browser only — connect Live Cloud!'
                            );
                          }}
                          className="w-4 h-4 accent-[#007562]"
                        />
                        <span>ENABLE COUPON POPUP</span>
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const [sStatus, oStatus] = await Promise.all([
                          saveSiteSettingsAsync(settingsDraft, authToken),
                          saveSpecialOffersAsync(offersDraft, authToken),
                        ]);
                        const synced =
                          sStatus.cloudSynced ||
                          sStatus.serverSynced ||
                          oStatus.cloudSynced ||
                          oStatus.serverSynced;
                        const firstError = sStatus.error || oStatus.error;
                        showToast(
                          synced
                            ? 'Theme & layout synced LIVE to all browsers!'
                            : firstError
                              ? `Cloud sync failed: ${formatFirestoreErrorForToast(firstError)}`
                              : 'Saved on THIS browser only — connect Live Cloud!'
                        );
                      }}
                      className="w-full mt-4 py-2.5 bg-[#007562] hover:bg-[#005C4D] text-white text-xs font-bold cursor-pointer"
                    >
                      APPLY THEME LIVE
                    </button>
                  </WpMetaBox>
                </div>

                {/* Announcement Notice Bars — Top / Middle / Bottom with Tickmarks */}
                <div className="lg:col-span-12">
                  <WpMetaBox
                    title="ANNOUNCEMENT NOTICE BARS (উপর / মাঝে / নিচে নোটিশ)"
                    headerRight={<Megaphone className="w-4 h-4 text-[#D97706]" />}
                  >
                    <div className="space-y-4 text-xs">
                      <p className="text-[11px] font-semibold text-[#475569]">
                        যে নোটিশের পাশে <strong>টিকমার্ক (✓)</strong> দেওয়া থাকবে, শুধু সেটিই সাইটে দেখাবে। টিকমার্ক তুলে দিলে সাথে সাথে হাইড হয়ে যাবে।
                      </p>

                      {/* Live Mini Preview */}
                      <div className="border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-2.5 rounded-xs">
                        <div className="text-[10px] font-extrabold text-[#64748B] mb-1.5">
                          LIVE PREVIEW:
                        </div>
                        <div className="-mx-3 sm:-mx-5">
                          <AnnouncementNoticeBar
                            badge={settingsDraft.announcementBadge || 'ANNOUNCEMENT'}
                            text={
                              settingsDraft.announcementTopText ||
                              settingsDraft.announcementMiddleText ||
                              settingsDraft.announcementBottomText ||
                              'ঢাকা সিটির ভিতরে ডেলিভারি চার্জ মাত্র ৫০ টাকা! ৮০০ টাকার উপরে অর্ডারে পাচ্ছেন সম্পূর্ণ ফ্রি'
                            }
                          />
                        </div>
                      </div>

                      <div className="max-w-xs">
                        <label className="block font-bold text-[#1D2327] mb-1">
                          BADGE LABEL (বাম পাশের অরেঞ্জ লেখা)
                        </label>
                        <input
                          type="text"
                          value={settingsDraft.announcementBadge ?? 'ANNOUNCEMENT'}
                          onChange={(e) =>
                            setSettingsDraft((s) => ({ ...s, announcementBadge: e.target.value }))
                          }
                          placeholder="ANNOUNCEMENT"
                          className="w-full h-9 px-2.5 border border-[#8C8F94] bg-white"
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {/* TOP NOTICE */}
                        <div
                          className={`p-3 border-2 rounded-xs space-y-2 transition-colors ${
                            settingsDraft.announcementTopEnabled
                              ? 'border-[#007562] bg-emerald-50/40'
                              : 'border-[#DCDCDE] bg-white'
                          }`}
                        >
                          <label className="flex items-center gap-2 cursor-pointer font-extrabold text-[#0B1E40]">
                            <input
                              type="checkbox"
                              checked={Boolean(settingsDraft.announcementTopEnabled)}
                              onChange={async (e) => {
                                const next = {
                                  ...settingsDraft,
                                  announcementTopEnabled: e.target.checked,
                                };
                                setSettingsDraft(next);
                                const status = await saveSiteSettingsAsync(next, authToken);
                                showToast(
                                  status.cloudSynced
                                    ? 'Top announcement updated LIVE on all devices!'
                                    : status.error
                                      ? `Cloud sync failed: ${formatFirestoreErrorForToast(status.error)}`
                                      : 'Announcement was not published to other devices.'
                                );
                              }}
                              className="w-4 h-4 accent-[#007562] shrink-0"
                            />
                            <span>উপরের নোটিশ (TOP)</span>
                          </label>
                          <textarea
                            rows={3}
                            value={settingsDraft.announcementTopText ?? ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({
                                ...s,
                                announcementTopText: e.target.value,
                              }))
                            }
                            placeholder="উপরের নোটিশের লেখা লিখুন..."
                            className="w-full px-2.5 py-1.5 border border-[#8C8F94] bg-white normal-case resize-none"
                          />
                          <div className="text-[10px] font-bold text-[#64748B]">
                            মেনুবারের ঠিক নিচে দেখাবে
                          </div>
                        </div>

                        {/* MIDDLE NOTICE */}
                        <div
                          className={`p-3 border-2 rounded-xs space-y-2 transition-colors ${
                            settingsDraft.announcementMiddleEnabled
                              ? 'border-[#007562] bg-emerald-50/40'
                              : 'border-[#DCDCDE] bg-white'
                          }`}
                        >
                          <label className="flex items-center gap-2 cursor-pointer font-extrabold text-[#0B1E40]">
                            <input
                              type="checkbox"
                              checked={Boolean(settingsDraft.announcementMiddleEnabled)}
                              onChange={async (e) => {
                                const next = {
                                  ...settingsDraft,
                                  announcementMiddleEnabled: e.target.checked,
                                };
                                setSettingsDraft(next);
                                const status = await saveSiteSettingsAsync(next, authToken);
                                showToast(
                                  status.cloudSynced
                                    ? 'Middle announcement updated LIVE on all devices!'
                                    : status.error
                                      ? `Cloud sync failed: ${formatFirestoreErrorForToast(status.error)}`
                                      : 'Announcement was not published to other devices.'
                                );
                              }}
                              className="w-4 h-4 accent-[#007562] shrink-0"
                            />
                            <span>মাঝখানের নোটিশ (MIDDLE)</span>
                          </label>
                          <textarea
                            rows={3}
                            value={settingsDraft.announcementMiddleText ?? ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({
                                ...s,
                                announcementMiddleText: e.target.value,
                              }))
                            }
                            placeholder="মাঝখানের নোটিশের লেখা লিখুন..."
                            className="w-full px-2.5 py-1.5 border border-[#8C8F94] bg-white normal-case resize-none"
                          />
                          <div className="text-[10px] font-bold text-[#64748B]">
                            হোম পেজে প্রোডাক্টের ঠিক উপরে দেখাবে
                          </div>
                        </div>

                        {/* BOTTOM NOTICE */}
                        <div
                          className={`p-3 border-2 rounded-xs space-y-2 transition-colors ${
                            settingsDraft.announcementBottomEnabled
                              ? 'border-[#007562] bg-emerald-50/40'
                              : 'border-[#DCDCDE] bg-white'
                          }`}
                        >
                          <label className="flex items-center gap-2 cursor-pointer font-extrabold text-[#0B1E40]">
                            <input
                              type="checkbox"
                              checked={Boolean(settingsDraft.announcementBottomEnabled)}
                              onChange={async (e) => {
                                const next = {
                                  ...settingsDraft,
                                  announcementBottomEnabled: e.target.checked,
                                };
                                setSettingsDraft(next);
                                const status = await saveSiteSettingsAsync(next, authToken);
                                showToast(
                                  status.cloudSynced
                                    ? 'Bottom announcement updated LIVE on all devices!'
                                    : status.error
                                      ? `Cloud sync failed: ${formatFirestoreErrorForToast(status.error)}`
                                      : 'Announcement was not published to other devices.'
                                );
                              }}
                              className="w-4 h-4 accent-[#007562] shrink-0"
                            />
                            <span>নিচের নোটিশ (BOTTOM)</span>
                          </label>
                          <textarea
                            rows={3}
                            value={settingsDraft.announcementBottomText ?? ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({
                                ...s,
                                announcementBottomText: e.target.value,
                              }))
                            }
                            placeholder="নিচের নোটিশের লেখা লিখুন..."
                            className="w-full px-2.5 py-1.5 border border-[#8C8F94] bg-white normal-case resize-none"
                          />
                          <div className="text-[10px] font-bold text-[#64748B]">
                            ফুটারের ঠিক উপরে দেখাবে
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={async () => {
                          const status = await saveSiteSettingsAsync(settingsDraft, authToken);
                          showToast(
                            status.cloudSynced || status.serverSynced
                              ? 'Notice bars synced LIVE to all browsers!'
                              : status.error
                                ? `Cloud sync failed: ${formatFirestoreErrorForToast(status.error)}`
                                : 'Notice bars saved on THIS browser only — connect Live Cloud!'
                          );
                        }}
                        className="px-6 py-2.5 bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-extrabold cursor-pointer rounded-xs"
                      >
                        SAVE NOTICE BARS LIVE
                      </button>
                    </div>
                  </WpMetaBox>
                </div>
              </div>
            )}

            {/* 4. Setting & Verify — WordPress Meta-Boxes */}
            {section === 'verify' && (
              <div className="space-y-4 max-w-5xl">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const status = await saveSiteSettingsAsync(settingsDraft, authToken);
                    showToast(
                      status.cloudSynced || status.serverSynced
                        ? 'Store settings synced LIVE to all browsers!'
                        : status.error
                          ? `Cloud sync failed: ${formatFirestoreErrorForToast(status.error)}`
                          : 'Settings saved on THIS browser only — connect Live Cloud!'
                    );
                  }}
                  className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
                >
                  <div className="lg:col-span-8 space-y-4">
                    <WpMetaBox
                      title="STORE IDENTITY & CONTACT"
                      headerRight={<Settings className="w-4 h-4 text-[#007562]" />}
                    >
                      <div className="mb-4 p-3.5 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xs space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-black text-[#0F172A] tracking-wide">
                              WEBSITE LOGO &amp; FAVICON (পুরো সাইটের লোগো ও নাম এখান থেকে পরিবর্তন করুন)
                            </h4>
                            <p className="text-[11px] font-medium text-[#475569] mt-0.5 normal-case">
                              এখানে নাম ও লোগো পরিবর্তন করে সেভ করলেই হেডার, ফুটার, ল্যান্ডিং পেজ, ইনভয়েস, ব্রাউজার ট্যাব ও হোয়াটসঅ্যাপ মেসেজ সব জায়গায় স্বয়ংক্রিয়ভাবে আপডেট হয়ে যাবে।
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="p-2.5 bg-white border border-[#CBD5E1] rounded-xs">
                            <span className="block text-[10px] font-extrabold text-[#64748B] mb-1.5">
                              HEADER / INVOICE PREVIEW (LIGHT)
                            </span>
                            <div className="overflow-hidden">
                              <BrandLogo
                                name={settingsDraft.siteName}
                                logoUrl={settingsDraft.logoUrl}
                                tagline={settingsDraft.tagline}
                                variant="dark"
                                size="sm"
                              />
                            </div>
                          </div>
                          <div className="p-2.5 bg-[#0B1E40] border border-[#0B1E40] rounded-xs">
                            <span className="block text-[10px] font-extrabold text-white/60 mb-1.5">
                              FOOTER / ADMIN PREVIEW (DARK)
                            </span>
                            <div className="overflow-hidden">
                              <BrandLogo
                                name={settingsDraft.siteName}
                                logoUrl={settingsDraft.logoUrl}
                                tagline={settingsDraft.tagline}
                                variant="light"
                                size="sm"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div className="space-y-1.5">
                            <label className="block font-bold text-[#1D2327]">
                              CUSTOM LOGO IMAGE (PNG/WEBP/JPG)
                            </label>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#007562] hover:bg-[#005E4E] text-white text-[11px] font-extrabold rounded-xs cursor-pointer transition-colors">
                                <Upload className="w-3.5 h-3.5" />
                                <span>{settingsDraft.logoUrl ? 'CHANGE LOGO' : 'UPLOAD LOGO'}</span>
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp,image/gif"
                                  onChange={handleBrandLogoUpload}
                                  className="hidden"
                                />
                              </label>
                              {settingsDraft.logoUrl && (
                                <button
                                  type="button"
                                  onClick={() => setSettingsDraft((s) => ({ ...s, logoUrl: '' }))}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#DC2626] text-[#DC2626] hover:bg-[#FEF2F2] text-[11px] font-extrabold rounded-xs cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>REMOVE</span>
                                </button>
                              )}
                            </div>
                            <input
                              type="text"
                              value={settingsDraft.logoUrl?.startsWith('data:') ? '' : settingsDraft.logoUrl || ''}
                              onChange={(e) => setSettingsDraft((s) => ({ ...s, logoUrl: e.target.value.trim() }))}
                              placeholder={
                                settingsDraft.logoUrl?.startsWith('data:')
                                  ? 'Uploaded logo ready — or paste image URL'
                                  : 'অথবা লোগো ছবির URL দিন (https://...)'
                              }
                              className="w-full h-8 px-2.5 border border-[#8C8F94] bg-white text-[11px]"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className="block font-bold text-[#1D2327]">
                              FAVICON (BROWSER TAB ICON)
                            </label>
                            <div className="flex flex-wrap items-center gap-2">
                              {settingsDraft.faviconUrl && (
                                <img
                                  src={settingsDraft.faviconUrl}
                                  alt="Favicon preview"
                                  className="w-7 h-7 rounded-[4px] border border-[#CBD5E1] bg-white object-contain shrink-0"
                                />
                              )}
                              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B1E40] hover:bg-[#1E293B] text-white text-[11px] font-extrabold rounded-xs cursor-pointer transition-colors">
                                <Upload className="w-3.5 h-3.5" />
                                <span>{settingsDraft.faviconUrl ? 'CHANGE ICON' : 'UPLOAD ICON'}</span>
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp,image/gif"
                                  onChange={handleBrandFaviconUpload}
                                  className="hidden"
                                />
                              </label>
                              {settingsDraft.faviconUrl && (
                                <button
                                  type="button"
                                  onClick={() => setSettingsDraft((s) => ({ ...s, faviconUrl: '' }))}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#DC2626] text-[#DC2626] hover:bg-[#FEF2F2] text-[11px] font-extrabold rounded-xs cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>REMOVE</span>
                                </button>
                              )}
                            </div>
                            <input
                              type="text"
                              value={settingsDraft.faviconUrl?.startsWith('data:') ? '' : settingsDraft.faviconUrl || ''}
                              onChange={(e) => setSettingsDraft((s) => ({ ...s, faviconUrl: e.target.value.trim() }))}
                              placeholder={
                                settingsDraft.faviconUrl?.startsWith('data:')
                                  ? 'Uploaded favicon ready — or paste icon URL'
                                  : 'অথবা আইকনের URL দিন (https://...)'
                              }
                              className="w-full h-8 px-2.5 border border-[#8C8F94] bg-white text-[11px]"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">STORE NAME (WEBSITE NAME)</label>
                          <input
                            type="text"
                            required
                            value={settingsDraft.siteName}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({
                                ...s,
                                siteName: e.target.value,
                                siteNameEn: e.target.value,
                              }))
                            }
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white text-sm"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">STORE TAGLINE</label>
                          <input
                            type="text"
                            value={settingsDraft.tagline}
                            onChange={(e) => setSettingsDraft((s) => ({ ...s, tagline: e.target.value }))}
                            placeholder="FAST & TRUSTED NATIONWIDE DELIVERY"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white text-sm"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">OWNER NAME</label>
                          <input
                            type="text"
                            value={settingsDraft.ownerName}
                            onChange={(e) => setSettingsDraft((s) => ({ ...s, ownerName: e.target.value }))}
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white text-sm"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">PHONE / HELPLINE</label>
                          <input
                            type="text"
                            value={settingsDraft.phone}
                            onChange={(e) => setSettingsDraft((s) => ({ ...s, phone: e.target.value }))}
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">WHATSAPP</label>
                          <input
                            type="text"
                            value={settingsDraft.whatsapp}
                            onChange={(e) => setSettingsDraft((s) => ({ ...s, whatsapp: e.target.value }))}
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">EMAIL</label>
                          <input
                            type="email"
                            value={settingsDraft.email}
                            onChange={(e) => setSettingsDraft((s) => ({ ...s, email: e.target.value }))}
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white text-sm"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">ADDRESS</label>
                          <input
                            type="text"
                            value={settingsDraft.address}
                            onChange={(e) => setSettingsDraft((s) => ({ ...s, address: e.target.value }))}
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white text-sm"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block font-bold text-[#1D2327] mb-1">STORE DESCRIPTION</label>
                          <textarea
                            rows={3}
                            value={settingsDraft.description}
                            onChange={(e) => setSettingsDraft((s) => ({ ...s, description: e.target.value }))}
                            className="w-full px-3 py-2 border border-[#8C8F94] bg-white text-sm resize-none"
                          />
                        </div>
                      </div>
                    </WpMetaBox>

                    <WpMetaBox
                      title="ALL LINKS & SOCIAL CHANNELS (সব লিংক এখান থেকে আপডেট করুন)"
                      headerRight={<Link2 className="w-4 h-4 text-[#007562]" />}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">FACEBOOK PAGE URL</label>
                          <input
                            type="url"
                            value={settingsDraft.facebookUrl}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, facebookUrl: e.target.value }))
                            }
                            placeholder="https://facebook.com/yourpage"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">INSTAGRAM URL</label>
                          <input
                            type="url"
                            value={settingsDraft.instagramUrl}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, instagramUrl: e.target.value }))
                            }
                            placeholder="https://instagram.com/yourpage"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">YOUTUBE URL</label>
                          <input
                            type="url"
                            value={settingsDraft.youtubeUrl || ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, youtubeUrl: e.target.value }))
                            }
                            placeholder="https://youtube.com/@yourchannel"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">TIKTOK URL</label>
                          <input
                            type="url"
                            value={settingsDraft.tiktokUrl || ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, tiktokUrl: e.target.value }))
                            }
                            placeholder="https://tiktok.com/@yourpage"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">MESSENGER URL</label>
                          <input
                            type="url"
                            value={settingsDraft.messengerUrl || ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, messengerUrl: e.target.value }))
                            }
                            placeholder="https://m.me/yourpage"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">WEBSITE / DOMAIN URL</label>
                          <input
                            type="url"
                            value={settingsDraft.websiteUrl || ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, websiteUrl: e.target.value }))
                            }
                            placeholder="https://yourstore.com"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">PRIVACY POLICY URL</label>
                          <input
                            type="url"
                            value={settingsDraft.privacyUrl || ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, privacyUrl: e.target.value }))
                            }
                            placeholder="https://yourstore.com/privacy"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">TERMS &amp; CONDITIONS URL</label>
                          <input
                            type="url"
                            value={settingsDraft.termsUrl || ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, termsUrl: e.target.value }))
                            }
                            placeholder="https://yourstore.com/terms"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">REFUND POLICY URL</label>
                          <input
                            type="url"
                            value={settingsDraft.refundPolicyUrl || ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, refundPolicyUrl: e.target.value }))
                            }
                            placeholder="https://yourstore.com/refund"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">SHIPPING POLICY URL</label>
                          <input
                            type="url"
                            value={settingsDraft.shippingPolicyUrl || ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, shippingPolicyUrl: e.target.value }))
                            }
                            placeholder="https://yourstore.com/shipping"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white"
                          />
                        </div>
                      </div>
                    </WpMetaBox>

                    {/* Facebook Pixel Setup Card */}
                    <div className="bg-white border border-[#DCDCDE] rounded-sm p-4 sm:p-5 space-y-4">
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-[#1877F2] text-white flex items-center justify-center shrink-0 mt-0.5">
                          <svg
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            className="w-5 h-5"
                            aria-hidden="true"
                          >
                            <path d="M13.5 22v-8.2h2.75l.41-3.2H13.5V8.56c0-.93.26-1.56 1.59-1.56h1.7V4.14c-.3-.04-1.3-.14-2.47-.14-2.45 0-4.12 1.5-4.12 4.24v2.36H7.45v3.2h2.75V22h3.3z" />
                          </svg>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-extrabold text-[#0F172A] normal-case leading-tight">
                              Facebook Pixel Setup (Meta Ads)
                            </h3>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                settingsDraft.metaPixelEnabled &&
                                extractFacebookPixelId(settingsDraft.metaPixelId)
                                  ? 'bg-[#DCFCE7] text-[#166534]'
                                  : settingsDraft.metaPixelEnabled
                                    ? 'bg-[#FEF3C7] text-[#92400E]'
                                    : 'bg-[#F1F5F9] text-[#64748B]'
                              }`}
                            >
                              {settingsDraft.metaPixelEnabled &&
                              extractFacebookPixelId(settingsDraft.metaPixelId)
                                ? 'ACTIVE'
                                : settingsDraft.metaPixelEnabled
                                  ? 'ID NEEDED'
                                  : 'OFF'}
                            </span>
                          </div>
                          <p className="text-xs font-medium text-[#64748B] normal-case mt-0.5 leading-relaxed">
                            Enable dynamic event tracking (PageView, ViewContent, AddToCart, InitiateCheckout, Purchase, Contact) for Facebook Ads.
                          </p>
                        </div>
                      </div>

                      <div className="border-t border-[#E2E8F0] pt-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-[#0F172A] normal-case">
                            Activate Facebook Pixel
                          </div>
                          <div className="text-xs font-medium text-[#64748B] normal-case mt-0.5">
                            Fires conversion events live on every browser once saved.
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(settingsDraft.metaPixelEnabled)}
                          aria-label="Activate Facebook Pixel"
                          onClick={() =>
                            setSettingsDraft((s) => ({
                              ...s,
                              metaPixelEnabled: !s.metaPixelEnabled,
                            }))
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                            settingsDraft.metaPixelEnabled ? 'bg-[#1877F2]' : 'bg-[#CBD5E1]'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                              settingsDraft.metaPixelEnabled ? 'translate-x-5' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="pt-1 text-xs space-y-2.5">
                        <div>
                          <label className="block font-bold text-[#1D2327] normal-case mb-1">
                            Facebook Pixel ID (অথবা পুরো Pixel Code পেস্ট করুন)
                          </label>
                          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                            <input
                              type="text"
                              value={settingsDraft.metaPixelId || ''}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const extracted = extractFacebookPixelId(raw);
                                const nextId = extracted || raw.replace(/[^\d]/g, '').slice(0, 25);
                                setSettingsDraft((s) => ({
                                  ...s,
                                  metaPixelId: nextId,
                                  metaPixelEnabled:
                                    !s.metaPixelEnabled && !s.metaPixelId && Boolean(extracted)
                                      ? true
                                      : s.metaPixelEnabled,
                                }));
                              }}
                              placeholder="যেমন: 123456789012345"
                              className="normal-case w-full sm:max-w-sm h-9 px-3 border border-[#8C8F94] rounded-xs bg-white font-mono text-sm focus:border-[#1877F2] focus:outline-none"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  const cleanId = extractFacebookPixelId(settingsDraft.metaPixelId);
                                  if (settingsDraft.metaPixelEnabled && !cleanId) {
                                    showToast('সঠিক সংখ্যায় Pixel ID দিন (৫–২৫ ডিজিট)');
                                    return;
                                  }
                                  const nextSettings = {
                                    ...settingsDraft,
                                    metaPixelId: cleanId,
                                  };
                                  setSettingsDraft(nextSettings);
                                  syncFacebookPixel(
                                    Boolean(nextSettings.metaPixelEnabled),
                                    cleanId,
                                    true
                                  );
                                  const status = await saveSiteSettingsAsync(
                                    nextSettings,
                                    authToken
                                  );
                                  showToast(
                                    status.cloudSynced || status.serverSynced
                                      ? nextSettings.metaPixelEnabled
                                        ? `Facebook Pixel (${cleanId}) LIVE সেভ হয়েছে!`
                                        : 'Facebook Pixel বন্ধ করে সেভ করা হয়েছে।'
                                      : status.error
                                        ? `সেভ ব্যর্থ: ${formatFirestoreErrorForToast(status.error)}`
                                        : 'লোকাল সেভ হয়েছে — লাইভ সিঙ্কের জন্য Admin Gmail লগইন করুন।'
                                  );
                                }}
                                className="h-9 px-3.5 bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-extrabold rounded-xs cursor-pointer shrink-0"
                              >
                                SAVE PIXEL LIVE
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const cleanId = extractFacebookPixelId(settingsDraft.metaPixelId);
                                  if (!cleanId) {
                                    showToast('টেস্ট করার আগে একটি Pixel ID দিন');
                                    return;
                                  }
                                  syncFacebookPixel(true, cleanId, true);
                                  if (isFacebookPixelScriptBlocked()) {
                                    showToast('আপনার ব্রাউজারের অ্যাড-ব্লকার (Ad Blocker) Facebook Pixel ব্লক করছে! অ্যাড-ব্লকার বন্ধ করে চেক করুন।');
                                    return;
                                  }
                                  const ok = sendTestFacebookPixelEvent();
                                  showToast(
                                    ok
                                      ? `Test PageView পাঠানো হয়েছে (Pixel: ${cleanId}) — Meta Events Manager → Test Events চেক করুন!`
                                      : 'Pixel চালু করা যায়নি — অ্যাড-ব্লকার বন্ধ করে আবার চেষ্টা করুন।'
                                  );
                                }}
                                className="h-9 px-3 border border-[#1877F2] text-[#1877F2] bg-white hover:bg-[#EFF6FF] text-xs font-extrabold rounded-xs cursor-pointer shrink-0"
                              >
                                TEST PIXEL
                              </button>
                            </div>
                          </div>
                          <p className="mt-1.5 text-[11px] font-medium text-[#64748B] normal-case">
                            Auto-fires: PageView · ViewContent · Search · AddToCart · InitiateCheckout · Purchase · Contact — Anti-duplicate, valid BD phone filter &amp; Admin-safe protection active.
                          </p>
                        </div>

                        <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xs p-3 text-[11px] text-[#334155] normal-case space-y-1.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="font-extrabold text-[#0F172A]">
                              Facebook Ads থেকে Pixel ID বের করে বসানোর নিয়ম:
                            </span>
                            <a
                              href="https://business.facebook.com/events_manager2"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#1877F2] font-bold hover:underline"
                            >
                              Meta Events Manager খুলুন ↗
                            </a>
                          </div>
                          <ol className="list-decimal list-inside space-y-1 leading-relaxed text-[#475569]">
                            <li>Meta Events Manager-এ গিয়ে <strong>Connect Data Sources → Web</strong> সিলেক্ট করুন।</li>
                            <li>নাম দিয়ে নতুন <strong>Meta Pixel / Dataset</strong> তৈরি করুন এবং <strong>Settings</strong> থেকে শুধু সংখ্যার <strong>Dataset / Pixel ID</strong> কপি করুন।</li>
                            <li>উপরের ঘরে Pixel ID (অথবা পুরো Pixel Code) পেস্ট করুন — চালু না থাকলে অটো <strong>ON</strong> হবে।</li>
                            <li><strong>SAVE PIXEL LIVE</strong> ক্লিক করুন — সব ব্রাউজারে সাথে সাথে লাইভ হয়ে যাবে।</li>
                          </ol>
                        </div>
                      </div>
                    </div>

                    {/* Automatic Unlimited Order Email Notification (Gmail) Card */}
                    <div className="bg-white border border-[#DCDCDE] rounded-sm p-4 sm:p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Mail className="w-4 h-4 text-[#007562] shrink-0" />
                            <h3 className="text-base font-extrabold text-[#0F172A] normal-case leading-tight">
                              Order Email Alert (Direct Gmail — Google Script)
                            </h3>
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-xs ${
                                settingsDraft.orderEmailEnabled &&
                                isValidOrderEmailTarget(settingsDraft.orderNotificationEmail)
                                  ? 'bg-[#DCFCE7] text-[#166534] border border-[#86EFAC]'
                                  : 'bg-[#F1F5F9] text-[#475569] border border-[#CBD5E1]'
                              }`}
                            >
                              {settingsDraft.orderEmailEnabled &&
                              isValidOrderEmailTarget(settingsDraft.orderNotificationEmail)
                                ? 'LIVE'
                                : 'OFF'}
                            </span>
                          </div>
                          <p className="text-xs font-medium text-[#64748B] normal-case mt-0.5 leading-relaxed">
                            নতুন যেকোনো অর্ডার আসা মাত্রই সরাসরি Google সার্ভারের মাধ্যমে আপনার Gmail-এ অর্ডারের সম্পূর্ণ তথ্য চলে যাবে — কখনো ব্লক হয় না।
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(settingsDraft.orderEmailEnabled)}
                          aria-label="Enable Order Email Notification"
                          onClick={() =>
                            setSettingsDraft((s) => ({
                              ...s,
                              orderEmailEnabled: !s.orderEmailEnabled,
                            }))
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                            settingsDraft.orderEmailEnabled ? 'bg-[#007562]' : 'bg-[#CBD5E1]'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                              settingsDraft.orderEmailEnabled ? 'translate-x-5' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="space-y-3 text-xs">
                        <div>
                          <label className="block font-extrabold text-[#1D2327] mb-1.5">
                            GOOGLE APPS SCRIPT WEB APP URL (প্রস্তাবিত — অথবা Gmail)
                          </label>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={settingsDraft.orderNotificationEmail || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSettingsDraft((s) => ({
                                  ...s,
                                  orderNotificationEmail: val,
                                  orderEmailEnabled:
                                    !s.orderEmailEnabled &&
                                    !s.orderNotificationEmail &&
                                    isValidOrderEmailTarget(val)
                                      ? true
                                      : s.orderEmailEnabled,
                                }));
                              }}
                              placeholder="https://script.google.com/macros/s/.../exec"
                              className="normal-case w-full sm:max-w-md h-9 px-3 border border-[#8C8F94] rounded-xs bg-white font-mono text-xs focus:border-[#007562] focus:outline-none"
                            />
                            <div className="flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={async () => {
                                  const cleanTarget = cleanOrderEmailTarget(
                                    settingsDraft.orderNotificationEmail
                                  );
                                  if (
                                    settingsDraft.orderEmailEnabled &&
                                    !isValidOrderEmailTarget(cleanTarget)
                                  ) {
                                    showToast('সঠিক Google Apps Script Web App URL অথবা Gmail দিন');
                                    return;
                                  }
                                  const nextSettings = {
                                    ...settingsDraft,
                                    orderNotificationEmail: cleanTarget,
                                  };
                                  setSettingsDraft(nextSettings);
                                  const status = await saveSiteSettingsAsync(
                                    nextSettings,
                                    authToken
                                  );
                                  showToast(
                                    status.cloudSynced || status.serverSynced
                                      ? nextSettings.orderEmailEnabled
                                        ? 'অর্ডার ইমেইল সেটিংস LIVE সেভ হয়েছে!'
                                        : 'অর্ডার ইমেইল অ্যালার্ট বন্ধ করে সেভ করা হয়েছে।'
                                      : status.error
                                        ? `সেভ ব্যর্থ: ${formatFirestoreErrorForToast(status.error)}`
                                        : 'লোকাল সেভ হয়েছে — লাইভ সিঙ্কের জন্য Admin Gmail লগইন করুন।'
                                  );
                                }}
                                className="h-9 px-3.5 bg-[#007562] hover:bg-[#005C4D] text-white text-xs font-extrabold rounded-xs cursor-pointer shrink-0"
                              >
                                SAVE EMAIL LIVE
                              </button>
                              <button
                                type="button"
                                disabled={sendingTestOrderEmail}
                                onClick={async () => {
                                  const cleanTarget = cleanOrderEmailTarget(
                                    settingsDraft.orderNotificationEmail
                                  );
                                  if (!isValidOrderEmailTarget(cleanTarget)) {
                                    showToast('টেস্ট করার আগে Google Apps Script Web App URL দিন');
                                    return;
                                  }
                                  setSendingTestOrderEmail(true);
                                  try {
                                    const result = await sendTestOrderEmail(
                                      cleanTarget,
                                      settingsDraft.siteName
                                    );
                                    showToast(result.message);
                                  } finally {
                                    setSendingTestOrderEmail(false);
                                  }
                                }}
                                className="h-9 px-3 border border-[#007562] text-[#007562] bg-white hover:bg-[#ECFDF5] text-xs font-extrabold rounded-xs cursor-pointer shrink-0 disabled:opacity-60"
                              >
                                {sendingTestOrderEmail ? 'SENDING...' : 'SEND TEST EMAIL'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const recipient =
                                    settingsDraft.orderNotificationEmail &&
                                    settingsDraft.orderNotificationEmail.includes('@')
                                      ? settingsDraft.orderNotificationEmail.trim()
                                      : settingsDraft.email?.trim() || 'info.sssmartdelivery@gmail.com';
                                  const code = buildGoogleAppsScriptCode(recipient);
                                  try {
                                    await navigator.clipboard.writeText(code);
                                    showToast(`Google Script কপি হয়েছে! (${recipient})`);
                                  } catch {
                                    showToast('কপি করা যায়নি — ব্রাউজার পারমিশন চেক করুন।');
                                  }
                                }}
                                className="h-9 px-3 border border-[#CBD5E1] text-[#0F172A] bg-[#F8FAFC] hover:bg-[#E2E8F0] text-xs font-extrabold rounded-xs cursor-pointer shrink-0"
                              >
                                COPY SCRIPT
                              </button>
                            </div>
                          </div>
                          <p className="mt-1.5 text-[11px] font-medium text-[#64748B] normal-case">
                            চেকআউট, ল্যান্ডিং পেজ এবং ম্যানুয়াল অর্ডার — সব অর্ডারই অটোমেটিক আপনার Gmail-এ যাবে। (ফ্রি Gmail দৈনিক ~১০০টি ইমেইল সাপোর্ট করে।)
                          </p>
                        </div>

                        <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xs p-3 text-[11px] text-[#334155] normal-case space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-extrabold text-[#0F172A]">
                              ১ বার চালু করার সহজ নিয়ম (Google — কখনো ব্লক হয় না):
                            </span>
                            <a
                              href="https://script.google.com/home/start"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#007562] font-bold hover:underline"
                            >
                              Google Apps Script খুলুন ↗
                            </a>
                          </div>
                          <ol className="list-decimal list-inside space-y-1 leading-relaxed text-[#475569]">
                            <li><strong>COPY SCRIPT</strong> বাটনে ক্লিক করে কোডটি কপি করুন, তারপর <strong>script.google.com → New project</strong> খুলে আগের কোড মুছে পেস্ট করে <strong>Save</strong> করুন।</li>
                            <li>উপরে <strong>Deploy → New deployment → Select type: Web app</strong> দিয়ে <strong>Execute as: Me</strong> এবং <strong>Who has access: Anyone</strong> সিলেক্ট করে <strong>Deploy</strong> করুন (প্রথমবার Allow দিন)।</li>
                            <li>পাওয়া <strong>Web app URL</strong> (<code>https://script.google.com/macros/s/.../exec</code>) উপরের ঘরে পেস্ট করে <strong>SAVE EMAIL LIVE</strong> এবং <strong>SEND TEST EMAIL</strong> চাপুন।</li>
                          </ol>
                        </div>
                      </div>
                    </div>

                    {/* E-Commerce SEO & Meta Data Card */}
                    <div className="bg-white border border-[#DCDCDE] rounded-sm p-4 sm:p-5 space-y-4">
                      <div className="border-b border-[#E2E8F0] pb-3">
                        <h3 className="text-base font-extrabold text-[#0F172A] normal-case leading-tight">
                          E-Commerce SEO &amp; Meta Data
                        </h3>
                        <p className="text-xs font-medium text-[#64748B] normal-case mt-0.5 leading-relaxed">
                          Define dynamic SEO tags for your store to rank better on Google and social media.
                        </p>
                      </div>

                      <div className="space-y-4 text-xs">
                        <div>
                          <label className="block font-extrabold text-[#1D2327] mb-1.5">
                            STORE META TITLE *
                          </label>
                          <input
                            type="text"
                            maxLength={160}
                            value={settingsDraft.seoTitle || ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, seoTitle: e.target.value }))
                            }
                            placeholder="Best Online Shopping Store in Bangladesh"
                            className="normal-case w-full h-10 px-3 border border-[#CBD5E1] rounded-sm bg-white text-sm font-medium text-[#0F172A] focus:border-[#007562] focus:outline-none"
                          />
                          <p className="mt-1 text-[11px] font-medium text-[#64748B] normal-case">
                            This title overrides the default site name in the browser tab and search engines.
                          </p>
                        </div>

                        <div>
                          <label className="block font-extrabold text-[#1D2327] mb-1.5">
                            META KEYWORDS
                          </label>
                          <input
                            type="text"
                            maxLength={600}
                            value={settingsDraft.seoKeywords || ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, seoKeywords: e.target.value }))
                            }
                            placeholder="online shopping bd, ss smart delivery, buy clothes online bd..."
                            className="normal-case w-full h-10 px-3 border border-[#CBD5E1] rounded-sm bg-white text-sm font-medium text-[#0F172A] focus:border-[#007562] focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="block font-extrabold text-[#1D2327] mb-1.5">
                            META DESCRIPTION
                          </label>
                          <textarea
                            rows={3}
                            maxLength={500}
                            value={settingsDraft.seoDescription || ''}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({ ...s, seoDescription: e.target.value }))
                            }
                            placeholder="Shop premium fashion for all ages, smart gadgets, electronics & home decor..."
                            className="normal-case w-full px-3 py-2.5 border border-[#CBD5E1] rounded-sm bg-white text-sm font-medium text-[#0F172A] leading-relaxed focus:border-[#007562] focus:outline-none resize-y"
                          />
                        </div>
                      </div>
                    </div>

                    <WpMetaBox title="PAYMENTS, COURIER & TRACKING">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-xs">
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">BKASH MERCHANT NO.</label>
                          <input
                            type="text"
                            value={settingsDraft.bkashNumber || ''}
                            onChange={(e) => setSettingsDraft((s) => ({ ...s, bkashNumber: e.target.value }))}
                            placeholder="01XXXXXXXXX"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white font-mono"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">NAGAD MERCHANT NO.</label>
                          <input
                            type="text"
                            value={settingsDraft.nagadNumber || ''}
                            onChange={(e) => setSettingsDraft((s) => ({ ...s, nagadNumber: e.target.value }))}
                            placeholder="01XXXXXXXXX"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white font-mono"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">COURIER PARTNER</label>
                          <input
                            type="text"
                            value={settingsDraft.courierName || ''}
                            onChange={(e) => setSettingsDraft((s) => ({ ...s, courierName: e.target.value }))}
                            placeholder="STEADFAST / PATHAO / REDX"
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white"
                          />
                        </div>
                      </div>
                    </WpMetaBox>
                  </div>

                  <div className="lg:col-span-4 space-y-4">
                    <WpMetaBox title="PUBLISH SETTINGS">
                      <div className="space-y-3 text-xs">
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">DHAKA DELIVERY (৳)</label>
                          <input
                            type="number"
                            min={0}
                            value={settingsDraft.dhakaDeliveryCharge}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({
                                ...s,
                                dhakaDeliveryCharge: Number(e.target.value),
                              }))
                            }
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">OUTSIDE DHAKA (৳)</label>
                          <input
                            type="number"
                            min={0}
                            value={settingsDraft.outsideDeliveryCharge}
                            onChange={(e) =>
                              setSettingsDraft((s) => ({
                                ...s,
                                outsideDeliveryCharge: Number(e.target.value),
                              }))
                            }
                            className="w-full h-9 px-3 border border-[#8C8F94] bg-white tabular-nums"
                          />
                        </div>
                        <div className="pt-2 border-t border-[#DCDCDE] flex flex-col gap-2">
                          <button
                            type="submit"
                            className="w-full py-2.5 bg-[#007562] hover:bg-[#005C4D] text-white text-xs font-bold cursor-pointer"
                          >
                            SAVE SETTINGS LIVE
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setSettingsDraft(DEFAULT_SITE_SETTINGS);
                              const status = await saveSiteSettingsAsync(
                                DEFAULT_SITE_SETTINGS,
                                authToken
                              );
                              showToast(
                                status.cloudSynced || status.serverSynced
                                  ? 'Reset to defaults LIVE on all devices!'
                                  : status.error
                                    ? `Cloud sync failed: ${formatFirestoreErrorForToast(status.error)}`
                                    : 'Reset locally — connect Live Cloud to sync all devices!'
                              );
                            }}
                            className="w-full py-2 border border-[#C3C4C7] bg-[#F6F7F7] text-xs font-bold text-[#50575E] hover:bg-[#F0F0F1] cursor-pointer"
                          >
                            RESET DEFAULTS
                          </button>
                        </div>
                      </div>
                    </WpMetaBox>

                    <WpMetaBox title="BACKUP & RESTORE (JSON)">
                      <p className="text-[11px] text-[#50575E] mb-3">
                        EXPORT OR RESTORE ALL ORDERS, PRODUCTS, CATEGORIES, COUPONS &amp; SETTINGS.
                      </p>
                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          onClick={exportFullStoreBackup}
                          className="w-full py-2 border border-[#2271B1] text-[#2271B1] bg-white hover:bg-[#F6F7F7] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>EXPORT JSON</span>
                        </button>
                        <label className="w-full py-2 bg-[#0B1E40] hover:bg-[#132C5C] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>RESTORE JSON</span>
                          <input
                            type="file"
                            accept="application/json"
                            onChange={handleRestoreBackup}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </WpMetaBox>

                    <WpMetaBox title="AI SKILL FILE (SKILL.md)">
                      <p className="text-[11px] text-[#50575E] mb-3 normal-case">
                        এই <strong>SKILL.md</strong> ফাইলটি ডাউনলোড করে যেকোনো AI-কে দিলেই হুবহু একই ডিজাইন, ফিচার, অ্যাডমিন প্যানেল, ল্যান্ডিং পেজ ও WordPress/হোস্টিং সেটআপসহ সম্পূর্ণ ওয়েবসাইট বানিয়ে দেবে। (কোনো পাসওয়ার্ড, API কী বা কাস্টমারের তথ্য থাকবে না।)
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const file = downloadWebsiteSkillFile({
                            settings: settingsDraft,
                            categories,
                            coupons,
                            offers,
                            products,
                            landingPages,
                          });
                          showToast(`Skill file ডাউনলোড হয়েছে: ${file}`);
                        }}
                        className="w-full py-2.5 bg-[#007562] hover:bg-[#005C4D] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>DOWNLOAD SKILL.md</span>
                      </button>
                    </WpMetaBox>
                  </div>
                </form>

                {/* Standalone Admin Login Credentials Form (never nested inside settings form) */}
                <WpMetaBox
                  title="ADMIN LOGIN CREDENTIALS (GMAIL ও পাসওয়ার্ড পরিবর্তন করুন)"
                  headerRight={<Lock className="w-4 h-4 text-[#007562]" />}
                >
                  <form onSubmit={handleUpdateCredentials} className="space-y-3 text-xs">
                    {credMessage && (
                      <div
                        className={`p-2.5 rounded-xs font-bold ${
                          credMessage.type === 'ok'
                            ? 'bg-[#E8FAF0] text-[#065F46] border border-[#A7F3D0]'
                            : 'bg-red-50 text-red-700 border border-red-200'
                        }`}
                      >
                        {credMessage.text}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block font-bold text-[#1D2327] mb-1">
                          Current Password{' '}
                          {firebaseAdminConnected && !hasFirebasePasswordProvider(firebaseUser)
                            ? '(প্রথমবার লাগবে না)'
                            : '*'}
                        </label>
                        <input
                          type="password"
                          required={
                            !(firebaseAdminConnected && !hasFirebasePasswordProvider(firebaseUser))
                          }
                          disabled={
                            firebaseAdminConnected && !hasFirebasePasswordProvider(firebaseUser)
                          }
                          value={credCurrentPassword}
                          onChange={(e) => setCredCurrentPassword(e.target.value)}
                          placeholder={
                            firebaseAdminConnected && !hasFirebasePasswordProvider(firebaseUser)
                              ? 'Not set yet'
                              : 'Current password'
                          }
                          className="normal-case w-full h-9 px-3 border border-[#8C8F94] bg-white disabled:bg-gray-100"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-[#1D2327] mb-1">
                          Admin Gmail
                        </label>
                        <input
                          type="email"
                          value={credNewUsername}
                          onChange={(e) => setCredNewUsername(e.target.value)}
                          placeholder={ADMIN_FIREBASE_EMAIL}
                          className="normal-case w-full h-9 px-3 border border-[#8C8F94] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-[#1D2327] mb-1">
                          New Password (min 6)
                        </label>
                        <input
                          type="password"
                          value={credNewPassword}
                          onChange={(e) => setCredNewPassword(e.target.value)}
                          placeholder="Enter new password"
                          className="normal-case w-full h-9 px-3 border border-[#8C8F94] bg-white"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                      <span className="text-[11px] font-semibold text-[#475569] normal-case">
                        Active Gmail:{' '}
                        <strong className="text-[#0B1E40]">
                          {firebaseUser?.email || adminUsername || ADMIN_FIREBASE_EMAIL}
                        </strong>
                      </span>
                      <button
                        type="submit"
                        disabled={credSaving}
                        className="px-5 py-2 bg-[#0B1E40] hover:bg-[#007562] text-white text-xs font-bold disabled:opacity-50 cursor-pointer transition-colors"
                      >
                        {credSaving ? 'Updating...' : 'Update Gmail & Password'}
                      </button>
                    </div>
                  </form>
                </WpMetaBox>
              </div>
            )}

            {/* 5. Unlimited Landing Pages Builder with Auto Shareable Links */}
            {section === 'landing' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
                <form onSubmit={handleCreateLandingPage} className="lg:col-span-5">
                  <WpMetaBox
                    title={
                      editingLpId
                        ? 'EDIT LANDING PAGE & SAVE CHANGES'
                        : 'CREATE UNLIMITED LANDING PAGE + AUTO LINK'
                    }
                    headerRight={
                      editingLpId ? (
                        <button
                          type="button"
                          onClick={resetLpDraft}
                          className="text-[10px] font-extrabold text-[#DC2626] hover:underline cursor-pointer"
                        >
                          CANCEL EDIT
                        </button>
                      ) : undefined
                    }
                  >
                    <div className="space-y-2.5 text-xs">
                      <div>
                        <label className="block font-bold text-[#1D2327] mb-1">CAMPAIGN HEADLINE *</label>
                        <input
                          type="text"
                          required
                          value={lpDraft.headline}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLpDraft((l) => ({
                              ...l,
                              headline: val,
                              slug: l.slug ? l.slug : slugifyText(val),
                            }));
                          }}
                          placeholder="EID SPECIAL JAMDANI OFFER!"
                          className="w-full h-9 px-2.5 border border-[#8C8F94] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-[#1D2327] mb-1">
                          AUTO URL SLUG (UNIQUE SHARE LINK)
                        </label>
                        <div className="flex items-center border border-[#8C8F94] bg-white overflow-hidden">
                          <span className="px-2 h-9 flex items-center bg-[#F1F5F9] text-[10px] font-mono font-bold text-[#475569] border-r border-[#CBD5E1] shrink-0">
                            /?LP=
                          </span>
                          <input
                            type="text"
                            value={lpDraft.slug}
                            onChange={(e) =>
                              setLpDraft((l) => ({ ...l, slug: slugifyText(e.target.value) }))
                            }
                            placeholder="eid-jamdani-offer"
                            className="flex-1 h-9 px-2 bg-white font-mono text-[11px] focus:outline-none min-w-0"
                          />
                        </div>
                        <div className="mt-1 text-[10px] font-mono text-[#007562] truncate flex items-center gap-1">
                          <Link2 className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            {getLandingPageUrl(
                              lpDraft.slug || slugifyText(lpDraft.headline) || 'your-offer'
                            )}
                          </span>
                        </div>
                      </div>
                      <div>
                        <label className="block font-bold text-[#1D2327] mb-1">LINKED PRODUCT</label>
                        <select
                          value={lpDraft.productId}
                          onChange={(e) => {
                            const p = products.find((x) => x.id === e.target.value);
                            setLpDraft((l) => ({
                              ...l,
                              productId: e.target.value,
                              offerPrice: p ? getDiscountedPrice(p.price, p.discountPercent, p.salePrice) : l.offerPrice,
                              regularPrice: p ? p.price : l.regularPrice,
                            }));
                          }}
                          className="w-full h-9 px-2 border border-[#8C8F94] bg-white"
                        >
                          {products.slice(0, 200).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.sku})
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Custom Main Image Save Control */}
                      <div className="p-2.5 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xs space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="font-extrabold text-[#0B1E40] flex items-center gap-1">
                            <ImageIcon className="w-3.5 h-3.5 text-[#007562]" />
                            <span>MAIN IMAGE (মূল ছবি সেভ করুন)</span>
                          </label>
                          <div className="flex items-center gap-1.5">
                            <label className="inline-flex items-center gap-1 px-2 py-1 bg-[#007562] hover:bg-[#005C4D] text-white text-[10px] font-extrabold rounded-xs cursor-pointer">
                              <Upload className="w-3 h-3" />
                              <span>UPLOAD</span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={handleLpMainImageUpload}
                                className="hidden"
                              />
                            </label>
                            {lpDraft.mainImage && (
                              <button
                                type="button"
                                onClick={() => setLpDraft((l) => ({ ...l, mainImage: '' }))}
                                className="p-1 bg-[#FEE2E2] text-[#B91C1C] hover:bg-[#DC2626] hover:text-white rounded-xs cursor-pointer"
                                title="Clear custom main image"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <input
                          type="text"
                          value={lpDraft.mainImage}
                          onChange={(e) => setLpDraft((l) => ({ ...l, mainImage: e.target.value }))}
                          placeholder="Paste image URL or upload above (optional)"
                          className="w-full h-8 px-2 border border-[#94A3B8] bg-white text-[11px]"
                        />
                        {(lpDraft.mainImage ||
                          products.find((x) => x.id === lpDraft.productId)?.image) && (
                          <div className="flex items-center gap-2.5">
                            <div className="w-16 h-16 bg-white border border-[#CBD5E1] rounded-xs p-1 flex items-center justify-center shrink-0">
                              <SafeImage
                                src={
                                  lpDraft.mainImage ||
                                  products.find((x) => x.id === lpDraft.productId)?.image || ''
                                }
                                alt="Main preview"
                                className="w-full h-full object-contain"
                              />
                            </div>
                            <div className="text-[10.5px] font-semibold text-[#475569] leading-snug">
                              {lpDraft.mainImage
                                ? 'Custom main image selected — saves with landing page.'
                                : 'Using linked product photo. Upload or paste URL to override.'}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">OFFER PRICE (৳)</label>
                          <input
                            type="number"
                            value={lpDraft.offerPrice}
                            onChange={(e) => setLpDraft((l) => ({ ...l, offerPrice: Number(e.target.value) }))}
                            className="w-full h-9 px-2.5 border border-[#8C8F94] bg-white tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-[#1D2327] mb-1">REGULAR PRICE (৳)</label>
                          <input
                            type="number"
                            value={lpDraft.regularPrice}
                            onChange={(e) => setLpDraft((l) => ({ ...l, regularPrice: Number(e.target.value) }))}
                            className="w-full h-9 px-2.5 border border-[#8C8F94] bg-white tabular-nums"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block font-bold text-[#1D2327] mb-1">BADGE TEXT</label>
                        <input
                          type="text"
                          value={lpDraft.badgeText}
                          onChange={(e) => setLpDraft((l) => ({ ...l, badgeText: e.target.value }))}
                          className="w-full h-9 px-2.5 border border-[#8C8F94] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-[#1D2327] mb-1">SUBHEADLINE</label>
                        <textarea
                          rows={2}
                          value={lpDraft.subheadline}
                          onChange={(e) => setLpDraft((l) => ({ ...l, subheadline: e.target.value }))}
                          className="w-full px-2.5 py-1.5 border border-[#8C8F94] bg-white resize-none"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-[#1D2327] mb-1">BULLET HIGHLIGHTS (1 PER LINE)</label>
                        <textarea
                          rows={3}
                          value={lpDraft.highlightsText}
                          onChange={(e) => setLpDraft((l) => ({ ...l, highlightsText: e.target.value }))}
                          className="w-full px-2.5 py-1.5 border border-[#8C8F94] bg-white resize-none"
                        />
                      </div>

                      {/* Related Category + Bottom Products & Sizes Config */}
                      <div className="p-2.5 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xs space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="font-extrabold text-[#0B1E40]">
                            নিচের প্রোডাক্ট ও সাইজ সেট করুন (BOTTOM 8)
                          </label>
                          <span className="text-[10px] font-extrabold text-[#007562] bg-[#ECFDF5] border border-[#007562]/25 px-1.5 py-0.5 rounded-xs shrink-0">
                            {lpDraft.relatedProductIds.length}/8 SELECTED
                          </span>
                        </div>
                        <p className="text-[10px] font-semibold text-[#475569] leading-snug">
                          এখানে যে প্রোডাক্টগুলো যোগ করবেন তার ছবিগুলো মূল বড় ইমেজের জায়গায় একটা পর একটা ঘুরবে এবং নিচে সাইজ বক্স (M, L, XL, XXL) সহ শো করবে।
                        </p>

                        {/* Selected Bottom Products with Reorder & Inline Size Editor */}
                        {lpDraft.relatedProductIds.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10.5px] font-extrabold text-[#0B1E40]">
                                SELECTED BOTTOM PRODUCTS ({lpDraft.relatedProductIds.length})
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setLpDraft((l) => ({ ...l, relatedProductIds: [] }))
                                }
                                className="text-[10px] font-bold text-[#DC2626] hover:underline cursor-pointer"
                              >
                                CLEAR ALL
                              </button>
                            </div>
                            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                              {lpDraft.relatedProductIds.map((id, idx) => {
                                const rp = products.find((p) => p.id === id);
                                if (!rp) return null;
                                const sizeVal =
                                  lpSizeDrafts[rp.id] !== undefined
                                    ? lpSizeDrafts[rp.id]
                                    : (rp.variants || []).join(', ');
                                return (
                                  <div
                                    key={rp.id}
                                    className="p-2 bg-white border border-[#CBD5E1] rounded-xs space-y-1.5"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="w-5 h-5 rounded-xs bg-[#0B1E40] text-white text-[10px] font-black flex items-center justify-center shrink-0">
                                        {idx + 1}
                                      </span>
                                      <div className="w-8 h-8 bg-white border border-[#E2E8F0] p-0.5 shrink-0 flex items-center justify-center">
                                        <SafeImage
                                          src={rp.image}
                                          alt={rp.name}
                                          className="w-full h-full object-contain"
                                        />
                                      </div>
                                      <div className="min-w-0 flex-1 leading-tight">
                                        <div className="text-[11px] font-extrabold text-[#0B1E40] truncate">
                                          {rp.name}
                                        </div>
                                        <div className="text-[10px] font-mono text-[#64748B] truncate">
                                          {rp.sku} ·{' '}
                                          <strong className="text-[#EA580C]">
                                            {formatBDT(rp.price)}
                                          </strong>
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-0.5 shrink-0">
                                        <button
                                          type="button"
                                          disabled={idx === 0}
                                          onClick={() => handleMoveLpRelatedProduct(rp.id, -1)}
                                          aria-label="Move up"
                                          className="w-6 h-6 border border-[#CBD5E1] rounded-xs flex items-center justify-center text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-30 cursor-pointer"
                                        >
                                          <ArrowUp className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={idx === lpDraft.relatedProductIds.length - 1}
                                          onClick={() => handleMoveLpRelatedProduct(rp.id, 1)}
                                          aria-label="Move down"
                                          className="w-6 h-6 border border-[#CBD5E1] rounded-xs flex items-center justify-center text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-30 cursor-pointer"
                                        >
                                          <ArrowDown className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleToggleLpRelatedProduct(rp.id)}
                                          aria-label="Remove product"
                                          className="w-6 h-6 border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#DC2626] hover:text-white rounded-xs flex items-center justify-center cursor-pointer"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1">
                                      <input
                                        type="text"
                                        value={sizeVal}
                                        onChange={(e) =>
                                          setLpSizeDrafts((prev) => ({
                                            ...prev,
                                            [rp.id]: e.target.value,
                                          }))
                                        }
                                        placeholder="সাইজ লিখুন: M, L, XL, XXL"
                                        className="flex-1 min-w-0 h-7 px-2 border border-[#CBD5E1] bg-[#F8FAFC] text-[10.5px] font-bold rounded-xs"
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setLpSizeDrafts((prev) => ({
                                            ...prev,
                                            [rp.id]: 'M, L, XL, XXL',
                                          }))
                                        }
                                        className="h-7 px-1.5 border border-[#CBD5E1] bg-white hover:bg-[#FFF7ED] text-[9.5px] font-extrabold text-[#0B1E40] rounded-xs shrink-0 cursor-pointer"
                                        title="Quick fill M, L, XL, XXL"
                                      >
                                        M-XXL
                                      </button>
                                      <button
                                        type="button"
                                        disabled={lpSavingSizeId === rp.id}
                                        onClick={() =>
                                          void handleSaveBottomProductSizes(rp, sizeVal)
                                        }
                                        className="h-7 px-2 bg-[#007562] hover:bg-[#005C4D] disabled:opacity-60 text-white text-[10px] font-extrabold rounded-xs shrink-0 cursor-pointer"
                                      >
                                        {lpSavingSizeId === rp.id ? '...' : 'SAVE'}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div>
                          <label className="block text-[10.5px] font-bold text-[#334155] mb-1">
                            CATEGORY (AUTO-FILL 8 PRODUCTS)
                          </label>
                          <select
                            value={lpDraft.relatedCategory}
                            onChange={(e) =>
                              setLpDraft((l) => ({ ...l, relatedCategory: e.target.value }))
                            }
                            className="w-full h-8 px-2 border border-[#94A3B8] bg-white text-[11px]"
                          >
                            <option value="">AUTO (LINKED PRODUCT CATEGORY)</option>
                            {categories.map((cat) => (
                              <option key={cat.slug} value={cat.slug}>
                                {cat.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1.5">
                          <span className="block text-[10.5px] font-bold text-[#334155]">
                            PICK BOTTOM PRODUCTS (UP TO 8 — NAME / SKU / CATEGORY)
                          </span>
                          <input
                            type="text"
                            value={lpRelatedSearch}
                            onChange={(e) => setLpRelatedSearch(e.target.value)}
                            placeholder="Search product name, SKU or category..."
                            className="w-full h-7 px-2 border border-[#94A3B8] bg-white text-[11px]"
                          />
                          <div className="max-h-40 overflow-y-auto divide-y divide-[#E2E8F0] border border-[#CBD5E1] bg-white">
                            {filteredLpRelatedProducts.length === 0 ? (
                              <div className="p-2 text-[10.5px] text-center text-[#64748B]">
                                No matching products.
                              </div>
                            ) : (
                              filteredLpRelatedProducts.map((rp) => {
                                const checked = lpDraft.relatedProductIds.includes(rp.id);
                                const disabled = !checked && lpDraft.relatedProductIds.length >= 8;
                                const sizesText =
                                  rp.variants && rp.variants.length > 0
                                    ? rp.variants.join(', ')
                                    : '';
                                return (
                                  <label
                                    key={rp.id}
                                    className={`flex items-center gap-2 px-2 py-1.5 text-[11px] cursor-pointer ${
                                      checked
                                        ? 'bg-[#ECFDF5] font-bold text-[#065F46]'
                                        : disabled
                                          ? 'opacity-50 cursor-not-allowed text-[#64748B]'
                                          : 'hover:bg-[#F8FAFC] text-[#1E293B]'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={disabled}
                                      onChange={() => handleToggleLpRelatedProduct(rp.id)}
                                      className="accent-[#007562] shrink-0"
                                    />
                                    <div className="w-7 h-7 bg-white border border-[#E2E8F0] p-0.5 shrink-0 flex items-center justify-center">
                                      <SafeImage
                                        src={rp.image}
                                        alt={rp.name}
                                        className="w-full h-full object-contain"
                                      />
                                    </div>
                                    <div className="min-w-0 flex-1 leading-tight">
                                      <div className="truncate">{rp.name}</div>
                                      <div className="text-[9.5px] font-mono text-[#64748B] truncate">
                                        {rp.sku}
                                        {sizesText ? ` · সাইজ: ${sizesText}` : ' · সাইজ নেই'}
                                      </div>
                                    </div>
                                    <span className="text-[10px] font-bold text-[#EA580C] tabular-nums shrink-0">
                                      {formatBDT(rp.price)}
                                    </span>
                                  </label>
                                );
                              })
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="submit"
                        className="flex-1 py-2.5 bg-[#007562] hover:bg-[#005C4D] text-white text-xs font-extrabold cursor-pointer"
                      >
                        {editingLpId ? 'SAVE & UPDATE LANDING PAGE' : 'PUBLISH & GENERATE LINK'}
                      </button>
                      {editingLpId && (
                        <button
                          type="button"
                          onClick={resetLpDraft}
                          className="px-3 py-2.5 border border-[#94A3B8] bg-white hover:bg-[#F1F5F9] text-[#334155] text-xs font-extrabold cursor-pointer"
                        >
                          CANCEL
                        </button>
                      )}
                    </div>
                  </WpMetaBox>
                </form>

                <div className="lg:col-span-7">
                  <WpMetaBox
                    title={`PUBLISHED LANDING PAGES (${filteredLandingPages.length})`}
                    noPadding
                    headerRight={
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={lpSearch}
                          onChange={(e) => {
                            setLpSearch(e.target.value);
                            setLpPage(1);
                          }}
                          placeholder="SEARCH SLUG / TITLE..."
                          className="h-7 w-40 sm:w-48 pl-7 pr-2 border border-[#94A3B8] rounded-xs bg-white text-[11px] font-bold"
                        />
                      </div>
                    }
                  >
                    <div className="divide-y divide-[#DCDCDE]">
                      {visibleLandingPages.length === 0 ? (
                        <div className="p-8 text-center text-xs font-bold text-[#64748B]">
                          NO LANDING PAGES MATCH YOUR SEARCH.
                        </div>
                      ) : (
                        visibleLandingPages.map((lp) => {
                          const prod = products.find((p) => p.id === lp.productId);
                          const liveUrl = getLandingPageUrl(lp.slug);
                          return (
                            <div
                              key={lp.id}
                              className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F6F7F7]"
                            >
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <div className="text-[13px] font-extrabold text-[#0F172A] truncate">
                                  {lp.headline}
                                </div>
                                <div className="text-[11px] font-bold text-[#334155] truncate">
                                  {prod?.name || lp.productId} · OFFER:{' '}
                                  <strong className="text-[#EA580C] font-black tabular-nums">
                                    {formatBDT(lp.offerPrice)}
                                  </strong>
                                </div>
                                <div className="text-[10.5px] font-mono font-bold text-[#007562] truncate">
                                  {liveUrl}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openLpCustomizerForConfig(lp)}
                                  title="CUSTOMIZE COLORS, IMAGE, SIZE & PREVIEW LIVE"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-[11px] font-extrabold rounded-xs cursor-pointer"
                                >
                                  <Palette className="w-3 h-3" />
                                  <span>CUSTOMIZE</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleEditLandingPage(lp)}
                                  title="EDIT IMAGE, TEXT & 8 PRODUCTS"
                                  className="inline-flex items-center gap-1 px-2 py-1.5 border border-[#0B1E40] bg-white text-[#0B1E40] hover:bg-[#0B1E40] hover:text-white text-[11px] font-extrabold rounded-xs cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>EDIT</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyLpLink(lp)}
                                  title="COPY LIVE LINK"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#007562] hover:bg-[#005C4D] text-white text-[11px] font-extrabold rounded-xs cursor-pointer"
                                >
                                  {copiedLpId === lp.id ? (
                                    <Check className="w-3 h-3" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  <span>{copiedLpId === lp.id ? 'COPIED' : 'COPY LINK'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setFbPostTarget(lp)}
                                  title="DOWNLOAD IMAGE & AUTO-GENERATE FACEBOOK POST WITH AI"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#1877F2] hover:bg-[#1465D1] text-white text-[11px] font-extrabold rounded-xs cursor-pointer"
                                >
                                  <Share2 className="w-3 h-3" />
                                  <span>FACEBOOK POST</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onPreviewLandingPage(lp.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#F26522] hover:bg-[#D95316] text-white text-[11px] font-extrabold rounded-xs cursor-pointer"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>OPEN</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateLandingPage(lp)}
                                  title="DUPLICATE WITH NEW LINK"
                                  className="px-2 py-1.5 border border-[#2271B1] bg-white text-[#2271B1] hover:bg-[#2271B1] hover:text-white text-[11px] font-extrabold rounded-xs cursor-pointer"
                                >
                                  CLONE
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (editingLpId === lp.id) resetLpDraft();
                                    const status = await saveLandingPagesAsync(
                                      landingPages.filter((x) => x.id !== lp.id),
                                      authToken
                                    );
                                    showToast(
                                      status.cloudSynced || status.serverSynced
                                        ? 'Landing page deleted LIVE on all devices!'
                                        : 'Deleted locally — connect Live Cloud to sync all devices!'
                                    );
                                  }}
                                  className="w-7 h-7 border border-[#EF4444] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#DC2626] hover:text-white flex items-center justify-center rounded-xs cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                    <div className="px-3 border-t border-[#CBD5E1] bg-[#F8FAFC]">
                      <PaginationBar
                        currentPage={safeLpPage}
                        totalItems={filteredLandingPages.length}
                        pageSize={ADMIN_LIST_PAGE_SIZE}
                        onPageChange={setLpPage}
                      />
                    </div>
                  </WpMetaBox>

                  <div className="mt-4">
                    <WpMetaBox
                      title={`AUTO-GENERATED PRODUCT LANDING PAGES (${products.length})`}
                      noPadding
                      headerRight={
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={autoLpSearch}
                            onChange={(e) => setAutoLpSearch(e.target.value)}
                            placeholder="SEARCH PRODUCT..."
                            className="h-7 w-40 sm:w-48 pl-7 pr-2 border border-[#94A3B8] rounded-xs bg-white text-[11px] font-bold"
                          />
                        </div>
                      }
                    >
                      <div className="divide-y divide-[#DCDCDE] max-h-[380px] overflow-y-auto">
                        {products
                          .filter((p) => {
                            const q = autoLpSearch.trim().toLowerCase();
                            if (!q) return true;
                            return (
                              (p.name || '').toLowerCase().includes(q) ||
                              (p.nameEn || '').toLowerCase().includes(q) ||
                              (p.sku || '').toLowerCase().includes(q)
                            );
                          })
                          .slice(0, 40)
                          .map((p) => {
                            const customLp = landingPages.find(
                              (lp) => lp.productId === p.id && lp.active !== false
                            );
                            return (
                              <div
                                key={p.id}
                                className="p-2.5 flex items-center justify-between gap-2.5 hover:bg-[#F6F7F7]"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <img
                                    src={customLp?.mainImage || p.image}
                                    alt={p.name}
                                    className="w-10 h-10 object-cover rounded-xs border border-[#CBD5E1] bg-white shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <div className="text-[12px] font-extrabold text-[#0F172A] truncate flex items-center gap-1.5">
                                      <span className="truncate">{p.name}</span>
                                      <span
                                        className={`px-1 py-0.5 text-[9px] font-black rounded-xs shrink-0 ${
                                          customLp
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : 'bg-amber-100 text-amber-800'
                                        }`}
                                      >
                                        {customLp ? 'CUSTOMIZED' : 'AUTO'}
                                      </span>
                                    </div>
                                    <div className="text-[10.5px] font-mono text-[#64748B] truncate">
                                      SKU: {p.sku} · {formatBDT(getDiscountedPrice(p.price, p.discountPercent, p.salePrice))}
                                    </div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => openLpCustomizerForProduct(p)}
                                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-[10.5px] font-extrabold rounded-xs cursor-pointer"
                                >
                                  <Palette className="w-3 h-3" />
                                  <span>CUSTOMIZE</span>
                                </button>
                              </div>
                            );
                          })}
                      </div>
                    </WpMetaBox>
                  </div>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      <FacebookPostModal
        open={Boolean(fbPostTarget)}
        landingPage={fbPostTarget}
        product={fbPostTarget ? products.find((p) => p.id === fbPostTarget.productId) : undefined}
        settings={settings}
        authToken={authToken}
        onClose={() => setFbPostTarget(null)}
      />

      {customizingLp && (
        <LandingPageCustomizer
          open={Boolean(customizingLp)}
          initialConfig={customizingLp.config}
          isAutoNew={customizingLp.isAutoNew}
          product={products.find((p) => p.id === customizingLp.config.productId)}
          allProducts={products}
          settings={settings}
          saving={savingCustomLp}
          onClose={() => setCustomizingLp(null)}
          onSave={handleSaveCustomizedLp}
        />
      )}
    </div>
  );
}
