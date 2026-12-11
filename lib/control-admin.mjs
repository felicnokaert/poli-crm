// 11/12: cierre de mes (puntos tildados a mano) y aprobación de pagos a proveedores por monto. Se guarda en
// crm_system_status: 'cierre-mes' { meses: { 'AAAA-MM': { id: { by, at } } } } y 'pagos-aprobacion' { umbral, aprobados }.
// Leen administradores, Gerencia y Administrativo; tildan el cierre los mismos; aprueban pagos y cambian el umbral SOLO
// administradores. La aprobación es un control posterior: no frena el pago ni escribe en el banco ni en Contabilium.
import { serviceHeaders } from './corporate-auth.mjs';
import { CIERRE_ITEMS, CIERRE_KEY, cleanUmbral } from '../src/cierre-mes.mjs';

const PAGOS_KEY = 'pagos-aprobacion';
const ROLES = ['admin', 'gerencia', 'administrativo'];

function store(environment, http) {
  const base = `${environment.SUPABASE_URL}/rest/v1`;
  return {
    async get(key) {
      const res = await http(`${base}/crm_system_status?select=detail&key=eq.${key}&limit=1`, { headers: serviceHeaders(environment) });
      if (!res.ok) throw new Error(`base (${res.status})`);
      return (await res.json())[0]?.detail || {};
    },
    async put(key, detail) {
      const res = await http(`${base}/crm_system_status?on_conflict=key`, { method: 'POST', headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify({ key, ok: true, last_run_at: new Date().toISOString(), detail }) });
      if (!res.ok) throw new Error(`base (${res.status})`);
    },
  };
}

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function controlAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin } = {}) {
  const user = await authenticate(request, environment, http);
  if (!user) return { status: 401, body: { error: 'Iniciá sesión.' } };
  const admin = isAdmin(user.email);
  if (!admin && !ROLES.includes(user.crmRole)) return { status: 403, body: { error: 'Lo ven administración y gerencia.' } };
  const db = store(environment, http);
  const body = request.body || {};
  const op = body.op || 'read';
  const quien = String(user.email || '').toLowerCase();
  const ahora = new Date().toISOString();
  if (op === 'read') {
    const [cierre, pagos] = await Promise.all([db.get(CIERRE_KEY), db.get(PAGOS_KEY)]);
    const mes = MES.test(body.mes || '') ? body.mes : '';
    return { status: 200, body: { ok: true, admin, checks: mes ? (cierre.meses?.[mes] || {}) : {}, umbral: cleanUmbral(pagos.umbral), aprobados: pagos.aprobados || {} } };
  }
  if (op === 'cierre-check') {
    if (!MES.test(body.mes || '') || !CIERRE_ITEMS.some((i) => i.id === body.item && !i.auto)) return { status: 400, body: { error: 'Punto inválido.' } };
    const cierre = await db.get(CIERRE_KEY);
    const meses = { ...(cierre.meses || {}) };
    const delMes = { ...(meses[body.mes] || {}) };
    if (body.hecho) delMes[body.item] = { by: quien, at: ahora }; else delete delMes[body.item];
    meses[body.mes] = delMes;
    const ultimos = Object.keys(meses).sort().slice(-24);
    await db.put(CIERRE_KEY, { meses: Object.fromEntries(ultimos.map((m) => [m, meses[m]])) });
    return { status: 200, body: { ok: true, checks: delMes } };
  }
  if (op === 'pago-aprobar' || op === 'umbral-save') {
    if (!admin) return { status: 403, body: { error: 'Solo un administrador aprueba pagos.' } };
    const pagos = await db.get(PAGOS_KEY);
    const aprobados = { ...(pagos.aprobados || {}) };
    let umbral = cleanUmbral(pagos.umbral);
    if (op === 'pago-aprobar') {
      const id = String(body.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) return { status: 400, body: { error: 'Pago inválido.' } };
      if (body.quitar) delete aprobados[id]; else aprobados[id] = { by: quien, at: ahora };
    } else umbral = cleanUmbral(body.umbral);
    const recortado = Object.fromEntries(Object.entries(aprobados).sort((a, b) => String(b[1].at).localeCompare(String(a[1].at))).slice(0, 2000));
    await db.put(PAGOS_KEY, { umbral, aprobados: recortado });
    return { status: 200, body: { ok: true, umbral, aprobados: recortado } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
