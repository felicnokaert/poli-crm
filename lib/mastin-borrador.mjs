// 10/12 MAS TIN: «Generar borrador» en Contabilium desde el link de Nicolás (pedido «para facturar»).
// Usa crearBorradorContabilium (lib/contabilium-borrador.mjs): POLIOCHO, punto de venta 0003, cuenta corriente,
// en dólares al billete BNA del día y con el vendedor del pedido. NUNCA emite: Nicolás revisa y emite en Contabilium.
// Reglas:
// - el pedido no trae precios: el precio es el de LISTA = el precio por kilo que más se repite en las facturas 0003
//   de los últimos 30 días (el neto ya viene con la bonificación aplicada, así que lo más repetido es la lista);
//   Nicolás lo ve antes de crear y puede corregirlo;
// - el descuento del pedido va como Bonificación de cada renglón;
// - el cliente tiene que existir en POLIOCHO (por ficha o por CUIT); FCA si es Responsable Inscripto, si no FCB;
// - candado `mastin:<número>`: un doble toque no crea dos borradores.
import { crearBorradorContabilium, VENDEDORES } from './contabilium-borrador.mjs';
import { companyCredentials } from './contabilium.mjs';
import { contabiliumToken } from './contabilium-items.mjs';
import { fetchBnaRate } from './bna-dollar.mjs';

export const EMPRESA = 'POLIOCHO';
export const PUNTO_VENTA = '0003';
const PV_ID = '76501';
export const IVA = 21;
const VENDEDOR_IDS = new Set(Object.values(VENDEDORES).map(String));

const redondear = (n, d = 2) => Math.round(Number(n) * 10 ** d) / 10 ** d;
const soloDigitos = (s) => String(s || '').replace(/\D/g, '');

/** Precio de lista por código: el precio por kilo en USD que más se repite (empate: el más alto). */
export function preciosDeLista(filas = []) {
  const cuenta = new Map();
  for (const f of filas) {
    const cant = Number(f?.cantidad); const neto = Number(f?.neto_usd);
    if (!(cant > 0) || !(neto > 0) || !f?.codigo) continue;
    const codigo = String(f.codigo).trim().toUpperCase();
    const pu = redondear(neto / cant).toFixed(2);
    const m = cuenta.get(codigo) || new Map();
    m.set(pu, (m.get(pu) || 0) + 1);
    cuenta.set(codigo, m);
  }
  const out = {};
  for (const [codigo, m] of cuenta) {
    const [pu, veces] = [...m.entries()].sort((a, b) => b[1] - a[1] || Number(b[0]) - Number(a[0]))[0];
    out[codigo] = { precio: Number(pu), veces };
  }
  return out;
}

/** FCA para Responsable Inscripto; el resto FCB. */
export function tipoFcPara(condicionIva = '') {
  const c = String(condicionIva || '').trim().toUpperCase();
  return c === 'RI' || c.startsWith('RESPONSABLE INSCRIPTO') ? 'FCA' : 'FCB';
}

/** Precios corregidos por Nicolás: { CODIGO: número > 0 } (máx. 20). */
export function limpiarPrecios(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw).slice(0, 20)) {
    const codigo = String(k).trim().toUpperCase();
    const n = Number(String(v).replace(',', '.'));
    if (/^[A-Z0-9._-]{1,30}$/.test(codigo) && n > 0 && n < 1000) out[codigo] = redondear(n, 4);
  }
  return out;
}

/** Arma lo que se le muestra a Nicolás y lo que se manda a Contabilium. Puro. */
export function armarBorradorMastin(pedido, { lista = {}, precios = {}, cliente = null, tc = null } = {}) {
  const errores = []; const avisos = [];
  const descuento = Math.min(Math.max(Number(pedido?.descuento) || 0, 0), 100);
  const renglones = (Array.isArray(pedido?.renglones) ? pedido.renglones : [])
    .filter((r) => Number(r?.kg) > 0)
    .map((r) => {
      const codigo = String(r.codigo || '').trim().toUpperCase();
      const propio = precios[codigo];
      const deLista = lista[codigo]?.precio ?? null;
      const precio = propio ?? deLista;
      if (!codigo) errores.push(`«${r.nombre || 'renglón'}» no tiene código de Contabilium.`);
      else if (!(precio > 0)) errores.push(`No tengo precio de lista de ${codigo}: escribilo.`);
      const kg = Number(r.kg);
      const subtotal = precio > 0 ? redondear(kg * precio * (1 - descuento / 100)) : null;
      return { codigo, nombre: String(r.nombre || codigo), kg, precio: precio > 0 ? precio : null, origen: propio != null ? 'corregido' : deLista != null ? 'lista' : 'falta', bonificacion: descuento, iva: IVA, subtotal };
    });
  if (!renglones.length) errores.push('El pedido no tiene productos con kilos.');
  if (!cliente?.id) errores.push('El cliente no está dado de alta en Poliocho en Contabilium (busqué por la ficha y por el CUIT). Dalo de alta allá y volvé a tocar.');
  if (!(Number(tc) > 1)) errores.push('No pude leer el dólar BNA de hoy. Probá de nuevo en un rato.');
  const vendedor = VENDEDOR_IDS.has(String(pedido?.vendedor_id || '')) ? Number(pedido.vendedor_id) : null;
  if (!vendedor) avisos.push(`No conozco el vendedor «${pedido?.vendedor_nombre || 'sin nombre'}» en Contabilium: el borrador sale sin vendedor, cargalo vos.`);
  const neto = redondear(renglones.reduce((a, r) => a + (r.subtotal || 0), 0));
  return {
    errores, avisos, renglones, descuento, vendedor,
    cliente: cliente ? { id: cliente.id, nombre: cliente.razon_social || '', condicionIva: cliente.condicionIva || '' } : null,
    tipoFc: tipoFcPara(cliente?.condicionIva), tc: Number(tc) || null,
    neto, total: redondear(neto * (1 + IVA / 100)),
  };
}

/** Lee la lista de precios (30 días de facturas 0003) y el cliente de POLIOCHO. */
export async function datosBorrador(store, pedido, now = Date.now) {
  const desde = new Date(now() - 30 * 86400000).toISOString().slice(0, 10);
  const codigos = [...new Set((pedido.renglones || []).map((r) => String(r?.codigo || '').trim()).filter((c) => /^[A-Za-z0-9._-]{1,30}$/.test(c)))];
  const [comprobantes, items] = await Promise.all([
    store.select(`contabilium_comprobantes?select=id&company=eq.${EMPRESA}&pv=eq.${PV_ID}&tipo=like.FC*&fecha=gte.${desde}&limit=2000`),
    codigos.length ? store.select(`contabilium_items?select=comprobante_id,codigo,cantidad,neto_usd&company=eq.${EMPRESA}&tipo=like.FC*&fecha=gte.${desde}&codigo=in.(${codigos.map(encodeURIComponent).join(',')})&limit=5000`) : [],
  ]);
  const ids = new Set((comprobantes || []).map((c) => String(c.id)));
  const lista = preciosDeLista((items || []).filter((i) => ids.has(String(i.comprobante_id))));
  let cliente = null;
  const [empresa, id] = String(pedido.cliente_ficha || '').split(':');
  const sel = 'select=id,razon_social,cuit,raw';
  if (empresa === EMPRESA && /^\d+$/.test(id || '')) cliente = (await store.select(`contabilium_clientes?${sel}&company=eq.${EMPRESA}&id=eq.${id}&limit=1`))[0] || null;
  const cuit = soloDigitos(pedido.cliente_cuit);
  if (!cliente && cuit.length === 11) {
    const conGuiones = `${cuit.slice(0, 2)}-${cuit.slice(2, 10)}-${cuit.slice(10)}`;
    cliente = (await store.select(`contabilium_clientes?${sel}&company=eq.${EMPRESA}&or=(cuit.eq.${cuit},cuit.eq.${conGuiones})&limit=1`))[0] || null;
  }
  if (cliente) cliente = { id: Number(cliente.id), razon_social: cliente.razon_social, condicionIva: cliente.raw?.CondicionIva || '' };
  return { lista, cliente };
}

/** Lo ya creado para ese pedido (candado de crearBorradorContabilium), si hay. */
export async function borradorPrevio(store, numero) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${encodeURIComponent(`contabilium-borrador:mastin:${numero}`)}`).catch(() => []);
  const d = rows?.[0]?.detail;
  return d?.attempted ? { id: d.id || null, numero: d.numero || null, estado: d.estado || d.stage || '', at: d.at || null } : null;
}

/**
 * POST { numero, confirmar?, precios? }. Sin confirmar devuelve la vista previa; con confirmar crea el borrador.
 * deps para pruebas: { crear, tcHoy, credentials, token }.
 */
export async function pedidoBorrador(body, { store, environment = process.env, http = fetch, now = Date.now, deps = {} }) {
  const numero = Number(body?.numero);
  if (!Number.isInteger(numero) || numero <= 0) return { status: 400, body: { ok: false, error: 'Pedido inválido.' } };
  const [pedido] = await store.select(`mastin_pedidos?select=numero,estado,cliente_nombre,cliente_ficha,cliente_cuit,vendedor_id,vendedor_nombre,renglones,descuento&numero=eq.${numero}&limit=1`);
  if (!pedido) return { status: 404, body: { ok: false, error: 'No encontré ese pedido.' } };
  const previo = await borradorPrevio(store, numero);
  if (pedido.estado !== 'para-facturar') return { status: 409, body: { ok: false, error: 'Ese pedido ya no está para facturar.', previo } };
  const { lista, cliente } = await datosBorrador(store, pedido, now);
  const tc = await (deps.tcHoy || (() => fetchBnaRate(http)))();
  const armado = armarBorradorMastin(pedido, { lista, precios: limpiarPrecios(body?.precios), cliente, tc });
  const vista = { ...armado, pedido: numero, clienteNombre: pedido.cliente_nombre || '', previo };
  if (!body?.confirmar) return { status: 200, body: { ok: true, vista } };
  if (previo) return { status: 200, body: { ok: true, vista, creado: { ...previo, yaCreado: true } } };
  if (armado.errores.length) return { status: 400, body: { ok: false, error: armado.errores.join(' '), vista } };
  const crear = deps.crear || crearBorradorContabilium;
  const resultado = await crear({
    credentials: deps.credentials !== undefined ? deps.credentials : companyCredentials(environment, EMPRESA),
    token: deps.token || (() => contabiliumToken(environment, EMPRESA, http)),
    http, store, clave: `mastin:${numero}`, now,
    empresa: EMPRESA, puntoVenta: PUNTO_VENTA, idCliente: armado.cliente.id, tipoFc: armado.tipoFc,
    moneda: 'USD', tipoDeCambio: armado.tc, idVendedor: armado.vendedor,
    renglones: armado.renglones.map((r) => ({ codigo: r.codigo, cantidad: r.kg, precio: r.precio, iva: r.iva, bonificacion: r.bonificacion })),
    observaciones: `Pedido MAS TIN #${numero}`, refExterna: `MASTIN-${numero}`,
  });
  if (resultado?.error) return { status: 502, body: { ok: false, error: resultado.error, vista } };
  return { status: 200, body: { ok: true, vista, creado: { id: resultado.id, numero: resultado.numero, estado: resultado.estado, aviso: resultado.aviso, avisos: resultado.avisos, yaCreado: !!resultado.yaCreado } } };
}
