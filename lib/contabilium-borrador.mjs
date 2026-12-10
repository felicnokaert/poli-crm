// 9/12 (Felipe probó «Probar factura borrador»): POST /api/comprobantes/crear deja la factura como BORRADOR
// (FCB 0011-00000000, sin CAE). Faltaban dos cosas que la prueba mandaba fijas: la condición de venta
// (iba «Efectivo»; casi todo se factura en «Cuenta corriente») y el vendedor (sin IDVendedor, Contabilium pone
// el usuario de la API, administration@). Este módulo es la creación REUTILIZABLE del borrador, para Presupuestos,
// Mostrador y MAS TIN (factura POLIOCHO 0003). Reglas:
// - nunca emite: no llama a emitirFE/emitirFECobrada/autorizar/obtenerCAE ni hace PUT/DELETE;
// - después de crear relee el comprobante y dice si quedó borrador o EMITIDO (si emitió: nota de crédito a mano);
// - con `store` + `clave` deja un candado (crm_system_status key contabilium-borrador:<clave>) ANTES del POST:
//   un doble toque o un reintento devuelve el borrador ya creado y no hace otro.
// Los ids (punto de venta, moneda, vendedor) son propios de cada empresa de Contabilium: ver BORRADOR_IDS.
import { draftVerdict, conceptAccount } from './contabilium-draft-test.mjs';

const API = 'https://rest.contabilium.com';
const TIMEOUT = 15000;
const forbidden = /emitirFE|emitirFECobrada|obtenerPdf|autorizar|obtenerCAE/i;

// Leído de contabilium_comprobantes el 9/12 (últimos 120 días). Punto de venta: número → id interno.
// Moneda: id interno de pesos y dólares (POLIPLAST confirmado con la prueba; POLIOCHO deducido por el tipo de
// cambio de sus comprobantes: 57213 siempre con TC ~1.400-1.650 = dólares). FOAMFACTORY y COMARG: sin confirmar,
// hay que pasar idMoneda a mano.
export const BORRADOR_IDS = {
  POLIPLAST: { puntos: { '0006': 18228, '0011': 112391, '0013': 112393, '0016': 128298 }, monedas: { ARS: 12661, USD: 12756 } },
  POLIOCHO: { puntos: { '0003': 76501, '0008': 150100 }, monedas: { ARS: 57123, USD: 57213 } },
  FOAMFACTORY: { puntos: { '0008': 20457, '0009': 128300, '0010': 128299 }, monedas: {} },
  COMARG: { puntos: { '0002': 108419 }, monedas: {} },
};
// Vendedores de Contabilium (crm_system_status, nombres de vendedores). Felipe = 19719.
export const VENDEDORES = { felipe: 19719, juan: 20594, david: 20224, brenda: 25011, ezequiel: 34829, adrian: 23320, nahuel: 27102, nicolas: 18003 };
export const CONDICION_CUENTA_CORRIENTE = 'Cuenta corriente';
const CONDICIONES = ['Cuenta corriente', 'Efectivo', 'MercadoPago'];

/** Id interno del punto de venta: acepta el número («0011», 11) o el id interno (112391). */
export function puntoVentaId(empresa, puntoVenta) {
  const raw = String(puntoVenta ?? '').trim();
  if (!raw) return null;
  if (/^\d{5,}$/.test(raw)) return Number(raw);
  const key = raw.padStart(4, '0');
  return BORRADOR_IDS[empresa]?.puntos?.[key] ?? null;
}

/** Id de moneda de la empresa ('ARS' | 'USD'); null si no se conoce. */
export function monedaId(empresa, moneda = 'ARS') {
  const key = String(moneda).toUpperCase() === 'USD' ? 'USD' : 'ARS';
  return BORRADOR_IDS[empresa]?.monedas?.[key] ?? null;
}

/** Arma el cuerpo del POST. `items` ya resueltos ({ concepto, cantidad, precio, iva, cuenta? }). */
export function borradorBody({ idCliente, puntoVenta, tipoFc = 'FCB', fecha, vencimiento, idMoneda, tipoDeCambio = 1, condicionVenta = CONDICION_CUENTA_CORRIENTE, idVendedor = null, observaciones = '', refExterna = '', items }) {
  const body = {
    IdCliente: idCliente,
    TipoFc: tipoFc,
    Modo: 'E',
    PuntoVenta: puntoVenta,
    TipoConcepto: 3,
    CondicionVenta: condicionVenta,
    Inventario: 0,
    FechaEmision: `${fecha}T00:00:00`,
    FechaVencimiento: `${vencimiento || fecha}T00:00:00`,
    IDMoneda: idMoneda,
    TipoDeCambio: tipoDeCambio,
    Observaciones: observaciones,
    RefExterna: refExterna,
    Items: items.map(({ concepto, cantidad, precio, iva, bonificacion = 0, cuenta = '' }) => {
      const item = { IdConcepto: concepto?.Id || null, Codigo: concepto?.Codigo || '', Concepto: concepto?.Nombre || '', Cantidad: cantidad, PrecioUnitario: precio, Iva: iva, Bonificacion: bonificacion };
      if (cuenta) item.IDPlanDeCuenta = cuenta;
      return item;
    }),
  };
  if (idVendedor) body.IDVendedor = Number(idVendedor);
  return body;
}

/** Revisa los datos antes de llamar a Contabilium; devuelve la lista de errores (vacía = ok). */
export function validarBorrador({ empresa, puntoVenta, idCliente, renglones, moneda = 'ARS', idMoneda, tipoDeCambio, condicionVenta = CONDICION_CUENTA_CORRIENTE }) {
  const errores = [];
  if (!BORRADOR_IDS[empresa]) errores.push(`Empresa desconocida: ${empresa}.`);
  if (!puntoVentaId(empresa, puntoVenta)) errores.push(`No conozco el punto de venta ${puntoVenta} de ${empresa}.`);
  if (!idCliente) errores.push('Falta el cliente de Contabilium.');
  if (!(idMoneda || monedaId(empresa, moneda))) errores.push(`No conozco el id de ${moneda} en ${empresa}: pasalo como idMoneda.`);
  if (String(moneda).toUpperCase() === 'USD' && !(Number(tipoDeCambio) > 1)) errores.push('Factura en dólares sin tipo de cambio.');
  if (!CONDICIONES.includes(condicionVenta)) errores.push(`Condición de venta desconocida: ${condicionVenta}.`);
  if (!Array.isArray(renglones) || !renglones.length) errores.push('No hay renglones.');
  (renglones || []).forEach((r, i) => {
    if (!String(r?.codigo || '').trim()) errores.push(`Renglón ${i + 1}: falta el código.`);
    if (!(Number(r?.cantidad) > 0)) errores.push(`Renglón ${i + 1}: cantidad inválida.`);
    if (!(Number(r?.precio) >= 0)) errores.push(`Renglón ${i + 1}: precio inválido.`);
    if (![0, 10.5, 21, 27].includes(Number(r?.iva))) errores.push(`Renglón ${i + 1}: IVA ${r?.iva} no válido.`);
  });
  return errores;
}

/**
 * Crea UN borrador en Contabilium y lo relee. Nunca emite.
 * renglones: [{ codigo, cantidad, precio (neto sin IVA, en la moneda de la factura), iva, bonificacion? }]
 * Devuelve { id, numero, estado: 'borrador' | 'EMITIDO' | …, body, avisos } o { error }.
 */
export async function crearBorradorContabilium({
  credentials, token, http, store = null, clave = '', now = Date.now,
  empresa, puntoVenta, idCliente, renglones, tipoFc = 'FCB', moneda = 'ARS', idMoneda = null, tipoDeCambio = 1,
  condicionVenta = CONDICION_CUENTA_CORRIENTE, idVendedor = null, observaciones = '', refExterna = '', fecha = null, vencimiento = null,
}) {
  const errores = validarBorrador({ empresa, puntoVenta, idCliente, renglones, moneda, idMoneda, tipoDeCambio, condicionVenta });
  if (errores.length) return { error: errores.join(' ') };
  if (!credentials) return { error: `Faltan las claves de Contabilium de ${empresa} en Vercel.` };
  const lockKey = clave ? `contabilium-borrador:${clave}` : '';
  if (store && lockKey) {
    const previo = (await store.select(`crm_system_status?key=eq.${encodeURIComponent(lockKey)}&select=detail`).catch(() => []))[0]?.detail;
    if (previo?.attempted) return { yaCreado: true, ...previo };
  }
  const accessToken = await token(credentials, http);
  const headers = { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' };
  const call = async (path, init = {}) => {
    if (forbidden.test(path)) throw new Error('Ruta prohibida: el borrador nunca se emite desde la app.');
    if (init.method && !['GET', 'POST'].includes(init.method)) throw new Error('Solo GET y el POST de crear.');
    const response = await http(`${API}${path}`, { ...init, headers: { ...headers, ...(init.headers || {}) }, signal: AbortSignal.timeout(TIMEOUT) });
    const text = await response.text().catch(() => '');
    let json = null; try { json = JSON.parse(text); } catch { /* texto */ }
    return { status: response.status, ok: response.ok, json, text: text.slice(0, 400) };
  };
  // Cada código → concepto de Contabilium (lectura).
  const items = []; const avisos = [];
  for (const r of renglones) {
    const codigo = String(r.codigo).trim();
    const search = await call(`/api/conceptos/search?filtro=${encodeURIComponent(codigo)}&page=1&pageSize=10`);
    const concepto = (search.json?.Items || []).find((item) => String(item.Codigo || '').toUpperCase() === codigo.toUpperCase());
    if (!concepto) return { error: `No encontré el producto ${codigo} en Contabilium de ${empresa} (HTTP ${search.status}).` };
    const cuenta = conceptAccount(concepto);
    if (!cuenta) avisos.push(`${codigo} sin cuenta contable propia: Contabilium usa la de por defecto.`);
    items.push({ concepto, cantidad: Number(r.cantidad), precio: Number(r.precio), iva: Number(r.iva), bonificacion: Number(r.bonificacion) || 0, cuenta });
  }
  const hoy = new Date(now() - 3 * 3600000).toISOString().slice(0, 10);
  const body = borradorBody({
    idCliente, puntoVenta: puntoVentaId(empresa, puntoVenta), tipoFc, fecha: fecha || hoy, vencimiento,
    idMoneda: idMoneda || monedaId(empresa, moneda), tipoDeCambio: String(moneda).toUpperCase() === 'USD' ? Number(tipoDeCambio) : (Number(tipoDeCambio) || 1),
    condicionVenta, idVendedor, observaciones, refExterna, items,
  });
  const at = new Date(now()).toISOString();
  if (store && lockKey) await store.upsert('crm_system_status', [{ key: lockKey, ok: false, last_run_at: at, detail: { at, attempted: true, stage: 'enviando', empresa, body } }]);
  const created = await call('/api/comprobantes/crear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const id = typeof created.json === 'number' ? created.json : Number(created.json?.Id || created.json?.id || created.json) || null;
  let detail = null;
  if (id) detail = (await call(`/api/comprobantes/${id}`)).json;
  const verdict = id ? draftVerdict(detail) : { estado: created.ok ? 'creado sin id' : 'rechazado', cae: null, numero: null };
  const result = {
    at, attempted: true, stage: 'terminado', empresa, body, avisos, id,
    numero: verdict.numero, estado: verdict.estado, cae: verdict.cae,
    crear: { status: created.status, respuesta: created.ok ? undefined : (created.json ?? created.text) },
    aviso: verdict.estado === 'EMITIDO' ? `QUEDÓ EMITIDO (${verdict.numero}, CAE ${verdict.cae}): hay que hacer la nota de crédito en Contabilium.` : undefined,
  };
  if (store && lockKey) await store.upsert('crm_system_status', [{ key: lockKey, ok: verdict.estado.startsWith('borrador'), last_run_at: at, detail: result }]);
  if (!id) return { ...result, error: `Contabilium no creó el borrador (HTTP ${created.status}).` };
  return result;
}
