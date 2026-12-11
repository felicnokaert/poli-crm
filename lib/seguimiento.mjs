// 11/12 (Felipe: «el link de seguimiento me gusta mucho»): link público para que el CLIENTE vea en qué está su pedido de Entregas,
// sin usuario. El link lleva el número de pedido y una firma (HMAC): sin la clave del servidor no se puede armar el de otro pedido.
// Solo muestra estado, fechas, remito, expreso, guía y bultos. Nunca teléfono, dirección, CUIT, montos ni productos.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { serviceHeaders } from './corporate-auth.mjs';

export const SITIO = 'https://app.grupopoliplast.com.ar';

export function secretoDe(environment = process.env) {
  return environment.SEGUIMIENTO_SECRET || environment.CRON_SECRET || '';
}

function firma(codigo, secreto) {
  return createHmac('sha256', secreto).update(`seguimiento:${codigo}`).digest('base64url').slice(0, 16);
}

export function tokenPara(codigo, secreto) {
  const n = Number(codigo);
  if (!secreto || !Number.isInteger(n) || n <= 0) return '';
  return `${n}-${firma(n, secreto)}`;
}

export function leerToken(token, secreto) {
  const m = /^(\d{1,12})-([A-Za-z0-9_-]{16})$/.exec(String(token || '').trim());
  if (!m || !secreto) return null;
  const esperado = Buffer.from(firma(Number(m[1]), secreto));
  const recibido = Buffer.from(m[2]);
  if (esperado.length !== recibido.length || !timingSafeEqual(esperado, recibido)) return null;
  return Number(m[1]);
}

export const urlSeguimiento = (token) => `${SITIO}/seguimiento/#${token}`;

const PASOS = [
  { id: 'recibido', texto: 'Pedido recibido' },
  { id: 'preparando', texto: 'En preparación' },
  { id: 'salio', texto: 'Despachado' },
  { id: 'entregado', texto: 'Entregado' },
];

const esRetiro = (expreso = '') => /retira|retiro/i.test(expreso);

// Lo que ve el cliente. Bloqueado e incidencia NO se cuentan tal cual (son internos): «estamos revisando tu pedido».
export function vistaPublica(pedido = {}, expreso = '') {
  const retiro = esRetiro(expreso);
  const paso = { cargado: 0, impreso: 1, bloqueado: 1, incidencia: 2, despachado: 2, entregado: 3 }[pedido.estado] ?? 0;
  const cancelado = pedido.estado === 'cancelado';
  const pasos = PASOS.map((p, i) => ({ ...p, texto: retiro && p.id === 'salio' ? 'Listo para retirar' : retiro && p.id === 'entregado' ? 'Retirado' : p.texto, hecho: !cancelado && i <= paso }));
  let titulo = pasos[paso].texto;
  let detalle = '';
  if (cancelado) { titulo = 'Pedido cancelado'; detalle = 'Si tenés dudas, escribinos.'; }
  else if (pedido.estado === 'bloqueado' || pedido.estado === 'incidencia') detalle = 'Estamos revisando tu pedido. Si hace falta, te contactamos.';
  else if (pedido.estado === 'cargado') detalle = 'Ya lo tenemos y lo vamos a preparar.';
  else if (pedido.estado === 'impreso') detalle = 'Lo estamos preparando en el depósito.';
  else if (pedido.estado === 'despachado' && !retiro) detalle = expreso ? `Salió con ${expreso}.` : 'Ya salió.';
  else if (pedido.estado === 'despachado' && retiro) detalle = 'Ya podés pasar a retirarlo.';
  const nombre = String(pedido.cliente || '').trim();
  return {
    pedido: pedido.codigo,
    cliente: nombre,
    remito: pedido.n_remito || null,
    fecha_remito: pedido.fecha_remito || null,
    titulo,
    detalle,
    cancelado,
    pasos,
    expreso: retiro ? null : (expreso || null),
    retiro,
    deposito: retiro ? (pedido.deposito_salida || null) : null,
    guia: retiro ? null : (pedido.n_guia || null),
    bultos: pedido.bultos || null,
    fecha_despacho: pedido.fecha_despacho || null,
    fecha_entrega: pedido.fecha_entrega || null,
    actualizado: pedido.estado_desde || pedido.updated_at || null,
  };
}

const COLUMNAS = 'id,codigo,n_remito,fecha_remito,cliente,estado,estado_desde,updated_at,expreso_id,n_guia,bultos,fecha_despacho,fecha_entrega,deposito_salida';

const pedidosPorMinuto = new Map();
function limitado(ip, now) {
  const minuto = Math.floor(now / 60000);
  const clave = `${ip}|${minuto}`;
  const n = (pedidosPorMinuto.get(clave) || 0) + 1;
  pedidosPorMinuto.set(clave, n);
  if (pedidosPorMinuto.size > 2000) pedidosPorMinuto.clear();
  return n > 30;
}

async function expresoDe(environment, http, id) {
  if (!id) return {};
  const res = await http(`${environment.SUPABASE_URL}/rest/v1/entregas_expresos?select=nombre,tracking_url&id=eq.${encodeURIComponent(id)}&limit=1`, { headers: serviceHeaders(environment) });
  if (!res.ok) return {};
  const [fila] = await res.json();
  return fila || {};
}

// Igual que linkSeguimiento de Entregas: {guia} en la dirección del expreso se reemplaza por el número (solo letras y números).
export function linkExpreso(trackingUrl = '', guia = '') {
  const url = String(trackingUrl || '');
  if (!/^https:\/\//.test(url)) return null;
  const numero = String(guia || '').replace(/[^A-Za-z0-9]/g, '');
  if (url.includes('{guia}')) return numero ? url.replaceAll('{guia}', encodeURIComponent(numero)) : null;
  return url;
}

// /api/seguimiento/ver?t=<token> (público) y /api/seguimiento/link?pedido=<uuid> (con la sesión de quien ve el pedido).
export async function seguimientoHandler(request, response, environment = process.env, http = fetch, { authenticate, now = Date.now } = {}) {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  response.setHeader('Cache-Control', 'no-store');
  if (request.method === 'OPTIONS') return response.status(204).end();
  const send = (status, body) => response.status(status).json(body);
  const route = String(request.query?.seguimiento || '');
  const secreto = secretoDe(environment);
  if (!secreto) return send(503, { ok: false, error: 'El seguimiento todavía no está configurado.' });
  try {
    if (route === 'ver' && request.method === 'GET') {
      const ip = String(request.headers?.['x-forwarded-for'] || '').split(',')[0].trim() || 'sin-ip';
      if (limitado(ip, now())) return send(429, { ok: false, error: 'Demasiadas consultas. Esperá un minuto.' });
      const codigo = leerToken(request.query?.t, secreto);
      if (!codigo) return send(404, { ok: false, error: 'Este link no es válido. Pedile uno nuevo a quien te atendió.' });
      const res = await http(`${environment.SUPABASE_URL}/rest/v1/entregas_pedidos?select=${COLUMNAS}&codigo=eq.${codigo}&limit=1`, { headers: serviceHeaders(environment) });
      if (!res.ok) return send(502, { ok: false, error: 'No pudimos leer el pedido. Probá de nuevo en un rato.' });
      const [pedido] = await res.json();
      if (!pedido) return send(404, { ok: false, error: 'No encontramos este pedido.' });
      const expreso = await expresoDe(environment, http, pedido.expreso_id);
      const vista = vistaPublica(pedido, expreso.nombre || '');
      return send(200, { ok: true, ...vista, link_expreso: vista.guia ? linkExpreso(expreso.tracking_url, vista.guia) : null });
    }
    if (route === 'link' && request.method === 'GET') {
      const user = authenticate ? await authenticate(request, environment, http) : null;
      if (!user) return send(401, { ok: false, error: 'Iniciá sesión para armar el link.' });
      const id = String(request.query?.pedido || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) return send(400, { ok: false, error: 'Pedido inválido.' });
      // Se lee con la sesión de la persona: solo arma el link de un pedido que ella puede ver.
      const res = await http(`${environment.SUPABASE_URL}/rest/v1/entregas_pedidos?select=codigo&id=eq.${id}&limit=1`, {
        headers: { apikey: environment.SUPABASE_SERVICE_ROLE_KEY, Authorization: request.headers.authorization },
      });
      if (!res.ok) return send(502, { ok: false, error: 'No pude leer el pedido.' });
      const [fila] = await res.json();
      if (!fila) return send(404, { ok: false, error: 'No encontré ese pedido o no lo podés ver.' });
      return send(200, { ok: true, url: urlSeguimiento(tokenPara(fila.codigo, secreto)) });
    }
    return send(404, { ok: false, error: 'Ruta desconocida.' });
  } catch {
    return send(500, { ok: false, error: 'Algo falló. Probá de nuevo.' });
  }
}
