// Ventas → Mostrador (3/12, Felipe: «Ezequiel tiene más clientes por mostrador»). Lógica sin pantalla: carrito, totales
// (mismas reglas que el cotizador: importes de lista FINALES con IVA, neto = importe / (1 + IVA), todo en USD y en pesos
// al dólar BNA), respuesta del depósito (Todo ok / Faltantes) y el detalle «Listo para facturar». La app NO escribe en
// Contabilium: la factura o la COT se hace allá a mano con este detalle. Plan: docs/MOSTRADOR_PLAN_2026-12-03.md.
import { pickRow, quoteTotals, usd, ars } from './quote-model.mjs';
import { POINTS_OF_SALE, companyLabel } from './billing-view.mjs';

// Familias del catálogo (catalog_products.family) con un rótulo prolijo. Resinplast va primero: es la de Ezequiel.
export const MOSTRADOR_FAMILIES = [
  ['RESINPLAST', 'Resinplast'], ['POLIURETANOS', 'Poliuretano'], ['POLIUREA', 'Poliurea'], ['PENOSIL', 'Penosil'],
  ['CARROZADOS', 'Carrozados'], ['PURMAC', 'PURMAC'], ['Baldes', 'Baldes'], ['EPP', 'EPP'], ['Pisos', 'Pisos'],
  ['Almohadas', 'Almohadas'], ['Otros', 'Otros'], ['Importados', 'Importados'],
];
export const DEFAULT_FAMILY = 'RESINPLAST';
export const DEPOSITOS = ['Mar del Plata', 'Villa Domínico'];
export const TIPOS_COMPROBANTE = [['FC', 'Factura (FC)'], ['COT', 'Venta sin factura (COT)']];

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

// Precio de cada renglón según la lista elegida (minorista/mayorista) y el tramo por cantidad.
export function pricedCart(cart = [], mode = 'minorista') {
  return cart.map((line) => ({ ...line, mode, row: line.row && !line.rows?.length ? line.row : pickRow(line.rows || [], mode, line.quantity) }));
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
    key: line.key, variant_id: line.variant_id || null, sku: line.sku || '', name: line.name || '', unit: line.unit || '',
    quantity: num(line.quantity), gross: line.row ? num(line.row.gross) : null, net: line.row ? num(line.row.net) : null,
    vat: line.row ? num(line.row.vat) : null, currency: line.row?.currency || 'USD', list: line.row?.list || '',
  }));
}
// Renglones guardados → forma que entiende quoteTotals ({ quantity, row }).
export const asPriced = (lines = []) => lines.map((line) => ({ ...line, row: line.gross == null ? null : { gross: num(line.gross), net: num(line.net), vat: num(line.vat), currency: line.currency } }));

// ---------- Presupuesto (texto para WhatsApp) ----------
export function presupuestoText({ client = '', lines = [], rate = null, seller = '', validDays = 7, deposito = '' }) {
  const priced = asPriced(lines);
  const totals = cartTotals(priced, rate);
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
  respondido: ['confirmado', 'rechazado', 'cancelado'],
  confirmado: ['facturado', 'cancelado'],
  rechazado: [],
  facturado: [],
  cancelado: [],
};
export const canMove = (from, to) => (NEXT[from] || []).includes(to);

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

// Texto para copiar y cargar la factura o la COT a mano en Contabilium.
export function invoiceText(order = {}, rate = null) {
  const lines = order.lineas_finales || order.lineas || [];
  const priced = asPriced(lines);
  const totals = cartTotals(priced, rate);
  const out = [
    `Pedido de mostrador N° ${order.numero ?? '—'}`,
    `Empresa: ${companyLabel(order.unidad)} · Punto de venta: ${order.punto_venta || '—'} · Tipo: ${order.tipo_comprobante || '—'}`,
    `Cliente: ${order.cliente || '—'}${order.cuit ? ` · CUIT ${order.cuit}` : ''}`,
    `Depósito: ${order.deposito || '—'}`,
    '',
  ];
  for (const line of priced) {
    out.push(line.row
      ? `${line.quantity} × ${line.sku || 's/SKU'} ${line.name} · neto ${usd(line.row.net)} + IVA ${Math.round(num(line.row.vat) * 100)} % c/u`
      : `${line.quantity} × ${line.sku || 's/SKU'} ${line.name} · sin precio de lista`);
  }
  out.push('', `Neto: ${usd(totals.net)} · IVA: ${usd(totals.vat)} · Total: ${usd(totals.gross)}`);
  if (totals.ars) out.push(`En pesos (dólar BNA ${ars(totals.ars.rate)}): neto ${ars(totals.ars.net)} · total ${ars(totals.ars.gross)}`);
  if (order.tipo_comprobante === 'COT') out.push('COT = venta sin factura (no es un presupuesto).');
  return out.join('\n');
}

// Evento del historial del pedido.
export const historyEntry = (what, by = '', now = new Date()) => ({ what, by, at: now.toISOString() });

// ¿Falta la tabla? (migración sin aplicar)
export const missingTable = (error) => error?.code === '42P01' || error?.code === 'PGRST205' || /mostrador_pedidos/.test(String(error?.message || '')) && /does not exist|schema cache|could not find/i.test(String(error?.message || ''));
