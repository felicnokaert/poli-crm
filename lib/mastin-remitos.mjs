// 7/12 (Felipe): remitos «por cuenta y orden de MAS-TIN». Nosotros los subimos en Entregas → MAS TIN y Abigail
// (MAS TIN, otra empresa) marca el estado y la fecha estimada de salida desde un LINK propio, sin usuario ni acceso a
// la app (public/mastin/). Nicolás no ve nada; al cliente le avisamos nosotros.
//
// El link lleva una clave larga en el # de la dirección (no viaja en los registros ni en el «Referer»). La base guarda
// solo el SHA-256 de la clave (crm_system_status key `mastin-link`): si se corta o se crea otra, la vieja deja de andar.
// Con la clave, el servidor (clave de servicio) SOLO lee mastin_remitos y cambia estado / fecha / nota. Nada más.
//
//  - Público: /api/mastin/<ruta> → /api/admin-users?mastin=<ruta> (vercel.json), clave en X-Mastin-Key.
//      GET  lista   → { ok, remitos: [...] } (últimos 90 días, sin archivados; PDF con link firmado de 10 min)
//      POST estado  { id, estado, fecha_estimada, nota } → { ok, remito }
//  - Interno (action 'mastin', sesión): op 'link-estado' (oficina) · 'link-nuevo' y 'link-cortar' (administradores).
import { createHash, randomBytes } from 'node:crypto';
import { serviceHeaders } from './corporate-auth.mjs';
import { db } from './mercadolibre.mjs';
import { mastinMailOp } from './mastin-mail.mjs';
import { pedidoBorrador } from './mastin-borrador.mjs';
import { dollarRange } from './bna-dollar.mjs';
import { armarLp, facturasSinLp, sinAnuladas, limpiarTalonario, listaRendicion, numerosUsados, proximoNumero, renglonesFactura, talonarioDe, estadoTalonario, numeroFueraDeRango } from '../src/mastin-docs.mjs';
import { PRODUCTOS_KEY, productosConfig } from '../src/mastin-pedidos.mjs';
import { anuladoInfo, sistemasVisibles } from '../src/mastin-anular.mjs';

export const LINK_KEY = 'mastin-link';
// 9/12: segundo link, de Nicolás (factura en Contabilium POLIOCHO 0003). Solo LEE los pedidos de MAS TIN.
export const LINKS = { abigail: 'mastin-link', nicolas: 'mastin-link-nicolas' };
export const quienDe = (valor) => (valor === 'nicolas' ? 'nicolas' : 'abigail');
export const BUCKET = 'mastin-remitos';
export const ESTADOS = ['pendiente', 'preparacion', 'sale', 'salio'];
export const NO_SALE = 'no-sale';
export const MARCA_NO_SALE = 'NO SALE';
const esNoSale = (row) => row.estado === 'pendiente' && String(row.nota_mastin || '').startsWith(MARCA_NO_SALE);
/** Cómo se entrega, en limpio: retira en MAS TIN, expreso o a confirmar. */
export function entregaRemito(transporte = '', pedido = null) {
  const t = String(transporte || '').trim();
  if (/retira/i.test(t) || (!t && pedido?.entrega === 'retira')) return { tipo: 'retira', texto: 'Retira el cliente en MAS TIN' };
  const exp = t || String(pedido?.expreso || '').trim();
  if (exp) return { tipo: 'expreso', texto: /^expreso/i.test(exp) ? exp : `Expreso ${exp}` };
  return { tipo: 'confirmar', texto: 'A confirmar: ¿retira o expreso?' };
}
export const ESTADO_TEXTO = { pendiente: 'Pendiente', preparacion: 'En preparación', sale: 'Sale el día', salio: 'Salió' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLAVE = /^[A-Za-z0-9_-]{32,80}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RATE_LIMIT = 90; // pedidos por minuto
const hits = { bucket: 0, count: 0 };

export const DOCS_KEY = 'mastin-docs';
const NUMERO = /^\d{4}-\d{8}$/;

/**
 * Junta lo guardado de remito/LP con lo nuevo, validando. body: { tipo: 'remito'|'lp', numero?, talonario?, precios?,
 * lp? }. talonario y precios: solo administradores (admin). lp: registro de una LP armada { numero, fecha, facturas:
 * [{ id, numero, cliente }], pdf_path } (así se sabe qué facturas ya están en una LP).
 */
const FACTURA_0003 = /^0003-\d{8}$/;
// 12/12: «Ya lo hice a mano» también para una COT (en la lista de remitos va como «COT 0003-00000945»).
const COMPROBANTE_0003 = /^(COT )?0003-\d{8}$/;

export function mezclarDocs(actual = {}, body = {}, por = '', { admin = false } = {}) {
  const tipo = body.tipo === 'lp' ? 'lp' : body.tipo === 'remito' ? 'remito' : '';
  if (!tipo) return { error: 'Tipo inválido.' };
  const out = { ...actual, [tipo]: { ...(actual[tipo] || {}) } };
  const ahora = new Date().toISOString();
  if (body.numero !== undefined) {
    if (!NUMERO.test(String(body.numero))) return { error: 'El número tiene que ser como 0002-00001461.' };
    // 11/12: el último usado es el MAYOR (si se usó uno salteado hacia atrás, la numeración no vuelve para atrás).
    const numero = String(body.numero);
    if (!out[tipo].ultimo || out[tipo].ultimo < numero) { out[tipo].ultimo = numero; out[tipo].ultimo_at = ahora; out[tipo].ultimo_por = por; }
  }
  // 11/12 (Felipe): «hicimos uno a mano» → quien usa el módulo (no solo administradores) dice cuál fue el último usado y
  // la app sigue desde ahí. Tiene que estar dentro del talonario impreso.
  if (body.ultimoManual !== undefined) {
    const numero = String(body.ultimoManual || '').trim();
    if (!NUMERO.test(numero)) return { error: 'El último número usado va como 0002-00001472.' };
    const rango = numeroFueraDeRango(numero, talonarioDe(actual, tipo));
    if (rango) return { error: rango };
    out[tipo].ultimo = numero; out[tipo].ultimo_at = ahora; out[tipo].ultimo_por = por; out[tipo].ultimo_manual = true;
  }
  if (body.talonario) {
    if (!admin) return { error: 'Solo un administrador cambia los datos del talonario.' };
    const { talonario, error } = limpiarTalonario(body.talonario);
    if (error) return { error };
    out[tipo].talonario = { ...talonario, por, at: ahora };
    if (body.talonario.ultimo !== undefined && String(body.talonario.ultimo).trim()) {
      if (!NUMERO.test(String(body.talonario.ultimo).trim())) return { error: 'El último número usado va como 0002-00001460.' };
      out[tipo].ultimo = String(body.talonario.ultimo).trim();
      out[tipo].ultimo_at = ahora;
    }
  }
  if (body.precios && tipo === 'lp') {
    if (!admin) return { error: 'Solo un administrador cambia la lista de precios de rendición.' };
    const precios = {};
    for (const [k, v] of Object.entries(body.precios)) {
      const n = Number(v);
      if (!/^[A-Z0-9-]{2,20}$/.test(k) || !(n > 0 && n < 100)) return { error: `Precio inválido para ${k}.` };
      precios[k] = n;
    }
    out.lp.precios = precios;
  }
  if (body.lp && tipo === 'lp') {
    const numero = String(body.lp.numero || '');
    if (!NUMERO.test(numero)) return { error: 'El número de LP tiene que ser como 0002-00001211.' };
    const facturas = (Array.isArray(body.lp.facturas) ? body.lp.facturas : []).slice(0, 20).map((f) => ({ id: String(f?.id ?? '').slice(0, 40), numero: String(f?.numero || '').slice(0, 30), cliente: String(f?.cliente || '').slice(0, 120) })).filter((f) => f.id || f.numero);
    if (!facturas.length) return { error: 'La LP no tiene facturas.' };
    const lps = (Array.isArray(actual.lps) ? actual.lps : []).filter((l) => l.numero !== numero);
    const pdf = /^generados\/[A-Za-z0-9._-]{1,140}$/.test(String(body.lp.pdf_path || '')) ? body.lp.pdf_path : null;
    const dif = (Array.isArray(body.lp.dif) ? body.lp.dif : []).map((n) => String(n || '').slice(0, 200)).filter(Boolean).slice(0, 12);
    out.lps = [{ numero, fecha: /^\d{4}-\d{2}-\d{2}$/.test(String(body.lp.fecha || '')) ? body.lp.fecha : ahora.slice(0, 10), facturas, pdf_path: pdf, por, at: ahora, ...(dif.length ? { dif } : {}) }, ...lps].slice(0, 300);
    if (!out.lp.ultimo || out.lp.ultimo < numero) { out.lp.ultimo = numero; out.lp.ultimo_at = ahora; }
  }
  // 10/12: «Ya lo hice a mano» (remito o LP hecho en la planilla) por factura, y corte (solo administrador).
  if (body.papel) {
    const numero = String(body.papel.numero || '').trim();
    if (!COMPROBANTE_0003.test(numero)) return { error: 'La factura va como 0003-00001877.' };
    const lista = (Array.isArray(out[tipo].papel) ? out[tipo].papel : []).filter((n) => n !== numero);
    out[tipo].papel = body.papel.hecho === false ? lista : [numero, ...lista].slice(0, 500);
  }
  if (body.papelHasta !== undefined) {
    if (!admin) return { error: 'Solo un administrador cambia el corte de lo hecho en papel.' };
    const hasta = String(body.papelHasta || '').trim();
    if (hasta && !FACTURA_0003.test(hasta)) return { error: 'El corte va como 0003-00001877.' };
    out[tipo].papelHasta = hasta || null;
  }
  out.por = por; out.at = ahora;
  return { detail: out };
}

// 9/12: productos de MAS TIN editables por administradores (crm_system_status 'mastin-productos').
export function limpiarProductos(body = {}) {
  const productos = Array.isArray(body.productos) ? body.productos : [];
  if (!productos.length || productos.length > 60) return { error: 'Tiene que haber de 1 a 60 productos.' };
  const cfg = productosConfig({ productos, sistemas: Array.isArray(body.sistemas) ? body.sistemas : [] });
  if (cfg.productos.length !== productos.length) return { error: 'Revisá los productos: cada uno con código (letras, números y guiones), sin repetir, y kilos por tambor.' };
  return { detail: { productos: cfg.productos, sistemas: cfg.sistemas } };
}

export const hashClave = (clave) => createHash('sha256').update(String(clave)).digest('hex');
export const nuevaClave = (bytes = randomBytes) => bytes(30).toString('base64url');

export function limitado(now = Date.now()) {
  const bucket = Math.floor(now / 60000);
  if (hits.bucket !== bucket) { hits.bucket = bucket; hits.count = 0; }
  hits.count += 1;
  return hits.count > RATE_LIMIT;
}

/** Compara la clave recibida con el hash guardado (sin cortar antes por el largo del texto). */
export function claveValida(clave, link) {
  if (!link?.hash || link.activo === false) return false;
  if (!CLAVE.test(String(clave || ''))) return false;
  const a = Buffer.from(hashClave(clave), 'hex');
  const b = Buffer.from(String(link.hash), 'hex');
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Valida lo que manda Abigail. Devuelve { cambios } o { error }. */
export function limpiarCambio(body = {}, today = new Date().toISOString().slice(0, 10)) {
  const id = String(body.id || '');
  if (!UUID.test(id)) return { error: 'Remito inválido.' };
  const pedido = String(body.estado || '');
  // «No sale» no es una columna aparte: se guarda como pendiente con la nota marcada (sin migración).
  const noSale = pedido === NO_SALE;
  const estado = noSale ? 'pendiente' : pedido;
  if (!ESTADOS.includes(estado)) return { error: 'Estado inválido.' };
  const fecha = body.fecha_estimada ? String(body.fecha_estimada) : '';
  if (fecha && !FECHA.test(fecha)) return { error: 'La fecha no es válida.' };
  if (fecha && fecha < '2026-01-01') return { error: 'La fecha no es válida.' };
  if (estado === 'sale' && !fecha) return { error: 'Poné el día en que sale.' };
  if (estado === 'sale' && fecha < today) return { error: 'El día de salida no puede ser antes de hoy.' };
  const nota = String(body.nota ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 300);
  const notaFinal = noSale ? `${MARCA_NO_SALE}${nota ? ` · ${nota}` : ''}`.slice(0, 300) : nota;
  return {
    id,
    cambios: {
      estado,
      fecha_estimada: noSale ? null : (fecha || null),
      nota_mastin: notaFinal,
      mastin_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    today,
  };
}

const COLUMNAS_PEDIDO = 'id,numero,created_at,devolucion_pedida_at,devolucion_motivo,vendedor_nombre,cliente_nombre,cliente_cuit,renglones,descuento,destino,destino_texto,entrega,expreso,mail,nota,estado,factura_numero,factura_fecha,vinculado_por';

/**
 * 9/12 (Felipe): Nicolás devuelve el pedido al comercial (para que lo edite) o lo edita él mismo antes de facturar.
 * Solo pedidos «para facturar». Editar: expreso, mail, nota, descuento y tambores de los productos que ya tiene
 * (los kilos por tambor salen del mismo renglón). Devuelve { cambios } o { error }.
 */
export function limpiarCambioPedido(body = {}, actual = {}) {
  const numero = Number(body.numero);
  if (!Number.isInteger(numero) || numero <= 0) return { error: 'Pedido inválido.' };
  const ahora = new Date().toISOString();
  if (body.accion === 'devolver') return { numero, cambios: { estado: 'devuelto', devuelto_at: ahora, updated_at: ahora } };
  if (body.accion !== 'editar') return { error: 'Acción inválida.' };
  const texto = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
  const cambios = { editado_at: ahora, editado_por: 'Nicolás (link)', updated_at: ahora };
  if (body.expreso !== undefined) cambios.expreso = texto(body.expreso, 120);
  if (body.nota !== undefined) cambios.nota = texto(body.nota, 300);
  if (body.mail !== undefined) {
    const mail = texto(body.mail, 160).toLowerCase();
    if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return { error: 'El mail no es válido.' };
    cambios.mail = mail;
  }
  if (body.descuento !== undefined) {
    const d = Number(body.descuento);
    if (!Number.isFinite(d) || d < 0 || d > 50) return { error: 'El descuento tiene que ser de 0 a 50 %.' };
    cambios.descuento = d;
  }
  if (Array.isArray(body.tambores)) {
    const pedidos = new Map(body.tambores.map((t) => [String(t?.codigo || ''), Math.floor(Number(t?.tambores))]));
    const renglones = [];
    for (const r of Array.isArray(actual.renglones) ? actual.renglones : []) {
      const porTambor = Number(r.tambores) > 0 ? Number(r.kg) / Number(r.tambores) : 0;
      const n = pedidos.has(r.codigo) ? pedidos.get(r.codigo) : Number(r.tambores);
      if (!Number.isInteger(n) || n < 0 || n > 200) return { error: 'Cantidad de tambores inválida.' };
      if (!porTambor) { renglones.push(r); continue; }
      if (n > 0) renglones.push({ ...r, tambores: n, kg: Math.round(n * porTambor * 100) / 100, origen: `${n} tambor${n === 1 ? '' : 'es'}` });
    }
    if (!renglones.length) return { error: 'El pedido tiene que llevar al menos un tambor.' };
    cambios.renglones = renglones;
  }
  return { numero, cambios };
}

/** Lo que ve Nicolás de cada pedido: lo necesario para facturar (sin ids internos ni quién lo cargó). */
export function paraNicolas(row) {
  const renglones = (Array.isArray(row.renglones) ? row.renglones : []).map((r) => ({
    nombre: String(r?.nombre || r?.codigo || ''), codigo: String(r?.codigo || ''), kg: Number(r?.kg) || 0, tambores: Number(r?.tambores) || 0,
  }));
  const devolver = row.devolucion_pedida_at ? { pedida: row.devolucion_pedida_at, motivo: row.devolucion_motivo || '' } : null;
  return {
    numero: row.numero ?? null,
    fecha: row.created_at || null,
    devolver,
    expreso: row.expreso || '',
    entrega_tipo: row.entrega === 'retira' ? 'retira' : 'expreso',
    vendedor: row.vendedor_nombre || '',
    cliente: row.cliente_nombre || '',
    cuit: row.cliente_cuit || '',
    renglones,
    descuento: Number(row.descuento) || 0,
    destino: row.destino === 'otro' ? (row.destino_texto || 'Otro') : row.destino === 'villa-dominico' ? 'Villa Domínico' : 'Al cliente',
    entrega: row.entrega === 'retira' ? 'Retira el cliente' : (row.expreso ? `Expreso ${row.expreso}` : 'Expreso a confirmar'),
    mail: row.mail || '',
    nota: row.nota || '',
    estado: row.estado === 'facturado' ? 'facturado' : 'para-facturar',
    factura: row.factura_numero || '',
    automatico: row.vinculado_por === 'automático',
    factura_fecha: row.factura_fecha || null,
  };
}

const COLUMNAS = 'id,numero,fecha,cliente,localidad,transporte,sistemas,pdf_path,estado,fecha_estimada,nota_mastin,mastin_at,created_at';

/** Lo que ve Abigail: sin quién lo cargó ni datos internos. */
export function paraMastin(row, pdfUrl = null, pedido = null) {
  // 11/12: un remito ANULADO se le sigue mostrando a Abigail, como anulado (no desaparece) y sin poder cambiarlo.
  const anulado = anuladoInfo(row);
  if (anulado) {
    return {
      id: row.id, numero: row.numero || '', fecha: row.fecha || null, cliente: row.cliente || '', localidad: row.localidad || '',
      transporte: row.transporte || '', sistemas: sistemasVisibles(row), entrega: entregaRemito(row.transporte, pedido),
      estado: 'anulado', anulado: { motivo: anulado.motivo || '', at: anulado.at || null }, fecha_estimada: null, nota: '', actualizado: anulado.at || null, pdf: pdfUrl,
    };
  }
  const noSale = esNoSale(row);
  return {
    id: row.id,
    numero: row.numero || '',
    fecha: row.fecha || null,
    cliente: row.cliente || '',
    localidad: row.localidad || '',
    transporte: row.transporte || '',
    sistemas: row.sistemas || '',
    entrega: entregaRemito(row.transporte, pedido),
    estado: noSale ? NO_SALE : (ESTADOS.includes(row.estado) ? row.estado : 'pendiente'),
    fecha_estimada: row.fecha_estimada || null,
    nota: noSale ? String(row.nota_mastin || '').slice(MARCA_NO_SALE.length).replace(/^\s*·\s*/, '') : (row.nota_mastin || ''),
    actualizado: row.mastin_at || null,
    pdf: pdfUrl,
  };
}

async function leerLink(store, quien = 'abigail') {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${LINKS[quienDe(quien)]}`).catch(() => []);
  return rows?.[0]?.detail || null;
}

async function firmar(environment, http, path) {
  if (!path) return null;
  try {
    const encoded = String(path).split('/').map(encodeURIComponent).join('/');
    const res = await http(`${environment.SUPABASE_URL}/storage/v1/object/sign/${BUCKET}/${encoded}`, { method: 'POST', headers: serviceHeaders(environment, { 'Content-Type': 'application/json' }), body: JSON.stringify({ expiresIn: 600 }) });
    if (!res.ok) return null;
    const body = await res.json();
    const signed = body?.signedURL || body?.signedUrl;
    return signed ? `${environment.SUPABASE_URL}/storage/v1${signed.startsWith('/') ? '' : '/'}${signed}` : null;
  } catch {
    return null;
  }
}

function setHeaders(response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Robots-Tag', 'noindex, nofollow');
}

const limpiarMapa = (obj) => Object.fromEntries(Object.entries(obj && typeof obj === 'object' ? obj : {}).filter(([k, v]) => k.length <= 60 && Number(v) > 0 && Number(v) < 1e7).map(([k, v]) => [k, Number(v)]));

/** Facturas 0003 (POLIOCHO) con renglones y CUIT para la LP. ids: comprobantes elegidos, o null = últimos 45 días. */
export async function datosLp(store, ids = null, now = Date.now) {
  const desde = new Date(now() - 45 * 86400000).toISOString().slice(0, 10);
  const filtro = ids ? `&id=in.(${ids.map(encodeURIComponent).join(',')})` : `&fecha=gte.${desde}`;
  const [compsTodas, estado, prods, ncs] = await Promise.all([
    store.select(`contabilium_comprobantes?select=id,tipo,numero,fecha,cliente,cliente_id,neto,tc&company=eq.POLIOCHO&numero=like.0003-*&tipo=like.FC*${filtro}&order=fecha.desc&limit=200`),
    store.select(`crm_system_status?select=detail&key=eq.${DOCS_KEY}`).catch(() => []),
    store.select(`crm_system_status?select=detail&key=eq.${PRODUCTOS_KEY}`).catch(() => []),
    // 10/12: NC que anulan facturas (refacturaciones): la factura anulada no va a la lista de «sin LP».
    ids ? Promise.resolve([]) : store.select(`contabilium_comprobantes?select=id,neto,asoc:raw->>IdComprobanteAsociado&company=eq.POLIOCHO&numero=like.0003-*&tipo=like.NC*&fecha=gte.${desde}`).catch(() => []),
  ]);
  const lista = sinAnuladas(compsTodas || [], ncs || []);
  const items = new Map();
  const clientes = new Map();
  for (let i = 0; i < lista.length; i += 80) {
    const parte = lista.slice(i, i + 80);
    const [its, cls] = await Promise.all([
      store.select(`contabilium_items?select=comprobante_id,codigo,nombre,cantidad,neto,signo&company=eq.POLIOCHO&comprobante_id=in.(${parte.map((f) => encodeURIComponent(f.id)).join(',')})`),
      store.select(`contabilium_clientes?select=id,cuit&company=eq.POLIOCHO&id=in.(${[...new Set(parte.map((f) => f.cliente_id).filter(Boolean))].map(encodeURIComponent).join(',') || '0'})`).catch(() => []),
    ]);
    for (const it of its || []) { if (!items.has(String(it.comprobante_id))) items.set(String(it.comprobante_id), []); items.get(String(it.comprobante_id)).push(it); }
    for (const c of cls || []) clientes.set(String(c.id), c.cuit || '');
  }
  return {
    facturas: lista.map((f) => ({ ...f, id: String(f.id), cuit: clientes.get(String(f.cliente_id)) || '', items: items.get(String(f.id)) || [] })),
    docs: estado?.[0]?.detail || {},
    productosCfg: prods?.[0]?.detail || null,
  };
}

/** 9/12: historial del dólar DIVISA BNA (recibos.tipo_cambio, BNA_DIVISA) que cubre las fechas de las facturas. */
export async function divisasPara(facturas = [], environment = process.env, http = fetch) {
  const dias = (facturas || []).map((f) => String(f.fecha || '').slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (!dias.length) return [];
  const desde = new Date(Date.parse(`${dias[0]}T12:00:00Z`) - 10 * 86400000).toISOString().slice(0, 10);
  const { status, body } = await dollarRange(desde, dias[dias.length - 1], environment, http, 'divisa').catch(() => ({ status: 500 }));
  return status === 200 ? (body.rates || []).map((x) => ({ fecha: x.fecha, venta: x.venta })) : [];
}

/** Link de Abigail (sin sesión). */
export async function mastinPublicHandler(request, response, environment = process.env, http = fetch, now = Date.now) {
  setHeaders(response);
  const route = String(request.query?.mastin || '');
  const send = (status, body) => response.status(status).json(body);
  if (limitado(now())) return send(429, { ok: false, error: 'Demasiados pedidos. Esperá un minuto.' });
  const store = db(environment, http);
  const quien = ['pedidos', 'pedido-cambio', 'pedido-borrador', 'lp-facturas', 'lp-armar', 'lp-pdf'].includes(route) ? 'nicolas' : 'abigail';
  let link;
  try { link = await leerLink(store, quien); } catch { return send(502, { ok: false, error: 'No se pudo leer. Probá de nuevo.' }); }
  const clave = request.headers?.['x-mastin-key'] || '';
  if (!claveValida(clave, link)) return send(401, { ok: false, error: 'Este link no es válido o fue cortado. Pedile uno nuevo a Poliplast.' });
  try {
    if (route === 'pedidos' && request.method === 'GET') {
      // Para facturar (todos) y lo facturado en los últimos 14 días. Los cancelados no se muestran.
      const desde = new Date(now() - 14 * 86400000).toISOString();
      const [abiertos, hechos] = await Promise.all([
        store.select(`mastin_pedidos?select=${COLUMNAS_PEDIDO}&estado=eq.para-facturar&order=created_at.asc&limit=200`),
        store.select(`mastin_pedidos?select=${COLUMNAS_PEDIDO}&estado=eq.facturado&factura_at=gte.${encodeURIComponent(desde)}&order=factura_at.desc&limit=100`),
      ]);
      return send(200, { ok: true, pedidos: [...abiertos, ...hechos].map(paraNicolas) });
    }
    if (route === 'pedido-cambio' && request.method === 'POST') {
      const body = typeof request.body === 'string' ? JSON.parse(request.body || '{}') : (request.body || {});
      const numero = Number(body.numero);
      if (!Number.isInteger(numero) || numero <= 0) return send(400, { ok: false, error: 'Pedido inválido.' });
      const [actual] = await store.select(`mastin_pedidos?select=${COLUMNAS_PEDIDO}&numero=eq.${numero}&limit=1`);
      if (!actual) return send(404, { ok: false, error: 'No encontré ese pedido.' });
      if (actual.estado !== 'para-facturar') return send(409, { ok: false, error: 'Ese pedido ya no está para facturar.' });
      const { cambios, error } = limpiarCambioPedido(body, actual);
      if (error) return send(400, { ok: false, error });
      const res = await http(`${environment.SUPABASE_URL}/rest/v1/mastin_pedidos?numero=eq.${numero}&estado=eq.para-facturar`, {
        method: 'PATCH',
        headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'return=representation' }),
        body: JSON.stringify(cambios),
      });
      if (!res.ok) return send(502, { ok: false, error: 'No se pudo guardar. Probá de nuevo.' });
      const [row] = await res.json();
      if (!row) return send(409, { ok: false, error: 'Ese pedido ya no está para facturar.' });
      return send(200, { ok: true, pedido: paraNicolas(row) });
    }
    if (route === 'pedido-borrador' && request.method === 'POST') {
      const body = typeof request.body === 'string' ? JSON.parse(request.body || '{}') : (request.body || {});
      const out = await pedidoBorrador(body, { store, environment, http, now });
      return send(out.status, out.body);
    }
    if (route === 'lp-facturas' && request.method === 'GET') {
      const { facturas, docs } = await datosLp(store, null, now);
      const sinLp = facturasSinLp(facturas, docs.lps, docs);
      const talonario = talonarioDe(docs, 'lp');
      return send(200, {
        ok: true,
        facturas: sinLp.map((f) => ({ id: f.id, numero: f.numero, fecha: f.fecha, cliente: f.cliente, cuit: f.cuit, kg: renglonesFactura(f.items).reduce((a, r) => a + r.cantidad, 0), productos: renglonesFactura(f.items).map((r) => `${r.cantidad} kg ${r.codigo}`).join(' · ') })),
        lps: (docs.lps || []).slice(0, 12).map((l) => ({ numero: l.numero, fecha: l.fecha, clientes: (l.facturas || []).map((f) => f.cliente).filter(Boolean) })),
        siguiente: proximoNumero(talonario, numerosUsados('lp', { docs })),
        talonario: estadoTalonario(talonario, new Date(now() - 3 * 3600000).toISOString().slice(0, 10)),
      });
    }
    if ((route === 'lp-armar' || route === 'lp-pdf') && request.method === 'POST') {
      const body = typeof request.body === 'string' ? JSON.parse(request.body || '{}') : (request.body || {});
      const ids = (Array.isArray(body.facturas) ? body.facturas : []).map((x) => String(x)).filter((x) => /^[A-Za-z0-9_-]{1,40}$/.test(x)).slice(0, 12);
      if (!ids.length) return send(400, { ok: false, error: 'Elegí al menos una factura.' });
      const { facturas, docs, productosCfg } = await datosLp(store, ids, now);
      if (!facturas.length) return send(404, { ok: false, error: 'No encontré esas facturas.' });
      const numero = String(body.numero || '');
      const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(body.fecha || '')) ? body.fecha : new Date(now() - 3 * 3600000).toISOString().slice(0, 10);
      const divisas = await divisasPara(facturas, environment, http);
      const lp = armarLp(facturas, { numero, fecha, tcs: limpiarMapa(body.tcs), pu: limpiarMapa(body.pu), lista: listaRendicion(docs, productosCfg), divisas });
      const talonario = talonarioDe(docs, 'lp');
      const rango = numeroFueraDeRango(numero, talonario);
      if (route === 'lp-armar') return send(200, { ok: true, ...lp, avisos: [...lp.avisos, ...(rango ? [rango] : [])] });
      const { lpPdf } = await import('../src/mastin-docs-pdf.mjs');
      const bytes = await lpPdf(lp.doc, { talonario, modo: body.modo === 'preimpreso' ? 'preimpreso' : 'completo' });
      if (body.guardar) {
        if (!NUMERO.test(numero)) return send(400, { ok: false, error: 'Poné el número de LP como 0002-00001211.' });
        if ((docs.lps || []).some((l) => l.numero === numero)) return send(409, { ok: false, error: `La LP ${numero} ya está guardada. Usá el número que sigue.` });
        const path = `generados/lp-${numero}-${now()}.pdf`;
        const up = await http(`${environment.SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, { method: 'POST', headers: serviceHeaders(environment, { 'Content-Type': 'application/pdf' }), body: bytes }).catch(() => null);
        const { detail, error } = mezclarDocs(docs, { tipo: 'lp', lp: { numero, fecha, facturas: facturas.map((f) => ({ id: f.id, numero: f.numero, cliente: f.cliente })), pdf_path: up?.ok ? path : null, ...(lp.control?.ok === false ? { dif: lp.control.difs } : {}) } }, 'Nicolás (link)');
        if (error) return send(400, { ok: false, error });
        await store.upsert('crm_system_status', [{ key: DOCS_KEY, ok: true, last_run_at: new Date(now()).toISOString(), detail }]);
      }
      response.setHeader('Content-Type', 'application/pdf');
      response.setHeader('Content-Disposition', `attachment; filename="LP ${numero || 'sin-numero'}.pdf"`);
      return response.status(200).send(Buffer.from(bytes));
    }
    if (route === 'lista' && request.method === 'GET') {
      const desde = new Date(now() - 90 * 86400000).toISOString();
      const filtro = `archivado=eq.false&created_at=gte.${encodeURIComponent(desde)}&order=created_at.desc&limit=200`;
      // Con las columnas de la anulación (migración 20261211) si ya están; si no, sin ellas (la marca va en «sistemas»).
      let rows = await store.select(`mastin_remitos?select=${COLUMNAS},pedido_id,anulado_at,anulado_motivo&${filtro}`).catch(() => null);
      if (!rows) rows = await store.select(`mastin_remitos?select=${COLUMNAS},pedido_id&${filtro}`).catch(() => null);
      if (!rows) rows = await store.select(`mastin_remitos?select=${COLUMNAS}&${filtro}`);
      const pids = [...new Set(rows.map((r) => r.pedido_id).filter(Boolean))];
      const peds = pids.length ? await store.select(`mastin_pedidos?select=id,entrega,expreso&id=in.(${pids.map(encodeURIComponent).join(',')})`).catch(() => []) : [];
      const porId = new Map((peds || []).map((p) => [String(p.id), p]));
      const remitos = await Promise.all(rows.map(async (row) => paraMastin(row, await firmar(environment, http, row.pdf_path), porId.get(String(row.pedido_id)) || null)));
      return send(200, { ok: true, remitos });
    }
    if (route === 'estado' && request.method === 'POST') {
      const body = typeof request.body === 'string' ? JSON.parse(request.body || '{}') : (request.body || {});
      const { id, cambios, error } = limpiarCambio(body, new Date(now() - 3 * 3600000).toISOString().slice(0, 10));
      if (error) return send(400, { ok: false, error });
      // 11/12: un remito anulado no se puede marcar (ni con el estado nuevo ni con la marca de respaldo en «sistemas»).
      const res = await http(`${environment.SUPABASE_URL}/rest/v1/mastin_remitos?id=eq.${id}&archivado=eq.false&estado=neq.anulado&sistemas=not.like.ANULADO*`, {
        method: 'PATCH',
        headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'return=representation' }),
        body: JSON.stringify(cambios),
      });
      if (!res.ok) return send(502, { ok: false, error: 'No se pudo guardar. Probá de nuevo.' });
      const [row] = await res.json();
      if (!row) return send(404, { ok: false, error: 'Ese remito ya no está en la lista o fue anulado.' });
      return send(200, { ok: true, remito: paraMastin(row) });
    }
    return send(404, { ok: false, error: 'Ruta desconocida.' });
  } catch {
    return send(502, { ok: false, error: 'No se pudo completar. Probá de nuevo.' });
  }
}

/** Administración del link desde la app (con sesión). */
export async function mastinAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const store = db(environment, http);
  const op = request.body?.op || 'link-estado';
  const quien = quienDe(request.body?.quien);
  const key = LINKS[quien];
  const link = await leerLink(store, quien).catch(() => null);
  const estado = { activo: Boolean(link?.hash) && link?.activo !== false, creado_at: link?.creado_at || null, por: link?.por || null };
  if (op === 'link-estado') return { status: 200, body: { ok: true, link: estado } };
  if (op === 'docs-guardar') {
    // 9/12: remito y LP armados en la app: último número usado de cada talonario, CAI (archivo + vencimiento) y
    // precios de rendición cambiados. Lo lee la oficina (crm_system_status 'mastin-docs'); escribe el servidor.
    const rows = await store.select(`crm_system_status?select=detail&key=eq.${DOCS_KEY}`).catch(() => []);
    const { detail, error } = mezclarDocs(rows?.[0]?.detail || {}, request.body || {}, caller.email, { admin: isAdmin(caller.email) });
    if (error) return { status: 400, body: { error } };
    await store.upsert('crm_system_status', [{ key: DOCS_KEY, ok: true, last_run_at: new Date().toISOString(), detail }]);
    return { status: 200, body: { ok: true, docs: detail } };
  }
  if (op === 'mails-leer' || op === 'mails-guardar' || op === 'mandar') {
    try {
      return await mastinMailOp(op, request.body || {}, { caller, store, isAdmin, environment, http, docsKey: DOCS_KEY });
    } catch {
      return { status: 502, body: { error: 'No se pudo mandar el mail. Probá de nuevo.' } };
    }
  }
  if (op === 'productos-guardar') {
    if (!isAdmin(caller.email)) return { status: 403, body: { error: 'Solo un administrador cambia los productos de MAS TIN.' } };
    const { detail, error } = limpiarProductos(request.body || {});
    if (error) return { status: 400, body: { error } };
    const guardado = { ...detail, por: caller.email, at: new Date().toISOString() };
    await store.upsert('crm_system_status', [{ key: PRODUCTOS_KEY, ok: true, last_run_at: guardado.at, detail: guardado }]);
    return { status: 200, body: { ok: true, productos: guardado } };
  }
  if (!isAdmin(caller.email)) return { status: 403, body: { error: 'Solo un administrador crea o corta los links de MAS TIN.' } };
  if (op === 'link-nuevo') {
    const clave = nuevaClave();
    const detail = { hash: hashClave(clave), activo: true, creado_at: new Date().toISOString(), por: caller.email };
    await store.upsert('crm_system_status', [{ key, ok: true, last_run_at: detail.creado_at, detail }]);
    // La clave se devuelve UNA sola vez (no queda guardada en ningún lado).
    return { status: 200, body: { ok: true, clave, link: { activo: true, creado_at: detail.creado_at, por: caller.email } } };
  }
  if (op === 'link-cortar') {
    const detail = { activo: false, cortado_at: new Date().toISOString(), por: caller.email };
    await store.upsert('crm_system_status', [{ key, ok: true, last_run_at: detail.cortado_at, detail }]);
    return { status: 200, body: { ok: true, link: { activo: false, creado_at: null, por: caller.email } } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
