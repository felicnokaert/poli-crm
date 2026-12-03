// Contabilium «casi en tiempo real» (30/11, Felipe: «facturé hace 5 minutos y no aparece a menos que toque un botón»).
// Contabilium no avisa solo (su API no tiene webhooks), así que cada 5 minutos, en horario de trabajo, se trae SOLO lo
// nuevo: los comprobantes de los últimos 2 días de las 4 empresas (también los que cambiaron de fecha o de importe) y sus
// renglones (productos), que son los que usan Entregas parciales, Stock (ventas), Ranking y Recibos.
// El reloj es pg_cron en la base del CRM (Vercel gratis solo deja crons diarios): llama a /api/admin-users?cron=contabilium-reciente
// con el token de crm_cron_tokens (solo lo leen la base y el servidor; nunca pasa por el navegador ni por el chat).
import { isDraftComprobante } from '../src/contabilium-draft.mjs';
import { addDays, arToday, comprobanteRow, mlComprobanteRow } from './contabilium.mjs';
import { ITEM_COMPANIES, contabiliumToken, dailyRates, fetchDetail, itemRows, rateFor, store } from './contabilium-items.mjs';
import { safeEqual } from './safe-equal.mjs';
import { refreshOpenSaldos } from './contabilium-saldos.mjs';

const API = 'https://rest.contabilium.com';
const PAGE_SIZE = 50;
export const RECENT_CRON = 'contabilium-reciente';

/** Horario de trabajo argentino: lunes a sábado de 7 a 21 (fuera de eso no hay facturación nueva y no se gasta). */
export function enHorario(now = Date.now()) {
  const ar = new Date(now - 3 * 3600000);
  const dow = ar.getUTCDay(); const h = ar.getUTCHours();
  return dow !== 0 && h >= 7 && h < 21;
}

/**
 * 02/12: pg_cron llama cada 2 minutos (antes 5). Los saldos (40 comprobantes releídos por vuelta) siguen yendo cada ~6
 * minutos para no multiplicar por 2,5 los pedidos a Contabilium: corren cuando el minuto argentino es múltiplo de 6
 * (con tolerancia de 1 minuto por si pg_cron se atrasa).
 */
export function saldosToca(now = Date.now()) {
  return new Date(now).getUTCMinutes() % 6 < 2;
}

/** Qué comprobantes hay que volver a leer en detalle: los nuevos y los que cambiaron (fecha, tipo, número o total). */
export function cambiaron(nuevos = [], guardados = []) {
  const prev = new Map(guardados.map((row) => [`${row.company}|${row.id}`, row]));
  return nuevos.filter((row) => {
    const p = prev.get(`${row.company}|${row.id}`);
    return !p || p.fecha !== row.fecha || p.tipo !== row.tipo || p.numero !== row.numero || Number(p.total) !== Number(row.total);
  });
}

async function tokenAuth(request, environment, db) {
  if (environment.CRON_SECRET && safeEqual(request.headers?.authorization || '', `Bearer ${environment.CRON_SECRET}`)) return true;
  const given = String(request.headers?.['x-cron-token'] || '');
  if (!given) return false;
  const rows = await db.select(`crm_cron_tokens?select=token&name=eq.${RECENT_CRON}`).catch(() => []);
  return Boolean(rows?.[0]?.token) && safeEqual(given, rows[0].token);
}

async function syncRecentCompany(company, environment, http, db, { now = Date.now, deadline } = {}) {
  const today = arToday(now());
  const from = addDays(today, -2);
  const accessToken = await contabiliumToken(environment, company, http);
  const found = [];
  for (let page = 1; page <= 4 && now() < deadline; page += 1) {
    const query = new URLSearchParams({ filtro: '', fechaDesde: from, fechaHasta: today, page: String(page), pageSize: String(PAGE_SIZE) });
    const response = await http(`${API}/api/comprobantes/search?${query}`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
    if (response.status === 429) break; // Contabilium pide calma: sigue en la próxima vuelta
    if (!response.ok) throw new Error(`búsqueda: HTTP ${response.status}`);
    const body = await response.json().catch(() => null);
    const items = Array.isArray(body?.Items) ? body.Items : Array.isArray(body) ? body : [];
    found.push(...items);
    if (items.length < PAGE_SIZE) break;
  }
  const rows = found.map((item) => comprobanteRow(item, company)).filter(Boolean);
  const mlRows = found.map((item) => mlComprobanteRow(item, company)).filter(Boolean);
  const ids = [...rows, ...mlRows].map((row) => row.id);
  const prev = ids.length ? await db.select(`contabilium_comprobantes?select=company,id,fecha,tipo,numero,total&company=eq.${company}&id=in.(${ids.map(encodeURIComponent).join(',')})`).catch(() => []) : [];
  const prevMl = ids.length ? await db.select(`contabilium_comprobantes_ml?select=company,id,fecha,tipo,numero,total&company=eq.${company}&id=in.(${ids.map(encodeURIComponent).join(',')})`).catch(() => []) : [];
  // también los que todavía no tienen renglones leídos (una vuelta no alcanza a leer todos: siguen en la próxima)
  const seen = ids.length ? await db.select(`contabilium_items_seen?select=comprobante_id&company=eq.${company}&comprobante_id=in.(${ids.map(encodeURIComponent).join(',')})`).catch(() => []) : [];
  const leidos = new Set((seen || []).map((row) => String(row.comprobante_id)));
  const cambiadosIds = new Set([...cambiaron(rows, prev), ...cambiaron(mlRows, prevMl)].map((row) => row.id));
  const pendiente = (row) => cambiadosIds.has(row.id) || !leidos.has(String(row.id));
  const changed = [...rows.filter(pendiente), ...mlRows.filter(pendiente).map((row) => ({ ...row, canal: 'ml' }))];
  await db.upsert('contabilium_comprobantes', rows);
  await db.upsert('contabilium_comprobantes_ml', mlRows);
  // renglones: solo de lo nuevo o cambiado (venta, cotización-venta y notas de crédito)
  const list = changed.filter((row) => /^(FC|NC|COT)/.test(String(row.tipo || '')) && !isDraftComprobante(row)).map((row) => ({ company, id: row.id, tipo: row.tipo, fecha: row.fecha, moneda: row.raw?.IDMoneda == null ? row.moneda ?? null : String(row.raw.IDMoneda), tc: row.raw?.TipoDeCambio == null ? row.tc ?? null : String(row.raw.TipoDeCambio), canal: row.canal }));
  const rates = dailyRates(list);
  let read = 0; let errors = 0;
  for (const row of list) {
    if (now() > deadline) break;
    row.tcDay = rateFor(row, rates);
    try {
      const detail = await fetchDetail(row.id, accessToken, http);
      const items = itemRows(row, detail);
      await db.upsert('contabilium_items', items);
      await db.upsert('contabilium_items_seen', [{ company, comprobante_id: String(row.id), items: items.length, error: null, fetched_at: new Date(now()).toISOString() }]);
      read += 1;
    } catch { errors += 1; }
  }
  return { company, found: found.length, changed: changed.length, read, errors };
}

/** El pedido de cada 5 minutos. Fuera de horario no hace nada. */
export async function contabiliumRecentCron(request, environment = process.env, http = fetch, { now = Date.now } = {}) {
  const db = store(environment, http);
  if (!(await tokenAuth(request, environment, db))) return { status: 401, body: { error: 'No autorizado.' } };
  if (!enHorario(now())) return { status: 200, body: { ok: true, skipped: 'fuera de horario' } };
  const started = now();
  const results = [];
  for (const company of ITEM_COMPANIES) {
    if (now() > started + 40000) break;
    try { results.push(await syncRecentCompany(company, environment, http, db, { now, deadline: Math.min(started + 48000, now() + 14000) })); }
    catch (error) { results.push({ company, error: String(error?.message || error).slice(0, 200) }); }
  }
  // 02/12: con el tiempo que sobra, se vuelven a leer los comprobantes con saldo que hace más que no se leen (si se
  // cobraron, dejan de figurar como deuda). Si falla, lo nuevo ya quedó guardado igual.
  let saldos = null;
  if (saldosToca(started) && now() < started + 44000) {
    try { saldos = await refreshOpenSaldos(environment, http, db, { now, deadline: started + 52000, limit: 40 }); }
    catch (error) { saldos = { error: String(error?.message || error).slice(0, 200) }; }
  }
  return { status: 200, body: { ok: results.every((row) => !row.error), results, saldos } };
}
