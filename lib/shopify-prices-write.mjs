// 11/12 (Felipe, con su OK): aplicar desde Productos la regla de precios de Shopify (precio = ML − 10 % y precio de
// comparación = precio de ML). Lo usa SOLO un administrador (op 'apply-prices' de la action 'shopify').
//
// Antes de escribir, el servidor vuelve a controlar cada variante (no confía en lo que manda el navegador):
// - la variante existe en Shopify, su producto está ACTIVO y el SKU coincide;
// - el precio de ML que se usa es el de una publicación ACTIVA de ese SKU (también por SKU de variación);
// - el precio de comparación es ese precio de ML y el precio nuevo es ML × 0,9 redondeado (o el mismo de hoy si solo
//   falta el tachado y ya está dentro de ±2 %);
// - la diferencia con Shopify hoy no pasa el 50 % (eso se revisa a mano: casi seguro es otro pack).
// Escribe con productVariantsBulkUpdate por producto, de a tandas con tiempo límite: si se acaba el tiempo devuelve lo
// que falta para que la pantalla siga. Si una falla, sigue con las demás y dice cuál y por qué. Después actualiza el espejo
// (shopify_variants) y deja constancia en crm_system_status 'shopify-precios-aplicados' (últimos 500 cambios).
export const LOG_KEY = 'shopify-precios-aplicados';
export const LOG_MAX = 500;
export const MAX_CHANGES = 60;
const DISCOUNT = 0.10;
const TOLERANCE = 0.02;
const SUSPECT = 0.5;

const text = (value, max = 300) => String(value ?? '').slice(0, max);
const normSku = (value) => String(value || '').trim().toUpperCase().replace(/\s+/g, '');
const num = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
const cents = (value) => Math.round(Number(value) * 100) / 100;
const same = (a, b) => a != null && b != null && Math.abs(cents(a) - cents(b)) < 0.005;
const GID_VARIANT = /^gid:\/\/shopify\/ProductVariant\/\d+$/;
const GID_PRODUCT = /^gid:\/\/shopify\/Product\/\d+$/;

const NODES_QUERY = `query($ids: [ID!]!) {
  nodes(ids: $ids) { ... on ProductVariant { id sku title price compareAtPrice product { id title status } } }
}`;
const BULK_UPDATE = `mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
  productVariantsBulkUpdate(productId: $productId, variants: $variants) {
    productVariants { id price compareAtPrice }
    userErrors { field message }
  }
}`;

// Lo que manda el navegador, limpio. Lo inválido queda afuera con su motivo.
export function cleanChanges(list = []) {
  const ok = [];
  const rejected = [];
  const seen = new Set();
  for (const raw of (Array.isArray(list) ? list : []).slice(0, MAX_CHANGES)) {
    const id = text(raw?.id, 80);
    const change = { id, productId: text(raw?.productId, 80), sku: normSku(raw?.sku), mlPrice: num(raw?.mlPrice), price: num(raw?.price), compareAt: num(raw?.compareAt), title: text(raw?.title, 160), variantTitle: text(raw?.variantTitle, 120) };
    const fail = (reason) => rejected.push({ id, sku: change.sku, title: change.title, variantTitle: change.variantTitle, error: reason });
    if (!GID_VARIANT.test(id)) { fail('Variante inválida.'); continue; }
    if (seen.has(id)) continue;
    seen.add(id);
    if (!GID_PRODUCT.test(change.productId)) { fail('Producto inválido.'); continue; }
    if (!change.sku) { fail('Sin SKU.'); continue; }
    if (!(change.mlPrice > 0) || !(change.price > 0) || !(change.compareAt > 0)) { fail('Precio inválido.'); continue; }
    ok.push(change);
  }
  return { ok, rejected };
}

// Control contra lo que hay HOY en Shopify (variant) y en ML (prices: precios de publicaciones activas de ese SKU).
export function checkChange(change, variant, mlPrices = []) {
  if (!variant) return 'La variante ya no existe en Shopify.';
  if (variant.product?.id !== change.productId) return 'La variante es de otro producto.';
  if (variant.product?.status !== 'ACTIVE') return 'El producto no está activo en Shopify.';
  if (normSku(variant.sku) !== change.sku) return `El SKU cambió en Shopify (${text(variant.sku, 60) || 'vacío'}).`;
  if (!mlPrices.some((price) => same(price, change.mlPrice))) return 'El precio de Mercado Libre cambió o la publicación ya no está activa: actualizá la pantalla.';
  if (!same(change.compareAt, change.mlPrice)) return 'El tachado tiene que ser el precio de Mercado Libre.';
  const target = Math.round(change.mlPrice * (1 - DISCOUNT));
  const current = num(variant.price) || 0;
  const diff = current > 0 ? current / target - 1 : null;
  if (diff != null && Math.abs(diff) > SUSPECT) return 'Diferencia de más del 50 % con Mercado Libre: se revisa a mano.';
  const onlyCompare = diff != null && Math.abs(diff) <= TOLERANCE;
  if (onlyCompare ? !(same(change.price, current) || same(change.price, target)) : !same(change.price, target)) return 'El precio nuevo no es Mercado Libre − 10 %.';
  if (same(current, change.price) && same(num(variant.compareAtPrice), change.compareAt)) return 'Ya estaba así: no hacía falta cambiarlo.';
  return '';
}

async function mlPricesFor(store, skus) {
  const out = new Map(skus.map((sku) => [sku, []]));
  const add = (sku, rows) => { for (const row of rows || []) if (num(row.price) > 0) out.get(sku).push(Number(row.price)); };
  await Promise.all(skus.map(async (sku) => {
    const value = encodeURIComponent(sku);
    const json = encodeURIComponent(JSON.stringify([{ sku }]));
    const [own, byVariation] = await Promise.all([
      store.select(`ml_items?select=price&status=eq.active&sku=eq.${value}&limit=50`).catch(() => []),
      store.select(`ml_items?select=price&status=eq.active&variation_skus=cs.${json}&limit=50`).catch(() => []),
    ]);
    add(sku, own);
    add(sku, byVariation);
  }));
  return out;
}

/**
 * gql(query, variables) → data de Shopify; store = db() del servidor; by = mail de quien aplica.
 * Devuelve { ok, applied, failed, pending, log } — pending = lo que no entró por tiempo (la pantalla lo manda de nuevo).
 */
export async function applyShopifyPrices({ gql, store, changes = [], by = '', deadline = Date.now() + 40000, now = () => Date.now() } = {}) {
  const { ok: clean, rejected } = cleanChanges(changes);
  const failed = [...rejected];
  const applied = [];
  if (!clean.length) return { ok: failed.length === 0, applied, failed, pending: [] };

  const live = new Map();
  const data = await gql(NODES_QUERY, { ids: clean.map((change) => change.id) });
  for (const node of data?.nodes || []) if (node?.id) live.set(node.id, node);
  const mlPrices = await mlPricesFor(store, [...new Set(clean.map((change) => change.sku))]);

  const byProduct = new Map();
  for (const change of clean) {
    const variant = live.get(change.id);
    const problem = checkChange(change, variant, mlPrices.get(change.sku));
    if (problem) { failed.push({ id: change.id, sku: change.sku, title: change.title, variantTitle: change.variantTitle, error: problem }); continue; }
    if (!byProduct.has(change.productId)) byProduct.set(change.productId, []);
    byProduct.get(change.productId).push({ change, before: { price: num(variant.price), compareAt: num(variant.compareAtPrice) }, title: variant.product?.title || change.title, variantTitle: variant.title && variant.title !== 'Default Title' ? variant.title : change.variantTitle });
  }

  const pending = [];
  const groups = [...byProduct.entries()];
  for (let index = 0; index < groups.length; index += 1) {
    const [productId, items] = groups[index];
    if (now() > deadline) { for (const [, rest] of groups.slice(index)) pending.push(...rest.map((item) => item.change)); break; }
    try {
      const result = await gql(BULK_UPDATE, { productId, variants: items.map(({ change }) => ({ id: change.id, price: change.price.toFixed(2), compareAtPrice: change.compareAt.toFixed(2) })) });
      const payload = result?.productVariantsBulkUpdate;
      const errors = payload?.userErrors || [];
      const written = new Map((payload?.productVariants || []).map((variant) => [variant.id, variant]));
      for (const item of items) {
        const done = written.get(item.change.id);
        if (done && !errors.length) {
          applied.push({ id: item.change.id, productId, sku: item.change.sku, title: item.title, variantTitle: item.variantTitle, mlPrice: item.change.mlPrice, before: item.before, after: { price: num(done.price) ?? item.change.price, compareAt: num(done.compareAtPrice) ?? item.change.compareAt } });
        } else {
          failed.push({ id: item.change.id, sku: item.change.sku, title: item.title, variantTitle: item.variantTitle, error: text(errors.map((error) => error.message).join('; ') || 'Shopify no confirmó el cambio.', 240) });
        }
      }
    } catch (error) {
      for (const item of items) failed.push({ id: item.change.id, sku: item.change.sku, title: item.title, variantTitle: item.variantTitle, error: text(error?.message || error, 240) });
    }
  }

  if (applied.length) {
    const at = new Date(now()).toISOString();
    // Espejo al día para que la pantalla lo vea sin esperar la sincronización. Si falla, el cambio en Shopify ya está.
    await Promise.all(applied.map((item) => store.update('shopify_variants', `id=eq.${encodeURIComponent(item.id)}`, { price: item.after.price, compare_at_price: item.after.compareAt }).catch(() => null)));
    const entries = applied.map((item) => ({ variantId: item.id, productId: item.productId, sku: item.sku, title: item.title, variantTitle: item.variantTitle, mlPrice: item.mlPrice, priceBefore: item.before.price, priceAfter: item.after.price, compareBefore: item.before.compareAt, compareAfter: item.after.compareAt, by, at }));
    try {
      const rows = await store.select(`crm_system_status?select=detail&key=eq.${LOG_KEY}&limit=1`).catch(() => []);
      const current = Array.isArray(rows?.[0]?.detail?.changes) ? rows[0].detail.changes : [];
      await store.upsert('crm_system_status', [{ key: LOG_KEY, ok: failed.length === 0, last_run_at: at, detail: { changes: [...entries, ...current].slice(0, LOG_MAX), last: { at, by, applied: applied.length, failed: failed.length } } }]);
    } catch { /* el registro no frena: el cambio ya se hizo */ }
  }
  return { ok: failed.length === 0 && pending.length === 0, applied, failed, pending };
}

export async function readApplyLog(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${LOG_KEY}&limit=1`).catch(() => []);
  return { changes: Array.isArray(rows?.[0]?.detail?.changes) ? rows[0].detail.changes : [], last: rows?.[0]?.detail?.last || null };
}

