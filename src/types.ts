export type ActivePage = 'home' | 'shop' | 'track' | 'about' | 'contact' | 'landing' | 'product';

export type OrderStatus = 'Pending' | 'Processing' | 'Delivered' | 'Canceled';

export type DeliveryArea = 'dhaka' | 'outside';

export type PaymentMethod = 'cod' | 'bkash' | 'nagad' | 'card';

export interface ProductReview {
  id: string;
  author: string;
  rating: number;
  comment: string;
  date: string;
}

export interface Product {
  id: string;
  sku: string;
  postId?: string;
  name: string;
  nameEn: string;
  category: string;
  subcategory?: string;
  price: number;
  discountPercent?: number;
  salePrice?: number;
  dhakaDeliveryCharge?: number;
  outsideDeliveryCharge?: number;
  stock: number;
  unit?: string;
  material?: string;
  origin?: string;
  description: string;
  descriptionEn?: string;
  careInstructions?: string;
  image: string;
  gallery?: string[];
  variants?: string[];
  tags?: string[];
  featured?: boolean;
  directToLanding?: boolean;
  rating: number;
  reviews: ProductReview[];
  vendorId: string;
  createdAt: string;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  nameEn: string;
  subtitle: string;
  image: string;
  promoBanner?: string;
  subcategories?: string[];
}

export interface Vendor {
  id: string;
  name: string;
  location: string;
  specialty: string;
  since: string;
}

export interface CartItem {
  productId: string;
  sku: string;
  name: string;
  nameEn: string;
  price: number;
  originalPrice: number;
  discountPercent?: number;
  image: string;
  variant?: string;
  quantity: number;
  dhakaDeliveryCharge?: number;
  outsideDeliveryCharge?: number;
}

export interface OrderItem {
  productId: string;
  sku: string;
  name: string;
  variant?: string;
  price: number;
  quantity: number;
  image: string;
}

export interface Order {
  id: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  address: string;
  city: string;
  deliveryArea: DeliveryArea;
  paymentMethod: PaymentMethod;
  paymentSenderNumber?: string;
  transactionId?: string;
  couponCode?: string;
  discountAmount: number;
  subtotal: number;
  deliveryCharge: number;
  total: number;
  status: OrderStatus;
  note?: string;
  userId?: string;
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
}

export interface CustomerUser extends UserProfile {
  id: string;
  createdAt: string;
}

export type StoreGridColumns = 4 | 5 | 6;

export interface SiteSettings {
  siteName: string;
  siteNameEn: string;
  logoUrl?: string;
  faviconUrl?: string;
  tagline: string;
  ownerName: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  description: string;
  dhakaDeliveryCharge: number;
  outsideDeliveryCharge: number;
  freeDeliveryThreshold: number;
  noticeBarText: string;
  showNoticeBar: boolean;
  announcementBadge?: string;
  announcementTopEnabled?: boolean;
  announcementTopText?: string;
  announcementMiddleEnabled?: boolean;
  announcementMiddleText?: string;
  announcementBottomEnabled?: boolean;
  announcementBottomText?: string;
  facebookUrl: string;
  instagramUrl: string;
  youtubeUrl?: string;
  tiktokUrl?: string;
  messengerUrl?: string;
  websiteUrl?: string;
  privacyUrl?: string;
  termsUrl?: string;
  refundPolicyUrl?: string;
  shippingPolicyUrl?: string;
  // Monetization, Verification & Theme options
  bkashNumber?: string;
  nagadNumber?: string;
  metaPixelEnabled?: boolean;
  metaPixelId?: string;
  orderEmailEnabled?: boolean;
  orderNotificationEmail?: string;
  seoTitle?: string;
  seoKeywords?: string;
  seoDescription?: string;
  primaryColor?: string;
  gridCols?: StoreGridColumns;
  showLiveSupport?: boolean;
  showCategoryStrip?: boolean;
  courierName?: string;
}

export interface HeroSlide {
  id: string;
  kicker: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaCategory?: string;
  image: string;
  fullBanner?: boolean;
  gradient?: string;
}

export interface SpecialOfferSettings {
  heroSlides: HeroSlide[];
  popupEnabled: boolean;
  popupTitle: string;
  popupSubtitle: string;
  popupCouponCode: string;
  popupDiscountText: string;
  promoBannerTitle: string;
  promoBannerText: string;
}

export interface CouponDefinition {
  code: string;
  label: string;
  type: 'percent' | 'free_shipping';
  value: number;
  minOrder: number;
  active?: boolean;
}

export interface LandingPageConfig {
  id: string;
  slug: string;
  headline: string;
  subheadline: string;
  productId: string;
  offerPrice: number;
  regularPrice: number;
  badgeText: string;
  highlights: string[];
  ctaText: string;
  mainImage?: string;
  relatedCategory?: string;
  relatedProductIds?: string[];
  active: boolean;
  createdAt: string;
  customVariants?: string[];
  headerBgColor?: string;
  headerTextColor?: string;
  topBarBgColor?: string;
  topBarTextColor?: string;
  pageBgColor?: string;
  cardBgColor?: string;
  cardBorderColor?: string;
  formBgColor?: string;
  formBorderColor?: string;
  buttonBgColor?: string;
  buttonTextColor?: string;
  accentColor?: string;
}

export type PaymentMessageStatus = 'Unread' | 'Verified';

export interface PaymentMessage {
  id: string;
  method: 'bkash' | 'nagad';
  senderNumber: string;
  transactionId: string;
  amount?: number;
  customerName?: string;
  orderId?: string;
  note?: string;
  status: PaymentMessageStatus;
  createdAt: string;
  updatedAt?: string;
}

