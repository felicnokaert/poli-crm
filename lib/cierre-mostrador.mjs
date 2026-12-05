// Rendición de caja del Mostrador MdP por mail (05/12, Felipe). Antes Ezequiel armaba a mano el Excel «Rendición de caja»
// y se lo mandaba a Juan, David y Karen. Ahora sale solo desde info@ (aviso 'cierre-mostrador' de «Avisos por mail»):
//  - apenas se guarda el cierre de las cajas del Mostrador (Cobros → Cierre de caja llama a la action 'recibos' op
//    'cierre-mostrador'), o
//  - a las 17:30 argentinas si nadie lo guardó (cuelga del reloj del Fichero, cada 5 min de 6 a 20 h; no suma crons).
// Nunca en sábado, domingo, feriado ni día cerrado (lib/working-day.mjs), nunca dos veces el mismo día (crm_system_status
// 'cierre-mostrador-mail') y nunca con lo automático en pausa. La prueba («Mandarme una prueba», solo administradores)
// va solo a quien la pide, con «[PRUEBA]», y no marca el día. Solo lee: no escribe en las cajas ni en Contabilium.
import { db } from './mercadolibre.mjs';
import { serviceHeaders } from './corporate-auth.mjs';
import { gmailEnabled, refreshAccessToken, sendMessage } from './gmail.mjs';
import { senderFor } from './company-mailbox.mjs';
import { recipientsFor } from './mail-alerts.mjs';
import { mimeLogistica } from './logistica-mail.mjs';
import { workingDays } from './working-day.mjs';
import { arToday } from '../src/ar-date.mjs';
import {
  CIERRE_MOSTRADOR_KEY, armarRendicion, debeMandar, esCajaMostrador, filasExcel, mailRendicion, nombreArchivo,
} from '../src/cierre-mostrador.mjs';

const PAUSE_KEY = 'automations-pause';

/** Lee del esquema recibos (cajas, cierres) y el saldo de cada caja al día (función saldos_cajas_al). */
export function recibosReader(environment = process.env, http = fetch) {
  const base = `${environment.SUPABASE_URL}/rest/v1`;
  const ok = async (response) => { if (!response.ok) throw new Error(`Base: HTTP ${response.status}`); return response.json(); };
  return {
    get: async (path) => ok(await http(`${base}/${path}`, { headers: serviceHeaders(environment, { 'Accept-Profile': 'recibos' }) })),
    rpc: async (fn, args) => ok(await http(`${base}/rpc/${fn}`, { method: 'POST', headers: serviceHeaders(environment, { 'Content-Profile': 'recibos', 'Content-Type': 'application/json' }), body: JSON.stringify(args) })),
  };
}

/** Nombre de quien cerró (auth.users): full_name o la parte del mail antes de la @. */
async function nombresDe(ids, environment, http) {
  const out = {};
  for (const id of [...new Set(ids.filter(Boolean))].slice(0, 5)) {
    try {
      const response = await http(`${environment.SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(id)}`, { headers: serviceHeaders(environment) });
      if (!response.ok) continue;
      const user = await response.json();
      const nombre = String(user?.user_metadata?.full_name || '').trim() || String(user?.email || '').split('@')[0];
      if (nombre) out[id] = nombre;
    } catch { /* sin nombre */ }
  }
  return out;
}

/** Junta lo del día y arma la rendición. reader se puede reemplazar en las pruebas. */
export async function datosRendicion(fecha, { environment = process.env, http = fetch, reader = null, nombres = null } = {}) {
  const r = reader || recibosReader(environment, http);
  const [cajas, saldos] = await Promise.all([
    r.get('cajas?select=id,nombre,tipo,moneda,activa&limit=500'),
    r.rpc('saldos_cajas_al', { p_fecha: fecha }),
  ]);
  const mostrador = (cajas || []).filter(esCajaMostrador);
  let cierres = [];
  if (mostrador.length) {
    const ids = mostrador.map((c) => c.id).join(',');
    const campos = 'caja_id,saldo_sistema,saldo_contado,diferencia,cerrado_por,cerrado_at';
    try { cierres = await r.get(`cierres_caja?select=${campos},billetes&fecha=eq.${fecha}&caja_id=in.(${ids})`); } catch {
      // Sin la columna billetes (migración 20261207_cierre_billetes sin aplicar) se lee igual, sin el detalle.
      cierres = await r.get(`cierres_caja?select=${campos}&fecha=eq.${fecha}&caja_id=in.(${ids})`);
    }
  }
  const quienes = nombres || await nombresDe((cierres || []).map((c) => c.cerrado_por), environment, http);
  return armarRendicion({ fecha, cajas, saldos, cierres, nombres: quienes });
}

/** El Excel con el formato del de Ezequiel (ExcelJS, ya está en el repositorio). Devuelve base64. */
export async function excelRendicion(rend) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Grupo Poliplast';
  const ws = wb.addWorksheet('Rendición de caja');
  ws.columns = [{ width: 32 }, { width: 14 }, { width: 18 }];
  const plata = '"$" #,##0.00';
  for (const fila of filasExcel(rend)) {
    const row = ws.addRow(fila.celdas.map((v) => (v === null ? null : v)));
    const [a, b, c] = [row.getCell(1), row.getCell(2), row.getCell(3)];
    if (fila.estilo === 'titulo') a.font = { bold: true, size: 14 };
    if (fila.estilo === 'seccion') a.font = { bold: true };
    if (fila.estilo === 'encabezado') for (const cell of [a, b, c]) { cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF242424' } }; }
    if (['plata', 'total', 'diferencia', 'diferencia-mal'].includes(fila.estilo)) {
      c.numFmt = plata;
      if (typeof a.value === 'number') a.numFmt = plata;
    }
    if (fila.estilo === 'total' || fila.estilo === 'diferencia') { a.font = { bold: true }; c.font = { bold: true }; }
    if (fila.estilo === 'diferencia-mal') { a.font = { bold: true }; c.font = { bold: true, color: { argb: 'FFC62828' } }; }
  }
  return Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
}

/** Manda la rendición desde info@. prueba: a `para` (quien la pidió), sin marcar el día. */
export async function mandarRendicion(environment, http, store, { fecha, rend = null, para = '', prueba = false, now = Date.now(), motivo = '' } = {}) {
  const dia = fecha || arToday(now);
  const rendicion = rend || await datosRendicion(dia, { environment, http });
  let to = para;
  if (!prueba) {
    const dest = await recipientsFor('cierre-mostrador', store);
    if (!dest.activo) return { ok: false, skipped: 'apagado' };
    to = dest.to;
  }
  if (!to) return { ok: false, error: 'La rendición no tiene a quién mandarse.' };
  const anotar = (ok, detail) => (prueba ? null : store.upsert('crm_system_status', [{ key: CIERRE_MOSTRADOR_KEY, last_run_at: new Date(now).toISOString(), ok, detail }]).catch(() => null));
  if (!gmailEnabled(environment)) { await anotar(false, { dia, error: 'Gmail sin configurar' }); return { ok: false, error: 'Gmail sin configurar en el servidor.' }; }
  const sender = await senderFor(store, { environment });
  if (!sender.account || !sender.empresa) { const error = sender.aviso || 'info@ no está conectada.'; await anotar(false, { dia, error }); return { ok: false, error }; }
  const { subject, html } = mailRendicion(rendicion, { prueba });
  let adjunto = null;
  try { adjunto = { nombre: nombreArchivo(dia), b64: await excelRendicion(rendicion) }; } catch { adjunto = null; }
  const accessToken = await refreshAccessToken({ refreshToken: sender.account.refresh_token, clientId: environment.GOOGLE_CLIENT_ID, clientSecret: environment.GOOGLE_CLIENT_SECRET }, http);
  await sendMessage({ accessToken, raw: mimeLogistica({ from: sender.from, to, subject, html, adjunto, nombre: 'Grupo Poliplast' }) }, http);
  await anotar(true, { dia, para: to, motivo, completa: rendicion.completa, diferencia: rendicion.pesos?.diferencia ?? null });
  return { ok: true, para: to, subject, completa: rendicion.completa, conExcel: Boolean(adjunto) };
}

async function leerPausa(store) {
  try { const [row] = await store.select(`crm_system_status?select=detail&key=eq.${PAUSE_KEY}`); return row?.detail?.paused === true; } catch { return false; }
}

/**
 * ¿Toca hoy? La usan el reloj del Fichero (cada 5 min) y el guardado del cierre. Lee el estado, decide con debeMandar
 * y, si corresponde, manda. Devuelve { ok, skipped? }.
 */
export async function rendicionSiToca(environment = process.env, http = fetch, store = null, now = Date.now(), { calendar = null, reader = null } = {}) {
  const base = store || db(environment, http);
  const hoy = arToday(now);
  const dest = await recipientsFor('cierre-mostrador', base);
  if (!dest.activo) return { skipped: 'apagado' };
  const motivoNoHabil = await (calendar || workingDays({ store: base, http })).motivo(hoy);
  if (motivoNoHabil) return { skipped: `día no hábil (${motivoNoHabil})` };
  if (await leerPausa(base)) return { skipped: 'lo automático está en pausa' };
  const [hecho] = await base.select(`crm_system_status?select=detail&key=eq.${CIERRE_MOSTRADOR_KEY}`).catch(() => []);
  if (hecho?.detail?.dia === hoy && hecho?.detail?.para) return { skipped: 'ya salió hoy' };
  const rend = await datosRendicion(hoy, { environment, http, reader });
  const decision = debeMandar({ activo: true, completa: rend.completa, hayCajas: rend.hayCajas, now });
  if (!decision.mandar) return { skipped: decision.motivo };
  return mandarRendicion(environment, http, base, { fecha: hoy, rend, now, motivo: decision.motivo });
}

/** action 'recibos' op 'cierre-mostrador': lo llama Cobros apenas se guarda el cierre de una caja del Mostrador. */
export async function avisoTrasCierre(environment = process.env, http = fetch) {
  try {
    const r = await rendicionSiToca(environment, http);
    if (r.ok) return { status: 200, body: { ok: true, enviado: true, para: r.para } };
    return { status: 200, body: { ok: true, enviado: false, motivo: r.skipped || r.error || '' } };
  } catch (error) {
    return { status: 200, body: { ok: false, enviado: false, motivo: String(error?.message || error).slice(0, 200) } };
  }
}

/** op 'cierre-mostrador-prueba' (action 'automation-pause', solo administradores): solo a quien lo pide. */
export async function pruebaRendicion(caller, environment = process.env, http = fetch, now = Date.now()) {
  try {
    const r = await mandarRendicion(environment, http, db(environment, http), { para: caller.email, prueba: true, now });
    return { status: r.ok ? 200 : 400, body: r };
  } catch (error) {
    return { status: 400, body: { ok: false, error: String(error?.message || error).slice(0, 200) } };
  }
}
