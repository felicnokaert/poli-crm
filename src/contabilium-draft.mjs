// 2/12: Contabilium guarda borradores (facturas, notas, débitos sin emitir) con número «XXXX-00000000» y sin CAE.
// No son ventas: no cuentan en base de clientes, ranking, ventas por vendedor, saldos ni totales de Facturación.
// En toda la historia los 155 comprobantes con ese número son borradores sin CAE (revisado el 2/12).
export const DRAFT_NUMBER = '%-00000000';
export const isDraftComprobante = (row = {}) => /-0{8}$/.test(String(row?.numero || '').trim());
// Filtro de PostgREST: deja afuera los borradores. No usa .or() para no pisar otros .or() de la misma consulta
// (todos los comprobantes tienen número: 0 vacíos al 2/12).
export const withoutDrafts = (query) => query.not('numero', 'like', DRAFT_NUMBER);
