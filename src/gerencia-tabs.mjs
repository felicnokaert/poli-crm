// Gerencia (02/12, Felipe: «Gerencia va a tener su sección en el menú, nada de que tengan que andar buscando»).
// Una sola pantalla que JUNTA lo que ya existe en otros lugares (nada se mudó: los originales siguen donde estaban).
// Cada pestaña es un submódulo «gerencia.<id>» que Felipe tilda por perfil en Equipo y cuentas → Perfiles.
// Cada parte reutiliza un componente que ya existe; «needs» = el módulo de donde sale (si al perfil se le saca ese
// módulo, la parte tampoco aparece en Gerencia).
import { accessAllows } from './team-access.mjs';

export const GERENCIA_TABS = [
  { id: 'resumen', label: 'Resumen', hint: 'Lo facturado del mes, lo que hay que atender hoy y el resumen de la semana.', parts: [
    { id: 'resumen', label: 'Resumen', needs: '' },
  ] },
  { id: 'ventas', label: 'Ventas', hint: 'Ventas por vendedor y los productos que más se venden (Contabilium).', parts: [
    { id: 'vendedores', label: 'Por vendedor', needs: 'sales' },
    { id: 'ranking', label: 'Ranking de productos', needs: 'sales' },
  ] },
  { id: 'administracion', label: 'Administración', hint: 'Facturación, saldos por cobrar y cobros.', parts: [
    { id: 'facturacion', label: 'Facturación y saldos', needs: 'facturacion' },
    { id: 'cobros', label: 'Cobros', needs: 'recibos' },
  ] },
  { id: 'compras-y-stock', label: 'Compras y stock', hint: 'Tambores y máquinas/repuestos (lo bajo el mínimo arriba), lo que se termina y las órdenes de compra.', parts: [
    // 02/12 (Felipe: «simplificar para gerencia, a prueba de vagos»): primero las dos tarjetas con lo bajo el mínimo
    { id: 'tambores', label: 'Tambores · Máquinas y repuestos', needs: 'stock' },
    { id: 'se-termina', label: 'Se termina', needs: 'compras' },
    { id: 'compras', label: 'Órdenes de compra', needs: 'compras' },
  ] },
  { id: 'canales', label: 'Canales', hint: 'Resumen de Mercado Libre y Shopify, y dónde conviene vender cada producto.', parts: [
    { id: 'mercadolibre', label: 'Mercado Libre', needs: 'mercadolibre' },
    { id: 'shopify', label: 'Shopify', needs: 'shopify' },
    { id: 'productos', label: 'Dónde conviene', needs: 'productos' },
  ] },
  { id: 'reclamos', label: 'Reclamos', hint: 'Reclamos de Mercado Libre por publicación y por mes, y de quién fue (el reporte de Logística).', parts: [
    { id: 'reclamos', label: 'Reclamos', needs: 'etiquetas' },
  ] },
];

// Rótulos de los submódulos (para SUBMODULES y el árbol de permisos), en el orden de las pestañas.
export const GERENCIA_SUBMODULES = GERENCIA_TABS.map((tab) => tab.label);

// Pestañas y partes que ve un perfil/persona: el submódulo «gerencia.<id>» prendido y, para cada parte, su módulo de origen.
// moduleAllowed(id) agrega lo que la cuenta puede ver de verdad (permisos por persona de la app); por defecto, todo.
export function gerenciaTabsFor(access, moduleAllowed = () => true) {
  if (!accessAllows(access, 'gerencia')) return [];
  return GERENCIA_TABS
    .filter((tab) => accessAllows(access, 'gerencia', tab.label))
    .map((tab) => ({ ...tab, parts: tab.parts.filter((part) => !part.needs || (accessAllows(access, part.needs) && moduleAllowed(part.needs))) }))
    .filter((tab) => tab.parts.length > 0);
}

export const GERENCIA_TAB_KEY = 'poliplast-gerencia-tab';

// Períodos de «Ventas por vendedor» (día argentino, AAAA-MM-DD).
export const SELLER_PERIODS = [['mes', 'Este mes'], ['anterior', 'Mes anterior'], ['90', 'Últimos 90 días']];
const monthStart = (day) => `${day.slice(0, 7)}-01`;
function previousMonth(day) {
  const [year, month] = day.slice(0, 7).split('-').map(Number);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
}
function lastDayOf(yyyymm) {
  const [year, month] = yyyymm.split('-').map(Number);
  return `${yyyymm}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`;
}
export function sellerPeriod(id, today) {
  if (id === 'anterior') { const prev = previousMonth(today); return { from: `${prev}-01`, to: lastDayOf(prev) }; }
  if (id === '90') {
    const start = new Date(`${today}T12:00:00Z`);
    start.setUTCDate(start.getUTCDate() - 89);
    return { from: start.toISOString().slice(0, 10), to: today };
  }
  return { from: monthStart(today), to: today };
}
// Desde cuándo pedir los totales del Resumen: el 1 del mes anterior (para comparar con este mes).
export const summaryFrom = (today) => `${previousMonth(today)}-01`;

// Totales de la base (billingTotals de billing-view: { ARS: { series: [{ periodo, neto }] }, USD: … }) → este mes y el anterior.
export function monthCompare(totals = {}, today) {
  const current = today.slice(0, 7);
  const previous = previousMonth(today);
  const out = {};
  for (const [currency, bucket] of Object.entries(totals || {})) {
    const at = (month) => (bucket.series || []).filter((point) => String(point.periodo).slice(0, 7) === month).reduce((sum, point) => sum + (Number(point.neto) || 0), 0);
    out[currency] = { current: at(current), previous: at(previous) };
  }
  return out;
}

// Suma de todos los vendedores (sellerStats de seller-stats.mjs).
export function sellerTotals(rows = []) {
  return rows.reduce((acc, row) => ({ usd: acc.usd + (Number(row.usd) || 0), ars: acc.ars + (Number(row.ars) || 0), comprobantes: acc.comprobantes + (Number(row.comprobantes) || 0) }), { usd: 0, ars: 0, comprobantes: 0 });
}
