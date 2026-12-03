// Corte de saldos (03/12, Felipe: «Los comprobantes de antes del 1 de enero de 2026 que no presenten deuda. La gran
// parte son viejos. Que aparezca el comprobante, el historial, todo, pero que en saldos se limpie, como un ajuste: está
// todo compensado.»).
//
// Regla única para toda la app (Facturación → Saldos, Gerencia → Saldos, Ventas → Deudores, cotizador, asistente…):
// - Un comprobante (factura, nota de débito, COT o nota de crédito) con fecha ANTERIOR a SALDOS_DESDE no suma deuda ni
//   crédito a favor: se da por compensado. Se sigue viendo en el historial y en el desglose, marcado «Compensado».
// - Excepción de las notas de crédito asociadas (raw.IdComprobanteAsociado): la nota de crédito anula SU factura antes
//   del corte, sin mirar la fecha. Así una NC de 2025 que anula una factura de 2026 la sigue neutralizando, y una NC de
//   2026 que anula una factura de 2025 se gasta en esa factura (no queda como «a favor»). Lo que sobra después, si es
//   anterior al corte, también se da por compensado.
// La cuenta completa está en src/client-balances.mjs (clientBalances); saldoCuenta es para las sumas simples.
import { money } from './billing-view.mjs';

export const SALDOS_DESDE = '2026-01-01';
export const SALDOS_DESDE_TEXTO = '01/01/2026';
/** Último día compensado y quién lo decidió (textos de Felipe, 03/12). */
export const COMPENSADO_HASTA_TEXTO = '31/12/2025';
export const COMPENSADO_POR = 'Felipe';
// 03/12 (Felipe): una consultora de finanzas dejó todo en cero hasta diciembre/enero, así que lo anterior que siga con
// saldo se muestra como un AJUSTE DE CUENTA visible que lo lleva a cero. Solo en la app: nada se escribe en Contabilium.
export const AJUSTE_TITULO = `Ajuste de cuenta por ${COMPENSADO_POR}`;
export const SALDOS_NOTA = `Saldos desde el ${SALDOS_DESDE_TEXTO}. Lo anterior con saldo quedó en cero por ajuste de cuenta de ${COMPENSADO_POR} al ${COMPENSADO_HASTA_TEXTO}. Ante cualquier duda, revisarlo en Contabilium.`;
const fmt = (amount, currency) => money(Math.abs(Number(amount) || 0), currency);
/** Línea de ajuste de un comprobante viejo: «Ajuste de cuenta por Felipe: tenía saldo deudor U$S 26.000 → compensado al 31/12/2025». */
export const ajusteNota = (amount, currency, credit = false) => `${AJUSTE_TITULO}: tenía saldo ${credit ? 'a favor' : 'deudor'} ${fmt(amount, currency)} → compensado al ${COMPENSADO_HASTA_TEXTO}`;
/** Renglón resumen del cliente. ajuste = { ARS, USD } con signo (− baja una deuda, + baja un saldo a favor). */
export function ajusteResumen(ajuste = {}) {
  const parts = ['USD', 'ARS'].filter((cur) => Math.abs(Number(ajuste[cur]) || 0) > 0.005).map((cur) => `${ajuste[cur] < 0 ? '−' : '+'} ${fmt(ajuste[cur], cur)}`);
  return parts.length ? `${AJUSTE_TITULO} al ${COMPENSADO_HASTA_TEXTO}: ${parts.join(' / ')}` : '';
}
/** ¿La nota es una línea de ajuste de cuenta? (para resaltarla en el desglose). */
export const esNotaAjuste = (note) => String(note || '').startsWith(AJUSTE_TITULO);

/** ¿El comprobante es anterior al corte? (sin fecha no se considera viejo). */
export const antesDelCorte = (fecha) => { const day = String(fecha || '').slice(0, 10); return Boolean(day) && day < SALDOS_DESDE; };

/** Saldo que cuenta de un comprobante suelto: 0 si es anterior al corte. */
export const saldoCuenta = (row = {}) => (antesDelCorte(row.fecha) ? 0 : Number(row.saldo) || 0);
