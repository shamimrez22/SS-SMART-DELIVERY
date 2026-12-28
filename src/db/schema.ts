import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  name: text('name'),
  phone: text('phone'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull().default('product'),
    mimeType: text('mime_type').notNull(),
    dataBase64: text('data_base64').notNull(),
    sizeBytes: integer('size_bytes').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => ({
    kindIdx: index('media_assets_kind_idx').on(t.kind),
  })
);

export const categories = pgTable('categories', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  nameEn: text('name_en').notNull(),
  subtitle: text('subtitle').notNull(),
  image: text('image').notNull(),
  promoBanner: text('promo_banner'),
  subcategories: jsonb('subcategories').$type<string[]>(),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const coupons = pgTable('coupons', {
  id: text('id').primaryKey(),
  code: text('code').notNull(),
  label: text('label').notNull(),
  type: text('type').notNull(),
  value: doublePrecision('value').notNull(),
  minOrder: doublePrecision('min_order').notNull(),
  active: boolean('active').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const heroSlides = pgTable('hero_slides', {
  id: text('id').primaryKey(),
  kicker: text('kicker').notNull(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull(),
  ctaLabel: text('cta_label').notNull(),
  ctaCategory: text('cta_category'),
  image: text('image').notNull(),
  fullBanner: boolean('full_banner').notNull().default(false),
  gradient: text('gradient'),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const landingPages = pgTable('landing_pages', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull(),
  headline: text('headline').notNull(),
  subheadline: text('subheadline').notNull(),
  productId: text('product_id').notNull(),
  mainImage: text('main_image'),
  relatedCategory: text('related_category'),
  relatedProductIds: jsonb('related_product_ids').$type<string[]>(),
  offerPrice: doublePrecision('offer_price').notNull(),
  regularPrice: doublePrecision('regular_price').notNull(),
  badgeText: text('badge_text').notNull(),
  highlights: jsonb('highlights').$type<string[]>(),
  ctaText: text('cta_text').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: text('created_at').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const products = pgTable('products', {
  id: text('id').primaryKey(),
  sku: text('sku').notNull(),
  postId: text('post_id'),
  name: text('name').notNull(),
  nameEn: text('name_en').notNull(),
  category: text('category').notNull(),
  subcategory: text('subcategory'),
  price: doublePrecision('price').notNull(),
  discountPercent: doublePrecision('discount_percent'),
  dhakaDeliveryCharge: integer('dhaka_delivery_charge'),
  outsideDeliveryCharge: integer('outside_delivery_charge'),
  stock: integer('stock').notNull().default(0),
  unit: text('unit'),
  material: text('material'),
  origin: text('origin'),
  description: text('description').notNull(),
  descriptionEn: text('description_en'),
  careInstructions: text('care_instructions'),
  image: text('image').notNull(),
  gallery: jsonb('gallery').$type<string[]>(),
  variants: jsonb('variants').$type<string[]>(),
  tags: jsonb('tags').$type<string[]>(),
  featured: boolean('featured').notNull().default(false),
  directToLanding: boolean('direct_to_landing').notNull().default(false),
  rating: doublePrecision('rating').notNull().default(5),
  vendorId: text('vendor_id').notNull().default('v-rupgonj'),
  createdAt: text('created_at').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const orders = pgTable('orders', {
  id: text('id').primaryKey(),
  customerName: text('customer_name').notNull(),
  customerPhone: text('customer_phone').notNull(),
  customerEmail: text('customer_email'),
  address: text('address').notNull(),
  city: text('city').notNull(),
  deliveryArea: text('delivery_area').notNull(),
  paymentMethod: text('payment_method').notNull(),
  paymentSenderNumber: text('payment_sender_number'),
  transactionId: text('transaction_id'),
  couponCode: text('coupon_code'),
  discountAmount: doublePrecision('discount_amount').notNull().default(0),
  subtotal: doublePrecision('subtotal').notNull().default(0),
  deliveryCharge: doublePrecision('delivery_charge').notNull().default(0),
  total: doublePrecision('total').notNull().default(0),
  status: text('status').notNull().default('Pending'),
  items: jsonb('items').$type<Record<string, unknown>[]>().notNull(),
  note: text('note'),
  userId: text('user_id'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const paymentMessages = pgTable('payment_messages', {
  id: text('id').primaryKey(),
  method: text('method').notNull(),
  senderNumber: text('sender_number').notNull(),
  transactionId: text('transaction_id').notNull(),
  amount: doublePrecision('amount'),
  customerName: text('customer_name'),
  orderId: text('order_id'),
  note: text('note'),
  status: text('status').notNull().default('Unread'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const siteSettings = pgTable('site_settings', {
  id: text('id').primaryKey(),
  data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const storeMeta = pgTable('store_meta', {
  id: text('id').primaryKey(),
  data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});
