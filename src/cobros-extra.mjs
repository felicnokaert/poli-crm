// Cobros → Hoy, Entrenamiento, Enlaces de carga, Diagnóstico y Claves de API (03/12, Felipe: «lo que es PoliRecibos,
// mandalo todo a la app»). Portado de /hoy, /entrenamiento, /enlaces, /diagnostico y /claves de PoliRecibos.
// Todo se lee y escribe en el esquema «recibos» con la sesión de la persona: la RLS decide (recibos_puede(); las claves,
// recibos_admin()). Siempre try/await sobre las consultas (nunca .catch sobre el builder).
import { arToday, sumarDias } from './cobros-logic.mjs';
import { RECIBOS_RULES_KEY } from './recibos-reglas.mjs';

const fail = (error) => { if (error) throw Object.assign(new Error(error.message || String(error)), { code: error.code || '' }); };
export const PENDIENTES = ['recibido', 'extraido', 'sugerido'];

// ─────────────────────────── Hoy ───────────────────────────

/** Cuenta filas sin romper la pantalla si falta una tabla o una migración: devuelve null. */
async function contar(query) {
  try { const r = await query; return r.error ? null : r.count ?? 0; } catch { return null; }
}
async function leer(query, vacio = []) {
  try { const r = await query; return r.error ? vacio : r.data ?? vacio; } catch { return vacio; }
}

/** Lo que hay que hacer hoy en Cobros (mismas cuentas que /hoy de PoliRecibos). Cada número es null si no se pudo leer. */
export async function cuentasDeHoy(db, hoy = arToday()) {
  const head = { count: 'exact', head: true };
  const en3 = sumarDias(hoy, 3);
  const hace3 = sumarDias(hoy, -3);
  const [porConfirmar, sinCliente, listos, cheques, sercob, sinMail, filasBanco, viejo, sync, recibos] = await Promise.all([
    contar(db.from('pagos').select('id', head).in('estado', PENDIENTES)),
    contar(db.from('pagos').select('id', head).in('estado', PENDIENTES).is('cliente_id', null)),
    contar(db.from('pagos').select('id', head).eq('estado', 'confirmado')),
    contar(db.from('cheques').select('id,pago:pagos!inner(estado)', head).eq('estado', 'en_cartera').lte('fecha_pago', en3).neq('pago.estado', 'descartado')),
    contar(db.from('pagos').select('id,unidad:unidades_negocio!pagos_unidad_id_fkey!inner(codigo)', head).eq('unidad.codigo', 'SERCOB').in('estado', ['confirmado', 'recibo_emitido', 'enviado']).or('sercob_estado.is.null,sercob_estado.eq.esperando').lte('fecha_operacion', hace3)),
    contar(db.from('clientes').select('id', head).eq('emails', '{}')),
    contar(db.from('extracto_filas').select('id', head).eq('estado', 'pendiente')),
    leer(db.from('pagos').select('created_at').in('estado', PENDIENTES).order('created_at', { ascending: true }).limit(1)),
    leer(db.from('sincronizaciones').select('unidad_id,ultima_at').eq('tipo', 'facturas')),
    leer(db.from('recibos').select('id,envios(estado,destino)').eq('estado', 'emitido').order('emitido_at', { ascending: false }).limit(200), null),
  ]);
  return { hoy, porConfirmar, sinCliente, listos, cheques, sercob, sinMail, filasBanco, masViejo: viejo[0]?.created_at || null, sync, recibos };
}

/** Arma la lista de «Hoy» (función pura): urgentes primero, lo que está en cero aparte, lo que no se pudo leer aparte. */
export function itemsDeHoy(c = {}, now = Date.now()) {
  const recibos = Array.isArray(c.recibos) ? c.recibos : null;
  const porEnviar = recibos ? recibos.filter((r) => !(r.envios || []).some((e) => e.estado === 'enviado' && !String(e.destino || '').startsWith('[PRUEBA]'))).length : null;
  const viejos = Array.isArray(c.sync) ? c.sync.filter((s) => !s.ultima_at || now - Date.parse(s.ultima_at) > 2 * 86400000).length : null;
  const diasViejo = c.masViejo ? Math.max(0, Math.floor((now - Date.parse(c.masViejo)) / 86400000)) : null;
  const items = [
    { clave: 'cheques', titulo: 'Cheques y e-cheqs que vencen o vencieron', cantidad: c.cheques ?? null, detalle: 'En cartera con fecha de cobro dentro de 3 días o ya pasada.', tab: 'cheques', accion: 'Ver cartera', urgente: true },
    { clave: 'sercob', titulo: 'SERCOB sin aviso de imputación', cantidad: c.sercob ?? null, detalle: 'Pagos a SERCOB de hace más de 3 días sin que avisen si los imputaron.', tab: 'terceros', accion: 'Ver SERCOB', urgente: true },
    { clave: 'confirmar', titulo: 'Comprobantes por confirmar', cantidad: c.porConfirmar ?? null, detalle: diasViejo ? `El más viejo espera hace ${diasViejo} ${diasViejo === 1 ? 'día' : 'días'}.` : 'Revisá importe, fecha, cliente y empresa.', tab: 'bandeja', accion: 'Ir a Por revisar' },
    { clave: 'sincliente', titulo: '…de ellos, sin cliente asignado', cantidad: c.sinCliente ?? null, detalle: 'Hay que elegir el cliente: la app solo lo sugiere.', tab: 'bandeja', accion: 'Asignar' },
    { clave: 'listos', titulo: 'Confirmados, listos para la cobranza', cantidad: c.listos ?? null, detalle: 'Falta armar la cobranza y cargarla en Contabilium.', tab: 'cobranzas', accion: 'Armar cobranzas' },
    { clave: 'enviar', titulo: 'Recibos por enviar al cliente', cantidad: porEnviar, detalle: 'Emitidos que todavía no salieron por mail (los envíos de prueba no cuentan).', tab: 'recibos', accion: 'Revisar y enviar' },
    { clave: 'banco', titulo: 'Movimientos del banco sin conciliar', cantidad: c.filasBanco ?? null, detalle: 'Filas de extractos sin pareja: ignorar (comisiones) o cargar.', tab: 'conciliacion', accion: 'Conciliar' },
    { clave: 'mail', titulo: 'Clientes sin mail', cantidad: c.sinMail ?? null, detalle: 'Sin mail no se puede mandar el recibo ni la cuenta corriente.', tab: 'clientes', accion: 'Cargar mails' },
    { clave: 'sync', titulo: 'Empresas con la copia de Contabilium vieja', cantidad: viejos, detalle: 'Hace más de 2 días que no se actualizan las facturas de Cobros.', tab: 'diagnostico', accion: 'Revisar' },
  ];
  const pendientes = items.filter((i) => (i.cantidad ?? 0) > 0).sort((a, b) => Number(!!b.urgente) - Number(!!a.urgente));
  return { pendientes, alDia: items.filter((i) => i.cantidad === 0), sinDato: items.filter((i) => i.cantidad == null) };
}

// ─────────────────────────── Entrenamiento ───────────────────────────

export const CAMPOS_CORRECCION = {
  importe: 'Importe', fecha: 'Fecha', tipo: 'Forma de pago', moneda: 'Moneda', referencia: 'Referencia',
  cliente: 'Cliente', empresa: 'Empresa que emite', cuenta: 'Cuenta donde entró',
};

export async function datosEntrenamiento(db) {
  const head = { count: 'exact', head: true };
  const desdeMes = `${arToday().slice(0, 7)}-01T03:00:00Z`;
  const [corr, revisados, total, comentarios, usoMes] = await Promise.all([
    db.from('correcciones_lectura').select('pago_id,campo,valor_leido,valor_final,archivo,por,created_at,confirmado,tipo_pago').order('created_at', { ascending: false }).limit(1000),
    contar(db.from('pagos').select('id', head).in('estado', ['confirmado', 'recibo_emitido', 'enviado'])),
    contar(db.from('pagos').select('id', head).neq('estado', 'descartado')),
    leer(db.from('comentarios_equipo').select('id,texto,pagina,por,resuelto,created_at').order('created_at', { ascending: false }).limit(80), null),
    leer(db.from('uso_ia').select('costo_usd,modo').like('modo', 'app%').gte('creado_at', desdeMes).limit(5000), null),
  ]);
  fail(corr.error);
  const ia = usoMes ? { lecturas: usoMes.length, usd: Math.round(usoMes.reduce((acc, u) => acc + (Number(u.costo_usd) || 0), 0) * 100) / 100 } : null;
  return { correcciones: corr.data || [], revisados, total, comentarios, ia };
}

/** Lo que aprendió el lector en el entrenamiento intensivo (crm_system_status 'recibos-reglas', esquema público): reglas
 * aprobadas por los expertos y la última prueba contra pagos confirmados. null si no hay nada o no se pudo leer. */
export async function entrenamientoLector(client) {
  if (!client?.from) return null;
  try {
    const { data, error } = await client.from('crm_system_status').select('detail').eq('key', RECIBOS_RULES_KEY).maybeSingle();
    if (error || !data?.detail) return null;
    const detail = data.detail;
    return { reglas: Array.isArray(detail.rules) ? detail.rules.length : 0, prueba: detail.eval || null, at: detail.updatedAt || null };
  } catch { return null; }
}

/** Dónde corrige la gente: [{ campo, nombre, veces, pct }] del más corregido al menos (función pura). */
export function porCampo(correcciones = [], revisados = 0) {
  const cuenta = new Map();
  for (const f of correcciones) cuenta.set(f.campo, (cuenta.get(f.campo) || 0) + 1);
  const pagos = new Set(correcciones.map((f) => f.pago_id)).size;
  const base = Math.max(Number(revisados) || 0, pagos, 1);
  return [...cuenta.entries()].sort((a, b) => b[1] - a[1]).map(([campo, veces]) => ({ campo, nombre: CAMPOS_CORRECCION[campo] || campo, veces, pct: Math.min(100, Math.round((veces / base) * 100)) }));
}

// Campos que lee la IA (las correcciones de estos se usan como ejemplos al leer: lib/recibos-lector.mjs) y campos que
// asigna la persona (cliente, empresa, cuenta: no son errores de lectura).
export const CAMPOS_LECTURA = ['importe', 'fecha', 'tipo', 'moneda', 'referencia'];

/** Entrenamiento separado en lo que leyó la IA y lo que asignó la persona, y cuántas correcciones sirven de ejemplo. */
export function resumenEntrenamiento(correcciones = [], revisados = 0) {
  const lectura = correcciones.filter((f) => CAMPOS_LECTURA.includes(f.campo));
  const asignacion = correcciones.filter((f) => !CAMPOS_LECTURA.includes(f.campo));
  const ejemplos = lectura.filter((f) => f.valor_final != null && String(f.valor_final) !== String(f.valor_leido ?? '')).length;
  return { lectura: porCampo(lectura, revisados), asignacion: porCampo(asignacion, revisados), ejemplos };
}

export async function marcarComentario(db, id, resuelto) {
  fail((await db.from('comentarios_equipo').update({ resuelto: !!resuelto }).eq('id', id)).error);
}

/** «¿Falta algo?»: lo que escribe el equipo queda en comentarios_equipo (lo lee Entrenamiento). */
export async function enviarComentario(db, { texto, pagina, por }) {
  const limpio = String(texto || '').trim().slice(0, 2000);
  if (limpio.length < 3) return { ok: false, aviso: 'Escribí qué te falta o qué se puede mejorar.' };
  const { error } = await db.from('comentarios_equipo').insert({ texto: limpio, pagina: String(pagina || '').slice(0, 200), por: por || null });
  if (error) return { ok: false, aviso: 'No se pudo guardar. Probá de nuevo en un rato.' };
  return { ok: true, aviso: '¡Gracias! Quedó anotado: lo ve Felipe en Cobros → Entrenamiento.' };
}

// ─────────────────────────── Enlaces de carga ───────────────────────────

const base64url = (bytes) => {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const tokenNuevo = (rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))) => base64url(rand(24));

/** Link público para subir comprobantes con ese enlace (página propia de la app, sin usuario). */
export const urlCarga = (origin, token) => `${String(origin || '').replace(/\/$/, '')}/subir/?t=${encodeURIComponent(token)}`;

export const enlaceVencido = (e, now = Date.now()) => !!e?.vence_at && Date.parse(e.vence_at) < now;

export async function listarEnlaces(db) {
  const { data, error } = await db.from('enlaces_carga').select('id,token,nombre,activo,tipo,vence_at,created_at,ultimo_uso').order('created_at', { ascending: false });
  fail(error);
  const cargas = await leer(db.from('pagos').select('enlace_id').not('enlace_id', 'is', null).limit(5000));
  const cuenta = new Map();
  for (const c of cargas) cuenta.set(c.enlace_id, (cuenta.get(c.enlace_id) || 0) + 1);
  return (data || []).map((e) => ({ ...e, cargados: cuenta.get(e.id) || 0 }));
}

export async function crearEnlace(db, { nombre, dias, user }, { token = tokenNuevo(), now = Date.now() } = {}) {
  const limpio = String(nombre || '').trim().slice(0, 80);
  if (!limpio) return { ok: false, aviso: 'Escribí para quién es el enlace.' };
  const n = Math.min(Math.max(Number(dias) || 0, 0), 365);
  const fila = { nombre: limpio, tipo: 'carga', token, created_by: user?.id || null, vence_at: n > 0 ? new Date(now + n * 86400000).toISOString() : null };
  const { error } = await db.from('enlaces_carga').insert(fila);
  fail(error);
  try { await db.from('auditoria').insert({ user_id: user?.id || null, entidad: 'enlaces_carga', accion: 'crear', detalle: { desde: 'poliplast-app', nombre: limpio, dias: n } }); } catch { /* informativo */ }
  return { ok: true, token };
}

export async function cambiarEnlace(db, id, activo) {
  fail((await db.from('enlaces_carga').update({ activo: !!activo }).eq('id', id)).error);
}

// ─────────────────────────── Claves de API ───────────────────────────

export const PERMISOS_CLAVE = [
  ['leer', 'Leer comprobantes', 'subir archivos y ver lo que leyó la app'],
  ['corregir', 'Corregir', 'registrar la verdad de un comprobante'],
  ['evaluar', 'Evaluar', 'ver el acierto del lector'],
];

/** Igual que generarClave de PoliRecibos: «pr_» + 32 bytes en base64url; en la base queda solo el hash SHA-256. */
export async function claveNueva(rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n)), subtle = globalThis.crypto.subtle) {
  const clave = `pr_${base64url(rand(32))}`;
  const digest = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(clave)));
  const hash = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { clave, prefijo: clave.slice(0, 9), hash };
}

export async function listarClaves(db) {
  const { data, error } = await db.from('api_keys').select('id,nombre,prefijo,entorno,scopes,activa,vence_at,created_at,ultimo_uso').order('created_at', { ascending: false });
  fail(error);
  return data || [];
}

export async function crearClave(db, { nombre, entorno, scopes = [], dias, user }, { generar = claveNueva, now = Date.now() } = {}) {
  const limpio = String(nombre || '').trim().slice(0, 80);
  if (!limpio) return { ok: false, aviso: 'Indicá de quién es la clave.' };
  const permisos = PERMISOS_CLAVE.map(([id]) => id).filter((id) => scopes.includes(id));
  if (!permisos.length) return { ok: false, aviso: 'Elegí al menos un permiso.' };
  const n = Math.min(Math.max(Number(dias) || 0, 0), 365);
  const { clave, prefijo, hash } = await generar();
  const { error } = await db.from('api_keys').insert({ nombre: limpio, prefijo, hash, entorno: entorno === 'real' ? 'real' : 'prueba', scopes: permisos, created_by: user?.id || null, vence_at: n > 0 ? new Date(now + n * 86400000).toISOString() : null });
  if (error) return { ok: false, aviso: /permission|policy|42501/i.test(`${error.message} ${error.code}`) ? 'Solo un administrador de Cobros puede crear claves.' : `No se pudo crear la clave: ${error.message}` };
  try { await db.from('auditoria').insert({ user_id: user?.id || null, entidad: 'api_keys', accion: 'crear', detalle: { desde: 'poliplast-app', nombre: limpio, scopes: permisos } }); } catch { /* informativo */ }
  return { ok: true, clave, nombre: limpio };
}

export async function cambiarClave(db, id, activa, user) {
  fail((await db.from('api_keys').update({ activa: !!activa }).eq('id', id)).error);
  try { await db.from('auditoria').insert({ user_id: user?.id || null, entidad: 'api_keys', entidad_id: id, accion: activa ? 'reactivar' : 'desactivar', detalle: { desde: 'poliplast-app' } }); } catch { /* informativo */ }
}

// ─────────────────────────── Diagnóstico ───────────────────────────

/** Marca cada comprobante de Contabilium según si está en la copia de Cobros y en la del CRM. */
export async function marcarCopias(db, client, { empresa, unidadId, comprobantes = [] }) {
  const ids = comprobantes.map((c) => String(c.id || '')).filter((id) => /^\d{1,18}$/.test(id));
  if (!ids.length) return comprobantes;
  const claveCrm = { POLIPLAST: 'POLIPLAST', POLIOCHO: 'POLIOCHO', BENOSILIO: 'FOAMFACTORY', FOAMFACTORY: 'COMARG' }[empresa];
  const [cobros, crm] = await Promise.all([
    unidadId ? leer(db.from('comprobantes_cache').select('contabilium_id,saldo').eq('unidad_id', unidadId).in('contabilium_id', ids)) : [],
    claveCrm && client?.from ? leer(client.from('contabilium_comprobantes').select('id').eq('company', claveCrm).in('id', ids)) : [],
  ]);
  const enCobros = new Map(cobros.map((c) => [String(c.contabilium_id), Number(c.saldo)]));
  const enCrm = new Set(crm.map((c) => String(c.id)));
  return comprobantes.map((c) => ({ ...c, enCobros: enCobros.has(c.id), saldoCobros: enCobros.get(c.id) ?? null, enCrm: enCrm.has(c.id) }));
}
