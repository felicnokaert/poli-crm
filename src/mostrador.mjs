// Ventas → Mostrador (3/12, Felipe: «Ezequiel tiene más clientes por mostrador»). Lógica sin pantalla: carrito, totales
// (mismas reglas que el cotizador: importes de lista FINALES con IVA, neto = importe / (1 + IVA), todo en USD y en pesos
// al dólar BNA), respuesta del depósito (Todo ok / Faltantes) y el detalle «Listo para facturar». La app NO escribe en
// Contabilium: la factura o la COT se hace allá a mano con este detalle. Plan: docs/MOSTRADOR_PLAN_2026-12-03.md.
import { quoteTotals, usd, ars } from './quote-model.mjs';
import { COMPANIES, POINTS_OF_SALE } from './billing-view.mjs';
import { autoList, pickTier, resinplastQuoteText } from './resinplast-rules.mjs';

// Familias del catálogo (catalog_products.family) con un rótulo prolijo. Resinplast va primero: es la de Ezequiel.
export const MOSTRADOR_FAMILIES = [
  ['RESINPLAST', 'Resinplast'], ['POLIURETANOS', 'Poliuretano'], ['POLIUREA', 'Poliurea'], ['PENOSIL', 'Penosil'],
  ['CARROZADOS', 'Carrozados'], ['PURMAC', 'PURMAC'], ['Baldes', 'Baldes'], ['EPP', 'EPP'], ['Pisos', 'Pisos'],
  ['Almohadas', 'Almohadas'], ['Otros', 'Otros'], ['Importados', 'Importados'],
];
export const DEFAULT_FAMILY = 'RESINPLAST';
// 3/12 (Felipe): por ahora solo Mar del Plata. El depósito responde desde Entregas (expedición, app de conteo).
export const MOSTRADOR_DEPOSITO = 'Mar del Plata';
export const DEPOSITOS = [MOSTRADOR_DEPOSITO];

// Línea de venta → empresa y punto de venta por defecto (3/12, Felipe). Imperpur = 0010 «IMPERPUR» de Benosilio
// (FOAMFACTORY), confirmado por Felipe con captura de Contabilium el 9/12 (id interno 128299). Editable igual.
export const LINEAS = [
  { id: 'resinplast', label: 'Resinplast', unidad: 'POLIPLAST', punto_venta: '0011', aConfirmar: false, nota: 'FE Resinplast' },
  { id: 'imperpur', label: 'Imperpur', unidad: 'FOAMFACTORY', punto_venta: '0010', aConfirmar: false, nota: 'IMPERPUR' },
  { id: 'otra', label: 'Otra', unidad: '', punto_venta: '', aConfirmar: false, nota: '' },
];
export const DEFAULT_LINEA = 'resinplast';
export const lineaInfo = (id) => LINEAS.find((linea) => linea.id === id) || LINEAS[LINEAS.length - 1];
/** Empresa y punto de venta que se proponen al facturar, según la línea. */
export function invoiceDefaults(linea = DEFAULT_LINEA) {
  const info = lineaInfo(linea);
  return { unidad: info.unidad, punto_venta: info.punto_venta, aConfirmar: info.aConfirmar };
}
// En Contabilium FOAMFACTORY es la cuenta de David Alejandro Benosilio (la de Imperpur).
export const MOSTRADOR_COMPANIES = COMPANIES.map(([id, label]) => [id, id === 'FOAMFACTORY' ? 'Benosilio (FOAMFACTORY)' : label]);
export const mostradorCompanyLabel = (key) => MOSTRADOR_COMPANIES.find(([id]) => id === key)?.[1] || key || '—';
/** Rótulo del punto de venta en la lista (0011 · FE Resinplast, 0010 · IMPERPUR). */
export function pointLabel(unidad, pv) {
  const hit = LINEAS.find((linea) => linea.unidad === unidad && linea.punto_venta === pv && linea.nota);
  return hit ? `${pv} · ${hit.nota}` : pv;
}

// Lista de precios: automática (regla del cotizador de Resinplast: mayorista desde USD 1.815), minorista o mayorista.
export const LIST_MODES = [['auto', 'Automática'], ['minorista', 'Minorista'], ['mayorista', 'Mayorista']];
export const TIPOS_COMPROBANTE = [['FC', 'Factura'], ['COT', 'COT']];

export const ESTADOS = {
  pendiente: { label: 'Esperando al depósito', tone: 'warn' },
  respondido: { label: 'Respondió el depósito', tone: 'info' },
  confirmado: { label: 'Listo para facturar', tone: 'ok' },
  rechazado: { label: 'Rechazado', tone: 'muted' },
  facturado: { label: 'Facturado', tone: 'ok' },
  cancelado: { label: 'Cancelado', tone: 'muted' },
};

const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const cleanQty = (value) => Math.max(0, Math.round(num(value) * 1000) / 1000);

// ---------- Carrito ----------
// Un renglón del carrito: { key, variant_id, sku, name, unit, family, quantity, rows (todas las de la lista), mode }.
export function addToCart(cart = [], item, quantity = 1) {
  const key = item.key || item.variant_id || item.id || item.sku;
  if (!key) return cart;
  const qty = cleanQty(quantity) || 1;
  const found = cart.find((line) => line.key === key);
  if (found) return cart.map((line) => (line.key === key ? { ...line, quantity: cleanQty(line.quantity + qty) } : line));
  return [...cart, { key, variant_id: item.variant_id || item.id || null, sku: item.sku || '', name: item.name || '', unit: item.unit || '', family: item.family || '', rows: item.rows || [], quantity: qty }];
}
export const setQuantity = (cart = [], key, quantity) => cart.map((line) => (line.key === key ? { ...line, quantity: cleanQty(quantity) } : line)).filter((line) => line.quantity > 0);
export const removeFromCart = (cart = [], key) => cart.filter((line) => line.key !== key);

// Precio de cada renglón según la lista (minorista/mayorista) y el tramo por cantidad (pickTier: regla del cotizador
// de Resinplast, una cantidad que no llega al primer tramo paga el primer tramo con precio).
export function pricedCart(cart = [], mode = 'minorista') {
  if (mode === 'auto') return resolveCart(cart, 'auto').priced;
  return cart.map((line) => ({ ...line, mode, row: withManual(line, line.row && !line.rows?.length ? line.row : pickTier(line.rows || [], mode, line.quantity)) }));
}

// ---------- «Lapicito» (11/12, Felipe: «si Ezequiel quiere editar un valor, ¿puede?») ----------
// El vendedor puede cambiar el precio unitario de un renglón (USD final con IVA, como la lista). Queda marcado «precio
// cambiado» con el de lista al lado, en el pedido y en Mis pedidos. No existe hoy una regla de descuento máximo por
// persona (el permiso «Precios y condiciones» es para cambiar las LISTAS, no un renglón): por eso no se frena, se avisa.
const cleanPrice = (value) => {
  const n = Number(String(value ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};
export const setManualPrice = (cart = [], key, gross) => cart.map((line) => (line.key === key ? { ...line, manualGross: cleanPrice(gross) } : line));
/** Renglón con el precio a mano aplicado (mismo IVA que el de lista; sin lista, 21 %). Sin precio a mano, el de lista. */
export function withManual(line = {}, row = null) {
  const manual = cleanPrice(line.manualGross);
  if (!manual) return row;
  const ratio = row && Number(row.gross) > 0 ? Number(row.net) / Number(row.gross) : 1 / 1.21;
  const net = manual * ratio;
  return { ...(row || { currency: 'USD', list: '' }), gross: manual, net, vat: manual - net, manual: true, listGross: row && Number(row.gross) > 0 ? Number(row.gross) : null };
}
/** Cuánto se apartó del precio de lista (+ más caro, − más barato), en %; null sin lista. */
export function manualDiff(row = null) {
  if (!row?.manual || !(Number(row.listGross) > 0)) return null;
  return Math.round(((Number(row.gross) - Number(row.listGross)) / Number(row.listGross)) * 1000) / 10;
}

// Con lista automática: arma el carrito a minorista y, si llega a USD 1.815, pasa TODO a mayorista.
export function resolveCart(cart = [], mode = 'auto') {
  if (mode !== 'auto') return { priced: pricedCart(cart, mode), mode, auto: false, falta: 0, ahorro: 0 };
  const minorista = pricedCart(cart, 'minorista');
  const minGross = quoteTotals(minorista.filter((line) => line.row)).gross;
  const mayorista = pricedCart(cart, 'mayorista');
  const mayGross = quoteTotals(mayorista.filter((line) => line.row)).gross;
  const decision = autoList(minGross, mayGross);
  return { priced: decision.mode === 'mayorista' ? mayorista : minorista, mode: decision.mode, auto: true, falta: decision.falta, ahorro: decision.ahorro };
}

// Totales en USD (bruto con IVA, neto, IVA) y, con dólar, en pesos. Renglones sin precio se cuentan aparte.
export function cartTotals(priced = [], rate = null) {
  const withPrice = priced.filter((line) => line.row);
  const totals = quoteTotals(withPrice);
  const r = num(rate);
  return {
    net: totals.net, gross: totals.gross, vat: totals.vat,
    units: priced.reduce((sum, line) => sum + num(line.quantity), 0),
    withoutPrice: priced.length - withPrice.length,
    ars: r > 0 ? { net: totals.net * r, gross: totals.gross * r, vat: totals.vat * r, rate: r } : null,
  };
}

// Renglones para guardar (precio unitario congelado: lo que se le pasó al cliente).
export function orderLines(priced = []) {
  return priced.map((line) => ({
    key: line.key, variant_id: line.variant_id || null, sku: line.sku || '', name: line.name || '', unit: line.unit || line.row?.unit || '',
    quantity: num(line.quantity), gross: line.row ? num(line.row.gross) : null, net: line.row ? num(line.row.net) : null,
    vat: line.row ? num(line.row.vat) : null, currency: line.row?.currency || 'USD', list: line.row?.list || '',
    ...(line.row?.manual ? { manual: true, list_gross: line.row.listGross ?? null } : {}),
  }));
}
// Renglones guardados → forma que entiende quoteTotals ({ quantity, row }).
export const asPriced = (lines = []) => lines.map((line) => ({ ...line, row: line.gross == null ? null : { gross: num(line.gross), net: num(line.net), vat: num(line.vat), currency: line.currency, ...(line.manual ? { manual: true, listGross: line.list_gross ?? null } : {}) } }));

// ---------- Presupuesto (texto para WhatsApp) ----------
// Resinplast usa el formato de su cotizador público (resinplastQuoteText); el resto, el formato general.
export function presupuestoText({ client = '', lines = [], rate = null, seller = '', validDays = 7, deposito = '', linea = '', mode = 'minorista', falta = 0, ahorro = 0, nota = '' }) {
  const priced = asPriced(lines);
  const totals = cartTotals(priced, rate);
  if (linea === 'resinplast') return resinplastQuoteText({ client, lines: priced, totals, mode, rate, falta, ahorro, nota, seller });
  const out = [`*Presupuesto Grupo Poliplast*${client ? ` · ${client}` : ''}`, ''];
  for (const line of priced) {
    out.push(line.row
      ? `• ${line.quantity} × ${line.name}${line.sku ? ` (${line.sku})` : ''}: ${usd(line.row.gross)} c/u · ${usd(line.row.gross * line.quantity)}`
      : `• ${line.quantity} × ${line.name}${line.sku ? ` (${line.sku})` : ''}: precio a confirmar`);
  }
  out.push('', `*Total: ${usd(totals.gross)}* (IVA incluido; neto ${usd(totals.net)} + IVA)`);
  if (totals.ars) out.push(`Equivale a ${ars(totals.ars.gross)} al dólar BNA ${ars(totals.ars.rate)}.`);
  if (totals.withoutPrice) out.push(`${totals.withoutPrice} producto${totals.withoutPrice === 1 ? '' : 's'} con precio a confirmar.`);
  out.push(`Precios válidos por ${validDays} días, sujetos a stock${deposito ? ` en ${deposito}` : ''}.`);
  if (seller) out.push(seller);
  return out.join('\n');
}

// ---------- Depósito ----------
// La respuesta del depósito: por renglón, cuánto hay. Sin dato de un renglón = hay todo lo pedido.
export function depotSummary(lines = [], response = null) {
  const available = new Map((response?.lines || []).map((item) => [item.key, cleanQty(item.available)]));
  const rows = lines.map((line) => {
    const pedido = num(line.quantity);
    const hay = available.has(line.key) ? Math.min(available.get(line.key), pedido) : pedido;
    return { key: line.key, name: line.name, sku: line.sku, pedido, hay, falta: Math.max(0, pedido - hay) };
  });
  const faltantes = rows.filter((row) => row.falta > 0);
  return { rows, faltantes, kind: faltantes.length ? 'faltantes' : 'ok' };
}

// Respuesta lista para guardar. «Todo ok» = sin renglones. Con faltantes, solo los que cambian.
export function buildResponse(lines = [], availableByKey = {}, { by = '', nota = '', now = new Date() } = {}) {
  const changed = lines
    .filter((line) => availableByKey[line.key] !== undefined && availableByKey[line.key] !== '' && cleanQty(availableByKey[line.key]) < num(line.quantity))
    .map((line) => ({ key: line.key, available: cleanQty(availableByKey[line.key]) }));
  return { kind: changed.length ? 'faltantes' : 'ok', lines: changed, nota: String(nota || '').trim(), by, at: now.toISOString() };
}

// Remito ajustado: los renglones con lo que hay (los que quedan en 0 salen).
export function adjustedLines(lines = [], response = null) {
  const { rows } = depotSummary(lines, response);
  const byKey = new Map(rows.map((row) => [row.key, row.hay]));
  return lines.map((line) => ({ ...line, quantity: byKey.has(line.key) ? byKey.get(line.key) : num(line.quantity) })).filter((line) => line.quantity > 0);
}

// ---------- Estados ----------
const NEXT = {
  pendiente: ['respondido', 'cancelado'],
  respondido: ['confirmado', 'rechazado', 'pendiente', 'cancelado'],
  confirmado: ['facturado', 'cancelado'],
  rechazado: ['pendiente', 'cancelado'],
  facturado: [],
  cancelado: [],
};
export const canMove = (from, to) => (NEXT[from] || []).includes(to);

// ---------- Editar y reenviar (5/12, Felipe) ----------
// Si el depósito respondió (sobre todo con faltantes) o el comercial rechazó la respuesta, el pedido se puede volver a
// editar (productos, cantidades, cliente) y reenviar: es el MISMO pedido, vuelve a «Esperando al depósito» y se borra
// la respuesta anterior (queda en el historial).
export const canEdit = (order = {}) => ['respondido', 'rechazado'].includes(order.estado);
/** Renglones guardados → carrito (con el precio guardado como respaldo hasta que lleguen los de la lista). */
export function cartFromOrder(order = {}, pricesByVariant = new Map()) {
  return (order.lineas || []).filter((line) => num(line.quantity) > 0).map((line) => {
    const rows = (line.variant_id && pricesByVariant.get(line.variant_id)) || [];
    const row = line.gross == null ? null : { gross: num(line.gross), net: num(line.net), vat: num(line.vat), currency: line.currency || 'USD', list: line.list || '' };
    if (line.manual) {
      // Precio cambiado a mano: se conserva y el de lista vuelve a ser la base (el guardado o el vigente).
      const listRow = line.list_gross > 0 && row ? { ...row, gross: num(line.list_gross), net: num(line.list_gross) * (row.gross ? row.net / row.gross : 1 / 1.21), vat: 0 } : null;
      return { key: line.key, variant_id: line.variant_id || null, sku: line.sku || '', name: line.name || '', unit: line.unit || '', family: '', quantity: num(line.quantity), rows, row: listRow, manualGross: num(line.gross) };
    }
    return { key: line.key, variant_id: line.variant_id || null, sku: line.sku || '', name: line.name || '', unit: line.unit || '', family: '', quantity: num(line.quantity), rows, row };
  });
}
/** Qué decía la respuesta anterior (para el historial al reenviar). */
export function resendNote(order = {}) {
  const kind = order.respuesta?.kind;
  const before = order.estado === 'rechazado' ? 'tras rechazar la respuesta' : kind === 'faltantes' ? 'el depósito había respondido faltantes' : kind === 'ok' ? 'el depósito había respondido todo ok' : '';
  return `Editó el pedido y lo reenvió al depósito${before ? ` (${before})` : ''}`;
}
/** Cambio que se guarda al reenviar: mismo pedido, de nuevo en espera, sin respuesta. */
export function resendPatch(fields = {}) {
  return { ...fields, estado: 'pendiente', respuesta: null, lineas_finales: null };
}

// ---------- Condición de pago (5/12, Felipe) ----------
// Las de Contabilium (Cuenta corriente, Mercado Pago, Efectivo) más las formas de pago del cotizador (payment_policies:
// transferencia, contado, cheque, tarjeta). Por defecto «Cuenta corriente». Se guarda dentro de `cobro` (jsonb):
// { condicion, condicion_label, efectivo } y, cuando se cobra en caja, el resto del cobro (medio, moneda, monto…).
// «Pagó en efectivo» habilita el cobro en caja (efectivo en pesos o dólares).
export const DEFAULT_CONDICION = 'cuenta_corriente';
export const CONDICIONES_PAGO = [
  ['cuenta_corriente', 'Cuenta corriente'], ['contado', 'Contado'], ['efectivo', 'Efectivo'], ['transferencia', 'Transferencia'],
  ['mercadopago', 'Mercado Pago'], ['cheque', 'Cheque'], ['tarjeta', 'Tarjeta / cuotas'],
];
const condKey = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
/** Junta la lista fija con las formas de pago activas del sistema (payment_policies), sin repetir. */
export function condicionesPago(policies = []) {
  const out = [...CONDICIONES_PAGO];
  const seen = new Set(out.flatMap(([id, label]) => [condKey(id), condKey(label)]));
  for (const policy of policies) {
    if (!policy?.id || policy.active === false) continue;
    if (seen.has(condKey(policy.id)) || seen.has(condKey(policy.name))) continue;
    seen.add(condKey(policy.id)); seen.add(condKey(policy.name));
    out.push([String(policy.id), String(policy.name || policy.id)]);
  }
  return out;
}
export const condicionLabel = (id, list = CONDICIONES_PAGO) => list.find(([key]) => key === id)?.[1] || (id ? String(id) : 'Cuenta corriente');
/** Condición del pedido (los viejos sin dato = cuenta corriente). */
export function orderCondicion(order = {}) {
  const cobro = order.cobro || {};
  const condicion = cobro.condicion || DEFAULT_CONDICION;
  return { condicion, label: cobro.condicion_label || condicionLabel(condicion), efectivo: Boolean(cobro.efectivo) || cobro.monto > 0 };
}
/** `cobro` con la condición elegida, sin pisar un cobro ya registrado. */
export function withCondicion(cobro = null, { condicion = DEFAULT_CONDICION, label = '', efectivo = false } = {}) {
  return { ...(cobro || {}), condicion: condicion || DEFAULT_CONDICION, condicion_label: label || condicionLabel(condicion), efectivo: Boolean(efectivo) };
}
/** ¿Ya se registró el cobro en caja? */
export const cobroRegistrado = (cobro) => Number(cobro?.monto) > 0;

// Lo que le toca a cada uno (para los contadores de arriba).
export function inbox(orders = [], email = '') {
  const mine = (order) => !email || String(order.vendedor_email || '').toLowerCase() === String(email).toLowerCase();
  return {
    deposito: orders.filter((order) => order.estado === 'pendiente').length,
    respondidos: orders.filter((order) => order.estado === 'respondido' && mine(order)).length,
    paraFacturar: orders.filter((order) => order.estado === 'confirmado' && mine(order)).length,
  };
}

// ---------- Listo para facturar ----------
export function invoiceMissing(order = {}) {
  const missing = [];
  if (!order.unidad) missing.push('unidad de negocio');
  if (!order.punto_venta) missing.push('punto de venta');
  if (!order.tipo_comprobante) missing.push('tipo (FC o COT)');
  if (order.tipo_comprobante === 'FC' && !String(order.cuit || '').replace(/\D/g, '')) missing.push('CUIT del cliente');
  return missing;
}

export function pointsFor(unidad = '') { return POINTS_OF_SALE[unidad] || []; }

// ---------- Cobro en caja (3/12, Felipe) ----------
// El cobro de mostrador es SOLO EN EFECTIVO, con dos cajas (Resinplast, Mar del Plata): una en pesos y otra en dólares.
// Se elige la moneda y el monto; va a la caja de esa moneda. Si la caja existe en Cobros → Cajas (recibos.cajas, mismo
// nombre), el movimiento se anota también allá; si no, queda en el pedido y en la pestaña «Caja».
export const MONEDAS_CAJA = [['ARS', 'Pesos'], ['USD', 'Dólares']];
export const CAJAS_MOSTRADOR = { ARS: 'Caja Resinplast MdP (pesos)', USD: 'Caja Resinplast MdP (dólares)' };
/** Caja por defecto (pesos). Se mantiene por compatibilidad con los cobros viejos. */
export const CAJA_MOSTRADOR = CAJAS_MOSTRADOR.ARS;
export const monedaLabel = (id) => MONEDAS_CAJA.find(([key]) => key === id)?.[1] || id || '—';
// Los cobros anteriores al 3/12 podían ser transferencia, tarjeta o Mercado Pago: se siguen mostrando con su medio.
const MEDIOS_VIEJOS = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', mercadopago: 'Mercado Pago' };
export const medioLabel = (id) => MEDIOS_VIEJOS[id] || id || '—';
/** Importe con su moneda: $ 1.234 o U$S 12,50 (09/12, Felipe: los dólares de caja se escriben «U$S», como en Contabilium). */
export const montoLabel = (monto, moneda = 'ARS') => (moneda === 'USD' ? usd(monto).replace(/^USD /, 'U$S ') : ars(monto));
const plainName = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** La caja de Cobros que corresponde a la moneda (por nombre y moneda), o null si todavía no existe. */
export function cajaFor(cajas = [], moneda = 'ARS') {
  const name = plainName(CAJAS_MOSTRADOR[moneda]);
  return cajas.find((caja) => caja.activa !== false && (caja.moneda || 'ARS') === moneda && plainName(caja.nombre) === name) || null;
}
const parseMonto = (value) => {
  if (typeof value === 'number') return value;
  const text = String(value ?? '').trim().replace(/\$|usd|u\$s|\s/gi, '');
  if (!text) return NaN;
  // 1.234.567,89 → 1234567.89 ; 1234.5 → 1234.5 ; 1.234.567 → 1234567
  if (/,\d{1,2}$/.test(text)) return Number(text.replace(/\./g, '').replace(',', '.'));
  if (/^\d{1,3}(\.\d{3})+$/.test(text)) return Number(text.replace(/\./g, ''));
  return Number(text.replace(/,/g, ''));
};
/** Valida el cobro (efectivo). Devuelve { cobro } o { error }. moneda: ARS o USD. */
export function buildCobro({ moneda = 'ARS', monto = '', cajaId = null, rate = null, by = '', nota = '', now = new Date() } = {}) {
  if (!CAJAS_MOSTRADOR[moneda]) return { error: 'Elegí la moneda (pesos o dólares).' };
  const value = Math.round(parseMonto(monto) * 100) / 100;
  if (!(value > 0)) return { error: 'El monto no es válido.' };
  const tc = Number(rate) > 0 ? Number(rate) : null;
  return { cobro: { medio: 'efectivo', moneda, monto: value, tipo_cambio: tc, caja: CAJAS_MOSTRADOR[moneda], caja_id: cajaId || null, movimiento_id: null, nota: String(nota || '').trim().slice(0, 200), by, at: now.toISOString() } };
}
/** Monto sugerido: total final con IVA, en dólares (2 decimales) o en pesos al dólar BNA (redondeado). */
export function suggestedCobro(order = {}, rate = null, moneda = 'ARS') {
  const totals = cartTotals(asPriced(order.lineas_finales || order.lineas || []), rate);
  if (moneda === 'USD') return totals.gross > 0 ? Math.round(totals.gross * 100) / 100 : null;
  return totals.ars ? Math.round(totals.ars.gross) : null;
}
// Día argentino de una fecha ISO.
export const arDay = (iso) => new Date(new Date(iso).getTime() - 3 * 3600000).toISOString().slice(0, 10);
/** Reporte «Caja de mostrador»: cobros por moneda y por día entre desde y hasta (días argentinos, inclusive). */
export function cajaReport(orders = [], desde = '', hasta = '') {
  const rows = orders
    .filter((order) => order.cobro?.monto > 0 && order.estado !== 'cancelado')
    .map((order) => ({ id: order.id, numero: order.numero, cliente: order.cliente, dia: arDay(order.cobro.at), ...order.cobro, moneda: order.cobro.moneda === 'USD' ? 'USD' : 'ARS' }))
    .filter((row) => (!desde || row.dia >= desde) && (!hasta || row.dia <= hasta))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const porMoneda = { ARS: { total: 0, cantidad: 0 }, USD: { total: 0, cantidad: 0 } };
  const porDia = new Map();
  for (const row of rows) {
    porMoneda[row.moneda].total = Math.round((porMoneda[row.moneda].total + row.monto) * 100) / 100;
    porMoneda[row.moneda].cantidad += 1;
    const day = porDia.get(row.dia) || { dia: row.dia, cantidad: 0, ARS: 0, USD: 0 };
    day.cantidad += 1; day[row.moneda] = Math.round((day[row.moneda] + row.monto) * 100) / 100;
    porDia.set(row.dia, day);
  }
  return { rows, porMoneda, dias: [...porDia.values()].sort((a, b) => b.dia.localeCompare(a.dia)) };
}
/** Movimiento para Cobros → Cajas (recibos.movimientos_caja). Solo si la caja existe y es de la moneda del cobro. */
export function cajaMovimiento(order = {}, cobro = {}, caja = null, { userId = null, today = arDay(new Date().toISOString()) } = {}) {
  const moneda = cobro.moneda === 'USD' ? 'USD' : 'ARS';
  if (!caja?.id || (caja.moneda || 'ARS') !== moneda || !(cobro.monto > 0)) return null;
  return {
    caja_id: caja.id, fecha: today, importe: cobro.monto, concepto: 'cobro', contraparte: String(order.cliente || '').slice(0, 120) || null,
    tipo_cambio: moneda === 'USD' && cobro.tipo_cambio > 0 ? cobro.tipo_cambio : null,
    descripcion: `Mostrador N° ${order.numero ?? '—'} · Efectivo ${moneda === 'USD' ? 'dólares' : 'pesos'}`, referencia: order.comprobante ? `${order.tipo_comprobante || ''} ${order.comprobante}`.trim() : `Mostrador ${order.numero ?? ''}`.trim(), creado_por: userId,
  };
}

// Texto para copiar y cargar la factura o la COT a mano en Contabilium.
export function invoiceText(order = {}, rate = null) {
  const lines = order.lineas_finales || order.lineas || [];
  const priced = asPriced(lines);
  const totals = cartTotals(priced, rate);
  const out = [
    `Pedido de mostrador N° ${order.numero ?? '—'}`,
    `Línea: ${order.linea ? lineaInfo(order.linea).label : '—'}`,
    `Empresa: ${mostradorCompanyLabel(order.unidad)} · Punto de venta: ${order.punto_venta ? pointLabel(order.unidad, order.punto_venta) : '—'} · Tipo: ${order.tipo_comprobante || '—'}`,
    `Cliente: ${order.cliente || '—'}${order.cuit ? ` · CUIT ${order.cuit}` : ''}`,
    `Depósito: ${order.deposito || '—'}`,
    `Condición de pago: ${orderCondicion(order).efectivo ? (cobroRegistrado(order.cobro) ? 'Efectivo (cobrado en caja)' : 'Efectivo (a cobrar en caja)') : orderCondicion(order).label}`,
    '',
  ];
  for (const line of priced) {
    out.push(line.row
      ? `${line.quantity} × ${line.sku || 's/SKU'} ${line.name} · neto ${usd(line.row.net)} + IVA ${Math.round(num(line.row.vat) * 100)} % c/u`
      : `${line.quantity} × ${line.sku || 's/SKU'} ${line.name} · sin precio de lista`);
  }
  out.push('', `Neto: ${usd(totals.net)} · IVA: ${usd(totals.vat)} · Total: ${usd(totals.gross)}`);
  if (totals.ars) out.push(`En pesos (dólar BNA ${ars(totals.ars.rate)}): neto ${ars(totals.ars.net)} · total ${ars(totals.ars.gross)}`);
  return out.join('\n');
}

// Evento del historial del pedido.
export const historyEntry = (what, by = '', now = new Date()) => ({ what, by, at: now.toISOString() });

// ¿Falta la tabla? (migración sin aplicar)
export const missingTable = (error) => error?.code === '42P01' || error?.code === 'PGRST205' || /mostrador_pedidos/.test(String(error?.message || '')) && /does not exist|schema cache|could not find/i.test(String(error?.message || ''));
