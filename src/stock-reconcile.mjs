// Conciliar stock (7/12, Felipe: «los stocks los vamos a hacer coincidir; Diego dijo que ni va a mirar Contabilium cuando
// esto esté pulido»). Lógica pura (sin red): por SKU y depósito, el stock de la APP contra el de CONTABILIUM, la diferencia
// en unidades y en USD al costo, y la CAUSA PROBABLE clasificada sola. Ordenado por plata en juego.
//
// Stock de la app (fórmula, en la unidad de Contabilium):
//   último conteo FÍSICO (lo que contó una persona, no una «Recepción de compra»)
//   + compras recibidas después de ese conteo (las recepciones que Compras sumó al conteo)
//   − remitos de Entregas que salieron después (despachados o entregados; las ventas de ML no, van por etiqueta)
//   − etiquetas de Mercado Libre escaneadas como «preparado» después
//   + devoluciones de ML recibidas en buen estado después.
// Todo se pasa a la unidad de Contabilium (cantidad × lo que trae cada bulto, caja o tambor). Lo que se cuenta en kilos o
// en tambores (químicos) NO resta remitos ni etiquetas: vienen en unidades, no en kilos, y lo dosificado sale de un tambor
// abierto que no se cuenta.
// Solo lee: la app nunca escribe en Contabilium. El ajuste se carga a mano con el CSV.

import { countedUnits, depotSlot, stamp } from './stock-model.mjs';
import { normCode, salidoDesde, remitosDesde } from './stock-sheet.mjs';

export const DEPOTS = [['vd', 'Villa Domínico'], ['mdq', 'Mar del Plata']];
export const depotName = (slot) => DEPOTS.find(([id]) => id === slot)?.[1] || slot;

/** Causas, en el orden en que se prueban (la primera que encaja es la «probable»). */
export const CAUSES = {
  'sku-distinto': { label: 'SKU distinto', help: 'El mismo producto está con otro código (por ejemplo RE-608-0.750 y RE-608-750): lo que falta en uno sobra en el otro.', fix: 'Unificar el código en Contabilium o en el conteo.' },
  'unidad-distinta': { label: 'Unidad distinta', help: 'Un lado cuenta en kilos o en packs y el otro en unidades: la diferencia es justo la capacidad del envase o el pack.', fix: 'Revisar la unidad del SKU en Stock → Clasificar.' },
  'otro-deposito': { label: 'Facturado en otro depósito', help: 'Lo que falta en un depósito sobra en el otro: la venta se facturó desde el depósito equivocado.', fix: 'Pasar el stock de un depósito al otro en Contabilium.' },
  'compra-sin-cargar': { label: 'Compra recibida sin cargar', help: 'Compras recibió mercadería después del conteo y Contabilium todavía no la tiene, o Contabilium está en negativo (se vendió sin cargar el ingreso).', fix: 'Cargar la compra (remito o factura del proveedor) en Contabilium.' },
  'remito-sin-factura': { label: 'Remito sin factura (COT)', help: 'Salió por remito de Entregas y Contabilium no lo descontó: falta la factura o la COT.', fix: 'Facturar o hacer la COT de ese remito.' },
  dosificado: { label: 'Dosificado / fraccionado', help: 'Producto químico que se dosifica o se cuenta en kilos: el tambor abierto no entra en el conteo.', fix: 'Contar los tambores cerrados y cargar el consumo del dosificado.' },
  'conteo-viejo': { label: 'Conteo viejo', help: 'El último conteo físico tiene más de 30 días (o solo hay recepciones de compra): primero hay que volver a contar.', fix: 'Pedir reconteo.' },
  'sin-conteo': { label: 'Sin conteo', help: 'Contabilium está en negativo y en la app nadie lo contó.', fix: 'Contarlo y ajustar Contabilium.' },
  'sin-explicar': { label: 'Sin causa clara', help: 'Ninguna de las causas conocidas explica la diferencia.', fix: 'Pedir reconteo; si se confirma, ajustar Contabilium.' },
};
export const CAUSE_IDS = Object.keys(CAUSES);
export const OLD_COUNT_DAYS = 30;

const round = (value, digits = 2) => Math.round(Number(value) * 10 ** digits) / 10 ** digits;
const KG_UNITS = /^(kilo|kg|kilos|tambor|tambores|bid[oó]n|ibc)$/i;
/** Se contó en kilos o en tambores (químicos): no se le restan remitos ni etiquetas (son unidades). Una caja de 12 sí. */
export const countedInKg = (cell) => Boolean(cell) && KG_UNITS.test(String(cell.unit || '').trim());
/** Tolerancia: 1 unidad o el 2 % (la misma que tenía «Para ajustar»). */
export const tolerance = (a, b) => Math.max(1, Math.max(Math.abs(Number(a) || 0), Math.abs(Number(b) || 0)) * 0.02);
const near = (a, b, tol) => Math.abs(Number(a) - Number(b)) <= tol;

/**
 * logs de la app de conteo (kv_store log:*) → por depósito y SKU: último conteo FÍSICO y compras recibidas después.
 * Las recepciones de Compras se guardan como renglón con recepcion:true y cant = lo que había + lo que llegó; lo que llegó
 * es la diferencia con el renglón anterior de ese SKU y depósito. Devuelve Map `${slot}|${SKU}` → celda.
 */
export function physicalCounts(logs = []) {
  const series = new Map();
  for (const log of logs) {
    for (const row of Array.isArray(log?.value) ? log.value : []) {
      if (!row?.sku || row.cant == null || row.cant === '') continue;
      const slot = depotSlot(row.depNombre || row.depId);
      if (slot !== 'vd' && slot !== 'mdq') continue;
      const key = `${slot}|${normCode(row.sku)}`;
      const list = series.get(key) || [];
      list.push({ at: stamp(row.fecha, row.hora), cant: Number(row.cant) || 0, recepcion: Boolean(row.recepcion) || /recepci[oó]n de compra/i.test(String(row.contador || '')), row });
      series.set(key, list);
    }
  }
  const out = new Map();
  for (const [key, list] of series) {
    list.sort((a, b) => a.at.localeCompare(b.at));
    let physicalIndex = -1;
    list.forEach((entry, index) => { if (!entry.recepcion) physicalIndex = index; });
    const base = physicalIndex >= 0 ? list[physicalIndex] : null;
    let received = 0;
    for (let index = physicalIndex + 1; index < list.length; index += 1) {
      const before = index > 0 ? list[index - 1].cant : 0;
      received += Math.max(0, list[index].cant - before);
    }
    const ref = base || list[0];
    const cap = Number(ref.row.cap) || null;
    out.set(key, {
      sku: ref.row.sku,
      name: ref.row.nombre || ref.row.sku,
      slot: key.split('|')[0],
      unit: ref.row.unidad || '',
      cap,
      count: base ? base.cant : 0,
      at: base ? base.at : '',
      by: base ? base.row.contador || '' : '',
      received: round(received),
      lastReceivedAt: physicalIndex < list.length - 1 ? list[list.length - 1].at : '',
      physical: Boolean(base),
    });
  }
  return out;
}

/** Clave «floja» de un SKU para encontrar el mismo producto con otro código (0.750 = 750, sin guiones ni puntos). */
export function looseSku(code = '') {
  return normCode(code).split(/[-_/]+/).map((part) => {
    if (/^\d+(\.\d+)?$/.test(part)) {
      const n = Number(part);
      return String(n > 0 && n < 1 ? Math.round(n * 1000) : n);
    }
    return part.replace(/[^A-Z0-9]/g, '');
  }).filter(Boolean).join('');
}

/** Factor de pack escrito en el SKU o en el nombre: «-X10», «X 3», «x12», «PACK 6». */
export function packFactors(sku = '', name = '') {
  const out = new Set();
  const text = `${normCode(sku)} ${String(name).toUpperCase()}`;
  for (const match of text.matchAll(/(?:\bX\s?|-X|PACK\s?)(\d{1,4})\b/g)) { const n = Number(match[1]); if (n > 1) out.add(n); }
  return [...out];
}

/** Ventas facturadas por código desde una fecha (renglones de Contabilium: FC/COT suman, NC/NCT restan). */
export function invoicedIndex(items = []) {
  const out = new Map();
  for (const item of items) {
    const key = normCode(item.codigo);
    if (!key) continue;
    const list = out.get(key) || [];
    list.push({ fecha: String(item.fecha || '').slice(0, 10), units: (Number(item.cantidad) || 0) * (Number(item.signo) || 1) });
    out.set(key, list);
  }
  return out;
}
const invoicedSince = (index, sku, at = '') => {
  if (!index || !at) return null;
  const day = String(at).slice(0, 10);
  return round((index.get(normCode(sku)) || []).filter((row) => row.fecha > day).reduce((sum, row) => sum + row.units, 0));
};

export function daysOld(at = '', today = '') {
  if (!at || !today) return null;
  return Math.floor((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${String(at).slice(0, 10)}T12:00:00Z`)) / 86400000);
}

/**
 * Arma la conciliación.
 * counts: physicalCounts(logs) · cb: contabiliumByCode(detail) (Map CODIGO → { vd, mdq, gen, total })
 * moves: { remitos, ml, dev } (Map SKU → { vd:[{fecha,cantidad,numero}], mdq:[...] }, de stock-sheet.mjs)
 * invoiced: invoicedIndex(items) o null · costs: Map SKU → USD por unidad (o null) · names: Map SKU → nombre
 * esQuimico(sku) · decisions: { 'SKU|slot': { choice, note, by, at, app, cb, reconteoAt } } · today 'AAAA-MM-DD'
 */
export function buildReconcile({ counts = new Map(), cb = new Map(), moves = {}, invoiced = null, costs = new Map(), names = new Map(), esQuimico = () => false, decisions = {}, today = '', companies = new Map() } = {}) {
  const pairs = [];
  const skus = new Set([...cb.keys()].map(normCode));
  for (const key of counts.keys()) skus.add(key.split('|')[1]);
  for (const sku of skus) {
    const item = cb.get(sku) || null;
    for (const [slot] of DEPOTS) {
      const cbValue = item ? item[slot] : null;
      const cell = counts.get(`${slot}|${sku}`) || null;
      if (cbValue == null && !cell) continue;
      // Sin Contabilium en ese depósito no hay contra qué comparar (puede ser stock «sin depósito»).
      if (cbValue == null) continue;
      if (!cell) {
        if (cbValue < 0) pairs.push({ sku, slot, cb: round(cbValue), app: null, diff: null, cell: null });
        continue;
      }
      const kg = countedInKg(cell);
      const factor = Number(cell.cap) > 0 && !/^(kilo|kg|kilos)$/i.test(String(cell.unit || '')) ? Number(cell.cap) : 1;
      const base = round(countedUnits({ count: cell.count, unit: cell.unit, cap: cell.cap }));
      const received = round((cell.received || 0) * factor);
      const remitos = kg ? 0 : salidoDesde(moves.remitos || new Map(), sku, slot, cell.at);
      const ml = kg ? 0 : salidoDesde(moves.ml || new Map(), sku, slot, cell.at);
      const dev = kg ? 0 : salidoDesde(moves.dev || new Map(), sku, slot, cell.at);
      const app = round(base + received - remitos - ml + dev);
      pairs.push({ sku, slot, cb: round(cbValue), app, diff: round(app - cbValue), cell, kg, base, received, remitos, ml, dev, remitoNums: kg ? [] : [...new Set(remitosDesde(moves.remitos || new Map(), sku, slot, cell.at).map((r) => r.numero).filter(Boolean))] });
    }
  }
  const byKey = new Map(pairs.map((pair) => [`${pair.slot}|${pair.sku}`, pair]));
  const byLoose = new Map();
  for (const pair of pairs) {
    const loose = `${pair.slot}|${looseSku(pair.sku)}`;
    byLoose.set(loose, [...(byLoose.get(loose) || []), pair]);
  }
  let checked = 0;
  let matching = 0;
  const rows = [];
  for (const pair of pairs) {
    if (pair.app != null) checked += 1;
    if (pair.app != null && near(pair.app, pair.cb, tolerance(pair.app, pair.cb))) { matching += 1; continue; }
    const tol = tolerance(pair.app ?? 0, pair.cb);
    const causes = [];
    const evidence = {};
    if (pair.app == null) causes.push('sin-conteo');
    else {
      // 1. SKU distinto: mismo producto con otro código en el mismo depósito que compensa la diferencia.
      const twins = (byLoose.get(`${pair.slot}|${looseSku(pair.sku)}`) || []).filter((other) => other.sku !== pair.sku);
      const twin = twins.find((other) => other.diff != null && Math.sign(other.diff) === -Math.sign(pair.diff) && near(Math.abs(other.diff), Math.abs(pair.diff), Math.max(tol, Math.abs(pair.diff) * 0.25)))
        || twins.find((other) => (pair.cb === 0 || pair.app === 0) && (other.cb !== 0 || other.app !== 0));
      if (twin) { causes.push('sku-distinto'); evidence.twin = twin.sku; }
      // 2. Unidad distinta: un lado es el otro por la capacidad del envase o el pack.
      const big = Math.max(Math.abs(pair.app), Math.abs(pair.cb));
      const small = Math.min(Math.abs(pair.app), Math.abs(pair.cb));
      if (small > 0 && Math.sign(pair.app) === Math.sign(pair.cb)) {
        const ratio = big / small;
        const factors = [...packFactors(pair.sku, names.get(pair.sku) || pair.cell?.name || ''), ...(pair.cell?.cap ? [Number(pair.cell.cap)] : [])].filter((n) => n > 1);
        const hit = factors.find((n) => Math.abs(ratio - n) / n <= 0.05);
        if (hit) { causes.push('unidad-distinta'); evidence.factor = hit; }
      }
      // 3. Facturado en otro depósito: el otro depósito tiene la diferencia contraria.
      const other = byKey.get(`${pair.slot === 'vd' ? 'mdq' : 'vd'}|${pair.sku}`);
      if (other?.diff != null && Math.sign(other.diff) === -Math.sign(pair.diff) && near(Math.abs(other.diff), Math.abs(pair.diff), Math.max(tol, Math.abs(pair.diff) * 0.25))) { causes.push('otro-deposito'); evidence.otherDiff = other.diff; }
      // 4. Compra recibida sin cargar: sobra en la app justo lo que entró por Compras.
      if (pair.diff > 0 && pair.received > 0 && pair.diff <= pair.received + tol) { causes.push('compra-sin-cargar'); evidence.received = pair.received; }
      // 5. Remito sin factura: falta en la app lo que salió por remito y Contabilium no facturó tanto.
      const sold = invoicedSince(invoiced, pair.sku, pair.cell?.at);
      if (pair.diff < 0 && pair.remitos > 0 && -pair.diff <= pair.remitos + tol && (sold == null || sold < pair.remitos)) { causes.push('remito-sin-factura'); evidence.remitos = pair.remitos; evidence.facturado = sold; }
      // 5b. Contabilium en negativo y en la app hay stock: se vendió sin cargar el ingreso (la compra no está en Contabilium).
      if (pair.cb < 0 && pair.app >= 0 && !causes.includes('compra-sin-cargar')) { causes.push('compra-sin-cargar'); evidence.negativo = true; }
      // 6. Dosificado / fraccionado.
      if (pair.kg || esQuimico(pair.sku)) causes.push('dosificado');
      // 7. Conteo viejo.
      const age = daysOld(pair.cell?.at, today);
      if (!pair.cell?.physical || (age != null && age > OLD_COUNT_DAYS)) { causes.push('conteo-viejo'); evidence.days = age; }
      if (sold != null) evidence.facturado = sold;
    }
    if (!causes.length) causes.push('sin-explicar');
    const cost = costs.get(pair.sku) ?? costs.get(normCode(pair.sku)) ?? null;
    const units = pair.diff == null ? Math.abs(pair.cb) : Math.abs(pair.diff);
    const decision = decisions[`${pair.sku}|${pair.slot}`] || null;
    rows.push({
      key: `${pair.sku}|${pair.slot}`,
      sku: pair.sku,
      name: names.get(pair.sku) || pair.cell?.name || pair.sku,
      slot: pair.slot,
      depot: depotName(pair.slot),
      companies: companies.get(pair.sku) || [],
      cb: pair.cb,
      app: pair.app,
      diff: pair.diff,
      unit: pair.cell?.unit || '',
      parts: pair.cell ? { base: pair.base, received: pair.received, remitos: pair.remitos, ml: pair.ml, dev: pair.dev, kg: pair.kg, remitoNums: pair.remitoNums } : null,
      countAt: pair.cell?.at || '',
      countBy: pair.cell?.by || '',
      countDays: daysOld(pair.cell?.at, today),
      cause: causes[0],
      causes,
      evidence,
      cost,
      usd: cost != null ? round(units * cost) : null,
      decision,
      // Una decisión vale mientras los números sigan iguales (si cambian, vuelve a pendiente).
      state: !decision ? 'pendiente' : decision.choice && near(decision.app ?? pair.app, pair.app, 0.01) && near(decision.cb ?? pair.cb, pair.cb, 0.01) ? `decidido-${decision.choice}` : decision.reconteoAt && !decision.choice ? 'reconteo' : 'pendiente',
    });
  }
  rows.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1) || Math.abs(b.diff ?? b.cb) - Math.abs(a.diff ?? a.cb) || a.sku.localeCompare(b.sku));
  const usdAtStake = round(rows.filter((row) => !row.state.startsWith('decidido')).reduce((sum, row) => sum + (row.usd || 0), 0));
  return { rows, checked, matching, pct: checked ? Math.round((matching / checked) * 1000) / 10 : null, usdAtStake, withoutCost: rows.filter((row) => row.usd == null).length };
}

/** Conteo de filas por causa probable (para los filtros). */
export function causeCounts(rows = []) {
  const out = {};
  for (const row of rows) out[row.cause] = (out[row.cause] || 0) + 1;
  return out;
}

const plain = (text = '') => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function filterReconcile(rows = [], { depot = '', cause = '', state = 'pendiente', query = '' } = {}) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (depot && row.slot !== depot) return false;
    if (cause && row.cause !== cause) return false;
    if (state === 'pendiente' && row.state.startsWith('decidido')) return false;
    if (state === 'decidido' && !row.state.startsWith('decidido')) return false;
    if (!words.length) return true;
    const text = plain(`${row.sku} ${row.name}`);
    return words.every((word) => text.includes(word));
  });
}

/** Texto de la fórmula de una fila: «contó 10 + 4 compras − 3 remitos − 1 ML + 0 dev = 10». */
export function formulaText(row) {
  const p = row.parts;
  if (!p) return 'Sin conteo en la app.';
  const n = (value) => Number(value).toLocaleString('es-AR', { maximumFractionDigits: 2 });
  const bits = [`contado ${n(p.base)}`];
  if (p.received) bits.push(`+ ${n(p.received)} compras recibidas`);
  if (p.remitos) bits.push(`− ${n(p.remitos)} remitos`);
  if (p.ml) bits.push(`− ${n(p.ml)} etiquetas ML`);
  if (p.dev) bits.push(`+ ${n(p.dev)} devoluciones`);
  return `${bits.join(' ')} = ${n(row.app)}${p.kg ? ' (en kilos: no se restan remitos ni etiquetas)' : ''}`;
}

const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
const csvNum = (value) => (value == null || value === '' ? '' : String(value).replace('.', ','));
const CHOICE = { app: 'Es correcto el de la app', contabilium: 'Es correcto Contabilium' };
/**
 * CSV «Ajustes para cargar en Contabilium» (separado por ; y con BOM para Excel). Lleva las filas decididas «es correcto el
 * de la app» (el ajuste = app − Contabilium); si no hay ninguna decidida, lleva todas las pendientes para revisar.
 */
export function adjustmentsCsv(rows = []) {
  const decided = rows.filter((row) => row.state === 'decidido-app');
  const list = decided.length ? decided : rows.filter((row) => !row.state.startsWith('decidido') && row.diff != null);
  const head = ['Depósito', 'Código', 'Producto', 'Empresa', 'Stock Contabilium', 'Stock app', 'Ajuste a cargar (app − Contabilium)', 'Unidad', 'Causa probable', 'Decisión', 'Nota', 'Costo USD', 'USD en juego'];
  const lines = [head.map(csvCell).join(';')];
  for (const row of list) {
    lines.push([row.depot, row.sku, row.name, (row.companies || []).join(', '), csvNum(row.cb), csvNum(row.app), csvNum(row.diff), row.unit, CAUSES[row.cause]?.label || row.cause, row.decision?.choice ? CHOICE[row.decision.choice] : 'Pendiente', row.decision?.note || '', csvNum(row.cost), csvNum(row.usd)].map(csvCell).join(';'));
  }
  return `﻿${lines.join('\n')}`;
}

/** Lunes (AAAA-MM-DD) de la semana de una fecha. */
export function weekOf(day = '') {
  const date = new Date(`${day}T12:00:00Z`);
  const dow = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - dow + 1);
  return date.toISOString().slice(0, 10);
}

/** Foto semanal de la exactitud para guardar (una por semana; la última de la semana gana). */
export function accuracySnapshot(result, today = '') {
  return { week: weekOf(today), day: today, pct: result.pct, checked: result.checked, matching: result.matching, usd: result.usdAtStake, pending: result.rows.filter((row) => !row.state.startsWith('decidido')).length };
}

/** Junta la foto nueva con el historial (máximo 26 semanas). */
export function mergeAccuracy(history = {}, snap) {
  if (!snap?.week || snap.pct == null) return history;
  const next = { ...history, [snap.week]: snap };
  return Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)).slice(-26));
}

/** Decisión limpia (la valida el servidor también). */
export function cleanDecision(input = {}, caller = '', now = new Date()) {
  const sku = normCode(input.sku);
  const slot = input.slot === 'mdq' ? 'mdq' : input.slot === 'vd' ? 'vd' : '';
  if (!sku || !slot) return { error: 'Falta el producto o el depósito.' };
  const choice = input.choice === 'app' || input.choice === 'contabilium' ? input.choice : '';
  const num = (value) => (value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
  return { key: `${sku}|${slot}`, decision: { choice, note: String(input.note || '').replace(/\s+/g, ' ').trim().slice(0, 300), app: num(input.app), cb: num(input.cb), by: String(caller || '').toLowerCase(), at: now.toISOString() } };
}
