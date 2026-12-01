// Facturación (28/11, Felipe: «lo que nos falta son las secciones de Administración»): comprobantes de Contabilium
// (copia de solo lectura en contabilium_comprobantes). Lógica pura para la pantalla src/Facturacion.jsx.
export const COMPANIES = [['POLIPLAST', 'Poliplast'], ['FOAMFACTORY', 'Foam Factory'], ['COMARG', 'Comarg'], ['POLIOCHO', 'Poliocho']];
export const companyLabel = (key) => (COMPANIES.find(([id]) => id === key)?.[1] || key || '—');

// Grupos de tipos de comprobante (FCA, FCB, FCE, FCM = facturas; NC* notas de crédito; ND* notas de débito; COT).
export const KINDS = [['facturas-nc', 'Facturas y notas de crédito', ''], ['facturas', 'Facturas', 'FC'], ['creditos', 'Notas de crédito', 'NC'], ['debitos', 'Notas de débito', 'ND'], ['cotizaciones', 'Ventas sin factura (COT)', 'COT']];
// «Facturas y notas de crédito» (Felipe 1/12: las notas de crédito también son comprobantes) = FC% o NC%.
export const kindFilter = (kind) => (kind === 'facturas-nc' ? 'tipo.like.FC%,tipo.like.NC%' : '');
export const kindPrefix = (kind) => KINDS.find(([id]) => id === kind)?.[2] || '';
export const kindOf = (tipo = '') => {
  const t = String(tipo).toUpperCase();
  return t.startsWith('COT') ? 'cotizaciones' : t.startsWith('NC') ? 'creditos' : t.startsWith('ND') ? 'debitos' : t.startsWith('FC') ? 'facturas' : 'otros';
};

// Monedas en dólares de cada empresa (IDMoneda de Contabilium); COMARG solo factura en pesos.
export const USD_MONEDAS = new Set(['12756', '14654', '57213']);
export const currencyOf = (moneda) => (USD_MONEDAS.has(String(moneda ?? '')) ? 'USD' : 'ARS');
export function money(value, currency = 'ARS') {
  const n = Number(value) || 0;
  return currency === 'USD'
    ? `USD ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : `$ ${Math.round(n).toLocaleString('es-AR')}`;
}

// Las notas de crédito restan.
// Contabilium ya guarda las notas de crédito en negativo: se fuerza el signo (antes se daba vuelta y salían positivas).
export const signed = (row) => (kindOf(row.tipo) === 'creditos' ? -Math.abs(Number(row.total) || 0) : (Number(row.total) || 0));

// Rango de fechas por período rápido (días hacia atrás desde hoy, formato AAAA-MM-DD).
export function periodRange(days, today = new Date()) {
  if (!days) return { from: '', to: '' };
  const end = new Date(today);
  const start = new Date(today);
  start.setDate(start.getDate() - Number(days) + 1);
  const iso = (d) => d.toISOString().slice(0, 10);
  return { from: iso(start), to: iso(end) };
}

// Saldos pendientes por cliente: facturas y notas de débito con saldo > 0, agrupadas por empresa + cliente y moneda.
export function balancesByClient(rows = [], today = new Date()) {
  const groups = new Map();
  for (const row of rows) {
    const saldo = Number(row.saldo) || 0;
    if (saldo <= 0.5) continue;
    const kind = kindOf(row.tipo);
    if (kind !== 'facturas' && kind !== 'debitos') continue;
    const currency = currencyOf(row.moneda);
    const key = `${row.company}|${row.cliente_id || row.cliente}|${currency}`;
    const group = groups.get(key) || { key, company: row.company, cliente: row.cliente || 'Sin nombre', currency, saldo: 0, count: 0, oldest: '' };
    group.saldo += saldo;
    group.count += 1;
    if (row.fecha && (!group.oldest || row.fecha < group.oldest)) group.oldest = row.fecha;
    groups.set(key, group);
  }
  const ms = 86400000;
  return [...groups.values()].map((group) => ({ ...group, days: group.oldest ? Math.max(0, Math.floor((today - new Date(`${group.oldest}T12:00:00`)) / ms)) : 0 }));
}

export const AGING = [['', 'Todas'], ['30', 'Hasta 30 días'], ['90', '31 a 90 días'], ['mas', 'Más de 90 días']];
export function agingMatches(days, filter) {
  if (!filter) return true;
  if (filter === '30') return days <= 30;
  if (filter === '90') return days > 30 && days <= 90;
  return days > 90;
}

// Puntos de venta por empresa (1/12, Felipe: «sumar el filtro de punto de venta»). Salen de los comprobantes guardados
// (los 4 primeros números del comprobante); si aparece uno nuevo, se suma acá.
export const POINTS_OF_SALE = {
  POLIPLAST: ['0006', '0011', '0013', '0016', '0008', '0009', '0001'],
  FOAMFACTORY: ['0008', '0010', '0009', '0001'],
  COMARG: ['0002', '0013'],
  POLIOCHO: ['0003', '0008'],
};
export function pointsOfSale(company = '') {
  if (company) return (POINTS_OF_SALE[company] || []).map((pv) => ({ value: pv, label: pv }));
  return Object.entries(POINTS_OF_SALE).flatMap(([key, list]) => list.map((pv) => ({ value: `${key}|${pv}`, label: `${pv} · ${companyLabel(key)}` })));
}
export function splitPointOfSale(value = '', company = '') {
  if (!value) return { company, pv: '' };
  const [a, b] = String(value).split('|');
  return b ? { company: a, pv: b } : { company, pv: a };
}

// Totales (1/12, Felipe: «los totales con su filtro de 30/60/90/12 meses/todo, con su gráfico»).
// Agrupación del gráfico según el período: días (30), semanas (60/90), meses (12 meses), años (todo).
export const groupForPeriod = (period) => (period === '30' ? 'day' : period === '60' || period === '90' ? 'week' : period === '365' ? 'month' : 'year');
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function periodLabel(iso, group) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  if (group === 'year') return y;
  if (group === 'month') return `${MONTHS[Number(m) - 1]} ${y.slice(2)}`;
  return `${d}/${m}`;
}
// Filas de billing_totals → { ARS: {...}, USD: {...} } con totales y la serie del gráfico (neto por período).
export function billingTotals(rows = []) {
  const out = {};
  for (const row of rows) {
    const cur = row.moneda === 'USD' ? 'USD' : 'ARS';
    const bucket = out[cur] || (out[cur] = { facturado: 0, creditos: 0, neto: 0, cantidad: 0, series: [] });
    const facturado = Number(row.facturado) || 0;
    const creditos = -Math.abs(Number(row.creditos) || 0);
    bucket.facturado += facturado;
    bucket.creditos += creditos;
    bucket.neto += facturado + creditos;
    bucket.cantidad += Number(row.cantidad) || 0;
    bucket.series.push({ periodo: String(row.periodo).slice(0, 10), neto: facturado + creditos });
  }
  for (const bucket of Object.values(out)) bucket.series.sort((a, b) => a.periodo.localeCompare(b.periodo));
  return out;
}
