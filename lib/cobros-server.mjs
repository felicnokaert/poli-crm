// Cobros en el servidor (03/12): lo que no se puede hacer desde el navegador con la sesión de la persona.
//  * op 'sugerir-imputacion': la IA lee lo que dice el comprobante y propone a qué facturas abiertas va el pago (solo propone).
//  * op 'enviar-recibo': manda el PDF del recibo por mail desde info@ (casilla de la empresa; si no está, la de quien lo pide). La persona revisó el mail antes.
// Los dos los llaman solo quienes tienen Cobros (lo controla recibosAdmin en lib/recibos-api.mjs).
import { db } from './mercadolibre.mjs';
import { serviceHeaders } from './corporate-auth.mjs';
import { gmailEnabled, refreshAccessToken, sendMessage } from './gmail.mjs';
import { workingDays, fechaCorta } from './working-day.mjs';
import { enqueueNotice } from './pending-notices.mjs';
import { ASSISTANT_MODEL, thinkingFor } from './assistant-ai.mjs';
import { senderFor } from './company-mailbox.mjs';

const API = 'https://api.anthropic.com/v1/messages';
const MAX_FACTURAS = 40;

export const PROMPT_IMPUTACION = [
  'Sos el asistente de cobranzas de Grupo Poliplast (Argentina). Te paso lo que se leyó de un comprobante de pago de un cliente y la lista de sus facturas abiertas en Contabilium.',
  'Decí a qué facturas corresponde el pago. Reglas: usá solo ids de la lista; si el comprobante cita números de factura, esos van primero; si no, buscá las que sumen el importe (las facturas en USD se pasan a pesos con el TC dado); si no hay forma clara, devolvé la lista vacía. No inventes.',
  'Respondé SOLO un JSON: {"ids":["…"],"motivo":"una frase corta en español"}.',
].join('\n');

/** Arma el pedido a la IA con lo mínimo: texto leído, importe, TC y facturas (sin datos de contacto). */
export function pedidoImputacion({ texto = '', importeArs = 0, tc = 0, facturas = [] } = {}) {
  const lista = facturas.slice(0, MAX_FACTURAS).map((f) => `${f.id} | ${f.tipo || ''} ${f.numero || ''} | fecha ${f.fecha || '—'} | saldo ${f.moneda === 'USD' ? 'USD' : '$'} ${Number(f.saldo) || 0}`).join('\n');
  return `Importe cobrado (bruto, en pesos): ${Number(importeArs) || 0}\nTC del día: ${Number(tc) || 'sin dato'}\nLo que dice el comprobante:\n${String(texto).slice(0, 3000)}\n\nFacturas abiertas:\n${lista || '(ninguna)'}`;
}

export function leerRespuestaImputacion(text = '', facturas = []) {
  const match = String(text).match(/\{[\s\S]*\}/);
  if (!match) return { ids: [], motivo: 'La IA no dio una respuesta clara.' };
  try {
    const data = JSON.parse(match[0]);
    const validos = new Set(facturas.map((f) => String(f.id)));
    const ids = (Array.isArray(data.ids) ? data.ids : []).map(String).filter((id) => validos.has(id));
    return { ids: [...new Set(ids)], motivo: String(data.motivo || '').slice(0, 240) };
  } catch {
    return { ids: [], motivo: 'La IA no dio una respuesta clara.' };
  }
}

export async function sugerirImputacion(request, environment = process.env, http = fetch) {
  if (!environment.ANTHROPIC_API_KEY) return { status: 503, body: { error: 'Falta la clave de la IA en el servidor.' } };
  const facturas = Array.isArray(request.body?.facturas) ? request.body.facturas.filter((f) => f && f.id) : [];
  if (!facturas.length) return { status: 200, body: { ok: true, ids: [], motivo: 'El cliente no tiene facturas abiertas.' } };
  const model = environment.ASSISTANT_MODEL || ASSISTANT_MODEL;
  const payload = { model, max_tokens: 600, ...thinkingFor(model), system: PROMPT_IMPUTACION, messages: [{ role: 'user', content: pedidoImputacion({ texto: request.body?.texto, importeArs: request.body?.importeArs, tc: request.body?.tc, facturas }) }] };
  const headers = { 'Content-Type': 'application/json', 'x-api-key': environment.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', ...(environment.ANTHROPIC_WORKSPACE_ID ? { 'anthropic-workspace-id': environment.ANTHROPIC_WORKSPACE_ID } : {}) };
  try {
    const response = await http(API, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(40000) });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      console.error('cobros-ia', response.status, body?.error?.type);
      return { status: 502, body: { error: `La IA no respondió (${response.status}).` } };
    }
    const text = (body?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    return { status: 200, body: { ok: true, ...leerRespuestaImputacion(text, facturas) } };
  } catch (error) {
    return { status: 504, body: { error: `La IA tardó demasiado: ${error?.message || error}` } };
  }
}

// ─────────────────────────── Mail del recibo con el PDF adjunto ───────────────────────────

const b64 = (buffer) => Buffer.from(buffer).toString('base64').replace(/(.{76})/g, '$1\r\n');
const b64url = (text) => Buffer.from(text, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const header = (value) => String(value).replace(/[\r\n]+/g, ' ').trim();
const encoded = (text) => (/^[\x20-\x7e]*$/.test(text) ? header(text) : `=?UTF-8?B?${Buffer.from(header(text), 'utf8').toString('base64')}?=`);

/** Mensaje con texto + adjuntos (multipart/mixed), listo para la API de Gmail (base64url). */
export function mensajeConAdjuntos({ from, to = [], subject, body, adjuntos = [], boundary = `poliplast-rc-${Date.now().toString(16)}` }) {
  const head = [`From: ${header(from)}`, `To: ${to.map(header).join(', ')}`, `Subject: ${encoded(subject)}`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${boundary}"`];
  const parts = [`--${boundary}\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(Buffer.from(String(body).replace(/\r?\n/g, '\r\n'), 'utf8'))}\r\n`];
  for (const a of adjuntos) {
    const nombre = encoded(String(a.nombre || 'recibo.pdf').replace(/"/g, ''));
    parts.push(`--${boundary}\r\nContent-Type: application/pdf; name="${nombre}"\r\nContent-Disposition: attachment; filename="${nombre}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(a.bytes)}\r\n`);
  }
  return b64url(`${head.join('\r\n')}\r\n\r\n${parts.join('')}--${boundary}--`);
}

const RUTA_SEGURA = /^[\w-]+\/[\w.-]+\.pdf$/;
const validMail = (m) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m);

export async function enviarRecibo(request, caller, environment = process.env, http = fetch, { force = false, calendar = null, now = Date.now() } = {}) {
  if (!gmailEnabled(environment)) return { status: 503, body: { error: 'El envío por Gmail no está configurado en el servidor.' } };
  const to = [...new Set((Array.isArray(request.body?.to) ? request.body.to : []).map((m) => String(m).trim().toLowerCase()).filter(validMail))].slice(0, 5);
  const subject = String(request.body?.subject || '').slice(0, 200);
  const body = String(request.body?.body || '').slice(0, 4000);
  const rutas = (Array.isArray(request.body?.paths) ? request.body.paths : []).map(String).filter((p) => RUTA_SEGURA.test(p)).slice(0, 2);
  if (!to.length) return { status: 400, body: { error: 'Falta un mail válido del cliente.' } };
  if (!subject || !body) return { status: 400, body: { error: 'Falta el asunto o el texto.' } };
  if (!rutas.length) return { status: 400, body: { error: 'Primero subí el PDF del recibo.' } };
  // 03/12 (Felipe): el recibo y el estado de cuenta salen desde info@ (casilla de la empresa); si no está conectada, desde la
  // casilla de quien lo manda, y se avisa.
  const store = db(environment, http);
  // 5/12 (Felipe): a los clientes no les sale nada sábados, domingos ni feriados: el recibo queda en espera y sale el
  // próximo día hábil a las 8 (lib/pending-notices-flush.mjs).
  if (!force) {
    const cal = calendar || workingDays({ store, http });
    const hoy = await cal.hoy(now);
    if (!hoy.habil) {
      const dia = await cal.proximo(hoy.hoy);
      await enqueueNotice(store, { tipo: 'recibo', payload: { by: String(caller.email || '').toLowerCase(), body: { to, subject, body, paths: rutas, nombres: request.body?.nombres || {} } }, motivo: hoy.motivo }, new Date(now));
      return { status: 200, body: { ok: true, queued: true, to, aviso: `Hoy es ${hoy.motivo}: el mail no sale ahora. Queda en espera y sale el ${fechaCorta(dia)} a las 8.` } };
    }
  }
  const sender = await senderFor(store, { fallback: String(caller.email).toLowerCase(), environment });
  if (!sender.account) return { status: 400, body: { error: `${sender.aviso} Un administrador conecta info@ en Cobros → Recibos emitidos.`, code: 'sin_conexion' } };
  const { account, from } = sender;
  const adjuntos = [];
  for (const ruta of rutas) {
    const response = await http(`${environment.SUPABASE_URL}/storage/v1/object/recibos-recibos/${ruta}`, { headers: serviceHeaders(environment) });
    if (!response.ok) return { status: 404, body: { error: 'No encontré el PDF del recibo: volvé a subirlo.' } };
    adjuntos.push({ nombre: request.body?.nombres?.[ruta] || ruta.split('/').pop(), bytes: Buffer.from(await response.arrayBuffer()) });
  }
  try {
    const accessToken = await refreshAccessToken({ refreshToken: account.refresh_token, clientId: environment.GOOGLE_CLIENT_ID, clientSecret: environment.GOOGLE_CLIENT_SECRET }, http);
    const raw = mensajeConAdjuntos({ from, to, subject, body, adjuntos });
    const sent = await sendMessage({ accessToken, raw }, http);
    return { status: 200, body: { ok: true, gmailId: sent.id || '', to, from, empresa: sender.empresa, aviso: sender.aviso } };
  } catch (error) {
    const message = String(error?.message || error).slice(0, 200);
    console.error('cobros-mail', message);
    if (/invalid_grant/.test(message)) return { status: 401, body: { error: 'El acceso a Gmail venció: volvé a conectarlo.', code: 'sin_conexion' } };
    return { status: 502, body: { error: `Gmail no lo mandó: ${message}` } };
  }
}
