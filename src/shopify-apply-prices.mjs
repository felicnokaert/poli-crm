// 11/12 (Felipe: «poder corregir los precios de Shopify desde la app»): con el filtro «Shopify fuera de la regla» de
// Productos, cada variante ACTIVA cuyo precio no cumple la regla ML − 10 % (con el precio de ML tachado) se puede tildar
// y aplicar. Esta parte solo arma la lista y las tandas: escribir lo hace el servidor (lib/shopify-prices-write.mjs),
// que vuelve a controlar todo contra Shopify y Mercado Libre antes de cambiar nada.
//
// Misma regla que Shopify → Precios vs ML (src/shopify-prices.mjs: priceCross + promoChange). La publicación de ML de
// referencia es la que usa Productos para el aviso «shopify-regla» (la activa que más vendió en 30 días, también por SKU
// de variación), así la lista coincide con lo que se ve en la pantalla.
import { normSku } from './product-hub.mjs';
import { priceCross, promoChange, SUSPECT } from './shopify-prices.mjs';

export const APPLY_LOG_KEY = 'shopify-precios-aplicados';
export const APPLY_LOG_MAX = 500;
export const APPLY_BATCH = 40; // variantes por pedido al servidor (cada pedido tiene que entrar en 60 s)

export const KIND_LABELS = {
  bajar: 'Bajar precio y tachar ML',
  subir: 'Subir precio y tachar ML',
  cargar: 'Cargar precio y tachar ML',
  tachado: 'Solo falta el tachado',
  revisar: 'Revisar a mano',
};

const money2 = (value) => Math.round(Number(value) * 100) / 100;

/**
 * hubRows: filas de Productos (buildProductHub) — se usa row.ml[0] como publicación de referencia.
 * variants: shopify_variants [{id, product_id, sku, title, price, compare_at_price}]
 * products: shopify_products [{id, title, status}]
 * Devuelve las variantes que cambian según promoChange, con selectable=false (y el motivo) las de diferencia enorme.
 */
export function priceCandidates({ hubRows = [], variants = [], products = [] } = {}) {
  const reference = new Map();
  for (const row of hubRows) {
    const main = row?.ml?.[0];
    if (!row?.sku || !main || !(Number(main.price) > 0)) continue;
    reference.set(row.sku, main);
  }
  if (!reference.size) return [];
  const mlItems = [...reference.entries()].map(([sku, main]) => ({ id: main.id, sku, price: Number(main.price), status: 'active', sold_quantity: 1, title: main.title, permalink: main.permalink }));
  const own = variants
    .map((variant) => ({ ...variant, sku: normSku(variant.sku) }))
    .filter((variant) => variant.sku && reference.has(variant.sku));
  const rows = priceCross({ products, variants: own, mlItems });
  const out = [];
  for (const row of rows) {
    if (row.status !== 'ACTIVE' || !promoChange(row)) continue;
    const main = reference.get(row.sku);
    const mlPrice = money2(row.ml.price);
    const kind = row.state === 'revisar' ? 'revisar'
      : row.state === 'alinear_bajar' ? 'bajar'
        : row.state === 'alinear_subir' ? 'subir'
          : row.state === 'sin_precio' ? 'cargar' : 'tachado';
    const selectable = kind !== 'revisar';
    out.push({
      id: row.variantId,
      productId: row.productId,
      title: row.title,
      variantTitle: row.variantTitle,
      sku: row.sku,
      price: row.shopify,
      compareAt: row.compareAt || null,
      mlPrice,
      mlItemId: main.id,
      mlAccount: main.account || '',
      mlUrl: main.permalink || '',
      target: row.target,
      diff: row.diff,
      kind,
      // Lo que se escribe: el precio pasa al objetivo (salvo «solo tachado», que deja el precio como está).
      newPrice: kind === 'tachado' ? row.shopify : row.target,
      newCompareAt: mlPrice,
      selectable,
      reason: selectable ? '' : `Diferencia de más del ${Math.round(SUSPECT * 100)} % con Mercado Libre: casi seguro es otro pack o tamaño con el mismo SKU. Se revisa a mano.`,
    });
  }
  const order = { bajar: 0, subir: 1, cargar: 2, tachado: 3, revisar: 4 };
  return out.sort((a, b) => order[a.kind] - order[b.kind] || a.title.localeCompare(b.title) || a.sku.localeCompare(b.sku));
}

export function candidateSummary(list = []) {
  const count = (kind) => list.filter((item) => item.kind === kind).length;
  return { total: list.length, selectable: list.filter((item) => item.selectable).length, bajar: count('bajar'), subir: count('subir'), cargar: count('cargar'), tachado: count('tachado'), revisar: count('revisar') };
}

// Lo que viaja al servidor: solo ids y números. El servidor recalcula y controla cada uno.
export const changePayload = (item) => ({ id: item.id, productId: item.productId, sku: item.sku, mlPrice: item.mlPrice, price: item.newPrice, compareAt: item.newCompareAt, title: item.title, variantTitle: item.variantTitle });

export function batches(list = [], size = APPLY_BATCH) {
  const out = [];
  for (let index = 0; index < list.length; index += size) out.push(list.slice(index, index + size));
  return out;
}

// Registro: lo nuevo primero, como mucho APPLY_LOG_MAX cambios.
export function appendLog(current = [], entries = [], max = APPLY_LOG_MAX) {
  return [...entries, ...(Array.isArray(current) ? current : [])].slice(0, max);
}
