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
