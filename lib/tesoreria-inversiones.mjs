// Tesorería → «Qué hacer con la plata» en el servidor (07/12). Arma con la clave del servidor (solo lectura):
// disponible hoy por moneda (cajas propias de Cobros), compromisos que la app ve (órdenes de compra sin pagar, cheques
// propios diferidos, lo que falta liquidarle a MAS TIN) + los cargados a mano (crm_system_status 'tesoreria-compromisos'),
// la plata sin usar estimada y la foto del mercado (crm_system_status 'mercado-financiero').
// Lo usan la pantalla (action 'tesoreria-inversiones', solo administradores y Gerencia) y el tablero de Administración y
// finanzas en la mesa chica. Nunca escribe en Contabilium ni en un banco; solo guarda la lista de compromisos a mano y
// resuelve (aprobar / descartar / responder) las recomendaciones de la mesa, como la Mesa.
import { db } from './mercadolibre.mjs';
import { serviceHeaders } from './corporate-auth.mjs';
import { scopeFor } from './assistant-scope.mjs';
import { readMercado, refreshMercado } from './mercado-financiero.mjs';
import { arToday } from '../src/ar-date.mjs';
import { vistaCajas } from '../src/recibos-direct.mjs';
import { GRUPOS, cuentaMastin, grupoDe } from '../src/tesoreria.mjs';
import {
  COMPROMISOS_KEY, INVERSIONES_TEMA, cleanCompromisos, compromisosDe, plataSinUsar, recomendacionesDe,
} from '../src/tesoreria-inversiones.mjs';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const cur = (moneda) => (moneda === 'USD' ? 'USD' : 'ARS');
const minus = (iso, days) => new Date(Date.parse(`${iso}T12:00:00Z`) - days * 86400000).toISOString().slice(0, 10);

async function recibos(environment, http, path) {
  const response = await http(`${environment.SUPABASE_URL}/rest/v1/${path}`, { headers: serviceHeaders(environment, { 'Accept-Profile': 'recibos' }) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function readCompromisos(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${COMPROMISOS_KEY}`).catch(() => []);
  const detail = rows?.[0]?.detail || {};
  return { items: cleanCompromisos(detail.items), by: detail.by || '', at: detail.at || '' };
}

/** Disponible por moneda (cajas propias, como Tesorería) y lo comprometido en esas cajas (salidas fechadas más adelante). */
export function disponibleDe(cajas = []) {
  const propios = new Set(GRUPOS.filter((g) => g.propio).map((g) => g.id));
  const disponible = { ARS: 0, USD: 0 };
  const comprometido = { ARS: 0, USD: 0 };
  for (const caja of cajas) {
    if (!propios.has(grupoDe(caja))) continue;
    const moneda = cur(caja.moneda);
    if (caja.saldo != null) disponible[moneda] = r2(disponible[moneda] + Number(caja.saldo));
    comprometido[moneda] = r2(comprometido[moneda] + (Number(caja.comprometido) || 0));
  }
  return { disponible, comprometido };
}

/** Todo lo que necesita el bloque y la mesa. Cada lectura es tolerante: si falla, queda en `errores`. */
export async function loadInversiones(store, environment = process.env, http = fetch, { today = arToday() } = {}) {
  const errores = [];
  const soft = async (nombre, fn) => { try { return await fn(); } catch (error) { errores.push(`${nombre}: ${String(error?.message || error).slice(0, 120)}`); return null; } };
  const desde = minus(today, 120);
  const estados = 'estado=in.(confirmado,recibo_emitido,enviado)';
  const [cajas, saldos, unidades, ordenes, manuales, mercado, mastinA, mastinB] = await Promise.all([
    soft('cajas', () => recibos(environment, http, 'cajas?select=id,nombre,tipo,moneda,unidad_id,saldo_inicial,activa&activa=eq.true')),
    soft('saldos', () => recibos(environment, http, 'saldos_cajas?select=caja_id,saldo,movimientos,ultimo_movimiento,comprometido')
      .catch(() => recibos(environment, http, 'saldos_cajas?select=caja_id,saldo,movimientos,ultimo_movimiento'))),
    soft('unidades', () => recibos(environment, http, 'unidades_negocio?select=id,codigo')),
    soft('órdenes de compra', () => store.select('purchase_orders?select=id,status,paid,is_test,eta,currency&paid=eq.false&status=in.(pedida,en_camino,recibida_parcial,recibida)&limit=500')),
    readCompromisos(store),
    readMercado(store),
    soft('MAS TIN', () => recibos(environment, http, `pagos?select=id,importe,moneda,importe_ars,tercero_liquidacion_id,cuenta:cuentas_bancarias!inner(dueno:unidades_negocio!cuentas_bancarias_unidad_id_fkey!inner(codigo))&cuenta.dueno.codigo=eq.MASTIN&${estados}&fecha_operacion=gte.${desde}&limit=1000`)),
    soft('MAS TIN', () => recibos(environment, http, `pagos?select=id,importe,moneda,importe_ars,tercero_liquidacion_id,tercero:unidades_negocio!pagos_unidad_id_fkey!inner(codigo)&tercero.codigo=eq.MASTIN&${estados}&fecha_operacion=gte.${desde}&limit=1000`)),
  ]);
  const vista = cajas ? vistaCajas(cajas, saldos || [], unidades || []).cajas : [];
  const comprometidoPor = new Map((saldos || []).map((row) => [row.caja_id, Number(row.comprometido) || 0]));
  const { disponible, comprometido } = disponibleDe(vista.map((caja) => ({ ...caja, comprometido: comprometidoPor.get(caja.id) || 0 })));
  const ids = (ordenes || []).map((row) => row.id).filter(Boolean);
  const items = ids.length ? (await soft('renglones de órdenes', () => store.select(`purchase_order_items?select=order_id,quantity,unit_cost&order_id=in.(${ids.slice(0, 300).join(',')})`))) || [] : [];
  const vistos = new Map();
  for (const pago of [...(mastinA || []), ...(mastinB || [])]) if (!vistos.has(pago.id)) vistos.set(pago.id, pago);
  const mastin = mastinA || mastinB ? cuentaMastin([...vistos.values()]) : null;
  const compromisos = compromisosDe({ ordenes: ordenes || [], items, comprometidoCajas: comprometido, mastin, manuales: manuales.items, today });
  return {
    today, disponible: cajas ? disponible : null, compromisos, sinUsar: cajas ? plataSinUsar(disponible, compromisos) : null,
    manuales: manuales.items, manualesAt: manuales.at, manualesBy: manuales.by, mercado, errores: [...new Set(errores)],
    // 07/12: las cajas propias para elegir de cuál sale cada compromiso (la proyección de caja lo resta de esa caja).
    cajas: vista.filter((caja) => GRUPOS.some((g) => g.propio && g.id === grupoDe(caja))).map((caja) => ({ id: caja.id, nombre: caja.nombre, moneda: cur(caja.moneda), grupo: grupoDe(caja) })),
  };
}

const ESTADOS_RESOLVER = new Set(['aprobado', 'descartado', 'respondido']);

// action 'tesoreria-inversiones': ops read (administradores y Gerencia), save-compromisos y refresh (administradores),
// resolve (administradores y Gerencia: aprobar, descartar o responder una recomendación de la mesa sobre la plata).
export async function tesoreriaInversionesAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin, scope = scopeFor } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const mail = String(caller.email || '').toLowerCase();
  const admin = Boolean(isAdmin?.(mail));
  const who = admin ? { admin: true, role: 'admin' } : await scope(mail, environment, http);
  const gerencia = admin || who?.role === 'gerencia';
  if (!gerencia) return { status: 403, body: { error: 'Solo administradores y Gerencia.' } };
  const store = db(environment, http);
  const op = request.body?.op || 'read';
  const at = new Date().toISOString();

  if (op === 'save-compromisos') {
    if (!admin) return { status: 403, body: { error: 'Solo un administrador carga los compromisos.' } };
    const items = cleanCompromisos(request.body?.items);
    await store.upsert('crm_system_status', [{ key: COMPROMISOS_KEY, ok: true, last_run_at: at, detail: { items, by: mail, at } }]);
    return { status: 200, body: { ok: true, items, at, by: mail } };
  }
  if (op === 'refresh') {
    if (!admin) return { status: 403, body: { error: 'Solo un administrador actualiza el mercado a mano.' } };
    const result = await refreshMercado(environment, http, { store });
    return { status: 200, body: { ...result, mercado: await readMercado(store) } };
  }
  if (op === 'resolve') {
    const id = String(request.body?.id || '').replace(/[^0-9a-f-]/gi, '');
    const estado = String(request.body?.estado || '');
    const respuesta = String(request.body?.respuesta || '').trim().slice(0, 2000);
    if (!id || !ESTADOS_RESOLVER.has(estado)) return { status: 400, body: { error: 'Falta qué hacer con la recomendación.' } };
    if (estado === 'respondido' && !respuesta) return { status: 400, body: { error: 'Escribí la respuesta.' } };
    const row = (await store.select(`agent_items?select=id,agente,tipo,datos&id=eq.${id}`).catch(() => []))?.[0];
    if (!row || !['tesorero', 'administracion'].includes(row.agente) || row.datos?.tema !== INVERSIONES_TEMA) return { status: 404, body: { error: 'No encontré esa recomendación.' } };
    const patch = { estado, resuelto_por: mail, resuelto_at: at, ...(respuesta ? { respuesta } : {}) };
    await store.update('agent_items', `id=eq.${id}`, patch);
    return { status: 200, body: { ok: true, id, ...patch } };
  }
  if (op !== 'read') return { status: 400, body: { error: 'Operación desconocida.' } };

  const today = arToday();
  const [data, items] = await Promise.all([
    loadInversiones(store, environment, http, { today }),
    store.select(`agent_items?select=id,agente,tipo,estado,titulo,detalle,prioridad,datos,creado,respuesta&agente=in.(tesorero,administracion)&datos->>tema=eq.${INVERSIONES_TEMA}&estado=in.(en_estudio,pendiente)&order=creado.desc&limit=20`).catch(() => []),
  ]);
  return { status: 200, body: { ok: true, ...data, ...recomendacionesDe(items || []), canEdit: admin, canResolve: true } };
}
