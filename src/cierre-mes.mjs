// 11/12 (comparativa con los ERP: «checklist de cierre de mes» y «aprobación de pagos por monto»). Lógica pura, sin imports
// de red: la usan la pantalla (Facturación → Controles → Cierre del mes, Cobros → Pago a proveedor) y el servidor.
// Felipe 10/12: el cierre es el PRIMER día hábil del mes siguiente, con una revisión semanal (NC mal aplicadas, COT con
// IVA, facturas mal cargadas). Las NC/ND las aplica administración. Nada se escribe en Contabilium.

export const CIERRE_KEY = 'cierre-mes';

// auto = se mira solo con los controles; si no, lo tilda una persona.
export const CIERRE_ITEMS = [
  { id: 'importes', texto: 'Comprobantes del mes sin importes graves (neto, signo, saldo)', auto: 'importes' },
  { id: 'cot-iva', texto: 'Ninguna COT con IVA', auto: 'cot-iva' },
  { id: 'pv', texto: 'Ningún punto de venta inesperado', auto: 'pv' },
  { id: 'tc', texto: 'Tipo de cambio de los comprobantes en dólares revisado' },
  { id: 'nc-nd', texto: 'Notas de crédito y débito del mes aplicadas a su factura' },
  { id: 'cobros', texto: 'Cobros del mes confirmados en Cobros (nada en «Por revisar»)' },
  { id: 'cajas', texto: 'Cajas cerradas el último día hábil del mes' },
  { id: 'saldos', texto: 'Saldos de clientes comparados con el reporte de Contabilium' },
  { id: 'proveedores', texto: 'Facturas de proveedores del mes cargadas en sus órdenes' },
];

export function mesAnterior(hoyIso) {
  const [y, m] = String(hoyIso).slice(0, 7).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return d.toISOString().slice(0, 7);
}

/** Primer día hábil (lunes a viernes, sin los feriados que se pasen) del mes siguiente a `mes` (AAAA-MM). */
export function diaDeCierre(mes, feriados = []) {
  const [y, m] = mes.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 1));
  const cerrados = new Set(feriados);
  while ([0, 6].includes(d.getUTCDay()) || cerrados.has(d.toISOString().slice(0, 10))) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Estado de cada punto. autos = { importes: n, 'cot-iva': n, pv: n } (cuántos problemas quedan en el mes). checks = { id: { by, at } }. */
export function cierreEstado(autos = {}, checks = {}) {
  const items = CIERRE_ITEMS.map((item) => {
    if (item.auto) {
      const n = autos[item.auto];
      return { ...item, estado: n == null ? 'sin-dato' : n === 0 ? 'ok' : 'falta', problemas: n ?? null };
    }
    const hecho = checks[item.id];
    return { ...item, estado: hecho ? 'ok' : 'falta', by: hecho?.by || '', at: hecho?.at || '' };
  });
  const listos = items.filter((item) => item.estado === 'ok').length;
  return { items, listos, total: items.length, completo: listos === items.length };
}

/** Problemas que quedan, con checkAmounts y checkPointsOfSale corridos SOLO sobre los comprobantes del mes. */
export function autosDelMes(amounts = [], pvs = []) {
  return {
    importes: amounts.filter((row) => row.grave && row.checks.some((c) => c.grave && c.id !== 'cot-con-iva')).length,
    'cot-iva': amounts.filter((row) => row.checks.some((c) => c.id === 'cot-con-iva')).length,
    pv: pvs.filter((g) => g.likely === 'error').reduce((sum, g) => sum + (g.count || 0), 0),
  };
}

// ---- Aprobación de pagos por monto -------------------------------------------------------------------------------
export const UMBRAL_DEFAULT = { ARS: 3000000, USD: 3000 };

export function cleanUmbral(value = {}) {
  const n = (x, d) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Math.round(Number(x)) : d);
  return { ARS: n(value.ARS, UMBRAL_DEFAULT.ARS), USD: n(value.USD, UMBRAL_DEFAULT.USD) };
}

/** El pago pide la firma de un administrador: neto (o bruto) igual o mayor al umbral de su moneda, y no anulado. */
export function pideAprobacion(pago = {}, umbral = UMBRAL_DEFAULT) {
  if (pago.anulada) return false;
  const moneda = String(pago.moneda || 'ARS').toUpperCase() === 'USD' ? 'USD' : 'ARS';
  const monto = Number(pago.neto ?? pago.importe_bruto ?? 0);
  return monto >= cleanUmbral(umbral)[moneda];
}
