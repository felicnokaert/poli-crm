// Saldos al día (02/12, Felipe: «los saldos están mal»). El saldo de un comprobante cambia cuando se cobra, pero la copia
// solo relee la última semana: una factura de hace dos meses cobrada ayer seguía figurando como adeudada (MAS TIN tenía
// dos facturas en pesos de junio y septiembre con saldo que en Contabilium ya no debe). Acá se vuelven a leer, de a pocos,
// los comprobantes que la copia tiene CON saldo, empezando por los que hace más que no se leen, y se actualiza solo su
// saldo. Solo LEE Contabilium (GET del detalle de cada comprobante, la misma ruta que ya traen los renglones).
// También hay una prueba de solo lectura de rutas posibles de «cuenta corriente» (no hay ninguna confirmada).
import { serviceHeaders } from './corporate-auth.mjs';
import { ITEM_COMPANIES, contabiliumToken, fetchDetail } from './contabilium-items.mjs';
import { typeShape } from './contabilium-create-probe.mjs';

const API = 'https://rest.contabilium.com';
export const SALDOS_KEY = 'contabilium-saldos';
export const CC_PROBE_KEY = 'contabilium-cc-probe';

/** «1.066.400,00» o 1066400 → número; null si no hay dato (ojo: 0 es un dato válido: quedó cobrado). */
export function saldoOf(detail) {
  const value = detail?.Saldo;
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  const parsed = /^-?[\d.]+,\d+$/.test(text) ? Number(text.replace(/\./g, '').replace(',', '.')) : Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

async function patchSaldo(environment, http, row, fields) {
  const url = `${environment.SUPABASE_URL}/rest/v1/contabilium_comprobantes?company=eq.${encodeURIComponent(row.company)}&id=eq.${encodeURIComponent(row.id)}`;
  const response = await http(url, { method: 'PATCH', headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }), body: JSON.stringify(fields) });
  if (!response.ok) throw new Error(`no se pudo guardar el saldo (HTTP ${response.status})`);
}

/** Los comprobantes con saldo que hace más que no se leen (sin borradores ni notas de crédito viejas ya aplicadas). */
export function pendingPath(limit = 40, company = '', clienteIds = []) {
  const filters = [
    'select=company,id,tipo,numero,saldo,synced_at',
    'or=(saldo.gt.0.5,saldo.lt.-0.5)',
    'numero=not.like.*-00000000',
    'not.and=(tipo.like.NC*,saldo.lt.0)',
    'order=synced_at.asc.nullsfirst',
    `limit=${limit}`,
  ];
  if (company) filters.push(`company=eq.${encodeURIComponent(company)}`);
  // 04/12: «Volver a leer este cliente» (Facturación → Reporte de Contabilium): solo los comprobantes de esas fichas.
  const ids = (Array.isArray(clienteIds) ? clienteIds : []).map((id) => String(id).replace(/\D/g, '')).filter(Boolean).slice(0, 10);
  if (ids.length) filters.push(`cliente_id=in.(${ids.join(',')})`);
  return `contabilium_comprobantes?${filters.join('&')}`;
}

/**
 * Una vuelta: relee hasta `limit` comprobantes con saldo. Si el detalle no trae el campo Saldo, NO toca nada y lo cuenta
 * en sinSaldo (así se ve si esta ruta sirve). Devuelve { leidos, cambiaron, cobrados, sinSaldo, errores }.
 */
export async function refreshOpenSaldos(environment, http, db, { deadline, now = Date.now, limit = 40, company = '', clienteIds = [] } = {}) {
  const out = { leidos: 0, cambiaron: 0, cobrados: 0, sinSaldo: 0, errores: 0, pendientes: 0 };
  const rows = await db.select(pendingPath(limit, company, clienteIds));
  out.pendientes = rows.length;
  const tokens = new Map();
  for (const row of rows) {
    if (deadline && now() > deadline) break;
    if (!ITEM_COMPANIES.includes(row.company)) continue;
    try {
      if (!tokens.has(row.company)) tokens.set(row.company, await contabiliumToken(environment, row.company, http).catch(() => null));
      const accessToken = tokens.get(row.company);
      if (!accessToken) { out.errores += 1; continue; }
      const detail = await fetchDetail(row.id, accessToken, http);
      const sameId = String(detail?.Id ?? detail?.ID ?? detail?.id ?? '') === String(row.id);
      const saldo = saldoOf(detail);
      if (!sameId || saldo === null) { out.sinSaldo += 1; if (out.sinSaldo >= 3 && !out.leidos) break; continue; }
      await patchSaldo(environment, http, row, { saldo, synced_at: new Date(now()).toISOString() });
      out.leidos += 1;
      if (Math.abs(saldo - (Number(row.saldo) || 0)) > 0.005) out.cambiaron += 1;
      if (Math.abs(saldo) <= 0.5) out.cobrados += 1;
    } catch (error) {
      out.errores += 1;
      out.error = String(error?.message || error).slice(0, 160);
      if (/\b429\b/.test(out.error)) break; // Contabilium pide calma: sigue en la próxima vuelta
    }
  }
  const at = new Date(now()).toISOString();
  await db.upsert('crm_system_status', [{ key: SALDOS_KEY, ok: !out.errores && !out.sinSaldo, last_run_at: at, detail: { at, ...out } }]).catch(() => {});
  return out;
}

// ¿Contabilium da la cuenta corriente (saldo por cliente) por API? No hay ninguna ruta confirmada: se prueban, en SOLO
// LECTURA (GET), las que suenan posibles con un cliente que tenga saldo, y se guarda qué contestó cada una (estado y
// nombres de campo, sin importes ni datos del cliente) en crm_system_status key contabilium-cc-probe.
export function ccProbePaths(clientId = '') {
  const id = encodeURIComponent(clientId);
  return [
    `/api/clientes/${id}`,
    `/api/clientes/${id}/cuentacorriente`,
    `/api/clientes/cuentaCorriente?id=${id}`,
    `/api/clientes/getCuentaCorriente?id=${id}`,
    `/api/clientes/saldo?id=${id}`,
    `/api/clientes/getSaldo?id=${id}`,
    `/api/cuentacorriente/search?idCliente=${id}&page=1&pageSize=5`,
    `/api/cuentaCorriente/${id}`,
    `/api/cuentascorrientes/search?idPersona=${id}&page=1&pageSize=5`,
    `/api/reportes/cc?idPersona=${id}`,
    `/api/reportes/cuentaCorriente?idPersona=${id}`,
    `/api/cobranzas/search?filtro=&page=1&pageSize=5`,
    `/api/cobranzas/search?idCliente=${id}&page=1&pageSize=5`,
    `/api/recibos/search?filtro=&page=1&pageSize=5`,
    `/api/comprobantes/search?filtro=&idCliente=${id}&fechaDesde=2019-01-01&fechaHasta=2030-01-01&page=1&pageSize=5`,
  ];
}

export async function probeCuentaCorriente(environment, http, db, { company = 'POLIPLAST', now = Date.now } = {}) {
  const [sample] = await db.select(`contabilium_comprobantes?select=id,cliente_id&company=eq.${encodeURIComponent(company)}&saldo=gt.0.5&numero=not.like.*-00000000&tipo=like.FC*&order=fecha.desc&limit=1`);
  if (!sample?.cliente_id) return { error: 'no hay un cliente con saldo para probar' };
  const accessToken = await contabiliumToken(environment, company, http);
  const results = [];
  const read = async (path, shown, ms = 12000) => {
    try {
      const response = await http(`${API}${path}`, { method: 'GET', headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
      const text = await response.text().catch(() => '');
      let shape = null; let total = null;
      if (response.ok) { try { const body = JSON.parse(text); shape = typeShape(body); total = typeof body?.TotalItems === 'number' ? body.TotalItems : null; } catch { shape = 'no es JSON'; } }
      results.push({ path: shown, status: response.status, shape, total });
    } catch (caught) { results.push({ path: shown, status: 0, shape: String(caught?.message || caught).slice(0, 100) }); }
  };
  for (const path of ccProbePaths(sample.cliente_id)) await read(path, path.replace(encodeURIComponent(sample.cliente_id), '{cliente}'));
  // 04/12: /api/cobranzas/search no contestó en 8 s con dos años (03/12). Con una semana y 25 s: si responde, de ahí
  // salen los cobros a cuenta sin imputar que hoy solo se ven en el reporte de saldos de Contabilium.
  const hoy = new Date(now()).toISOString().slice(0, 10);
  const semana = new Date(now() - 7 * 86400000).toISOString().slice(0, 10);
  await read(`/api/cobranzas/search?fechaDesde=${semana}&fechaHasta=${hoy}&page=1&pageSize=5`, '/api/cobranzas/search (última semana)', 25000);
  // El detalle de un comprobante: ¿trae Saldo y Pagos? (de eso depende la actualización de saldos)
  await read(`/api/comprobantes/?id=${encodeURIComponent(sample.id)}`, '/api/comprobantes/?id={comprobante}');
  const at = new Date(now()).toISOString();
  await db.upsert('crm_system_status', [{ key: CC_PROBE_KEY, ok: results.some((row) => row.status === 200), last_run_at: at, detail: { at, company, results } }]).catch(() => {});
  return { at, company, results };
}
