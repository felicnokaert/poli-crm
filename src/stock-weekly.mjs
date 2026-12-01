// 01/12 (Felipe aprobó conservar del Ranking): gráfico de ventas por semana y CSV, ahora en la Hoja de Stock.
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

const cell = (value) => { const text = String(value ?? ''); return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };

/** CSV de la hoja con las columnas que se ven (separado por punto y coma, abre directo en Excel en español). */
export function sheetCsv(rows = [], columns = [], valueOf = () => '') {
  const head = ['SKU', 'Producto', ...columns.map(([, label]) => label), 'Estado'];
  const lines = rows.map((row) => [row.sku, row.name, ...columns.map(([key]) => valueOf(row, key)), row.statusLabel || row.status || '']);
  return '﻿' + [head, ...lines].map((line) => line.map(cell).join(';')).join('\n');
}
