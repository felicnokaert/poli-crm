// Gerencia (02/12, Felipe: «Gerencia va a tener su sección en el menú, nada de que tengan que andar buscando»).
// Una sola pantalla que JUNTA lo que ya existe en otros lugares (nada se mudó: los originales siguen donde estaban).
// Cada pestaña es un submódulo «gerencia.<id>» que Felipe tilda por perfil en Equipo y cuentas → Perfiles.
// Cada parte reutiliza un componente que ya existe; «needs» = el módulo de donde sale (si al perfil se le saca ese
// módulo, la parte tampoco aparece en Gerencia).
import { accessAllows } from './team-access.mjs';

// 02/12 v2 (Felipe: «lo más resumido posible, números, a prueba de vagos»): sin «Qué atender hoy» ni «Resumen de la
// semana» (son personales), sin órdenes de compra ni «Se termina», y Canales solo con números. Nueva pestaña Equipo.
// Los rótulos de las pestañas son los permisos («gerencia.<rótulo>»): no cambiarlos sin migrar los permisos guardados.
export const GERENCIA_TABS = [
  { id: 'resumen', label: 'Resumen', hint: 'Los números clave de la empresa, de un vistazo.', parts: [
    { id: 'resumen', label: 'Resumen', needs: '' },
  ] },
  { id: 'ventas', label: 'Ventas', hint: 'Ventas por vendedor y comparación entre dos períodos (Contabilium, sin IVA).', parts: [
    { id: 'vendedores', label: 'Por vendedor', needs: 'sales' },
    { id: 'comparacion', label: 'Comparación', needs: 'sales' },
    { id: 'ranking', label: 'Ranking de productos', needs: 'sales' },
  ] },
  { id: 'administracion', label: 'Administración', hint: 'Quién nos debe, cuánta plata hay en cada cuenta y lo de MASTIN y SERCOB.', parts: [
    { id: 'saldos', label: 'Saldos', needs: 'facturacion' },
    { id: 'tesoreria', label: 'Tesorería', needs: 'recibos' },
    { id: 'terceros', label: 'MASTIN · Promo · SERCOB', needs: 'recibos' },
  ] },
  // 4/12 (Felipe): se llama «Stock». El rótulo de permisos sigue «Compras y stock» (gerencia.compras-y-stock) para no
  // perder lo que ya está tildado en Equipo y cuentas; en pantalla se muestra `titulo`.
  { id: 'compras-y-stock', label: 'Compras y stock', titulo: 'Stock', hint: 'Tambores, máquinas y repuestos que habilita Diego: stock contado, costo, precio y mínimo.', parts: [
    { id: 'tambores', label: 'Stock', needs: 'stock' },
  ] },
  { id: 'canales', label: 'Canales', hint: 'Cuánto vende cada canal en 30 días, el TACoS y lo que queda.', parts: [
    { id: 'canales', label: 'Canales', needs: 'mercadolibre' },
    // 02/12 (Felipe): «Stock y ganancia» de Mercado Libre pasó acá (todas las publicaciones, con filtros).
    { id: 'ganancia-ml', label: 'Ganancia ML', needs: 'mercadolibre' },
  ] },
  // 03/12 (Felipe: «RADAR, para Gerencia dentro de Canales, no un módulo aparte»): la parte «Canales» muestra abajo el
  // resumen de RADAR (las 5 mejores de Mercado Libre, Shopify y venta directa, src/Radar.jsx RadarResumen) según los
  // canales del RADAR que trae el perfil (radar.ml / radar.shopify / radar.directa); «Ver todo» abre el módulo RADAR.
  // Ya no hay pestaña «Radar ML» (gerencia.radar-ml): si quedó guardada en module_access no hace nada.
  // 02/12 (Felipe: «formular la ganancia real»): bruta (venta − costo del sistema − comisión y envío) y neta (− gastos).
  { id: 'ganancia', label: 'Ganancia', hint: 'Lo que queda de cada venta (USD sin IVA): bruta con el costo del sistema y neta con los gastos del mes.', parts: [
    { id: 'ganancia-bruta', label: 'Bruta', needs: 'sales' },
    { id: 'ganancia-neta', label: 'Neta (con gastos)', needs: 'gastos' },
  ] },
  { id: 'equipo', label: 'Equipo', hint: 'Cuánto hizo cada persona en el período (base para RRHH).', parts: [
    { id: 'equipo', label: 'Equipo', needs: '' },
  ] },
  { id: 'reclamos', label: 'Reclamos', hint: 'Reclamos de Mercado Libre por publicación y por mes, y de quién fue (el reporte de Logística).', parts: [
    { id: 'reclamos', label: 'Reclamos', needs: 'etiquetas' },
  ] },
  // 02/12 v3 (Felipe): Condiciones se mudó de Stock a Gerencia. Además del submódulo, pide el permiso de precios
  // (administrador o «Cotizador → Precios y condiciones»), el mismo que pedía en Stock.
  // 03/12 (Felipe): comisiones y variables. Además del submódulo, lo ven solo felipe@, juan@, david@, el perfil Gerencia y
  // los lectores de RRHH (canComisiones; la base lo vuelve a frenar con RLS). Nunca comerciales.
  { id: 'comisiones', label: 'Comisiones', hint: 'Cuánto cobra cada uno: se paga lo que ya está cobrado; lo pendiente pasa al mes siguiente.', parts: [
    { id: 'comisiones', label: 'Comisiones', needs: '', comisiones: true },
  ] },
  { id: 'condiciones', label: 'Condiciones', hint: 'Calcular precio, motor de precios, formas de pago, mínimos mayoristas y cambio por lote.', parts: [
    { id: 'condiciones', label: 'Condiciones', needs: '', prices: true },
  ] },
];

// Rótulos de los submódulos (para SUBMODULES y el árbol de permisos), en el orden de las pestañas.
export const GERENCIA_SUBMODULES = GERENCIA_TABS.map((tab) => tab.label);

// Pestañas y partes que ve un perfil/persona: el submódulo «gerencia.<id>» prendido y, para cada parte, que su PERFIL
// incluya el módulo de origen (sales, facturacion, recibos…).
// 03/12 (Felipe: «con Ver como David el Resumen solo muestra el stock»): a David se le sacaron a mano Ventas,
// Facturación, Recibos, Etiquetas y Stock del MENÚ para que use solo Gerencia. Antes eso también le apagaba las partes
// de Gerencia. Ahora lo que se saca a mano por persona solo cambia el menú; dentro de Gerencia manda el perfil y los
// tildes «gerencia.<pestaña>». Para que alguien no vea una pestaña de Gerencia, se le saca esa pestaña.
// canPrices: administrador o «Cotizador → Precios y condiciones» (para Condiciones).
export const roleSees = (access = {}, module, child = '') => accessAllows({ role: access.role, overrides: {}, roleChanges: access.roleChanges }, module, child);
export function gerenciaTabsFor(access, _moduleAllowed = null, { canPrices = false, canComisiones = false } = {}) {
  if (!accessAllows(access, 'gerencia')) return [];
  return GERENCIA_TABS
    .filter((tab) => accessAllows(access, 'gerencia', tab.label))
    .map((tab) => ({ ...tab, parts: tab.parts.filter((part) => (!part.prices || canPrices) && (!part.comisiones || canComisiones) && (!part.needs || roleSees(access, part.needs))) }))
    .filter((tab) => tab.parts.length > 0);
}

export const GERENCIA_TAB_KEY = 'poliplast-gerencia-tab';

// Dónde quedó Condiciones (para el aviso de Stock y la guía).
export const CONDICIONES_TAB = 'condiciones/condiciones';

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
