// «Pedidos con problemas» (02/12): lógica pura de la pestaña Etiquetas → Reclamos (la pantalla es Reclamos.jsx).
// Los reclamos vienen de ml_reclamos (base del CRM), que llena el servidor (lib/ml-reclamos.mjs).

export const MOTIVOS_REALES = [
  ['producto_equivocado', 'Producto equivocado'],
  ['variante_equivocada', 'Color / tamaño / modelo equivocado'],
  ['cantidad', 'Cantidad equivocada'],
  ['faltante', 'Faltó algo (unidad, accesorio)'],
  ['embalaje', 'Roto o mal embalado'],
  ['falla_producto', 'Falla del producto'],
  ['transporte', 'Problema del transporte'],
  ['error_cliente', 'Error del cliente'],
  ['otro', 'Otro'],
];
export const ESTADOS = [['nuevo', 'Sin revisar'], ['investigando', 'Investigando'], ['cerrado', 'Cerrado']];
export const CATEGORIAS = { preparacion: 'Posible error de preparación', producto: 'Falla del producto', envio: 'Envío', arrepentido: 'Se arrepintió', otro: 'Otro' };

const sinTilde = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Filtros: vista 'preparacion' (por defecto) | 'todos'; estado '' | nuevo | investigando | cerrado; texto libre. */
export function filtrarReclamos(filas = [], { vista = 'preparacion', estado = '', q = '', preparo = '' } = {}) {
  const texto = sinTilde(q).trim();
  return filas.filter((r) => {
    if (vista === 'preparacion' && r.categoria !== 'preparacion') return false;
    if (estado && (r.estado || 'nuevo') !== estado) return false;
    if (preparo && (preparo === '-' ? r.preparo : r.preparo !== preparo)) return false;
    if (!texto) return true;
    const hay = sinTilde([r.claim_id, r.order_id, r.shipment_id, r.cuenta, r.motivo_cliente, r.resumen, r.preparo, ...(r.lineas || []).flatMap((l) => [l.sku, l.titulo, l.variacion])].filter(Boolean).join(' '));
    return texto.split(/\s+/).every((p) => hay.includes(p));
  });
}

/** Resumen para la cabecera: cuántos, sin revisar, por quién lo preparó y por motivo real (lo ya revisado). */
export function resumenReclamos(filas = []) {
  const prep = filas.filter((r) => r.categoria === 'preparacion');
  const porQuien = new Map(); const porMotivo = new Map();
  for (const r of prep) {
    const k = r.preparo || 'Sin escaneo';
    porQuien.set(k, (porQuien.get(k) || 0) + 1);
    if (r.motivo_real) porMotivo.set(r.motivo_real, (porMotivo.get(r.motivo_real) || 0) + 1);
  }
  const orden = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return {
    total: filas.length,
    preparacion: prep.length,
    sinRevisar: prep.filter((r) => (r.estado || 'nuevo') === 'nuevo').length,
    sinEscaneo: prep.filter((r) => !r.preparo).length,
    porQuien: orden(porQuien),
    porMotivo: orden(porMotivo).map(([k, n]) => [MOTIVOS_REALES.find(([id]) => id === k)?.[1] || k, n]),
  };
}

/** Quiénes prepararon (para el filtro), en orden alfabético. */
export const preparadoresDeReclamos = (filas = []) => [...new Set(filas.map((r) => r.preparo).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));

/** Lo que se guarda al revisar (solo las columnas internas que la base deja escribir). */
export function cambioInterno({ motivo_real = '', nota = '', estado = 'nuevo' } = {}, quien = '') {
  return {
    motivo_real: MOTIVOS_REALES.some(([id]) => id === motivo_real) ? motivo_real : null,
    nota: String(nota || '').trim().slice(0, 1000) || null,
    estado: ESTADOS.some(([id]) => id === estado) ? estado : 'nuevo',
    revisado_por: String(quien || '').slice(0, 120) || null,
    revisado_at: new Date().toISOString(),
  };
}

/** Texto para copiar al comercial (sin datos del comprador). */
export function textoParaComercial(r = {}) {
  const prods = (r.lineas || []).map((l) => `${l.qty} × ${l.sku || 'sin SKU'} ${l.titulo || ''}${l.variacion ? ` (${l.variacion})` : ''}`.trim()).join('; ');
  return [
    r.tipo === 'manual' ? `Problema con un envío de Mercado Libre (${r.cuenta || ''})` : `Reclamo de Mercado Libre ${r.claim_id} (${r.cuenta || ''})`,
    `Pedido ${r.order_id || '—'} · envío ${r.shipment_id || '—'}`,
    `Motivo del cliente: ${r.motivo_cliente || '—'}`,
    r.resumen ? `Qué dice ML: ${r.resumen}` : '',
    prods ? `Productos: ${prods}` : '',
    r.preparo ? `Preparó: ${r.preparo}` : 'Sin escaneo de la etiqueta',
    '¿Qué pasó con este pedido? Necesitamos saber el motivo real.',
  ].filter(Boolean).join('\n');
}
