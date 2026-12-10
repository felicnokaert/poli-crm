import { COMISIONES_VISIBLES } from './comisiones-flag.mjs';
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
  { id: 'resumen', label: 'Resumen', hint: 'Los números clave de la empresa, de un vistazo (dólares sin IVA).', parts: [
    // 10/12 (Diego, perfil Depósito con Resumen tildado): el Resumen muestra ventas, saldos y plata. Si el perfil no ve
    // ninguna de esas tres cosas, el Resumen quedaba vacío (parecía que nunca terminaba de cargar): ahora no aparece.
    { id: 'resumen', label: 'Resumen', needs: '', needsAny: ['sales', 'facturacion', 'recibos'] },
  ] },
  // 04/12 (Felipe: «la respuesta clara y acotada»): sin «Comparación» por ahora; Por vendedor en dólares netos, por razón
  // social, con el % de cumplimiento del objetivo.
  { id: 'ventas', label: 'Ventas', hint: 'Cuánto vendió cada vendedor en cada razón social (dólares sin IVA) y cuánto cumplió del objetivo.', parts: [
    { id: 'vendedores', label: 'Por vendedor', needs: 'sales' },
    { id: 'ranking', label: 'Ranking de productos', needs: 'sales' },
    // 9/12 (David y Felipe): poliuretano a granel de MAS TIN por año y mes, facturado y por la cuenta promo.
    { id: 'mastin-historico', label: 'Histórico MAS TIN', needs: 'sales' },
    // 6/12 (Felipe): «Qué dicen los clientes» salió de Gerencia («no lo van a leer»).
    // 04/12 (Felipe: «Comisiones únicamente en Gerencia, en su tablero; sacalo YA de Ventas»). Solo quien puede verlas.
    { id: 'comisiones', label: 'Comisiones', needs: 'sales', comisiones: true },
  ] },
  { id: 'administracion', label: 'Administración', hint: 'Quién nos debe, cuánta plata hay en cada cuenta y lo de MAS TIN (con la promo) y SERCOB.', parts: [
    { id: 'saldos', label: 'Saldos', needs: 'facturacion' },
    { id: 'tesoreria', label: 'Tesorería', needs: 'recibos' },
    { id: 'terceros', label: 'MAS TIN (incluye promo) · SERCOB', needs: 'recibos' },
  ] },
  // 4/12 (Felipe): se llama «Stock». El rótulo de permisos sigue «Compras y stock» (gerencia.compras-y-stock) para no
  // perder lo que ya está tildado en Equipo y cuentas; en pantalla se muestra `titulo`.
  { id: 'compras-y-stock', label: 'Compras y stock', titulo: 'Stock', hint: 'Cuánto hay de tambores, máquinas y repuestos en Villa Domínico y en Mar del Plata.', parts: [
    { id: 'tambores', label: 'Stock', needs: 'stock' },
  ] },
  // 04/12 (Felipe): Ganancia se fusionó con Canales: una sola vista (USD sin IVA) con filtro «Ver por» canal, empresa o
  // familia, la neta con gastos y el TACoS de Mercado Libre. Ya no hay pestaña «Ganancia» (gerencia.ganancia).
  { id: 'canales', label: 'Canales', hint: 'Cuánto se vendió y cuánto quedó, por canal, empresa o familia (dólares sin IVA).', parts: [
    { id: 'canales', label: 'Ventas y ganancia', needs: 'sales' },
    // 02/12 (Felipe): «Stock y ganancia» de Mercado Libre pasó acá (todas las publicaciones, con filtros).
    { id: 'ganancia-ml', label: 'Por publicación (ML)', needs: 'mercadolibre' },
  ] },
  // 07/12 (Felipe: «mejor que Power BI»): Explorar = el gerente arma su propia vista (medida, dimensión, filtros,
  // comparación, gráfico) sin código; «Preguntá en palabras» la arma Poli. Ver src/explore.mjs.
  { id: 'explorar', label: 'Explorar', hint: 'Armá tu propia vista: elegí qué medir, por qué abrirlo, filtros y con qué comparar (dólares sin IVA).', parts: [
    { id: 'explorar', label: 'Explorar', needs: 'sales' },
  ] },
  // 03/12 (Felipe: «RADAR, para Gerencia dentro de Canales, no un módulo aparte»): la parte «Canales» muestra abajo el
  // resumen de RADAR según los canales del RADAR que trae el perfil; «Ver todo» abre el módulo RADAR.
  // 04/12 (Felipe): Equipo deja SOLO a los preparadores de expedición. Reclamos de Mercado Libre y Comisiones salen de
  // Gerencia (Reclamos sigue en Etiquetas; Comisiones pasó a Ventas como última pestaña).
  { id: 'equipo', label: 'Equipo', hint: 'Preparadores de expedición: envíos, unidades y reclamos suyos en el período.', parts: [
    { id: 'equipo', label: 'Equipo', needs: '' },
  ] },
  // 02/12 v3 (Felipe): Condiciones se mudó de Stock a Gerencia. Además del submódulo, pide el permiso de precios.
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
export function gerenciaTabsFor(access, _moduleAllowed = null, { canPrices = false, canComisiones: canComisionesRaw = false } = {}) {
  const canComisiones = COMISIONES_VISIBLES && canComisionesRaw;
  if (!accessAllows(access, 'gerencia')) return [];
  return GERENCIA_TABS
    .filter((tab) => accessAllows(access, 'gerencia', tab.label))
    .map((tab) => ({ ...tab, parts: tab.parts.filter((part) => (!part.prices || canPrices) && (!part.comisiones || canComisiones) && (!part.needs || roleSees(access, part.needs)) && (!part.needsAny || part.needsAny.some((module) => roleSees(access, module)))) }))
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
