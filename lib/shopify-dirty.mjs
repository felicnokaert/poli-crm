// 02/12: Shopify avisa (products/update, inventory_levels/update…) que cambió el catálogo o el stock. El aviso no se
// procesa en el momento: queda la marca crm_system_status key shopify-dirty (ok=false) y el procesador de cada minuto
// (lib/ml-notifications.mjs, maybeSyncShopify) sincroniza Shopify, como mucho cada 5 minutos.
export const SHOPIFY_DIRTY_KEY = 'shopify-dirty';
export const CATALOG_TOPICS = ['PRODUCTS_CREATE', 'PRODUCTS_UPDATE', 'PRODUCTS_DELETE', 'INVENTORY_LEVELS_UPDATE'];
export const isCatalogTopic = (topic = '') => /^(products|inventory_levels)\//.test(String(topic));

export async function markShopifyDirty(store, topic, now = new Date().toISOString()) {
  let syncedAt = null;
  try { syncedAt = (await store.select(`crm_system_status?select=detail&key=eq.${SHOPIFY_DIRTY_KEY}`))?.[0]?.detail?.syncedAt || null; } catch { /* sin dato */ }
  await store.upsert('crm_system_status', [{ key: SHOPIFY_DIRTY_KEY, ok: false, last_run_at: now, detail: { topic: String(topic).slice(0, 60), at: now, syncedAt } }]);
}
