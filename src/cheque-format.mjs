// Cheque físico o e-cheq (03/12, Felipe: «cuando es electrónico tiene que decir E-cheq N° … y cuando es físico Cheque N° …»).
// En el esquema «recibos» llega por tres lados y cualquiera alcanza para saber que es electrónico:
//  - cheques.es_electronico = true (el motor de PoliRecibos lo marca al leer «Detalle de cheque electrónico»),
//  - pagos.tipo = 'echeq' (forma elegida en «Por revisar»),
//  - el número con una E adelante, como lo anota administración en el DIARIO («E12345678»).
// Una sola función para toda la app: listas, textos para Contabilium y WhatsApp, CSV, Diferencia de cambio, MASTIN y SERCOB.

const PREFIJO_E = /^\s*E[\s.-]*(?=\d)/i;

/** ¿Es un e-cheq? `cheque` puede traer es_electronico/nro; `tipoPago` es pagos.tipo si se conoce. */
export function esEcheq(cheque = {}, tipoPago = '') {
  const c = cheque || {};
  if (c.es_electronico === true || c.electronico === true) return true;
  if (String(tipoPago || c.tipo || '').toLowerCase() === 'echeq') return true;
  return PREFIJO_E.test(String(c.nro ?? c.numero ?? ''));
}

/** Número limpio, sin la E del DIARIO (la palabra «E-cheq» ya lo dice). */
export function numeroCheque(nro) {
  const limpio = String(nro ?? '').replace(PREFIJO_E, '').trim();
  return limpio;
}

/** «E-cheq» o «Cheque». */
export const tipoCheque = (cheque, tipoPago) => (esEcheq(cheque, tipoPago) ? 'E-cheq' : 'Cheque');

/** «E-cheq N° 12345678» / «Cheque N° 0042» / «Cheque sin número». */
export function formatoCheque(cheque = {}, tipoPago = '') {
  const tipo = tipoCheque(cheque, tipoPago);
  const nro = numeroCheque((cheque || {}).nro ?? (cheque || {}).numero);
  return nro ? `${tipo} N° ${nro}` : `${tipo} sin número`;
}

/** Filtro de listas: 'cheques' (físicos), 'echeqs' o '' (todos). */
export const FILTRO_TIPO_CHEQUE = [['', 'Cheques y e-cheqs'], ['cheques', 'Solo cheques'], ['echeqs', 'Solo e-cheqs']];
export function filtrarPorTipoCheque(lista = [], filtro = '', tipoDe = (c) => c?.pago?.tipo) {
  if (filtro === 'cheques') return lista.filter((c) => !esEcheq(c, tipoDe(c)));
  if (filtro === 'echeqs') return lista.filter((c) => esEcheq(c, tipoDe(c)));
  return lista;
}

/** Cuenta cuántos físicos y cuántos e-cheqs hay (para el encabezado de la lista). */
export function contarPorTipo(lista = [], tipoDe = (c) => c?.pago?.tipo) {
  let echeqs = 0;
  for (const c of lista) if (esEcheq(c, tipoDe(c))) echeqs += 1;
  return { cheques: lista.length - echeqs, echeqs };
}

/** «2 cheques y 1 e-cheq», «1 e-cheq», «3 cheques». */
export function resumenTipos({ cheques = 0, echeqs = 0 } = {}) {
  const partes = [];
  if (cheques) partes.push(`${cheques} ${cheques === 1 ? 'cheque' : 'cheques'}`);
  if (echeqs) partes.push(`${echeqs} ${echeqs === 1 ? 'e-cheq' : 'e-cheqs'}`);
  return partes.join(' y ') || '0 cheques';
}

// 06/12 (Felipe): de cada cheque o e-cheq se guardan dos fechas. La PRINCIPAL es la de cobro/pago (cuándo vence:
// recibos.cheques.fecha_pago); la de emisión es secundaria y se muestra como «emitido el …». Nunca se ordena ni se
// agrupa por la emisión.

/** La fecha de cobro más cercana de los cheques de un pago ('' si ninguno la tiene). */
export function cobroDelPago(pago = {}) {
  const fechas = (Array.isArray(pago?.cheques) ? pago.cheques : []).map((c) => String(c?.fecha_pago || '').slice(0, 10)).filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f)).sort();
  return fechas[0] || '';
}

/** Orden de vencimiento: por fecha de cobro, los que no la tienen al final (nunca por emisión). */
export function porFechaDeCobro(a, b) {
  const fa = String(a?.fecha_pago || '').slice(0, 10) || '9999-99-99';
  const fb = String(b?.fecha_pago || '').slice(0, 10) || '9999-99-99';
  return fa.localeCompare(fb);
}

const FORMAS = { transferencia: 'Transferencia', deposito: 'Depósito', efectivo: 'Efectivo', tarjeta: 'Tarjeta', mercadopago: 'Mercado Pago', retencion: 'Retenciones', otro: 'Otro' };
/**
 * Cómo pagó, en palabras: «Transferencia», «E-cheq N° 123», «Cheque N° 9, Cheque N° 10».
 * `pago` = { tipo, cheques?: [{ nro, es_electronico }] }. Sin detalle del cheque dice solo «E-cheq» o «Cheque».
 */
export function medioDePago(pago = {}) {
  const tipo = String(pago?.tipo || '').toLowerCase();
  const cheques = Array.isArray(pago?.cheques) ? pago.cheques : [];
  if (tipo === 'cheque' || tipo === 'echeq' || cheques.length) {
    if (!cheques.length) return tipo === 'echeq' ? 'E-cheq' : 'Cheque';
    return cheques.map((c) => formatoCheque(c, tipo)).join(', ');
  }
  return FORMAS[tipo] || (tipo ? tipo.replace(/_/g, ' ') : '');
}
