// «Recomendado» (9/12, Felipe): en Presupuestos y en Mostrador, al poner un producto se recomienda lo que lleva con su
// cantidad YA calculada (editable) y un botón «Sumar». No dice cuántas veces se compró junto. Dos fuentes:
//  1. Ficha / regla técnica documentada (proporciones reales, nunca inventadas):
//     - Resina poliéster R-11 (virgen): acelerador 2 % (MH1001) + catalizador MEK 2 % (1001-MEK) sobre el peso de resina
//       (cotizador público de Resinplast, src/resinplast-rules.mjs).
//     - Resina R-29 (pre-acelerada): solo catalizador MEK 2 % (ídem; NO acelerador).
//     - Gelcoat (GC10xx): catalizador MEK 1,5 a 2 % sobre el peso del gelcoat (cotizador de Resinplast); se calcula al 2 %.
//     - Fibra de vidrio mat (FV-300 / FV-450, en kg): resina = el doble del peso de la fibra (enseñado por Felipe en
//       assistant_knowledge: «fibra 300 g/m² → 600 g de resina»; «20 kg de fibra → 40 kg de resina»). Se sugiere la
//       pre-acelerada R-29; al sumarla aparece su catalizador.
//     - Resina epoxi RE-608-1 (a granel, en kg): catalizador RE-608-CAT en relación 2:1 (2 de resina por 1 de
//       catalizador, cotizador de Resinplast; la ficha aclara que la proporción es EN VOLUMEN).
//     Los líquidos en litros se calculan con 1 lt ≈ 1 kg (aproximado, como el cotizador).
//  2. Lo que se suele llevar: lo que más aparece en las facturas del último año junto con estos productos
//     (boughtTogether de quote-client.mjs) con la cantidad PROPORCIONAL a la que se llevó en esas facturas.
//     Se marca «según lo que se suele llevar» porque no es una dosificación técnica.
// No suma nada solo y no recomienda lo que ya está en el presupuesto.

import { normCode } from './quote-stock.mjs';

const key = (sku) => String(sku || '').trim().toUpperCase();
const round2 = (value) => Math.round(value * 100) / 100;
const fmt = (value) => String(round2(value)).replace('.', ',');

/** Kilos de un renglón de gelcoat: GC1020-1 = presentación de 1 kg; GC1020 (sin sufijo) = la cantidad ya es en kg. */
function gelcoatKg(line) {
  const match = key(line.sku).match(/^GC\d+[A-Z]*-(\d+(?:[.,]\d+)?)$/);
  const pack = match ? Number(match[1].replace(',', '.')) : 1;
  return (Number(line.quantity) || 0) * (pack > 0 ? pack : 1);
}
/** Kilos de fibra mat: FV-300 / FV-450 en kg; FV-300-1M2 = 1 m² de 300 g/m². */
function fiberKg(line) {
  const sku = key(line.sku);
  const qty = Number(line.quantity) || 0;
  const perM2 = sku.match(/^FV-(\d{3})-(\d+(?:\.\d+)?)M2$/);
  if (perM2) return qty * Number(perM2[2]) * Number(perM2[1]) / 1000;
  if (/^FV-(300|450)$/.test(sku)) return qty;
  return 0;
}

const SOURCES = {
  resinplast: 'regla del cotizador de Resinplast',
  felipe: 'lo validado por Felipe',
};

/**
 * Recomendaciones técnicas para los renglones [{ sku, quantity }]. Devuelve
 * [{ sku, name, quantity, unit, why, source: 'tecnico', basis }] sin los SKU que ya están.
 */
export function technicalRecommendations(lines = []) {
  const has = new Set(lines.map((line) => key(line.sku)).filter(Boolean));
  const sum = (test) => lines.filter((line) => test(key(line.sku))).reduce((total, line) => total + (Number(line.quantity) || 0), 0);
  const r11 = sum((sku) => sku === 'R-11');
  const r29 = sum((sku) => sku === 'R-29');
  const gelcoat = lines.filter((line) => /^GC\d/.test(key(line.sku))).reduce((total, line) => total + gelcoatKg(line), 0);
  const fiber = lines.reduce((total, line) => total + fiberKg(line), 0);
  const epoxi = sum((sku) => sku === 'RE-608-1');
  const out = new Map();
  const push = (item) => {
    if (has.has(item.sku) || !(item.quantity > 0)) return;
    const prev = out.get(item.sku);
    if (prev) { prev.quantity = round2(prev.quantity + item.quantity); prev.why = `${prev.why} + ${item.why}`; return; }
    out.set(item.sku, { ...item, quantity: round2(item.quantity), source: 'tecnico' });
  };
  // Fibra → resina (el doble del peso). Si la resina ya está, no se repite.
  const resinInCart = r11 + r29 > 0;
  let r29Suggested = 0;
  if (fiber > 0 && !resinInCart) {
    r29Suggested = fiber * 2;
    push({ sku: 'R-29', name: 'Resina pre-acelerada R-29', quantity: r29Suggested, unit: 'kg', why: `el doble del peso de ${fmt(fiber)} kg de fibra`, basis: SOURCES.felipe });
  }
  if (r11 > 0) push({ sku: 'MH1001', name: 'Acelerador 2%', quantity: r11 * 0.02, unit: 'lt', why: `la R-11 no viene acelerada: 2 % sobre ${fmt(r11)} kg de resina`, basis: SOURCES.resinplast });
  const mekResin = r11 + r29;
  if (mekResin > 0) push({ sku: '1001-MEK', name: 'Catalizador MEK', quantity: mekResin * 0.02, unit: 'lt', why: `2 % sobre ${fmt(mekResin)} kg de resina`, basis: SOURCES.resinplast });
  if (gelcoat > 0) push({ sku: '1001-MEK', name: 'Catalizador MEK', quantity: gelcoat * 0.02, unit: 'lt', why: `1,5 a 2 % sobre ${fmt(gelcoat)} kg de gelcoat (calculado al 2 %)`, basis: SOURCES.resinplast });
  if (epoxi > 0) push({ sku: 'RE-608-CAT', name: 'Catalizador epoxi', quantity: epoxi / 2, unit: 'kg', why: `relación 2:1: 1 de catalizador cada 2 de resina (${fmt(epoxi)} kg)`, basis: SOURCES.resinplast });
  return [...out.values()];
}

/** Cantidad proporcional de lo que se suele llevar: ratio histórico × lo que hay de esos productos en el presupuesto. */
function historicalQuantity(item, baseQty) {
  const raw = (Number(item.ratio) || 0) * (Number(baseQty) || 0);
  if (!(raw > 0)) return 1;
  if (item.integer) return Math.max(1, Math.round(raw));
  return Math.max(0.01, round2(raw));
}

/**
 * Junta las técnicas y lo que se suele llevar. lines: [{ sku, quantity }]; together: salida de boughtTogether
 * ({ code, name, ratio, integer }). Devuelve primero las técnicas.
 */
export function recommendFor(lines = [], together = [], { max = 8 } = {}) {
  const technical = technicalRecommendations(lines);
  const taken = new Set([...lines.map((line) => key(line.sku)), ...technical.map((item) => item.sku)]);
  const qtyOf = (codes) => {
    const wanted = new Set((codes || []).map(normCode));
    return lines.filter((line) => wanted.has(normCode(line.sku))).reduce((total, line) => total + (Number(line.quantity) || 0), 0);
  };
  const usual = together
    .filter((item) => item.code && !taken.has(key(item.code)) && !taken.has(normCode(item.code)))
    .map((item) => ({ sku: item.code, name: item.name || item.code, quantity: historicalQuantity(item, qtyOf(item.bases)), unit: '', why: 'según lo que se suele llevar', source: 'historico' }));
  return [...technical, ...usual].slice(0, max);
}
