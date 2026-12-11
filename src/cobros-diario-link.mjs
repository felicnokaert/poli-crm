// Relación de un cobro con el DIARIO (11/12, Felipe: «relacionemos el recibo con sus comprobantes en el diario»; «MASTIN y
// SERCOB deberían relacionarse con el diario»). El servidor lee el diario (con info@) y busca cada pago por su Nº de
// operación o de cheque y el importe (src/recibos-diario.mjs enDiario). Acá: el pedido y el texto corto de cada pago.

/** Busca los pagos en el diario. Devuelve { hits: { id: [filas] }, fuentes }. */
export async function buscarEnDiario(pagos, fetcher = null) {
  const pedir = fetcher || (await import('./admin-api.mjs')).adminFetch;
  const response = await pedir({ action: 'recibos', op: 'diario', modo: 'buscar', pagos });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `el servidor respondió ${response.status}`);
  return body;
}

/** Lo justo para buscar (sin datos del cliente): id, Nº, importe y cheques. Máximo 200 por pedido. */
export const pagosParaBuscar = (pagos = []) => (pagos || []).slice(0, 200).map((p) => ({
  id: p.id, referencia: p.referencia || '', importe: Number(p.moneda === 'USD' ? (p.importe_ars ?? p.importe) : p.importe) || 0,
  cheques: (p.cheques || []).map((c) => ({ nro: c.nro, importe: c.importe })),
}));

const ddmm = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().slice(0, 2).join('/') : '');

/**
 * Qué decir de un pago y el diario. hits = filas encontradas; nroRecibo = el del recibo de la app (si tiene).
 * Devuelve { estado: 'esta' | 'otro-recibo' | 'no-esta' | 'sin-nro' | 'sin-leer', texto }.
 */
export function relacionDiario(pago = {}, hits, { nroRecibo = '', leido = true } = {}) {
  if (!leido) return { estado: 'sin-leer', texto: 'Diario sin leer' };
  const lista = Array.isArray(hits) ? hits : [];
  if (!lista.length) {
    const tieneNro = String(pago.referencia || '').replace(/\D/g, '').length >= 4 || (pago.cheques || []).some((c) => String(c.nro || '').replace(/\D/g, '').length >= 4);
    return tieneNro ? { estado: 'no-esta', texto: 'No está en el diario' } : { estado: 'sin-nro', texto: 'Sin Nº para buscar en el diario' };
  }
  const h = lista[0];
  const donde = h.fuente === 'real' ? 'DIARIO' : 'diario de prueba';
  const base = `En el ${donde}: fila ${h.fila}${h.fecha ? ` del ${ddmm(h.fecha)}` : ''}${h.recibo ? `, recibo ${h.recibo}` : ', sin recibo anotado'}`;
  const solo = (v) => String(v || '').replace(/\D/g, '').replace(/^0+/, '');
  const mio = solo(nroRecibo);
  const suyo = solo(h.recibo);
  if (mio && suyo && !mio.endsWith(suyo) && !suyo.endsWith(mio)) return { estado: 'otro-recibo', texto: `${base} (distinto al de la app: ${nroRecibo})` };
  return { estado: 'esta', texto: base };
}
