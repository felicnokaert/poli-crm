// Control de tipo de cambio (04/12, Felipe, «agente contador»): el «Líquido Producto» (LP) 1209 y 1210 se hicieron con
// TC 1615 en vez de 1618. Este control revisa el TC de los comprobantes en dólares (y de cualquier LP, en la moneda que
// sea) contra la referencia y dice cuánto cambia en pesos. Solo mira: nunca escribe en Contabilium.
//
// Referencia, en este orden:
//  1. Si el comprobante cita otro (raw.IdComprobanteAsociado: la nota de crédito, el LP o la nota de débito apuntan a su
//     factura) y esa factura tiene TC: el TC de la factura (lo que se anula o liquida va al mismo dólar).
//  2. Si no: el dólar BNA billete vendedor del DÍA del comprobante (recibos.tipo_cambio). También se acepta el del día
//     hábil anterior (la AFIP pide el cierre del día hábil anterior y muchos facturan así).
//  Sin el dólar de ese día guardado, NO se marca (queda «sin referencia»): nunca se compara con un día que no es.
//
// Tolerancia: se marca solo si la diferencia pasa $1 Y el 0,1 % (1615 contra 1618 = $3 y 0,19 %: se marca).
// Impacto en pesos = total en dólares × (TC usado − TC esperado). Positivo: se facturó de más en pesos.
import { currencyOf } from './billing-view.mjs';

export const TC_TOLERANCE = { abs: 1, pct: 0.001 };

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const round2 = (value) => Math.round(value * 100) / 100;

/** Líquido producto: tipos «LP», «LPA», «LPB»… o el nombre largo si viniera así. */
export function isLiquidoProducto(tipo) {
  const t = String(tipo || '').trim().toUpperCase();
  return /^LP[A-Z]?$/.test(t) || /L[IÍ]QUIDO\s*PRODUCTO/.test(t);
}

/** ¿Este comprobante entra al control? Los de dólares y todos los LP (con TC mayor a 1). */
export function shouldCheck(row) {
  if (!row) return false;
  const tc = num(row.tc);
  if (!(tc > 1)) return false;
  return isLiquidoProducto(row.tipo) || currencyOf(row.moneda) === 'USD';
}

/** Diferencia fuera de tolerancia. */
export function tcDiffers(used, expected, tolerance = TC_TOLERANCE) {
  const u = num(used);
  const e = num(expected);
  if (!(u > 0) || !(e > 0)) return false;
  const diff = Math.abs(u - e);
  return diff > tolerance.abs && diff / e > tolerance.pct;
}

/** Filas de recibos.tipo_cambio ({fecha, venta, compra}) → mapa por fecha, ordenado. */
export function rateMap(rows = []) {
  const map = new Map();
  for (const row of rows) {
    const fecha = String(row?.fecha || '').slice(0, 10);
    const venta = num(row?.venta);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !(venta > 0)) continue;
    map.set(fecha, { fecha, venta, compra: num(row?.compra) });
  }
  return new Map([...map.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

/** Dólar del día y del último día anterior guardado (hasta 5 días atrás: fin de semana largo). */
export function referenceFor(rates, fecha) {
  const day = String(fecha || '').slice(0, 10);
  const same = rates.get(day) || null;
  let previous = null;
  const min = new Date(Date.parse(`${day}T12:00:00Z`) - 5 * 86400000).toISOString().slice(0, 10);
  for (const [key, value] of rates) {
    if (key < day && key >= min) previous = value;
  }
  return { same, previous };
}

const keyOf = (row) => `${row.company}|${row.id}`;
const relatedId = (row) => {
  const id = row?.asociado ?? row?.raw?.IdComprobanteAsociado;
  const text = id == null ? '' : String(id).trim();
  return text && text !== '0' ? text : '';
};

/** TC más usado del día entre los comprobantes en dólares (3 o más y la mitad o más): si el BNA cambió en el día. */
function dayConsensus(rows) {
  const byDay = new Map();
  for (const row of rows) {
    const list = byDay.get(row.fecha) || [];
    list.push(num(row.tc));
    byDay.set(row.fecha, list);
  }
  const out = new Map();
  for (const [day, list] of byDay) {
    const counts = new Map();
    for (const tc of list) counts.set(tc, (counts.get(tc) || 0) + 1);
    const [best, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] || [];
    if (n >= 3 && n * 2 >= list.length) out.set(day, best);
  }
  return out;
}

/**
 * Revisa los comprobantes. `rows`: {company, id, tipo, numero, fecha, cliente, total, moneda, tc, asociado|raw}.
 * `related`: comprobantes citados que no estén en `rows` (facturas más viejas). `rates`: filas de tipo_cambio o un rateMap.
 * Devuelve { flagged, sameDay, checked, withoutReference, lp, summary }.
 */
export function checkExchangeRates(rows = [], { rates = [], related = [], tolerance = TC_TOLERANCE } = {}) {
  const rateByDay = rates instanceof Map ? rates : rateMap(rates);
  const all = new Map();
  for (const row of [...related, ...rows]) if (row?.company && row?.id != null) all.set(keyOf({ company: row.company, id: String(row.id) }), row);
  const candidates = rows.filter(shouldCheck).map((row) => ({ ...row, fecha: String(row.fecha || '').slice(0, 10), id: String(row.id) }));
  const consensus = dayConsensus(candidates.filter((row) => currencyOf(row.moneda) === 'USD'));
  const flagged = [];
  const sameDay = [];
  let withoutReference = 0;
  for (const row of candidates) {
    const used = num(row.tc);
    const total = num(row.total) || 0;
    const usd = currencyOf(row.moneda) === 'USD';
    const base = { company: row.company, id: row.id, tipo: row.tipo, numero: row.numero, fecha: row.fecha, cliente: row.cliente || '', total, moneda: usd ? 'USD' : 'ARS', used, lp: isLiquidoProducto(row.tipo) };
    const relId = relatedId(row);
    const rel = relId ? all.get(`${row.company}|${relId}`) : null;
    const relTc = num(rel?.tc);
    if (rel && relTc > 1) {
      if (tcDiffers(used, relTc, tolerance)) {
        flagged.push({ ...base, reason: 'factura', expected: relTc, reference: `TC de ${rel.tipo || 'la factura'} ${rel.numero || ''} del ${String(rel.fecha || '').slice(0, 10)}`.replace(/\s+/g, ' ').trim(), relatedNumero: rel.numero || '', relatedTipo: rel.tipo || '', ...impact(total, used, relTc, usd) });
      }
      continue; // con factura citada manda su TC
    }
    const { same, previous } = referenceFor(rateByDay, row.fecha);
    if (!same) { withoutReference += 1; continue; }
    const okSame = !tcDiffers(used, same.venta, tolerance);
    const okPrevious = previous ? !tcDiffers(used, previous.venta, tolerance) : false;
    if (okSame || okPrevious) continue;
    const note = same.compra && !tcDiffers(used, same.compra, tolerance) ? 'Coincide con el BNA COMPRADOR: se usó el valor de compra en vez del vendedor.' : '';
    const item = { ...base, reason: 'bna', expected: same.venta, previousRate: previous?.venta ?? null, reference: `BNA billete vendedor del ${same.fecha}${previous ? ` (día anterior ${previous.venta})` : ''}`, note, ...impact(total, used, same.venta, usd) };
    if (usd && consensus.get(row.fecha) === used) sameDay.push({ ...item, note: note || 'El resto de los comprobantes de ese día usó el mismo TC: probablemente el BNA cambió durante el día.' });
    else flagged.push(item);
  }
  const byImpact = (a, b) => Math.abs(b.impactArs) - Math.abs(a.impactArs) || b.fecha.localeCompare(a.fecha);
  flagged.sort(byImpact);
  sameDay.sort(byImpact);
  const lp = candidates.filter((row) => isLiquidoProducto(row.tipo)).length;
  return {
    flagged,
    sameDay,
    checked: candidates.length,
    withoutReference,
    lp,
    summary: {
      count: flagged.length,
      lpFlagged: flagged.filter((row) => row.lp).length,
      impactArs: round2(flagged.reduce((sum, row) => sum + row.impactArs, 0)),
    },
  };
}

// En dólares: total × (usado − esperado). En pesos (un LP en pesos armado desde dólares): los dólares son total ÷ usado
// y la diferencia es la misma cuenta sobre esos dólares.
function impact(total, used, expected, usd) {
  const difference = round2(used - expected);
  const dollars = usd ? total : (used > 0 ? total / used : 0);
  return { difference, impactArs: round2(dollars * (used - expected)) };
}

const fmt = (value, digits = 2) => Number(value || 0).toLocaleString('es-AR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Texto para pasarle a quien corrige en Contabilium (una línea por comprobante). */
export function copyForContabilium(items = [], companyName = (c) => c) {
  if (!items.length) return 'Sin comprobantes con el tipo de cambio distinto.';
  const lines = items.map((row) => {
    const amount = row.moneda === 'USD' ? `U$S ${fmt(row.total)}` : `$ ${fmt(row.total)}`;
    const pesos = row.impactArs ? ` → ${row.impactArs > 0 ? 'de más' : 'de menos'} $ ${fmt(Math.abs(row.impactArs))}` : '';
    return `• ${companyName(row.company)} ${row.tipo} ${row.numero} del ${row.fecha.split('-').reverse().join('/')} (${row.cliente || 'sin cliente'}, ${amount}): TC usado ${fmt(row.used)}, correcto ${fmt(row.expected)} (${row.reference})${pesos}`;
  });
  return ['Comprobantes con tipo de cambio para revisar en Contabilium:', ...lines].join('\n');
}

/** Alerta de «Qué atender hoy» (crm_alerts): una sola, con cuántos comprobantes tienen el TC distinto. */
export function tcAlerts(result) {
  const count = result?.flagged?.length || 0;
  if (!count) return [];
  const lp = result.summary?.lpFlagged || 0;
  const ej = result.flagged.slice(0, 3).map((row) => `${row.tipo} ${row.numero} (TC ${row.used} en vez de ${row.expected})`).join(', ');
  return [{
    type: 'tc-distinto', entity_id: 'todos', source: 'contabilium', severity: 'media',
    title: `${count} comprobante${count === 1 ? '' : 's'} con tipo de cambio distinto${lp ? ` (${lp} LP)` : ''}`,
    detail: `No coincide con el dólar BNA del día o con su factura. Diferencia ${Math.round(result.summary.impactArs).toLocaleString('es-AR')} pesos. Ej.: ${ej}. Se corrige en Contabilium.`,
    link: { view: 'facturacion', tab: 'Control de tipo de cambio' },
  }];
}
