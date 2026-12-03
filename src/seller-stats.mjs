import { isNotSale } from './non-product.mjs';
import { isDraftComprobante } from './contabilium-draft.mjs';
// Ventas por vendedor (1/12, pedido de Felipe para Ventas y Gerencia). Función compartida y pura: recibe comprobantes
// de Contabilium (con el vendedor ya sacado de raw.IDVendedor) y sus renglones (contabilium_items), y devuelve por
// vendedor: USD, ARS, comprobantes, clientes distintos, ticket promedio y unidades. La COT cuenta como venta (30/11);
// las notas de crédito restan (signo de los renglones, o el tipo si el comprobante no tiene renglones todavía).
const CREDIT = /^NC|NOTA.?DE.?CR/i;
const SALE = /^(F|FC|FAC|COT|ND)/i;

export function sellerOf(comprobante) {
  const id = String(comprobante?.vendedor ?? comprobante?.raw?.IDVendedor ?? '').trim();
  return id && id !== '0' ? id : 'sin-vendedor';
}

// comprobantes: [{ company, id, tipo, fecha, cliente_id, cliente, total, vendedor }]
// items: [{ company, comprobante_id, signo, cantidad, neto, neto_usd, moneda, tc }]
// names: { '34829': 'Brenda' } · from/to: 'AAAA-MM-DD' (incluidos)
export function sellerStats({ comprobantes = [], items = [], names = {}, from = '', to = '' } = {}) {
  const linesOf = new Map();
  const hadLines = new Set(); // con renglones aunque sean todos ajustes: no cuenta por su total
  for (const item of items) {
    hadLines.add(`${item.company}|${item.comprobante_id}`);
    if (isNotSale(item)) continue; // impuesto interno de la COT y ajustes (03/12): no son venta
    const key = `${item.company}|${item.comprobante_id}`;
    if (!linesOf.has(key)) linesOf.set(key, []);
    linesOf.get(key).push(item);
  }
  const bySeller = new Map();
  for (const comp of comprobantes) {
    const day = String(comp.fecha || '').slice(0, 10);
    if ((from && day < from) || (to && day > to)) continue;
    if (isDraftComprobante(comp)) continue; // 2/12: borrador de Contabilium, no es venta
    if (/mercado\s*(libre|pago)/i.test(String(comp.origen || ''))) continue; // 03/12: factura de ML = canal ML, no del vendedor
    const tipo = String(comp.tipo || '');
    const lines = linesOf.get(`${comp.company}|${comp.id}`) || [];
    if (!lines.length && !SALE.test(tipo) && !CREDIT.test(tipo)) continue; // recibos, remitos, etc.
    if (!lines.length && hadLines.has(`${comp.company}|${comp.id}`)) continue; // solo ajustes o impuesto interno
    const seller = sellerOf(comp);
    if (!bySeller.has(seller)) bySeller.set(seller, { id: seller, name: seller === 'sin-vendedor' ? 'Sin vendedor' : names[seller] || `Vendedor ${seller}`, usd: 0, ars: 0, comprobantes: 0, units: 0, clients: new Set(), withoutLines: 0, companies: new Set() });
    const entry = bySeller.get(seller);
    entry.comprobantes += 1;
    entry.companies.add(comp.company);
    if (comp.cliente_id || comp.cliente) entry.clients.add(`${comp.company}|${comp.cliente_id || comp.cliente}`);
    if (lines.length) {
      for (const line of lines) {
        const sign = Number(line.signo) || 1;
        const tc = Number(line.tc) || 1;
        entry.usd += sign * (Number(line.neto_usd) || 0);
        entry.ars += sign * (Number(line.neto) || 0) * (String(line.moneda || '').toUpperCase() === 'USD' ? tc : 1);
        entry.units += sign * (Number(line.cantidad) || 0);
      }
    } else {
      // Sin renglones todavía: el total del comprobante (con IVA, en la moneda del comprobante; se toma como pesos).
      entry.withoutLines += 1;
      entry.ars += (CREDIT.test(tipo) ? -1 : 1) * (Number(comp.total) || 0);
    }
  }
  const round = (value) => Math.round(value * 100) / 100;
  return [...bySeller.values()].map((entry) => ({
    id: entry.id, name: entry.name,
    usd: round(entry.usd), ars: round(entry.ars),
    comprobantes: entry.comprobantes, clients: entry.clients.size,
    ticketUsd: entry.comprobantes ? round(entry.usd / entry.comprobantes) : 0,
    ticketArs: entry.comprobantes ? round(entry.ars / entry.comprobantes) : 0,
    units: round(entry.units), withoutLines: entry.withoutLines, companies: [...entry.companies].sort(),
  })).sort((a, b) => b.usd - a.usd || b.ars - a.ars);
}
