// Compras → «Compras (comprobantes)» (11/12): lógica pura de la lista. Junta los comprobantes subidos en la app
// (purchase_documents) con la empresa de su orden o de su gasto, y lo que se copió de Contabilium (contabilium_compras,
// si Contabilium lo da por API). Con stock = mercadería; sin stock = gasto o servicio.
import { companyOf } from './purchase-orders.mjs';
import { KIND_LABEL } from './purchase-reading.mjs';

const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const CLASE_LABEL = { mercaderia: 'Con stock (mercadería)', gasto: 'Sin stock (gasto)', servicio: 'Sin stock (servicio)' };

export function docRows(docs = [], { orders = [], gastos = new Map(), mirror = [] } = {}) {
  const ordersById = new Map(orders.map((order) => [order.id, order]));
  const rows = docs.map((doc) => {
    const order = doc.order_id ? ordersById.get(doc.order_id) : null;
    const empresa = companyOf(order?.company) || companyOf(gastos.get?.(doc.gasto_id)) || '';
    const kind = KIND_LABEL[doc.doc_type] || 'Comprobante';
    return {
      key: `app:${doc.id}`, source: 'app', doc, supplier: doc.supplier || '', cuit: doc.cuit || '', date: doc.doc_date || String(doc.created_at || '').slice(0, 10),
      label: [kind, doc.letter, doc.number].filter(Boolean).join(' '), clase: doc.clase || '', claseLabel: CLASE_LABEL[doc.clase] || 'Sin clasificar',
      empresa, orderNumber: order?.number || '', by: String(doc.created_by || '').split('@')[0], estado: '',
    };
  });
  for (const row of mirror) {
    if (row.kind !== 'compra') continue; // las órdenes de compra de Contabilium van en Órdenes de compra
    rows.push({
      key: `ctb:${row.company}:${row.id}`, source: 'contabilium', doc: null, supplier: row.proveedor || '', cuit: row.cuit || '', date: row.fecha || '',
      label: [row.tipo, row.numero].filter(Boolean).join(' ') || 'Comprobante', clase: 'mercaderia', claseLabel: 'Compra (Contabilium)',
      empresa: companyOf(row.company) || row.company || '', orderNumber: row.orden_ref || '', by: '', estado: row.estado || '',
    });
  }
  return rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

export function filterDocs(rows = [], { text = '', empresa = '', clase = '', origen = '' } = {}) {
  const words = plain(text).trim().split(/\s+/).filter(Boolean);
  return rows.filter((row) => (!empresa || (empresa === 'sin' ? !row.empresa : row.empresa === empresa))
    && (!clase || (clase === 'stock' ? row.clase === 'mercaderia' : row.clase && row.clase !== 'mercaderia'))
    && (!origen || row.source === origen)
    && (!words.length || words.every((word) => plain(`${row.supplier} ${row.cuit} ${row.label} ${row.orderNumber}`).includes(word))));
}
