// 02/12 (Felipe): Stock → «FULL»: el stock que tenemos en Full de Mercado Libre, por SKU y por cuenta, con las ventas de
// 30 días y los días de cobertura (stock ÷ venta por día). Pura, sin base: la pantalla le pasa las publicaciones
// (ml_items), las ventas de 30 días (ml_item_economics.units_30d) y los nombres de las cuentas.
// Una publicación está en Full si su logistic_type es 'fulfillment' (dato de envío de ML).
// Misma regla que Canales (src/ml-full.mjs): se usa su isFull para que las dos pantallas no se separen.
import { FULL_ALERT_DAYS, isFull } from '../ml-full.mjs';

// Mismo umbral que la alerta «Reponer Full» (src/ml-full.mjs).
export const DIAS_ALERTA = FULL_ALERT_DAYS;

export const esFull = isFull;

export function cobertura(stock, ventas30) {
  const porDia = Number(ventas30 || 0) / 30;
  if (!(porDia > 0)) return null; // sin ventas: no se puede calcular
  return Math.floor(Number(stock || 0) / porDia);
}

export function estadoFull(stock, dias) {
  if (!(Number(stock) > 0)) return 'sin-stock';
  if (dias != null && dias < DIAS_ALERTA) return 'poco';
  if (dias == null) return 'sin-ventas';
  return 'ok';
}

/** items: [{ id, seller_id, sku, title, status, available_quantity, logistic_type }] · economics: [{ id, units_30d }]
 *  cuentas: { seller_id: 'POLIPLAST SRL' } → { filas, porCuenta, hayDato } */
export function filasFull({ items = [], economics = [], cuentas = {} } = {}) {
  const ventas = new Map(economics.map((e) => [String(e.id), Number(e.units_30d || 0)]));
  const hayDato = items.some((i) => i && 'logistic_type' in i && i.logistic_type != null);
  const filas = items.filter((i) => esFull(i) && i.status !== 'closed').map((i) => {
    const stock = Number(i.available_quantity || 0);
    const v30 = ventas.get(String(i.id)) || 0;
    const dias = cobertura(stock, v30);
    return { id: i.id, cuenta: cuentas[String(i.seller_id)] || `Cuenta ${i.seller_id}`, sku: i.sku || '', titulo: i.title || '', stock, ventas30: v30, dias, estado: estadoFull(stock, dias), activa: i.status === 'active' };
  });
  const orden = { 'sin-stock': 0, poco: 1, ok: 2, 'sin-ventas': 3 };
  filas.sort((a, b) => (orden[a.estado] - orden[b.estado]) || ((a.dias ?? 1e9) - (b.dias ?? 1e9)) || (b.ventas30 - a.ventas30));
  const porCuenta = new Map();
  for (const f of filas) {
    const c = porCuenta.get(f.cuenta) || { cuenta: f.cuenta, publicaciones: 0, unidades: 0, ventas30: 0, sinStock: 0, poco: 0 };
    c.publicaciones += 1; c.unidades += f.stock; c.ventas30 += f.ventas30;
    if (f.estado === 'sin-stock') c.sinStock += 1;
    if (f.estado === 'poco') c.poco += 1;
    porCuenta.set(f.cuenta, c);
  }
  return { filas, porCuenta: [...porCuenta.values()].sort((a, b) => a.cuenta.localeCompare(b.cuenta)), hayDato };
}
