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
  return !(a && b && a !== b);
}

/** Filtra las filas de la vista para un pago. */
export function duplicadosReales(pago = {}, filas = []) {
  return (filas || []).filter((dup) => esDuplicadoReal(pago, dup));
}
