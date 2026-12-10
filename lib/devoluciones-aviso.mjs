// Devoluciones de Mercado Libre «A revisar» → mail a Ventas ecommerce (30/11, Felipe vía el chat de Logística).
// Las devoluciones las carga expedición en Logística → Etiquetas → Devoluciones (base de conteo, coldwrbfxpdfutbekysr,
// tabla etq_devoluciones, lectura con la clave pública). Cuando una queda resultado «revisar» y sin resolver, sale UN
// mail (con todas las nuevas de esa pasada) desde el Gmail conectado de felipe@ a Yuliani y Brenda. Cada devolución se
// avisa una sola vez: las avisadas quedan en crm_system_status key devoluciones-avisadas. Solo lee la base de conteo.
import { senderFor } from './company-mailbox.mjs';
import { recipientsFor } from './mail-alerts.mjs';
import { safeEqual } from './safe-equal.mjs';
import { db } from './mercadolibre.mjs';
import { buildRawMessage, refreshAccessToken, sendMessage, gmailEnabled } from './gmail.mjs';
import { CONTEO_URL, CONTEO_ANON } from '../src/logistica/conteo-db.js';
import { workingDays } from './working-day.mjs';

export const DEV_AVISO_TO = 'yuliani@grupopoliplast.com.ar,brenda@grupopoliplast.com.ar';
export const DEV_AVISO_FROM = 'felipe@grupopoliplast.com.ar';
export const DEV_KEY = 'devoluciones-avisadas';
const APP_URL = 'https://app.grupopoliplast.com.ar/';
const DIAS = 7; // solo se avisan las cargadas en la última semana
const MAX_IDS = 400;

const text = (value, max = 300) => String(value ?? '').trim().slice(0, max);
const fecha = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

// Las que corresponde avisar: «revisar», sin resolver, no de prueba, activas y no avisadas antes.
export function pendientesDeAviso(rows = [], avisadas = []) {
  const seen = new Set(avisadas);
  return rows.filter((row) => row?.id && row.resultado === 'revisar' && !row.resuelto_at && row.prueba !== true && row.activo !== false && !seen.has(row.id));
}

function lineaTexto(linea = {}) {
  const producto = [text(linea.sku, 60), text(linea.descripcion, 100)].filter(Boolean).join(' · ') || 'Producto sin identificar';
  const cantidades = linea.esperado != null || linea.recibido != null ? ` — esperado ${linea.esperado ?? '?'}, recibido ${linea.recibido ?? '?'}` : '';
  const estado = linea.estado && linea.estado !== 'buen' ? ` — ${text(linea.estado, 30)}` : '';
  const nota = linea.nota ? ` (${text(linea.nota, 160)})` : '';
  return `   • ${producto}${cantidades}${estado}${nota}`;
}

export function avisoDevoluciones(rows = []) {
  const n = rows.length;
  const lines = [n === 1 ? 'Expedición marcó una devolución de Mercado Libre «A revisar».' : `Expedición marcó ${n} devoluciones de Mercado Libre «A revisar».`, ''];
  rows.forEach((row, index) => {
    lines.push(`${n > 1 ? `${index + 1}. ` : ''}${text(row.cuenta, 40) || 'Cuenta sin dato'} · etiqueta ${text(row.etiqueta, 40) || '—'}${row.devolucion_ml ? ` · devolución ML ${text(row.devolucion_ml, 30)}` : ''}`);
    if (row.comprador) lines.push(`   Comprador: ${text(row.comprador, 80)}`);
    if (row.motivo) lines.push(`   Motivo: ${text(row.motivo, 160)}`);
    if (row.transportista) lines.push(`   Llegó por: ${text(row.transportista, 60)}`);
    for (const linea of Array.isArray(row.lineas) ? row.lineas.slice(0, 12) : []) lines.push(lineaTexto(linea));
    if (row.nota) lines.push(`   Nota de expedición: ${text(row.nota, 300)}`);
    lines.push(`   Cargó: ${[text(row.por, 40), text(row.deposito, 40), fecha(row.creado)].filter(Boolean).join(' · ')}`);
    if (Array.isArray(row.fotos) && row.fotos.length) lines.push(`   Fotos: ${row.fotos.length} (se ven en la app)`);
    lines.push('');
  });
  lines.push(`Para verla y resolverla: ${APP_URL} → Logística → Etiquetas → Devoluciones.`);
  const first = rows[0] || {};
  const subject = n === 1 ? `Devolución ML a revisar — ${text(first.cuenta, 40) || 'sin cuenta'} · ${text(first.etiqueta, 30) || ''}`.trim() : `${n} devoluciones de Mercado Libre a revisar`;
  return { subject, body: lines.join('\n') };
}

async function leerDevoluciones(http, now) {
  const desde = new Date(now - DIAS * 86400000).toISOString();
  const url = `${CONTEO_URL}/rest/v1/etq_devoluciones?select=id,creado,por,deposito,etiqueta,transportista,cuenta,comprador,motivo,devolucion_ml,lineas,resultado,nota,fotos,resuelto_at,prueba,activo&resultado=eq.revisar&resuelto_at=is.null&creado=gte.${encodeURIComponent(desde)}&order=creado.asc&limit=100`;
  const response = await http(url, { headers: { apikey: CONTEO_ANON, Authorization: `Bearer ${CONTEO_ANON}` } });
  if (!response.ok) throw new Error(`base de conteo: HTTP ${response.status}`);
  return response.json();
}

export async function avisarDevoluciones(store, environment = process.env, http = fetch, now = Date.now(), { calendar = null } = {}) {
  const [state] = await store.select(`crm_system_status?select=detail&key=eq.${DEV_KEY}&limit=1`).catch(() => []);
  const avisadas = Array.isArray(state?.detail?.ids) ? state.detail.ids : [];
  const nuevas = pendientesDeAviso(await leerDevoluciones(http, now), avisadas);
  if (!nuevas.length) return { ok: true, nuevas: 0 };
  // 5/12 (Felipe): sábados, domingos y feriados no sale el mail. No se marcan como avisadas: salen en la primera pasada
  // del próximo día hábil.
  const hoy = await (calendar || workingDays({ store, http })).hoy(now);
  if (!hoy.habil) return { ok: true, nuevas: nuevas.length, skipped: `día no hábil (${hoy.motivo}): salen el próximo día hábil` };
  // 5/12: a quién va sale de «Avisos por mail» (si nadie lo cambió, DEVOLUCIONES_AVISO_TO o Yuliani y Brenda). Apagado = no avisa
  // y no las marca como avisadas (cuando se prenda, llegan).
  const dest = await recipientsFor('devoluciones', store, { fallback: environment.DEVOLUCIONES_AVISO_TO || DEV_AVISO_TO });
  if (!dest.activo) return { ok: true, nuevas: nuevas.length, skipped: 'aviso apagado' };
  if (!gmailEnabled(environment)) return { ok: false, nuevas: nuevas.length, error: 'Gmail sin configurar' };
  // 04/12 (Felipe: «todos los mails desde info@»): sale desde info@; si no está conectada, desde DEVOLUCIONES_AVISO_FROM (felipe@).
  const sender = await senderFor(store, { fallback: text(environment.DEVOLUCIONES_AVISO_FROM || DEV_AVISO_FROM, 120), environment });
  const to = text(dest.to, 400);
  if (!sender.account) return { ok: false, nuevas: nuevas.length, error: sender.aviso };
  const { account, from } = sender;
  const accessToken = await refreshAccessToken({ refreshToken: account.refresh_token, clientId: environment.GOOGLE_CLIENT_ID, clientSecret: environment.GOOGLE_CLIENT_SECRET }, http);
  const { subject, body } = avisoDevoluciones(nuevas);
  await sendMessage({ accessToken, raw: buildRawMessage({ from, to, subject, body }) }, http);
  const ids = [...avisadas, ...nuevas.map((row) => row.id)].slice(-MAX_IDS);
  await store.upsert('crm_system_status', [{ key: DEV_KEY, ok: true, detail: { ids, last: nuevas.length }, last_run_at: new Date(now).toISOString() }]);
  return { ok: true, nuevas: nuevas.length, avisadas: nuevas.map((row) => text(row.etiqueta, 30)) };
}

export async function devolucionesCron(request, environment = process.env, http = fetch) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  try {
    return { status: 200, body: await avisarDevoluciones(db(environment, http), environment, http) };
  } catch (error) {
    return { status: 200, body: { ok: false, error: text(error?.message || error, 300) } };
  }
}
