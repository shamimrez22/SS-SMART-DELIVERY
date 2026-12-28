import crypto from 'node:crypto';
import { count, desc, eq, sql } from 'drizzle-orm';
import { db, isCloudSqlConfigured } from './index.ts';
import { mediaAssets, orders, products, users } from './schema.ts';

const ALLOWED_IMAGE_MIMES = new Set([
  'image/webp',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
]);

export interface StoredMediaAsset {
  id: string;
  mimeType: string;
  dataBase64: string;
  sizeBytes: number;
}

export async function upsertUserFromFirebase(
  uid: string,
  email: string,
  name?: string | null,
  phone?: string | null
) {
  if (!isCloudSqlConfigured()) return null;
  try {
    const [row] = await db
      .insert(users)
      .values({
        uid,
        email,
        name: name || null,
        phone: phone || null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          name: name || null,
          phone: phone || null,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Cloud SQL user upsert failed:', error);
    throw new Error('Database operation failed. Please try again.', { cause: error });
  }
}

export async function saveMediaAssetFromDataUrl(
  dataUrl: string,
  kind = 'product'
): Promise<{ id: string; url: string; sizeBytes: number; mimeType: string }> {
  const match = String(dataUrl || '')
    .trim()
    .match(/^data:(image\/(?:webp|jpeg|jpg|png|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw new Error('Invalid image format. Only WebP, JPEG, PNG, and GIF are allowed.');
  }
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    throw new Error('Unsupported image MIME type.');
  }
  const cleanBase64 = match[2].replace(/\s+/g, '');
  const sizeBytes = Buffer.byteLength(cleanBase64, 'base64');
  if (sizeBytes <= 0 || sizeBytes > 2_500_000) {
    throw new Error('Image size must be between 1 byte and 2.5 MB.');
  }

  const hash = crypto.createHash('sha256').update(cleanBase64).digest('hex').slice(0, 16);
  const safeKind =
    String(kind || 'product')
      .replace(/[^a-z0-9-]/gi, '')
      .toLowerCase()
      .slice(0, 20) || 'product';
  const id = `${safeKind}-${hash}`;

  try {
    await db
      .insert(mediaAssets)
      .values({
        id,
        kind: safeKind,
        mimeType,
        dataBase64: cleanBase64,
        sizeBytes,
      })
      .onConflictDoNothing({ target: mediaAssets.id });

    return { id, url: `/api/media/${id}`, sizeBytes, mimeType };
  } catch (error) {
    console.error('Cloud SQL saveMediaAsset failed:', error);
    throw new Error('Failed to store uploaded image. Please try again.', { cause: error });
  }
}

export async function getMediaAssetById(id: string): Promise<StoredMediaAsset | null> {
  if (!/^[a-z0-9_-]{3,80}$/i.test(id)) return null;
  try {
    const [row] = await db
      .select({
        id: mediaAssets.id,
        mimeType: mediaAssets.mimeType,
        dataBase64: mediaAssets.dataBase64,
        sizeBytes: mediaAssets.sizeBytes,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, id))
      .limit(1);
    return row || null;
  } catch (error) {
    console.error('Cloud SQL getMediaAsset failed:', error);
    throw new Error('Failed to load image.', { cause: error });
  }
}

export async function upsertProductInCloudSql(raw: Record<string, unknown>) {
  const id = String(raw.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!id) throw new Error('Product ID is required.');
  const nowIso = new Date().toISOString();
  const values = {
    id,
    sku: String(raw.sku || '').slice(0, 80),
    postId: typeof raw.postId === 'string' && raw.postId.trim() ? raw.postId.trim().slice(0, 80) : null,
    name: String(raw.name || 'Product').slice(0, 240),
    nameEn: String(raw.nameEn || raw.name || '').slice(0, 240),
    category: String(raw.category || '').slice(0, 100),
    subcategory: typeof raw.subcategory === 'string' && raw.subcategory.trim() ? raw.subcategory.trim().slice(0, 100) : null,
    price: Math.max(0, Number(raw.price) || 0),
    discountPercent: typeof raw.discountPercent === 'number' ? Math.max(0, Math.min(99, raw.discountPercent)) : null,
    dhakaDeliveryCharge: typeof raw.dhakaDeliveryCharge === 'number' ? Math.max(0, Math.round(raw.dhakaDeliveryCharge)) : null,
    outsideDeliveryCharge: typeof raw.outsideDeliveryCharge === 'number' ? Math.max(0, Math.round(raw.outsideDeliveryCharge)) : null,
    stock: Math.max(0, Math.round(Number(raw.stock) || 0)),
    unit: typeof raw.unit === 'string' ? raw.unit.slice(0, 60) : null,
    material: typeof raw.material === 'string' ? raw.material.slice(0, 200) : null,
    origin: typeof raw.origin === 'string' ? raw.origin.slice(0, 160) : null,
    description: String(raw.description || '').slice(0, 4000),
    descriptionEn: typeof raw.descriptionEn === 'string' ? raw.descriptionEn.slice(0, 4000) : null,
    careInstructions: typeof raw.careInstructions === 'string' ? raw.careInstructions.slice(0, 1000) : null,
    image: String(raw.image || raw.imageUrl || '').slice(0, 2000),
    gallery: Array.isArray(raw.gallery)
      ? raw.gallery.slice(0, 8).map((g) => String(g).slice(0, 2000))
      : [],
    variants: Array.isArray(raw.variants)
      ? raw.variants.slice(0, 24).map((v) => String(v).slice(0, 80))
      : [],
    tags: Array.isArray(raw.tags)
      ? raw.tags.slice(0, 20).map((t) => String(t).slice(0, 60))
      : [],
    featured: Boolean(raw.featured),
    directToLanding: Boolean(raw.directToLanding),
    rating: Math.max(0, Math.min(5, Number(raw.rating) || 5)),
    vendorId: typeof raw.vendorId === 'string' ? raw.vendorId.slice(0, 80) : 'v-rupgonj',
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt.slice(0, 60) : nowIso,
    updatedAt: new Date(),
  };

  try {
    const [row] = await db
      .insert(products)
      .values(values)
      .onConflictDoUpdate({
        target: products.id,
        set: {
          sku: values.sku,
          postId: values.postId,
          name: values.name,
          nameEn: values.nameEn,
          category: values.category,
          subcategory: values.subcategory,
          price: values.price,
          discountPercent: values.discountPercent,
          dhakaDeliveryCharge: values.dhakaDeliveryCharge,
          outsideDeliveryCharge: values.outsideDeliveryCharge,
          stock: values.stock,
          unit: values.unit,
          material: values.material,
          origin: values.origin,
          description: values.description,
          descriptionEn: values.descriptionEn,
          careInstructions: values.careInstructions,
          image: values.image,
          gallery: values.gallery,
          variants: values.variants,
          tags: values.tags,
          featured: values.featured,
          directToLanding: values.directToLanding,
          rating: values.rating,
          vendorId: values.vendorId,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Cloud SQL upsertProduct failed:', error);
    throw new Error('Failed to save product.', { cause: error });
  }
}

export async function listProductsFromCloudSql(max = 600) {
  try {
    const rows = await db
      .select()
      .from(products)
      .orderBy(desc(products.createdAt))
      .limit(Math.max(1, Math.min(1000, max)));
    return rows.map((r) => ({
      id: r.id,
      sku: r.sku,
      postId: r.postId || undefined,
      name: r.name,
      nameEn: r.nameEn,
      category: r.category,
      subcategory: r.subcategory || undefined,
      price: Number(r.price) || 0,
      discountPercent: r.discountPercent ?? undefined,
      dhakaDeliveryCharge: r.dhakaDeliveryCharge ?? undefined,
      outsideDeliveryCharge: r.outsideDeliveryCharge ?? undefined,
      stock: r.stock,
      unit: r.unit || undefined,
      material: r.material || undefined,
      origin: r.origin || undefined,
      description: r.description,
      descriptionEn: r.descriptionEn || undefined,
      careInstructions: r.careInstructions || undefined,
      image: r.image,
      gallery: Array.isArray(r.gallery) ? r.gallery : undefined,
      variants: Array.isArray(r.variants) ? r.variants : undefined,
      tags: Array.isArray(r.tags) ? r.tags : undefined,
      featured: r.featured,
      directToLanding: r.directToLanding,
      rating: Number(r.rating) || 5,
      reviews: [],
      vendorId: r.vendorId,
      createdAt: r.createdAt,
    }));
  } catch (error) {
    console.error('Cloud SQL listProducts failed:', error);
    throw new Error('Failed to fetch products.', { cause: error });
  }
}

export async function deleteProductFromCloudSql(productId: string) {
  const id = String(productId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!id) return false;
  try {
    await db.delete(products).where(eq(products.id, id));
    return true;
  } catch (error) {
    console.error('Cloud SQL deleteProduct failed:', error);
    throw new Error('Failed to delete product.', { cause: error });
  }
}

export async function upsertOrderInCloudSql(raw: Record<string, unknown>, ownerUid?: string | null) {
  const id = String(raw.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (!id) throw new Error('Order ID is required.');
  const nowIso = new Date().toISOString();
  const rawItems = Array.isArray(raw.items) ? raw.items.slice(0, 40) : [];
  const safeItems = rawItems.map((item) => {
    const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const img = String(o.image || '');
    return {
      productId: String(o.productId || 'item').slice(0, 80),
      sku: String(o.sku || 'SKU').slice(0, 80),
      name: String(o.name || 'PRODUCT').slice(0, 220),
      variant: o.variant ? String(o.variant).slice(0, 80) : undefined,
      price: Math.max(0, Number(o.price) || 0),
      quantity: Math.max(1, Math.min(999, Math.round(Number(o.quantity) || 1))),
      image: img.startsWith('data:') ? '' : img.slice(0, 2000),
    };
  });

  const values = {
    id,
    userId: ownerUid || (typeof raw.userId === 'string' ? raw.userId.slice(0, 128) : null),
    customerName: String(raw.customerName || 'Customer').slice(0, 140),
    customerPhone: String(raw.customerPhone || '').slice(0, 40),
    customerEmail: typeof raw.customerEmail === 'string' && raw.customerEmail ? raw.customerEmail.slice(0, 160) : null,
    address: String(raw.address || '').slice(0, 400),
    city: String(raw.city || '').slice(0, 80),
    deliveryArea: raw.deliveryArea === 'outside' ? 'outside' : 'dhaka',
    paymentMethod: String(raw.paymentMethod || 'cod').slice(0, 20),
    paymentSenderNumber: typeof raw.paymentSenderNumber === 'string' ? raw.paymentSenderNumber.slice(0, 40) : null,
    transactionId: typeof raw.transactionId === 'string' ? raw.transactionId.slice(0, 80) : null,
    couponCode: typeof raw.couponCode === 'string' ? raw.couponCode.slice(0, 40) : null,
    discountAmount: Math.max(0, Number(raw.discountAmount) || 0),
    subtotal: Math.max(0, Number(raw.subtotal) || 0),
    deliveryCharge: Math.max(0, Number(raw.deliveryCharge) || 0),
    total: Math.max(0, Number(raw.total) || 0),
    status: String(raw.status || 'Pending').slice(0, 40),
    items: safeItems,
    note: typeof raw.note === 'string' ? raw.note.slice(0, 500) : null,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt.slice(0, 60) : nowIso,
    updatedAt: nowIso,
  };

  try {
    const [row] = await db
      .insert(orders)
      .values(values)
      .onConflictDoUpdate({
        target: orders.id,
        set: {
          status: values.status,
          note: values.note,
          updatedAt: nowIso,
        },
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Cloud SQL upsertOrder failed:', error);
    throw new Error('Failed to save order.', { cause: error });
  }
}

export async function listOrdersFromCloudSql(max = 500) {
  try {
    const rows = await db
      .select()
      .from(orders)
      .orderBy(desc(orders.createdAt))
      .limit(Math.max(1, Math.min(2000, max)));
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId || undefined,
      customerName: r.customerName,
      customerPhone: r.customerPhone,
      customerEmail: r.customerEmail || undefined,
      address: r.address,
      city: r.city,
      deliveryArea: r.deliveryArea === 'outside' ? 'outside' : 'dhaka',
      paymentMethod: r.paymentMethod,
      paymentSenderNumber: r.paymentSenderNumber || undefined,
      transactionId: r.transactionId || undefined,
      couponCode: r.couponCode || undefined,
      discountAmount: Number(r.discountAmount) || 0,
      subtotal: Number(r.subtotal) || 0,
      deliveryCharge: Number(r.deliveryCharge) || 0,
      total: Number(r.total) || 0,
      status: r.status,
      items: Array.isArray(r.items) ? r.items : [],
      note: r.note || undefined,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  } catch (error) {
    console.error('Cloud SQL listOrders failed:', error);
    throw new Error('Failed to fetch orders.', { cause: error });
  }
}

export async function getCloudSqlSummary() {
  try {
    const [[mediaStat], [productStat], [orderStat]] = await Promise.all([
      db
        .select({
          totalCount: count(),
          totalBytes: sql<number>`coalesce(sum(${mediaAssets.sizeBytes}), 0)::bigint`,
        })
        .from(mediaAssets),
      db.select({ totalCount: count() }).from(products),
      db.select({ totalCount: count() }).from(orders),
    ]);
    return {
      configured: true,
      mediaCount: Number(mediaStat?.totalCount || 0),
      mediaTotalBytes: Number(mediaStat?.totalBytes || 0),
      productsCount: Number(productStat?.totalCount || 0),
      ordersCount: Number(orderStat?.totalCount || 0),
    };
  } catch (error) {
    console.error('Cloud SQL summary failed:', error);
    throw new Error('Failed to load database summary.', { cause: error });
  }
}
