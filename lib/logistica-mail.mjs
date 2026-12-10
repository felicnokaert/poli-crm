// Mails de Logística desde la casilla de la EMPRESA (4/12, Felipe: «quiero que info@ mande TODO, hasta los avisos que se le
// hacen a Diego»). La app de conteo (base coldwrbfxpdfutbekysr, funciones etiquetas-corte y entregas-resumen) arma el mail
// (cortes 8/10/12, reporte diario, resumen semanal y mensual, alertas, avisos de cambios) y lo manda acá:
//   POST /api/etiquetas/mail   (X-Api-Key = LABELS_API_KEY o LABELS_API_KEY_NEXT, la misma clave que /api/etiquetas)
//   { subject, html, to?, adjunto?: { nombre, b64 } }      → un mail ya armado (cortes, reportes, alertas)
//   { op: 'aviso', items: [{ creado, modulo, accion, detalle }], total? } → el aviso de cambios (antes lo armaba Apps Script)
// Sale SOLO desde info@ (companyMailbox). Si info@ no está conectada o está en pausa responde 503 { sinCasilla: true } y la
// app de conteo lo manda como antes (Apps Script, «App Poliplast»): así no se pierde ningún aviso mientras tanto.
// Destinatarios: solo los de LOGISTICA_MAIL_PARA (por defecto Diego). Sin datos de compradores: el cuerpo lo arma la app de conteo.
import { companyMailbox, senderFor } from './company-mailbox.mjs';
import { gmailEnabled, refreshAccessToken, sendMessage } from './gmail.mjs';
import { recipientsFor } from './mail-alerts.mjs';
import { workingDays } from './working-day.mjs';
import { enqueueNotice } from './pending-notices.mjs';

export const MAX_ADJUNTO_EN_ESPERA = 1500000; // en base64: un adjunto más grande no se guarda en la espera

export const PARA_POR_DEFECTO = 'diegoraul@grupopoliplast.com.ar';
export const TOPE_DIA = 120; // por instancia (los envíos normales son ~10 por día)
export const MAX_HTML = 200000;
export const MAX_ADJUNTO = 4 * 1024 * 1024; // en base64
const enviados = new Map(); // día → cantidad (best effort, por instancia)

const limpio = (value, max) => String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64');
const b64url = (text) => b64(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const asuntoMime = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const enLineas = (base64) => base64.replace(/(.{76})/g, '$1\r\n');
const diaAR = (now) => new Date(now.getTime() - 3 * 3600000).toISOString().slice(0, 10);
const horaAR = (iso, conSeg = true) => {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const p = new Date(d.getTime() - 3 * 3600000).toISOString();
  return `${p.slice(8, 10)}/${p.slice(5, 7)} ${p.slice(11, conSeg ? 19 : 16)}`;
};

export function permitidos(environment = process.env) {
  return String(environment.LOGISTICA_MAIL_PARA || PARA_POR_DEFECTO).toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
}

/** El aviso de cambios (mismo formato que enviarAviso de Apps Script). */
export function avisoHtml({ items = [], total } = {}) {
  const lista = items.slice(0, 200);
  const celda = 'padding:6px 10px;border-bottom:1px solid #e5e5e5';
  const filas = lista.map((it) => `<tr><td style="${celda};color:#666;white-space:nowrap">${esc(horaAR(it.creado))}</td><td style="${celda};white-space:nowrap"><b>${esc(it.modulo)}</b></td><td style="${celda};white-space:nowrap">${esc(it.accion)}</td><td style="${celda}">${esc(it.detalle)}</td></tr>`).join('');
  const n = lista.length;
  const todos = Number(total) || n;
  const resto = todos > n ? `<p style="color:#b45309">Y ${todos - n} cambios más (llegan en el próximo aviso).</p>` : '';
  const html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#242424">'
    + '<h2 style="margin:0 0 4px">Grupo Poliplast — cambios en la app</h2>'
    + `<p style="margin:0 0 12px;color:#666">${n}${n === 1 ? ' cambio' : ' cambios'} en Conteo de stock / Dosificado.</p>`
    + '<table style="border-collapse:collapse;width:100%;font-size:13px"><tr style="background:#242424;color:#fff"><th style="padding:6px 10px;text-align:left">Hora</th><th style="padding:6px 10px;text-align:left">Módulo</th><th style="padding:6px 10px;text-align:left">Qué pasó</th><th style="padding:6px 10px;text-align:left">Detalle</th></tr>'
    + filas + '</table>' + resto
    + '<p style="margin-top:16px;font-size:12px;color:#888">Aviso automático de Grupo Poliplast</p></div>';
  const subject = `Poliplast · ${n}${n === 1 ? ' cambio' : ' cambios'} en la app (${horaAR(lista[0]?.creado, false)})`;
  return { subject, html };
}

/** Mensaje MIME: HTML (+ texto plano) y, si viene, el Excel adjunto. */
export function mimeLogistica({ from, to, cc = '', subject, html, adjunto = null, nombre = 'App Poliplast' }) {
  const id = `poli-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const alt = `${id}-alt`;
  const texto = String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|h\d|tr|div)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
  const parte = (tipo, contenido) => `Content-Type: ${tipo}; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${enLineas(b64(contenido))}\r\n`;
  const alternativa = `Content-Type: multipart/alternative; boundary="${alt}"\r\n\r\n--${alt}\r\n${parte('text/plain', texto)}--${alt}\r\n${parte('text/html', html)}--${alt}--\r\n`;
  const head = [`From: ${asuntoMime(nombre)} <${limpio(from, 120)}>`, `To: ${limpio(to, 400)}`, ...(limpio(cc, 400) ? [`Cc: ${limpio(cc, 400)}`] : []), `Subject: ${asuntoMime(limpio(subject, 200))}`, 'MIME-Version: 1.0'];
  if (!adjunto) return b64url(`${head.join('\r\n')}\r\n${alternativa}`);
  const archivo = limpio(adjunto.nombre || 'reporte.xlsx', 100).replace(/["\\]/g, '');
  const tipo = /\.xlsx$/i.test(archivo) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : /\.pdf$/i.test(archivo) ? 'application/pdf' : 'application/octet-stream';
  const datos = String(adjunto.b64).replace(/\s+/g, '');
  return b64url(`${head.join('\r\n')}\r\nContent-Type: multipart/mixed; boundary="${id}"\r\n\r\n--${id}\r\n${alternativa}--${id}\r\nContent-Type: ${tipo}; name="${archivo}"\r\nContent-Disposition: attachment; filename="${archivo}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${enLineas(datos)}\r\n--${id}--`);
}

/** Valida el pedido. Devuelve { error } o { to, subject, html, adjunto }. */
export function pedidoMail(body = {}, environment = process.env, dest = null) {
  const armado = body.op === 'aviso' ? (Array.isArray(body.items) && body.items.length ? avisoHtml(body) : null) : { subject: body.subject, html: body.html };
  if (!armado) return { error: 'El aviso no trae cambios.' };
  const subject = limpio(armado.subject, 200);
  const html = String(armado.html || '');
  if (!subject || !html) return { error: 'Falta el asunto o el cuerpo.' };
  if (html.length > MAX_HTML) return { error: 'El cuerpo es muy largo.' };
  // 5/12: con «Avisos por mail» configurado, los permitidos son esos y sin `to` va a todos; si no, como antes.
  const ok = dest?.configurado ? dest.para : permitidos(environment);
  const to = String(body.to || (dest?.configurado ? ok.join(',') : ok[0]) || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
  if (!to.length) return { error: 'Sin destinatario.' };
  const mal = to.filter((x) => !ok.includes(x));
  if (mal.length) return { error: `Destinatario no permitido: ${mal.join(', ')}` };
  let adjunto = null;
  if (body.adjunto?.b64) {
    if (String(body.adjunto.b64).length > MAX_ADJUNTO) return { error: 'El adjunto es muy grande.' };
    if (!/^[A-Za-z0-9+/=\s]+$/.test(String(body.adjunto.b64))) return { error: 'El adjunto no es válido.' };
    adjunto = { nombre: body.adjunto.nombre, b64: body.adjunto.b64 };
  }
  return { to: to.join(', '), subject, html, adjunto };
}

/** Lo que se guarda en la espera: el pedido tal cual; un adjunto muy grande se deja afuera (se avisa en el cuerpo). */
export function enEspera(body = {}) {
  const copia = { ...body };
  if (copia.adjunto?.b64 && String(copia.adjunto.b64).length > MAX_ADJUNTO_EN_ESPERA) {
    delete copia.adjunto;
    if (copia.html) copia.html = `${copia.html}<p style="color:#b45309">El adjunto no se guardó (era muy grande para dejarlo en espera): pedilo en la app.</p>`;
  }
  return copia;
}

/** Manda el mail desde info@. { status, body } */
export async function mandarLogistica(body, { store, environment = process.env, http = fetch, now = new Date(), force = false, calendar = null } = {}) {
  const dest = await recipientsFor('logistica', store, { fallback: permitidos(environment) });
  if (dest.configurado && !dest.activo) return { status: 200, body: { ok: true, skipped: 'aviso apagado en Avisos por mail' } };
  const pedido = pedidoMail(body, environment, dest);
  if (pedido.error) return { status: 400, body: { ok: false, error: pedido.error } };
  // 5/12 (Felipe): sábados, domingos y feriados no sale nada. Se responde 200 (así la app de conteo NO lo manda por su
  // cuenta con Apps Script) y el mail queda en espera para el próximo día hábil a las 8.
  if (!force) {
    const hoy = await (calendar || workingDays({ store, http })).hoy(now.getTime());
    if (!hoy.habil) {
      await enqueueNotice(store, { tipo: 'logistica', payload: enEspera(body), motivo: hoy.motivo }, now);
      return { status: 200, body: { ok: true, queued: true, skipped: `día no hábil (${hoy.motivo}): sale el próximo día hábil a las 8` } };
    }
  }
  if (!gmailEnabled(environment)) return { status: 503, body: { ok: false, sinCasilla: true, error: 'Gmail sin configurar en el CRM.' } };
  const sender = await senderFor(store, { fallback: '', environment });
  if (!sender.account || !sender.empresa) return { status: 503, body: { ok: false, sinCasilla: true, error: sender.aviso || `${companyMailbox(environment)} no está conectada.` } };
  const dia = diaAR(now);
  const cuenta = enviados.get(dia) || 0;
  if (cuenta >= TOPE_DIA) return { status: 429, body: { ok: false, error: 'Tope diario de mails de Logística.' } };
  const accessToken = await refreshAccessToken({ refreshToken: sender.account.refresh_token, clientId: environment.GOOGLE_CLIENT_ID, clientSecret: environment.GOOGLE_CLIENT_SECRET }, http);
  const sent = await sendMessage({ accessToken, raw: mimeLogistica({ from: sender.from, ...pedido }) }, http);
  enviados.clear(); enviados.set(dia, cuenta + 1);
  return { status: 200, body: { ok: true, from: sender.from, id: sent.id } };
}
