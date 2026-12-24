import { getCategories, saveCategoriesAsync } from './categoryManager';
import { getCoupons, saveCouponsAsync } from './couponsManager';
import { saveProductToFirestore, saveStoreMetaToFirestore } from './firebase';
import { getLandingPages, saveLandingPagesAsync } from './landingPagesManager';
import { getOrders, saveOrders } from './ordersManager';
import { getProducts, saveProducts } from './productsManager';
import { getSiteSettings, saveSiteSettingsAsync } from './siteSettings';
import { getSpecialOffers, saveSpecialOffersAsync } from './specialOfferManager';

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

export async function restoreFullStoreBackup(
  file: File,
  authToken?: string | null
): Promise<{ cloudSynced: boolean }> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup JSON file.');
  }
  const tasks: Promise<boolean>[] = [];

  if (parsed.settings && typeof parsed.settings === 'object') {
    tasks.push(
      saveSiteSettingsAsync(parsed.settings as ReturnType<typeof getSiteSettings>, authToken).then(
        (r) => r.cloudSynced || r.serverSynced
      )
    );
  }
  if (Array.isArray(parsed.products)) {
    const prods = parsed.products as ReturnType<typeof getProducts>;
    saveProducts(prods, authToken);
    tasks.push(
      Promise.all(prods.map((p) => saveProductToFirestore(p).catch(() => false))).then(async (res) => {
        const ok = res.length === 0 || res.every(Boolean);
        if (ok) await saveStoreMetaToFirestore({ productsSynced: true }).catch(() => false);
        return ok;
      })
    );
  }
  if (Array.isArray(parsed.categories)) {
    tasks.push(
      saveCategoriesAsync(parsed.categories as ReturnType<typeof getCategories>, authToken).then(
        (r) => r.cloudSynced || r.serverSynced
      )
    );
  }
  if (Array.isArray(parsed.orders)) {
    saveOrders(parsed.orders as ReturnType<typeof getOrders>);
  }
  if (Array.isArray(parsed.coupons)) {
    tasks.push(
      saveCouponsAsync(parsed.coupons as ReturnType<typeof getCoupons>, authToken).then(
        (r) => r.cloudSynced || r.serverSynced
      )
    );
  }
  if (parsed.offers && typeof parsed.offers === 'object') {
    tasks.push(
      saveSpecialOffersAsync(parsed.offers as ReturnType<typeof getSpecialOffers>, authToken).then(
        (r) => r.cloudSynced || r.serverSynced
      )
    );
  }
  if (Array.isArray(parsed.landingPages)) {
    tasks.push(
      saveLandingPagesAsync(
        parsed.landingPages as ReturnType<typeof getLandingPages>,
        authToken
      ).then((r) => r.cloudSynced || r.serverSynced)
    );
  }

  const results = await Promise.all(tasks);
  return { cloudSynced: results.length === 0 || results.every(Boolean) };
}
