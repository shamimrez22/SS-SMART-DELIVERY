import { getCategories, saveCategories } from './categoryManager';
import { getCoupons, saveCoupons } from './couponsManager';
import { getLandingPages, saveLandingPages } from './landingPagesManager';
import { getOrders, saveOrders } from './ordersManager';
import { getProducts, saveProducts } from './productsManager';
import { getSiteSettings, saveSiteSettings } from './siteSettings';
import { getSpecialOffers, saveSpecialOffers } from './specialOfferManager';

export function exportFullStoreBackup(): void {
  const snapshot = {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: getSiteSettings(),
    products: getProducts(),
    categories: getCategories(),
    orders: getOrders(),
    coupons: getCoupons(),
    offers: getSpecialOffers(),
    landingPages: getLandingPages(),
  };

  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `banglar-taat-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function restoreFullStoreBackup(file: File): Promise<void> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup JSON file.');
  }
  if (parsed.settings && typeof parsed.settings === 'object') {
    saveSiteSettings(parsed.settings as ReturnType<typeof getSiteSettings>);
  }
  if (Array.isArray(parsed.products)) {
    saveProducts(parsed.products as ReturnType<typeof getProducts>);
  }
  if (Array.isArray(parsed.categories)) {
    saveCategories(parsed.categories as ReturnType<typeof getCategories>);
  }
  if (Array.isArray(parsed.orders)) {
    saveOrders(parsed.orders as ReturnType<typeof getOrders>);
  }
  if (Array.isArray(parsed.coupons)) {
    saveCoupons(parsed.coupons as ReturnType<typeof getCoupons>);
  }
  if (parsed.offers && typeof parsed.offers === 'object') {
    saveSpecialOffers(parsed.offers as ReturnType<typeof getSpecialOffers>);
  }
  if (Array.isArray(parsed.landingPages)) {
    saveLandingPages(parsed.landingPages as ReturnType<typeof getLandingPages>);
  }
}
