// 01/12 (Felipe aprobó conservar del Ranking): gráfico de ventas por semana, ahora en la Hoja de Stock (sin descargas:
// las planillas van al Drive).
// Lógica pura. Renglones de Contabilium (contabilium_items): FC y COT suman, NC y NCT restan (signo), en USD sin IVA.
import { usdOf } from './product-ranking.mjs';

const code = (value = '') => String(value).trim().toUpperCase().replace(/\s+/g, '');
const monday = (date) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

/** Semanas (lunes) de los últimos `days` días con USD y unidades. skus: Set de SKU a sumar (null = todos). */
export function weeklyTotals(items = [], { skus = null, days = 90, now = Date.now() } = {}) {
  const today = new Date(now - 3 * 3600000).toISOString().slice(0, 10);
  const since = new Date(now - 3 * 3600000 - days * 86400000).toISOString().slice(0, 10);
  const weeks = new Map();
  for (let cursor = monday(since); cursor <= today;) {
    weeks.set(cursor, { week: cursor, usd: 0, units: 0 });
    const next = new Date(`${cursor}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 7); cursor = next.toISOString().slice(0, 10);
  }
  const wanted = skus ? new Set([...skus].map(code)) : null;
  for (const item of items) {
    if (!item?.fecha || item.fecha < since) continue;
    const sign = Number(item.signo) || 0;
    if (!sign) continue;
    if (wanted && !wanted.has(code(item.codigo))) continue;
    const week = weeks.get(monday(String(item.fecha).slice(0, 10)));
    if (!week) continue;
    week.usd += sign * (usdOf(item) || 0);
    week.units += sign * (Number(item.cantidad) || 0);
  }
  return [...weeks.values()].map((week) => ({ ...week, usd: Math.round(week.usd * 100) / 100, units: Math.round(week.units * 100) / 100 }));
}

/** 02/12 (Felipe: «el gráfico no es claro»): lo mismo por MES (a 12 meses, 52 barras semanales no se leen).
 *  Devuelve [{week: 'AAAA-MM-01', month: 'AAAA-MM', usd, units}] de los meses que toca el período. */
export function monthlyTotals(items = [], { skus = null, days = 90, now = Date.now() } = {}) {
  const today = new Date(now - 3 * 3600000).toISOString().slice(0, 10);
  const since = new Date(now - 3 * 3600000 - days * 86400000).toISOString().slice(0, 10);
  const months = new Map();
  for (let y = Number(since.slice(0, 4)), m = Number(since.slice(5, 7)); `${y}-${String(m).padStart(2, '0')}` <= today.slice(0, 7); m === 12 ? (y += 1, m = 1) : (m += 1)) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    months.set(key, { week: `${key}-01`, month: key, usd: 0, units: 0 });
  }
  const wanted = skus ? new Set([...skus].map(code)) : null;
  for (const item of items) {
    if (!item?.fecha || item.fecha < since) continue;
    const sign = Number(item.signo) || 0;
    if (!sign) continue;
    if (wanted && !wanted.has(code(item.codigo))) continue;
    const month = months.get(String(item.fecha).slice(0, 7));
    if (!month) continue;
    month.usd += sign * (usdOf(item) || 0);
    month.units += sign * (Number(item.cantidad) || 0);
  }
  return [...months.values()].map((month) => ({ ...month, usd: Math.round(month.usd * 100) / 100, units: Math.round(month.units * 100) / 100 }));
}

/** Total y promedio por barra (para el título del gráfico). */
export function chartSummary(rows = []) {
  const usd = rows.reduce((sum, row) => sum + (Number(row.usd) || 0), 0);
  const units = rows.reduce((sum, row) => sum + (Number(row.units) || 0), 0);
  return { usd, units, avgUsd: rows.length ? usd / rows.length : 0, avgUnits: rows.length ? units / rows.length : 0 };
}
