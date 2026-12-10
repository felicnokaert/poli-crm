// 10/12 (Felipe): Abigail (MAS TIN, externa) solo necesita ver los PEDIDOS POR SALIR: cliente, si retira o con qué
// expreso, y qué lleva. Un pedido «está para salir» apenas se factura en POLIOCHO 0003 (FC o COT). Las facturas anuladas
// con una nota de crédito (cliente que al final no lo lleva) no aparecen. Ella marca «Sale» (con día), «No sale» o
// «Salió», con una nota. No ve remitos, LP, precios ni nada interno.
// Estado en crm_system_status 'mastin-salidas' (detail.estados = { idFactura: { estado, fecha, nota, at } }).
import { sinAnuladas } from '../src/mastin-docs.mjs';

export const SALIDAS_KEY = 'mastin-salidas';
export const ESTADOS_SALIDA = ['pendiente', 'sale', 'no-sale', 'salio'];
const DIAS = 30;
const DIAS_SALIERON = 10;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const texto = (v, max) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
const soloDigitos = (v) => String(v || '').replace(/\D/g, '');

/** Qué lleva, sin precios: «440 kg SP-618 · 250 kg ISOPMTAM». Agrupa por código y respeta las NC de la misma factura. */
export function productosTexto(items = []) {
  const suma = new Map();
  for (const it of items || []) {
    const cant = (Number(it.cantidad) || 0) * (Number(it.signo ?? 1) || 1);
    if (!cant) continue;
    const cod = String(it.codigo || it.nombre || '').trim();
    if (!cod || /impuesto|flete|envio|envío/i.test(`${it.codigo} ${it.nombre}`)) continue;
    suma.set(cod, (suma.get(cod) || 0) + cant);
  }
  return [...suma].filter(([, kg]) => kg > 0).map(([cod, kg]) => `${Math.round(kg).toLocaleString('es-AR')} kg ${cod}`).join(' · ');
}

/** Cómo se entrega: lo cargado en el pedido de la app, si no el último expreso del cliente, si no «a confirmar». */
export function entregaDe({ pedido = null, expreso = '' } = {}) {
  if (pedido?.entrega === 'retira') return { tipo: 'retira', texto: 'Retira el cliente en MAS TIN' };
  const exp = texto(pedido?.expreso || expreso, 120);
  if (exp) return { tipo: 'expreso', texto: `Expreso ${exp}`, desdePedido: Boolean(pedido?.expreso) };
  return { tipo: 'confirmar', texto: 'A confirmar: ¿retira o expreso?' };
}

/**
 * Arma la lista de Abigail. facturas: FC y COT 0003 ya sin anuladas. items: Map id → renglones. clientes: Map
 * cliente_id → { cuit, ciudad, provincia }. pedidos: mastin_pedidos vinculados. memoria: Map cuit → último expreso.
 */
export function armarSalidas({ facturas = [], items = new Map(), clientes = new Map(), pedidos = [], memoria = new Map(), estados = {}, hoy = '' } = {}) {
  const porFactura = new Map();
  for (const p of pedidos || []) {
    if (p.factura_id) porFactura.set(String(p.factura_id), p);
    if (p.factura_numero) porFactura.set(String(p.factura_numero), p);
  }
  const limite = hoy ? new Date(Date.parse(`${hoy}T12:00:00Z`) - DIAS_SALIERON * 86400000).toISOString().slice(0, 10) : '';
  return (facturas || []).map((f) => {
    const id = String(f.id);
    const cli = clientes.get(String(f.cliente_id)) || {};
    const pedido = porFactura.get(id) || porFactura.get(String(f.numero)) || null;
    const cuit = soloDigitos(pedido?.cliente_cuit || cli.cuit);
    const e = estados[id] || {};
    const estado = ESTADOS_SALIDA.includes(e.estado) ? e.estado : 'pendiente';
    const localidad = [cli.ciudad, cli.provincia].map((x) => texto(x, 60)).filter(Boolean).join(', ');
    return {
      id,
      fecha: String(f.fecha || '').slice(0, 10),
      cliente: texto(pedido?.cliente_nombre || f.cliente, 120) || 'Sin cliente',
      localidad: texto(pedido?.destino === 'otro' ? pedido?.destino_texto : '', 120) || localidad,
      productos: productosTexto(items.get(id) || []),
      entrega: entregaDe({ pedido, expreso: memoria.get(cuit) || '' }),
      estado,
      fecha_salida: FECHA.test(String(e.fecha || '')) ? e.fecha : null,
      nota: texto(e.nota, 300),
      actualizado: e.at || null,
    };
  }).filter((s) => s.estado !== 'salio' || !limite || String(s.actualizado || '').slice(0, 10) >= limite)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Valida lo que manda Abigail. Devuelve { id, cambio } o { error }. */
export function limpiarSalida(body = {}, hoy = '') {
  const id = String(body.id || '').trim();
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return { error: 'Pedido inválido.' };
  const estado = String(body.estado || '');
  if (!ESTADOS_SALIDA.includes(estado)) return { error: 'Elegí cómo está el pedido.' };
  const fecha = body.fecha ? String(body.fecha) : '';
  if (fecha && !FECHA.test(fecha)) return { error: 'La fecha no es válida.' };
  if (estado === 'sale' && !fecha) return { error: 'Poné el día en que sale.' };
  if (estado === 'sale' && hoy && fecha < hoy) return { error: 'El día de salida no puede ser antes de hoy.' };
  return { id, cambio: { estado, fecha: estado === 'sale' ? fecha : (estado === 'salio' ? (fecha || hoy || null) : null), nota: texto(body.nota, 300) } };
}

const hoyAr = (now) => new Date(now() - 3 * 3600000).toISOString().slice(0, 10);

async function leerEstados(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${SALIDAS_KEY}`).catch(() => []);
  const d = rows?.[0]?.detail;
  return d && typeof d.estados === 'object' && d.estados ? d.estados : {};
}

/** Lista para el link de Abigail. */
export async function leerSalidas(store, now = Date.now) {
  const desde = new Date(now() - DIAS * 86400000).toISOString().slice(0, 10);
  const [fcs, cots, ncs, estados] = await Promise.all([
    store.select(`contabilium_comprobantes?select=id,tipo,numero,fecha,cliente,cliente_id,neto&company=eq.POLIOCHO&numero=like.0003-*&tipo=like.FC*&fecha=gte.${desde}&order=fecha.asc&limit=300`),
    store.select(`contabilium_comprobantes?select=id,tipo,numero,fecha,cliente,cliente_id,neto&company=eq.POLIOCHO&numero=like.0003-*&tipo=eq.COT&fecha=gte.${desde}&order=fecha.asc&limit=100`).catch(() => []),
    store.select(`contabilium_comprobantes?select=id,neto,asoc:raw->>IdComprobanteAsociado&company=eq.POLIOCHO&numero=like.0003-*&tipo=like.NC*&fecha=gte.${desde}`).catch(() => []),
    leerEstados(store),
  ]);
  const facturas = sinAnuladas([...(fcs || []), ...(cots || [])], ncs || []);
  const items = new Map();
  const clientes = new Map();
  const ids = facturas.map((f) => String(f.id));
  for (let i = 0; i < ids.length; i += 80) {
    const parte = facturas.slice(i, i + 80);
    const cids = [...new Set(parte.map((f) => f.cliente_id).filter(Boolean))].map(encodeURIComponent);
    const [its, cls] = await Promise.all([
      store.select(`contabilium_items?select=comprobante_id,codigo,nombre,cantidad,signo&company=eq.POLIOCHO&comprobante_id=in.(${parte.map((f) => encodeURIComponent(f.id)).join(',')})`).catch(() => []),
      cids.length ? store.select(`contabilium_clientes?select=id,cuit,ciudad,provincia&company=eq.POLIOCHO&id=in.(${cids.join(',')})`).catch(() => []) : [],
    ]);
    for (const it of its || []) { const k = String(it.comprobante_id); if (!items.has(k)) items.set(k, []); items.get(k).push(it); }
    for (const c of cls || []) clientes.set(String(c.id), c);
  }
  const pedidos = ids.length
    ? await store.select(`mastin_pedidos?select=factura_id,factura_numero,cliente_nombre,cliente_cuit,entrega,expreso,destino,destino_texto&factura_id=in.(${ids.map(encodeURIComponent).join(',')})`).catch(() => [])
    : [];
  const cuits = [...new Set([...clientes.values()].map((c) => soloDigitos(c.cuit)).filter((c) => c.length === 11))];
  const memoria = new Map();
  if (cuits.length) {
    const mem = await store.select(`contact_memory?select=entity_key,value,last_used&kind=eq.expreso&removed_at=is.null&entity_key=in.(${cuits.map((c) => `cuit:${c}`).join(',')})&order=last_used.desc`).catch(() => []);
    for (const m of mem || []) { const c = String(m.entity_key).replace(/^cuit:/, ''); if (!memoria.has(c)) memoria.set(c, m.value); }
  }
  return armarSalidas({ facturas, items, clientes, pedidos, memoria, estados, hoy: hoyAr(now) });
}

/** Guarda lo que marca Abigail. Devuelve { status, body }. */
export async function guardarSalida(store, body = {}, now = Date.now) {
  const hoy = hoyAr(now);
  const { id, cambio, error } = limpiarSalida(body, hoy);
  if (error) return { status: 400, body: { ok: false, error } };
  const estados = await leerEstados(store);
  const at = new Date(now()).toISOString();
  estados[id] = { ...cambio, at };
  // Se guardan solo los últimos 400 para que no crezca sin fin.
  const recortado = Object.fromEntries(Object.entries(estados).sort((a, b) => String(b[1].at).localeCompare(String(a[1].at))).slice(0, 400));
  await store.upsert('crm_system_status', [{ key: SALIDAS_KEY, ok: true, last_run_at: at, detail: { estados: recortado } }]);
  return { status: 200, body: { ok: true, id, ...recortado[id] } };
}
