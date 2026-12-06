// Lo que leyó la IA de un documento del proveedor → orden de compra en borrador (30/11). Lógica pura: los renglones cuyo
// código coincide con un SKU del catálogo quedan con ese SKU; los demás quedan sin SKU (el código del proveedor va en el
// nombre) para que nunca se guarde un costo con un código ajeno al catálogo.
import { normCode } from './quote-stock.mjs';
import { docTaxesFromReading, normalizeLineTaxes } from './cost-taxes.mjs';

export const KIND_LABEL = { orden_compra: 'Orden de compra (nuestra)', factura: 'Factura', ticket: 'Ticket', remito: 'Remito', presupuesto: 'Presupuesto', otro: 'Documento' };

/** Une cada renglón con el catálogo (variants = [{sku,name,unit}]). */
export function matchItems(items = [], variants = [], codeMap = new Map()) {
  const bySku = new Map(variants.filter((row) => row?.sku).map((row) => [normCode(row.sku), row]));
  return items.map((item) => {
    // 30/11: primero el código del proveedor ya vinculado a nuestro SKU (supplier_codes), después el SKU igual.
    const mapped = item.sku ? codeMap.get(normCode(item.sku)) : null;
    const hit = mapped ? (bySku.get(normCode(mapped)) || { sku: mapped, name: item.name, unit: '' }) : item.sku ? bySku.get(normCode(item.sku)) : null;
    return { ...item, match: hit ? { sku: hit.sku, name: hit.name, unit: hit.unit || '', by: mapped ? 'codigo' : 'sku' } : null };
  });
}

/** Campos de la orden y renglones a crear (solo los elegidos). */
export function draftFromReading(reading = {}, items = [], { file = '' } = {}) {
  const kind = KIND_LABEL[reading.kind] || KIND_LABEL.otro;
  const ref = reading.number ? `${kind} ${reading.number}` : kind;
  const notes = [`Leída con IA${file ? ` de «${file}»` : ''}: ${ref}${reading.cuit ? ` · CUIT ${reading.cuit}` : ''}.`, reading.total != null ? `Total del documento: ${reading.total}.` : '', reading.terms ? `Condiciones: ${reading.terms}.` : '', reading.notes || ''].filter(Boolean).join(' ').slice(0, 1000);
  const order = {
    status: 'borrador',
    depot: 'vd',
    supplier: reading.supplier || '',
    currency: reading.currency === 'ARS' ? 'ARS' : 'USD',
    notes,
    ...(reading.date ? { ordered_at: reading.date } : {}),
    ...(reading.kind === 'factura' && reading.number ? { invoice_ref: reading.number } : {}),
  };
  const rows = items.map((item) => ({
    sku: item.match?.sku || '',
    name: item.match ? (item.match.name || item.name) : [item.sku ? `[${item.sku}]` : '', item.name].filter(Boolean).join(' '),
    unit: item.unit || item.match?.unit || '',
    quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
    unit_cost: Number.isFinite(Number(item.unit_cost)) && item.unit_cost !== null && item.unit_cost !== '' ? Number(item.unit_cost) : null,
    // 07/12: impuestos del renglón que vio la IA (alícuota de IVA, impuesto interno por unidad).
    taxes: normalizeLineTaxes(item.taxes || {}),
  }));
  // 07/12: impuestos del comprobante (letra, percepciones, retenciones, flete, importación) para el costo real.
  return { order, rows, docTaxes: docTaxesFromReading(reading) };
}
