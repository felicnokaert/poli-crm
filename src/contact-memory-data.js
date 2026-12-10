// Lectura y escritura de la memoria de clientes/proveedores (tabla contact_memory) y de las fichas de expresos
// (expreso_fichas). Sin las tablas (migración 20261204 sin aplicar) todo devuelve { missing: true } y la app sigue
// como hoy. Nunca escribe en Contabilium.
import { groupMemory, isMissingTable, memoryFilter } from './contact-memory.mjs';

const COLUMNS = 'id,entity_kind,entity_key,name_key,entity_name,kind,value_key,value,source,last_source,uses,first_seen,last_used,removed_at';

export async function loadMemory(supabase, { cuit = '', name = '', names = [], entityKind = 'cliente' } = {}) {
  const filter = memoryFilter({ cuit, name, names });
  if (!supabase || !filter) return { groups: groupMemory([]), rows: [], missing: false };
  try {
    const { data, error } = await supabase.from('contact_memory').select(COLUMNS).eq('entity_kind', entityKind).or(filter).order('last_used', { ascending: false }).limit(500);
    if (error) return { groups: groupMemory([]), rows: [], missing: isMissingTable(error), error: isMissingTable(error) ? '' : error.message };
    return { groups: groupMemory(data || []), rows: data || [], missing: false };
  } catch (error) {
    return { groups: groupMemory([]), rows: [], missing: false, error: error?.message || String(error) };
  }
}

/** Suma datos a la memoria. `manual` revive lo borrado; `bump` cuenta como un uso nuevo. Nunca tira: devuelve el resultado. */
export async function addToMemory(supabase, { cuit = '', name = '', entityKind = 'cliente' } = {}, entries = [], source = '', { manual = false, bump = true } = {}) {
  if (!supabase || !entries.length || (!name && !cuit)) return { ok: false, count: 0 };
  try {
    const { data, error } = await supabase.rpc('contact_memory_sumar', {
      p_entity_kind: entityKind, p_cuit: String(cuit || ''), p_name: String(name || ''), p_entries: entries, p_source: source, p_manual: manual, p_bump: bump,
    });
    if (error) return { ok: false, count: 0, missing: isMissingTable(error), error: error.message };
    return { ok: true, count: Number(data) || 0 };
  } catch (error) {
    return { ok: false, count: 0, error: error?.message || String(error) };
  }
}

/** Borrar (suave) un dato: marca todas sus copias. Deshacer = restoreMemoryItem. */
export async function removeMemoryItem(supabase, item, who = '') {
  let by = who;
  if (!by) {
    try { by = (await supabase?.auth?.getSession?.())?.data?.session?.user?.email || ''; } catch { by = ''; }
  }
  return setRemoved(supabase, item, { removed_at: new Date().toISOString(), removed_by: by || null });
}

export async function restoreMemoryItem(supabase, item) {
  return setRemoved(supabase, item, { removed_at: null, removed_by: null });
}

async function setRemoved(supabase, item, patch) {
  if (!supabase || !item?.ids?.length) return { ok: false };
  try {
    const { error } = await supabase.from('contact_memory').update({ ...patch, updated_at: new Date().toISOString() }).in('id', item.ids);
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (error) {
    return { ok: false, error: error?.message || String(error) };
  }
}

/** Editar los datos de un dato (ej. la sucursal y el horario de un expreso para ESE cliente). La clave no cambia. */
export async function updateMemoryValue(supabase, item, value) {
  if (!supabase || !item?.ids?.length) return { ok: false };
  try {
    const { error } = await supabase.from('contact_memory').update({ value, updated_at: new Date().toISOString() }).in('id', item.ids);
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (error) {
    return { ok: false, error: error?.message || String(error) };
  }
}

const sinColumna = (error) => Boolean(error) && (error.code === '42703' || /es_empresa/.test(error.message || ''));

export async function loadExpresos(supabase) {
  if (!supabase) return { expresos: [], fichas: new Map(), missing: false, hasColumn: false };
  try {
    let hasColumn = true;
    const pedirExpresos = (cols) => supabase.from('entregas_expresos').select(cols).order('orden');
    const [primero, fichas] = await Promise.all([
      pedirExpresos('id,nombre,activo,orden,tracking_url,dias_esperados,es_empresa'),
      supabase.from('expreso_fichas').select('*'),
    ]);
    let expresos = primero;
    if (sinColumna(primero.error)) { hasColumn = false; expresos = await pedirExpresos('id,nombre,activo,orden,tracking_url,dias_esperados'); }
    const missing = isMissingTable(fichas.error);
    return {
      expresos: expresos.data || [],
      fichas: new Map((fichas.data || []).map((row) => [row.expreso_id, row])),
      missing,
      hasColumn,
      error: expresos.error?.message || (!missing && fichas.error?.message) || '',
    };
  } catch (error) {
    return { expresos: [], fichas: new Map(), missing: false, hasColumn: false, error: error?.message || String(error) };
  }
}

/** Lo que los clientes tienen guardado como expreso (todas las fichas de clientes; sin lo borrado). Para armar «Expresos de clientes». */
export async function loadMemoriaExpresos(supabase) {
  if (!supabase) return { rows: [], missing: false, error: '' };
  try {
    const { data, error } = await supabase.from('contact_memory')
      .select('entity_key,entity_name,value,uses,last_used')
      .eq('entity_kind', 'cliente').eq('kind', 'expreso').is('removed_at', null).limit(5000);
    if (error) return { rows: [], missing: isMissingTable(error), error: isMissingTable(error) ? '' : error.message };
    return { rows: data || [], missing: false, error: '' };
  } catch (error) {
    return { rows: [], missing: false, error: error?.message || String(error) };
  }
}

/**
 * Da de alta un expreso. grupo 'empresa' = lo usamos nosotros (activo, lo ofrece Entregas); 'clientes' = solo lo usan
 * clientes (inactivo en Entregas, es_empresa false). Sin la columna solo se puede dar de alta «de la empresa».
 */
export async function createExpreso(supabase, { nombre = '', grupo = 'empresa', hasColumn = true, orden = 50 } = {}) {
  const name = String(nombre || '').trim();
  if (!supabase || !name) return { ok: false, error: 'Escribí el nombre del expreso.' };
  if (grupo === 'clientes' && !hasColumn) return { ok: false, noColumn: true, error: 'Para guardar expresos de clientes falta aplicar la migración 20261206_expresos_empresa_clientes en la base.' };
  const row = { nombre: name, orden, ...(hasColumn ? (grupo === 'clientes' ? { es_empresa: false, activo: false, requiere_guia: false } : { es_empresa: true }) : {}) };
  try {
    const { data, error } = await supabase.from('entregas_expresos').insert(row).select('id,nombre,activo,orden,tracking_url,dias_esperados' + (hasColumn ? ',es_empresa' : '')).single();
    if (error) return { ok: false, error: /row-level security|42501|permission/i.test(error.message || error.code || '') ? 'No tenés permiso para dar de alta expresos (alta y baja: administrador de Entregas).' : error.message };
    return { ok: true, row: data };
  } catch (error) {
    return { ok: false, error: error?.message || String(error) };
  }
}

/** Pasa un expreso «de clientes» a «de la empresa» (lo vamos a usar nosotros): queda activo en Entregas. */
export async function pasarAEmpresa(supabase, id) {
  if (!supabase || !id) return { ok: false };
  try {
    const { error } = await supabase.from('entregas_expresos').update({ es_empresa: true, activo: true }).eq('id', id);
    return error ? { ok: false, error: /row-level security|42501|permission/i.test(error.message || error.code || '') ? 'No tenés permiso para cambiarlo.' : error.message } : { ok: true };
  } catch (error) {
    return { ok: false, error: error?.message || String(error) };
  }
}

export async function saveExpresoFicha(supabase, ficha) {
  if (!supabase || !ficha?.expreso_id) return { ok: false };
  const row = {
    expreso_id: ficha.expreso_id,
    telefono: String(ficha.telefono || '').trim(),
    contacto: String(ficha.contacto || '').trim(),
    mail: String(ficha.mail || '').trim(),
    web: String(ficha.web || '').trim(),
    horario: String(ficha.horario || '').trim(),
    notas: String(ficha.notas || '').trim(),
    sucursales: (Array.isArray(ficha.sucursales) ? ficha.sucursales : []).map((s) => ({ nombre: String(s.nombre || '').trim(), direccion: String(s.direccion || '').trim(), horario: String(s.horario || '').trim(), telefono: String(s.telefono || '').trim() })).filter((s) => s.nombre || s.direccion),
    updated_at: new Date().toISOString(),
  };
  try {
    const { error } = await supabase.from('expreso_fichas').upsert(row, { onConflict: 'expreso_id' });
    if (error) return { ok: false, missing: isMissingTable(error), error: error.message };
    return { ok: true, row };
  } catch (error) {
    return { ok: false, error: error?.message || String(error) };
  }
}

/**
 * Lo que salió con cada expreso (Logística → Expresos): pedidos de Entregas despachados o entregados en los últimos
 * `dias` días: expreso, estado, fecha de despacho y cliente con su localidad y provincia (10/12, Felipe: a qué zona va
 * cada expreso). Respeta la RLS de entregas_pedidos.
 */
export async function loadDespachosExpresos(supabase, { dias = 180 } = {}) {
  if (!supabase) return { rows: [], error: '' };
  const desde = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
  try {
    const { data, error } = await supabase.from('entregas_pedidos')
      .select('expreso_id,estado,fecha_despacho,cliente,localidad,provincia')
      .not('expreso_id', 'is', null)
      .gte('fecha_despacho', desde)
      .in('estado', ['despachado', 'entregado'])
      .limit(5000);
    return { rows: data || [], error: error?.message || '' };
  } catch (error) {
    return { rows: [], error: error?.message || String(error) };
  }
}
