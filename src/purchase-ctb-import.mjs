// Compras → «Subir Excel de Contabilium» (12/12, Felipe: «la API no da las órdenes de compra; Diego baja el Excel en
// detallado de las empresas que quiera y lo vamos comparando»). Lógica pura, sin base ni pantalla.
//
// Archivos que entiende (los que exporta Contabilium):
//  - «Ordenes_<idEmpresa>_<fecha>.xlsx» (Compras → Órdenes de compra → Exportar): UNA fila por renglón, con número de
//    orden, proveedor, CUIT, fecha, entrega, moneda, neto, total, estado (Pendiente/Aceptado/Pagado/Conciliado),
//    observaciones (dónde se entrega) y el renglón (cantidad, código, nombre, precio unitario, bonificación, IVA).
//  - «Compras_<idEmpresa>_<fecha>.xlsx» (Compras realizadas → Exportar): solo encabezado de cada comprobante del
//    proveedor (tipo, punto de venta-número, fechas, neto, IVA, total, depósito). Se usa para encontrar la factura de
//    cada orden: mismo CUIT y mismo neto (±2 %; el total no sirve porque el proveedor suma percepciones), con la factura
//    hecha entre 10 días antes y 60 días después de la orden.
// El número de empresa de Contabilium va en el nombre del archivo (13619 = POLIPLAST); si no se conoce, se elige a mano.

export const CTB_COMPANY_IDS = { 13619: 'POLIPLAST' };
export const IMPORT_TAG = 'Importada de Contabilium';

const plain = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

/** Número escrito como «1.234,56», «1234.56» o número de Excel. Vacío → null. */
export function toNumber(value) {
  if (value === '' || value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let text = String(value).replace(/[^\d.,-]/g, '');
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/** «13/10/2026», número de Excel o ISO → «2026-10-13». */
export function toDay(value) {
  if (value === '' || value == null) return '';
  if (typeof value === 'number' && value > 20000 && value < 80000) return new Date(Math.round((value - 25569) * 86400000)).toISOString().slice(0, 10);
  const text = String(value).trim();
  const dmy = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (dmy) { const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3]; return `${year}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`; }
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : '';
}

export const cuitOf = (value) => String(value ?? '').replace(/\D/g, '').slice(-11);
export const currencyOf = (value) => (/u\$s|usd|dol/i.test(String(value ?? '')) ? 'USD' : 'ARS');

/** Empresa por el nombre del archivo («Ordenes_13619_20261212.xlsx»). */
export function companyFromFile(name = '') {
  const id = String(name).match(/_(\d{3,7})_/)?.[1];
  return { ctbId: id || '', company: (id && CTB_COMPANY_IDS[id]) || '' };
}

/** Depósito por lo que dice la orden: Mar del Plata (o Transporte Vicente, que va a MdP) → mdq; si no, vd. */
export function depotFromText(text = '') {
  const value = plain(text);
  if (/mar del plata|\bmdp\b|\bmdq\b|vicente/.test(value)) return { depot: 'mdq', sure: true };
  if (/villa dom|magdalena|\bvd\b/.test(value)) return { depot: 'vd', sure: true };
  return { depot: 'vd', sure: false };
}

const header = (table) => (table[0] || []).map((cell) => plain(cell));
const col = (head, ...names) => { for (const name of names) { const index = head.indexOf(name); if (index >= 0) return index; } return -1; };

/** Qué archivo es: 'ordenes', 'compras' o ''. */
export function fileKind(table = []) {
  const head = header(table);
  if (head.includes('numero orden') && head.includes('codigo')) return 'ordenes';
  if (head.includes('nro factura') && head.includes('razon social')) return 'compras';
  return '';
}

/** Excel de órdenes → [{ number, supplier, cuit, ordered_at, eta, currency, neto, total, ctbState, notes, depot, depotSure, items }]. */
export function parseOrdersTable(table = []) {
  const head = header(table);
  const c = {
    n: col(head, 'numero orden'), prov: col(head, 'proveedor'), doc: col(head, 'documento'), fecha: col(head, 'fecha'), entrega: col(head, 'fecha entrega'),
    moneda: col(head, 'moneda'), neto: col(head, 'importe neto'), total: col(head, 'total'), estado: col(head, 'estado'), obs: col(head, 'observaciones'),
    qty: col(head, 'cantidad'), code: col(head, 'codigo'), name: col(head, 'nombre'), price: col(head, 'precio unitario'), bonif: col(head, 'bonificiacion', 'bonificacion'), iva: col(head, 'iva'), sub: col(head, 'subtotal'),
    area: col(head, 'area'), who: col(head, 'solicitante'),
  };
  if (c.n < 0) return [];
  const byNumber = new Map();
  for (const row of table.slice(1)) {
    const number = clip(row[c.n], 30);
    if (!number) continue;
    if (!byNumber.has(number)) {
      const notes = String(row[c.obs] ?? '').trim();
      const where = depotFromText(notes);
      byNumber.set(number, {
        number, supplier: clip(row[c.prov], 120), cuit: cuitOf(row[c.doc]), ordered_at: toDay(row[c.fecha]), eta: toDay(row[c.entrega]),
        currency: currencyOf(row[c.moneda]), neto: round2(toNumber(row[c.neto])), total: round2(toNumber(row[c.total])), ctbState: plain(row[c.estado]),
        notes: clip(notes, 600), solicitante: clip(row[c.who], 80), depot: where.depot, depotSure: where.sure, items: [],
      });
    }
    const qty = toNumber(row[c.qty]);
    const name = clip(row[c.name], 160);
    const code = clip(row[c.code], 60);
    if (!qty && !name && !code) continue;
    const price = toNumber(row[c.price]);
    const bonif = toNumber(row[c.bonif]) || 0;
    byNumber.get(number).items.push({
      sku: code.toUpperCase(), name: name || code, quantity: qty || 0,
      unit_cost: price == null ? null : round2(price * (1 - bonif / 100) * 10000) / 10000, iva: toNumber(row[c.iva]), subtotal: round2(toNumber(row[c.sub])),
    });
  }
  return [...byNumber.values()];
}

const PURCHASE_TYPES = /^(FC|COT|ND)/i;

/** Excel de compras → [{ tipo, numero, ref, cuit, supplier, fecha, currency, neto, iva, total, deposito, notes }]. */
export function parseComprasTable(table = []) {
  const head = header(table);
  const c = {
    rs: col(head, 'razon social'), doc: col(head, 'documento'), fecha: col(head, 'fecha emision'), tipo: col(head, 'tipo'), nro: col(head, 'nro factura'),
    neto: col(head, 'importe'), moneda: col(head, 'moneda'), iva: col(head, 'iva'), ng: col(head, 'no gravado'), total: col(head, 'total'), dep: col(head, 'deposito'), obs: col(head, 'observaciones'),
  };
  if (c.nro < 0) return [];
  return table.slice(1).filter((row) => clip(row[c.nro], 30)).map((row) => {
    const tipo = clip(row[c.tipo], 8).toUpperCase();
    const numero = clip(row[c.nro], 30);
    return {
      tipo, numero, ref: `${tipo} ${numero}`.trim(), cuit: cuitOf(row[c.doc]), supplier: clip(row[c.rs], 120), fecha: toDay(row[c.fecha]),
      currency: currencyOf(row[c.moneda]), neto: round2((toNumber(row[c.neto]) || 0) + (toNumber(row[c.ng]) || 0)), iva: round2(toNumber(row[c.iva])),
      total: round2(toNumber(row[c.total])), deposito: clip(row[c.dep], 40), notes: clip(row[c.obs], 200),
    };
  });
}

const dayDiff = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);

/**
 * Busca la factura de cada orden. → { matches: Map(number → { compra, exact, diffPct, days }), unmatched: [compras sin orden] }.
 * Exacta = neto (o total) a ±2 %. Si no hay exacta queda la más parecida del mismo proveedor para revisar (no se usa sola).
 */
export function matchInvoices(orders = [], compras = []) {
  const invoices = compras.map((row, index) => ({ ...row, index })).filter((row) => PURCHASE_TYPES.test(row.tipo));
  const used = new Set();
  const matches = new Map();
  const sorted = [...orders].sort((a, b) => String(a.ordered_at).localeCompare(String(b.ordered_at)));
  for (const order of sorted) {
    let best = null;
    for (const invoice of invoices) {
      if (used.has(invoice.index) || !order.cuit || invoice.cuit !== order.cuit || invoice.currency !== order.currency) continue;
      const days = order.ordered_at && invoice.fecha ? dayDiff(order.ordered_at, invoice.fecha) : 0;
      if (days < -10 || days > 60) continue;
      const diffPct = Math.min(
        order.total ? Math.abs(invoice.total - order.total) / order.total : 1,
        order.neto ? Math.abs(invoice.neto - order.neto) / order.neto : 1,
      );
      const score = [diffPct > 0.02 ? 1 : 0, diffPct, Math.abs(days)];
      if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && (score[1] < best.score[1] || (score[1] === best.score[1] && score[2] < best.score[2])))) best = { invoice, diffPct, days, score };
    }
    if (!best) continue;
    const exact = best.diffPct <= 0.02;
    if (exact) used.add(best.invoice.index);
    matches.set(order.number, { compra: best.invoice, exact, diffPct: round2(best.diffPct * 100), days: best.days });
  }
  const unmatched = invoices.filter((row) => !used.has(row.index));
  return { matches, unmatched };
}

/** Texto de la factura para la orden: «FCA 00004-00012822 · 13/10/2026». */
export const invoiceRefText = (compra) => (compra ? `${compra.ref}${compra.fecha ? ` · ${compra.fecha.slice(8, 10)}/${compra.fecha.slice(5, 7)}/${compra.fecha.slice(0, 4)}` : ''}` : '');

/** Estado de Contabilium → estado de la orden en la app. Pagado y Conciliado quedan pagadas; nada se marca recibido. */
export function appStatus(ctbState = '') {
  const value = plain(ctbState);
  if (/anulad|cancelad|rechazad/.test(value)) return { status: 'cancelada', paid: false, accepted: false };
  if (/conciliad|pagad/.test(value)) return { status: 'pedida', paid: true, accepted: true };
  if (/aceptad/.test(value)) return { status: 'pedida', paid: false, accepted: true };
  return { status: 'pedida', paid: false, accepted: false };
}

/** Número que se guarda en la app: «OC 893 · Poliplast» (así no choca con las órdenes de otras empresas). */
export const orderNumberFor = (number, company) => `OC ${number}${company ? ` · ${company}` : ''}`;

/**
 * Plan de importación: qué se crea y qué se saltea (ya está en la app con el mismo número y empresa).
 * existing = [{ number, company, is_test }]. practice = true → todo como PRÁCTICA (no toca stock ni costos).
 */
export function importPlan(orders = [], { company = '', existing = [], matches = new Map(), practice = true } = {}) {
  const taken = new Set(existing.filter((row) => Boolean(row.is_test) === practice).map((row) => `${row.number}|${row.company}`));
  const create = [];
  const skip = [];
  for (const order of orders) {
    const number = orderNumberFor(order.number, company ? companyShort(company) : '');
    if (taken.has(`${number}|${company}`)) { skip.push(order); continue; }
    const state = appStatus(order.ctbState);
    const match = matches.get(order.number);
    const invoice = match?.exact ? match.compra : null;
    const depot = invoice?.deposito ? depotFromText(invoice.deposito).depot : order.depot;
    create.push({
      source: order,
      row: {
        is_test: practice, number, supplier: order.supplier, company, depot, status: state.status, paid: state.paid,
        invoice_ref: invoiceRefText(invoice), ordered_at: order.ordered_at || null, eta: order.eta || null, currency: order.currency,
        notes: clip(`${IMPORT_TAG} (${companyShort(company) || 'sin empresa'}, OC ${order.number}, estado ${order.ctbState || '—'}${order.solicitante ? `, pidió ${order.solicitante}` : ''}).${order.notes ? ` ${order.notes}` : ''}`, 1000),
      },
      accepted: state.accepted,
      invoice,
      items: order.items,
    });
  }
  return { create, skip };
}

const SHORT = { POLIPLAST: 'Poliplast', POLIOCHO: 'Poliocho', FOAMFACTORY: 'Foam Factory', COMARG: 'Comarg' };
export const companyShort = (company) => SHORT[company] || company || '';

/** Resumen para la pantalla: productos que están o no en el catálogo, renglones sin código, depósitos dudosos. */
export function importSummary(orders = [], catalogSkus = new Set(), { matches = new Map(), unmatched = [] } = {}) {
  const codes = new Map();
  let noCode = 0;
  for (const order of orders) for (const item of order.items) {
    if (!item.sku) { noCode += 1; continue; }
    if (!codes.has(item.sku)) codes.set(item.sku, { sku: item.sku, name: item.name, lines: 0 });
    codes.get(item.sku).lines += 1;
  }
  const all = [...codes.values()];
  const missing = all.filter((row) => !catalogSkus.has(row.sku)).sort((a, b) => b.lines - a.lines);
  const exact = [...matches.values()].filter((row) => row.exact).length;
  const review = orders.filter((order) => matches.get(order.number) && !matches.get(order.number).exact).map((order) => ({ order, match: matches.get(order.number) }));
  const withoutInvoice = orders.filter((order) => !matches.get(order.number));
  const goods = unmatched.filter((row) => row.deposito);
  return {
    orders: orders.length, lines: orders.reduce((sum, order) => sum + order.items.length, 0), codes: all.length, inCatalog: all.length - missing.length, missing, noCode,
    invoices: exact, review, withoutInvoice, unmatched: unmatched.length, unmatchedGoods: goods,
    unsureDepot: orders.filter((order) => !order.depotSure).length,
  };
}
