// RADAR unificado (03/12, Felipe: «RADAR de Mercado Libre, de Shopify y de venta directa; si se pueden juntar, un solo
// RADAR. Varias de estas cosas ya existen sueltas en la app: juntarlas en un solo lugar»).
// No inventa reglas nuevas: REUSA la lógica que ya existe en cada pantalla y la pasa a un formato común.
//   · Mercado Libre: src/ml-radar.mjs (publicar, mejorar título, ganar catálogo).
//   · Shopify: Faltan en Shopify (src/shopify-missing.mjs), regla ML − 10 % (src/shopify-prices.mjs, la misma que
//     Productos → «Shopify fuera de la regla») y sobreventa / reposición (src/channel-stock.mjs, las alertas de «Qué atender hoy»).
//   · Venta directa: las colas de Prospección → Hoy (src/daily-queues.mjs: se pasaron de su frecuencia, cotizaron y no
//     compraron, reactivar y momentos de sorpresa) con la base de facturación (src/customer-base.mjs).
// Cada oportunidad: { id, canal, kind, score 0–100, impact, what, why, todo, impactText, link?, go? }.
// `go` dice a qué pantalla de la app lleva el botón (donde se resuelve). Nada de esto cambia algo afuera: solo propone.
import { plain } from './knowledge-search.mjs';
import { RADAR_KINDS as ML_KINDS, impactLevel } from './ml-radar.mjs';
import { filterMissing, missingFromShopify } from './shopify-missing.mjs';
import { priceCross } from './shopify-prices.mjs';
import { channelStock } from './channel-stock.mjs';
import { overdueQueue, quotedQueue, reactivationQueue, surpriseQueue } from './daily-queues.mjs';
import { riskList } from './client-health.mjs';

export const RADAR_CANALES = { ml: 'Mercado Libre', shopify: 'Shopify', directa: 'Venta directa' };
export const CANAL_IDS = Object.keys(RADAR_CANALES);

// Tipos de oportunidad (un rótulo corto, el canal y el tono de la etiqueta).
export const RADAR_TIPOS = {
  ...Object.fromEntries(Object.entries(ML_KINDS).map(([id, info]) => [id, { ...info, canal: 'ml' }])),
  faltan: { label: 'Subir a Shopify', tone: 'good', canal: 'shopify' },
  precio: { label: 'Precio fuera de la regla', tone: 'warn', canal: 'shopify' },
  sobreventa: { label: 'Posible sobreventa', tone: 'bad', canal: 'shopify' },
  reponer: { label: 'Cargar stock', tone: 'warn', canal: 'shopify' },
  atrasado: { label: 'Se pasó de su frecuencia', tone: 'bad', canal: 'directa' },
  riesgo: { label: 'Cliente que baja', tone: 'bad', canal: 'directa' },
  cotizo: { label: 'Cotizó y no compró', tone: 'warn', canal: 'directa' },
  reactivar: { label: 'Reactivar cliente', tone: 'warn', canal: 'directa' },
  sorpresa: { label: 'Momento de sorpresa', tone: 'good', canal: 'directa' },
};
export const IMPACTOS = { alto: 'Alto', medio: 'Medio', bajo: 'Bajo' };

const clamp = (value) => Math.max(0, Math.min(100, Math.round(value)));
const pesos = (value) => (typeof value === 'number' && Number.isFinite(value) ? `$ ${Math.round(value).toLocaleString('es-AR')}` : '—');
const units = (value) => `${Number(value || 0).toLocaleString('es-AR')} u.`;
const row = (fields) => ({ ...fields, score: clamp(fields.score), impact: impactLevel(clamp(fields.score)) });

// ── Shopify ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// max: cuántas de cada tipo (lo de abajo es ruido para un tablero).
export function shopifyRadar({ products = [], variants = [], mlItems = [], decisions = {}, max = 25 } = {}) {
  const out = [];
  if (!products.length) return out;
  // 1) Se vende en Mercado Libre y la tienda no lo tiene (sin los decididos ni los posibles duplicados).
  const missing = filterMissing(missingFromShopify({ products, variants, mlItems }).rows, { decisions }).filter((item) => item.sold > 0);
  for (const item of missing.slice(0, max)) {
    out.push(row({
      id: `faltan:${item.sku}`, canal: 'shopify', kind: 'faltan',
      score: 25 + Math.min(40, item.sold / 10) + Math.min(15, (item.visits || 0) / 300),
      what: item.title || item.mlTitle,
      why: `Se vende en Mercado Libre (${units(item.sold)} vendidas${item.visits ? `, ${Number(item.visits).toLocaleString('es-AR')} visitas en 30 días` : ''}) y la tienda no lo tiene (SKU ${item.sku}).${item.group ? ' Se puede subir junto con otros del mismo producto (variantes).' : ''}`,
      todo: `Crear el borrador en Shopify con precio ML − 10 % (${pesos(item.price)}) y revisarlo antes de publicar.`,
      impactText: `Precio en ML ${pesos(item.mlPrice)}.`,
      link: item.permalink, go: { view: 'shopify', tab: 'faltan' },
    }));
  }
  // 2) Precio de la tienda fuera de la regla ML − 10 % (solo productos activos), una oportunidad por producto.
  const byProduct = new Map();
  for (const price of priceCross({ products, variants, mlItems })) {
    if (price.status !== 'ACTIVE' || !['alinear_bajar', 'alinear_subir', 'sin_precio'].includes(price.state)) continue;
    if (!byProduct.has(price.productId)) byProduct.set(price.productId, []);
    byProduct.get(price.productId).push(price);
  }
  const prices = [...byProduct.values()].map((list) => {
    const worst = [...list].sort((a, b) => Math.abs(b.diff ?? 1) - Math.abs(a.diff ?? 1))[0];
    const noPrice = list.some((item) => item.state === 'sin_precio');
    const pct = worst.diff == null ? null : Math.round(worst.diff * 100);
    const variantsText = list.length > 1 ? ` (${list.length} variantes)` : worst.variantTitle ? ` (${worst.variantTitle})` : '';
    return row({
      id: `precio:${worst.productId}`, canal: 'shopify', kind: 'precio',
      score: noPrice ? 70 : 30 + Math.min(40, Math.abs(pct || 0) * 1.5) + Math.min(10, list.length * 2),
      what: `${worst.title}${variantsText}`,
      why: noPrice
        ? 'Está activo en la tienda sin precio cargado y en Mercado Libre se vende.'
        : `En la tienda está ${pesos(worst.shopify)} y la regla (Mercado Libre ${pesos(worst.ml?.price)} − 10 %) da ${pesos(worst.target)}: ${pct > 0 ? `${pct} % más caro` : `${Math.abs(pct)} % más barato`}.`,
      todo: noPrice ? `Cargar el precio (${pesos(worst.target)}) con el de ML tachado.` : `${pct > 0 ? 'Bajar' : 'Subir'} a ${pesos(worst.target)} y tachar el precio de ML (el precio de ML puede traer una promo: mirarlo antes).`,
      impactText: `SKU ${worst.sku}.`,
      link: worst.ml?.permalink || '', go: { view: 'productos', filter: 'shopify-regla' },
    });
  }).sort((a, b) => b.score - a.score);
  out.push(...prices.slice(0, max));
  // 3) Sobreventa y reposición (cruce de stock por SKU con Mercado Libre).
  const { oversell, restock } = channelStock({ products, variants, mlItems });
  for (const item of oversell.slice(0, max)) {
    out.push(row({
      id: `sobreventa:${item.id}`, canal: 'shopify', kind: 'sobreventa',
      score: 65 + Math.min(30, item.sold / 20),
      what: item.title,
      why: `Se puede comprar en la tienda pero ninguna publicación de Mercado Libre con ese SKU tiene stock (${item.variants.slice(0, 2).map((variant) => variant.sku).join(', ')}): puede que no haya mercadería.`,
      todo: 'Confirmar el stock con el depósito; si no hay, ponerlo en 0 en la tienda.',
      impactText: `${units(item.sold)} vendidas en ML (historia).`,
      go: { view: 'shopify', tab: 'mejorar' },
    }));
  }
  for (const item of restock.slice(0, max)) {
    out.push(row({
      id: `reponer:${item.id}`, canal: 'shopify', kind: 'reponer',
      score: 40 + Math.min(35, item.sold / 20),
      what: item.title,
      why: `En la tienda está en 0 pero Mercado Libre lo sigue vendiendo con stock (${item.variants.slice(0, 2).map((variant) => variant.sku).join(', ')}): ventas que se pierden en Shopify.`,
      todo: 'Cargar el stock en Shopify (o el stock constante si se vende siempre).',
      impactText: `${units(item.sold)} vendidas en ML (historia).`,
      go: { view: 'shopify', tab: 'mejorar', issue: 'stock_cero' },
    }));
  }
  return out;
}

// ── Venta directa ───────────────────────────────────────────────────────────────────────────────────────────────────
// base = buildCustomerBase(...).byClient. Mismas colas que Prospección → Hoy (con su enfriamiento de 14/60 días).
const company = (client) => client.company || client.name || 'Cliente';
const goClient = (client, queue) => ({ view: 'prospecting', queue, clientId: client.id });
export function directRadar({ clients = [], base = new Map(), today, max = 25, health = null } = {}) {
  if (!clients.length || !base?.size) return [];
  const out = [];
  // 05/12: Salud del cliente: los grandes o recurrentes que están comprando menos (o se pasaron de su ritmo).
  const enRiesgo = health?.size ? riskList(health, clients, { max }) : [];
  for (const { client, health: h } of enRiesgo) {
    const m = h.metrics;
    out.push(row({
      id: `riesgo:${client.id}`, canal: 'directa', kind: 'riesgo',
      score: 55 + (h.big ? 20 : 0) + Math.min(20, (70 - h.score) / 2),
      what: company(client),
      why: h.reasons.filter((r) => r.points < 0).map((r) => r.text).join(' ') || 'Está comprando menos.',
      todo: h.actions.map((a) => a.text).join(' ') || 'Llamarlo para saber qué cambió.',
      impactText: `Salud ${h.score}/100${m.usdPrev12 ? ` · año anterior US$ ${Math.round(m.usdPrev12).toLocaleString('es-AR')}` : ''}${h.big ? ' · cliente grande' : ''}.`,
      go: goClient(client, 'riesgo'),
    }));
  }
  const yaEnRiesgo = new Set(enRiesgo.map(({ client }) => client.id));
  for (const item of overdueQueue({ clients, base, today, limit: max })) {
    if (yaEnRiesgo.has(item.client.id)) continue;
    out.push(row({
      id: `atrasado:${item.client.id}`, canal: 'directa', kind: 'atrasado',
      score: 50 + (item.info.big ? 20 : 0) + Math.min(25, item.late / 4),
      what: company(item.client),
      why: `Compra cada ~${item.info.frequencyDays} días y la última fue hace ${item.info.daysSince} (${item.late} días más de lo habitual). Es plata que se escapa antes de que quede dormido.`,
      todo: 'Escribirle con el mensaje listo de Prospección → Para trabajar → Lo de hoy («Se pasaron de su frecuencia») o llamarlo.',
      impactText: `${item.info.purchases24} compras en 24 meses${item.info.big ? ' · cliente grande' : ''}.`,
      go: goClient(item.client, 'atrasados'),
    }));
  }
  for (const item of quotedQueue({ clients, base, today, limit: max })) {
    out.push(row({
      id: `cotizo:${item.client.id}`, canal: 'directa', kind: 'cotizo',
      score: 70 - item.days / 2 + (item.info?.big ? 10 : 0),
      what: company(item.client),
      why: `Le cotizamos hace ${item.days} días y no compró después.`,
      todo: 'Preguntarle si le quedó alguna duda (el mensaje está en Prospección → Para trabajar → Lo de hoy → «Cotizaron y no compraron»).',
      impactText: item.quote.amount ? `Cotización por ${pesos(item.quote.amount)}.` : 'Marcado «Coticé hoy» en la ficha.',
      go: goClient(item.client, 'cotizaron'),
    }));
  }
  for (const item of reactivationQueue({ clients, base, today, limit: max })) {
    out.push(row({
      id: `reactivar:${item.client.id}`, canal: 'directa', kind: 'reactivar',
      score: 35 + (item.info.big ? 20 : 0) + (item.info.recurrent ? 10 : 0) - Math.min(20, item.info.daysSince / 40),
      what: company(item.client),
      why: `Dejó de comprar: ${item.reason}.`,
      todo: 'Escribirle para saber qué pasó (el mensaje está en Prospección → Para trabajar → Lo de hoy → «Reactivar»).',
      impactText: item.info.status === 'inactivo' ? 'Inactivo (más de un año).' : 'Dormido (entre 3 meses y un año).',
      go: goClient(item.client, 'reactivar'),
    }));
  }
  for (const item of surpriseQueue({ clients, base, today, limit: max })) {
    out.push(row({
      id: `sorpresa:${item.client.id}`, canal: 'directa', kind: 'sorpresa',
      score: 30 + (item.moment.kind === 'grande' ? 25 : item.moment.kind === 'aniversario' ? 15 : 10),
      what: company(item.client),
      why: item.reason,
      todo: 'Un saludo corto, sin vender: el mensaje está en Prospección → Para trabajar → Lo de hoy → «Momentos de sorpresa».',
      impactText: 'Fideliza: no es una venta.',
      go: goClient(item.client, 'sorpresa'),
    }));
  }
  return out;
}

// Dónde se resuelve una oportunidad de Mercado Libre (las de ml-radar no traen `go`).
const ML_GO = { publicar: { view: 'mercadolibre', tab: 'tendencias' }, titulo: { view: 'mercadolibre', tab: 'tendencias' }, catalogo: { view: 'mercadolibre', tab: 'competencia' } };

// ── Todo junto ──────────────────────────────────────────────────────────────────────────────────────────────────────
// ml = resultado de mlRadar (o null si la persona no ve ese canal); shopify / directa = listas de arriba (o null).
export function radarJunto({ ml = null, shopify = null, directa = null } = {}) {
  const rows = [...(ml?.rows || []), ...(shopify || []), ...(directa || [])]
    .map((item) => ({ canal: RADAR_TIPOS[item.kind]?.canal || 'ml', go: ML_GO[item.kind], ...item }))
    .sort((a, b) => b.score - a.score || String(a.what).localeCompare(String(b.what)));
  return { rows, counts: radarCounts(rows) };
}

export function radarCounts(rows = []) {
  const counts = { total: rows.length, alto: 0, medio: 0, bajo: 0, canal: {}, tipo: {} };
  for (const item of rows) {
    counts[item.impact] = (counts[item.impact] || 0) + 1;
    counts.canal[item.canal] = (counts.canal[item.canal] || 0) + 1;
    counts.tipo[item.kind] = (counts.tipo[item.kind] || 0) + 1;
  }
  return counts;
}

export function filterRadarRows(rows = [], { canal = '', kind = '', impact = '', text = '' } = {}) {
  const query = plain(text).trim();
  return rows.filter((item) => (!canal || item.canal === canal) && (!kind || item.kind === kind) && (!impact || item.impact === impact)
    && (!query || plain(`${item.what} ${item.why}`).includes(query)));
}

// Tipos que se pueden elegir según el canal (si no hay canal, los de todos los canales permitidos).
export const tiposDe = (canales = CANAL_IDS, canal = '') => Object.entries(RADAR_TIPOS).filter(([, info]) => (canal ? info.canal === canal : canales.includes(info.canal)));
