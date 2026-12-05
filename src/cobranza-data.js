// Lecturas y escrituras del registro de reclamos de cobranza (04/12). Tabla cobranza_gestiones y vista cobranza_frenos
// (migración 20261204_cobranza_gestiones.sql). Si la tabla no existe todavía, todo devuelve `missing: true` y la
// pantalla lo dice; nada se rompe. try/await (nunca .catch sobre el builder de Supabase).

const COLS = 'id,company,cliente_id,cliente,cuit,tipo,created_at,created_by,created_by_name,canal,nivel,comprobantes,respuesta_tipo,respuesta,fecha_prometida,forma_pago,cheque_fecha,hasta,motivo,fidelizado,updated_at,updated_by';

export const missingCobranza = (error) => error?.code === '42P01' || error?.code === 'PGRST205'
  || (/cobranza_(gestiones|frenos)/.test(String(error?.message || '')) && /does not exist|schema cache|could not find/i.test(String(error?.message || '')));

/** Gestiones del último año (la tabla es chica: unas pocas por cliente). */
export async function loadGestiones(supabase, { company = '', clienteIds = null, cuit = '' } = {}) {
  if (!supabase?.from) return { rows: [], missing: false, error: '' };
  try {
    const since = new Date(Date.now() - 365 * 86400000).toISOString();
    let query = supabase.from('cobranza_gestiones').select(COLS).gte('created_at', since).order('created_at', { ascending: false }).limit(2000);
    if (company) query = query.eq('company', company);
    if (clienteIds?.length) query = query.in('cliente_id', clienteIds);
    if (cuit) query = query.eq('cuit', cuit);
    const { data, error } = await query;
    if (error) return { rows: [], missing: missingCobranza(error), error: missingCobranza(error) ? '' : error.message };
    return { rows: data || [], missing: false, error: '' };
  } catch (caught) {
    return { rows: [], missing: false, error: String(caught?.message || caught) };
  }
}

/** Historial de un cliente de la cartera: por CUIT o por sus fichas de Contabilium (EMPRESA:id). */
export async function loadGestionesCliente(supabase, { cuit = '', fichas = [] } = {}) {
  if (!supabase?.from) return { rows: [], missing: false, error: '' };
  const digits = String(cuit || '').replace(/\D/g, '');
  try {
    const filters = [];
    if (digits.length === 11) filters.push(`cuit.eq.${digits}`);
    for (const ficha of fichas.slice(0, 8)) {
      const [company, id] = String(ficha).split(':');
      if (/^[A-Z0-9_]+$/i.test(company || '') && /^\d+$/.test(id || '')) filters.push(`and(company.eq.${company},cliente_id.eq.${id})`);
    }
    if (!filters.length) return { rows: [], missing: false, error: '' };
    const { data, error } = await supabase.from('cobranza_gestiones').select(COLS).or(filters.join(',')).order('created_at', { ascending: false }).limit(100);
    if (error) return { rows: [], missing: missingCobranza(error), error: missingCobranza(error) ? '' : error.message };
    return { rows: data || [], missing: false, error: '' };
  } catch (caught) {
    return { rows: [], missing: false, error: String(caught?.message || caught) };
  }
}

export async function insertGestion(supabase, row) {
  try {
    const { data, error } = await supabase.from('cobranza_gestiones').insert(row).select(COLS).single();
    if (error) return { error: missingCobranza(error) ? 'Falta activar el registro de reclamos en la base (migración sin aplicar).' : error.message };
    return { row: data };
  } catch (caught) {
    return { error: String(caught?.message || caught) };
  }
}

/** Anotar (o corregir) la respuesta del cliente a un reclamo ya registrado. */
export async function updateRespuesta(supabase, id, patch, email) {
  try {
    const { data, error } = await supabase.from('cobranza_gestiones').update({ ...patch, updated_by: String(email || '').toLowerCase() }).eq('id', id).select(COLS).single();
    if (error) return { error: missingCobranza(error) ? 'Falta activar el registro de reclamos en la base.' : error.message };
    return { row: data };
  } catch (caught) {
    return { error: String(caught?.message || caught) };
  }
}

/** Clientes con la mercadería frenada (vista cobranza_frenos). Vacío si no hay vista o no se puede leer. */
export async function loadFrenos(supabase) {
  if (!supabase?.from) return [];
  try {
    // 05/12: la vista nueva suma motivo ('reclamo' | 'vencida') y días; sin la migración nueva, las columnas viejas.
    const full = await supabase.from('cobranza_frenos').select('company,cliente_id,cliente,cuit,frenado_at,frenado_por,motivo,dias').limit(1000);
    if (!full.error) return full.data || [];
    const { data, error } = await supabase.from('cobranza_frenos').select('company,cliente_id,cliente,cuit,frenado_at,frenado_por').limit(1000);
    return error ? [] : data || [];
  } catch { return []; }
}
