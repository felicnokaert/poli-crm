// 9/12 (práctica con los comprobantes de cobranzas del Drive): tres e-cheq del mismo cliente, mismo importe
// ($ 3.872.691,90) y misma fecha de emisión (07/12), con número e ID distintos, salían como «posible duplicado»
// porque la vista recibos.pagos_duplicados avisa por importe + fecha + cliente aunque los números de operación
// sean distintos. Regla: si los dos pagos tienen número de operación y son distintos, NO son el mismo pago.
const ref = (v) => String(v ?? '').trim().toLowerCase();

/** ¿El aviso de la vista pagos_duplicados es un duplicado de verdad? pago = el actual, dup = la fila de la vista. */
export function esDuplicadoReal(pago = {}, dup = {}) {
  if (dup?.motivo !== 'importe_fecha_cliente') return true;
  const a = ref(pago?.referencia);
  const b = ref(dup?.otro_referencia);
  return !(a && b && a !== b && !mismoNroParcial(a, b));
}

// 10/12 (Felipe): en los comprobantes la gente suele escribir solo los últimos 4 a 6 números de la operación.
// «8694» y «101008694» son el mismo número si uno termina con el otro (mínimo 4 números).
const digitos = (v) => String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');
export function mismoNroParcial(a, b) {
  const x = digitos(a); const y = digitos(b);
  if (x.length < 4 || y.length < 4 || x === y) return false;
  return x.length > y.length ? x.endsWith(y) : y.endsWith(x);
}

/** Pagos con el mismo importe y un Nº de operación que es parte del otro (no los ve la vista pagos_duplicados). */
export function duplicadosParciales(pago = {}, candidatos = []) {
  if (!(Number(pago?.importe) > 0) || digitos(pago?.referencia).length < 4) return [];
  return (candidatos || []).filter((o) => o.id !== pago.id && o.estado !== 'descartado' && Math.abs(Number(o.importe) - Number(pago.importe)) < 0.01 && mismoNroParcial(pago.referencia, o.referencia))
    .map((o) => ({ pago_id: pago.id, otro_id: o.id, otro_estado: o.estado, otro_fecha: o.fecha_operacion, otro_importe: o.importe, otro_cliente: o.cliente_texto, otro_referencia: o.referencia, motivo: 'nro_parcial_e_importe' }));
}

/** Filtra las filas de la vista para un pago. */
export function duplicadosReales(pago = {}, filas = []) {
  return (filas || []).filter((dup) => esDuplicadoReal(pago, dup));
}
