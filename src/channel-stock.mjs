// Cruce de stock entre Shopify y Mercado Libre por SKU (3/11, idea de Felipe: «la alerta de sobreventa»).
// Solo lee lo que el CRM ya copió: no necesita conector ni navegador. Dos avisos:
//  - sobreventa: el producto se puede comprar en Shopify (hay stock o vende sin límite) pero todas sus publicaciones
//    de Mercado Libre con ese SKU están pausadas, inactivas o sin stock → probablemente ya no hay mercadería.
//  - reposición: en Shopify está en 0 (y no vende sin stock) pero Mercado Libre lo sigue vendiendo con stock → ventas perdidas.
const norm = (sku) => String(sku || '').trim().toUpperCase();
const isActive = (item) => String(item?.status || '').toLowerCase() === 'active';
// 30/11: si el producto no sigue el stock (tracks_inventory false) Shopify lo vende siempre aunque figure en 0.
// 1/12: también la variante que no sigue el stock (inventory_policy UNTRACKED, lo guarda la sincronización).
const sellable = (variant, product = {}) => product.tracks_inventory === false || Number(variant.inventory_quantity) > 0 || ['CONTINUE', 'UNTRACKED'].includes(String(variant.inventory_policy || '').toUpperCase());
// 1/12 (Felipe: «las publicaciones pausadas, por algo están»): una publicación pausada que todavía tiene stock es una
// decisión, no falta de mercadería. Solo hay posible sobreventa si NINGUNA publicación con ese SKU tiene stock.
const hasStock = (item) => Number(item.available_quantity) > 0 && !['closed', 'inactive'].includes(String(item.status || '').toLowerCase());

export function channelStock({ products = [], variants = [], mlItems = [] } = {}) {
  const itemsBySku = new Map();
  for (const item of mlItems) {
    const sku = norm(item.sku);
    if (!sku) continue;
    if (!itemsBySku.has(sku)) itemsBySku.set(sku, []);
    itemsBySku.get(sku).push(item);
  }
  const variantsByProduct = new Map();
  for (const variant of variants) {
    if (!variantsByProduct.has(variant.product_id)) variantsByProduct.set(variant.product_id, []);
    variantsByProduct.get(variant.product_id).push(variant);
  }
  const oversell = [];
  const restock = [];
  for (const product of products) {
    if (String(product.status || '').toLowerCase() !== 'active') continue;
    const problems = { oversell: [], restock: [] };
    let sold = 0;
    for (const variant of variantsByProduct.get(product.id) || []) {
      const items = itemsBySku.get(norm(variant.sku));
      if (!items?.length) continue;
      sold += items.reduce((sum, item) => sum + (Number(item.sold_quantity) || 0), 0);
      const mlHasStock = items.some((item) => isActive(item) && Number(item.available_quantity) > 0);
      if (sellable(variant, product) && !items.some(hasStock)) problems.oversell.push({ sku: norm(variant.sku), why: items.some(isActive) ? 'publicación activa sin stock' : 'publicaciones sin stock' });
      if (!sellable(variant, product) && mlHasStock) problems.restock.push({ sku: norm(variant.sku), why: 'en Shopify está en 0 y en ML tiene stock' });
    }
    const base = { id: product.id, title: product.title || product.handle || String(product.id), sold };
    if (problems.oversell.length) oversell.push({ ...base, variants: problems.oversell });
    if (problems.restock.length) restock.push({ ...base, variants: problems.restock });
  }
  const bySold = (a, b) => b.sold - a.sold;
  return { oversell: oversell.sort(bySold), restock: restock.sort(bySold) };
}

const examples = (list) => list.slice(0, 5).map((item) => `${item.title} (${item.variants.slice(0, 2).map((variant) => variant.sku).join(', ')})`).join('; ');

export function channelStockAlerts(data = {}) {
  const { oversell, restock } = channelStock(data);
  const out = [];
  if (oversell.length) {
    out.push({
      type: 'sobreventa-shopify', entity_id: '', source: 'shopify', severity: oversell.length >= 10 ? 'alta' : 'media',
      title: `${oversell.length} producto${oversell.length === 1 ? '' : 's'} activo${oversell.length === 1 ? '' : 's'} en Shopify sin stock en ninguna publicación de Mercado Libre (posible sobreventa)`,
      detail: `Se pueden comprar en la tienda pero en ML no queda stock (las pausadas con stock no cuentan: se pausaron a propósito). Confirmá con el depósito. Los de más ventas en ML: ${examples(oversell)}.`, link: { view: 'shopify', tab: 'productos' },
    });
  }
  if (restock.length) {
    out.push({
      type: 'reposicion-shopify', entity_id: '', source: 'shopify', severity: 'media',
      title: `${restock.length} producto${restock.length === 1 ? '' : 's'} en 0 en Shopify que Mercado Libre sigue vendiendo con stock`,
      detail: `Ventas perdidas en la tienda. Los de más ventas en ML: ${examples(restock)}.`, link: { view: 'shopify', tab: 'productos' },
    });
  }
  return out;
}
