// 10/12 (Felipe, 9/12: «mails de MAS TIN editables, agregar/borrar destinatarios, y "Mandar a MAS TIN" con el remito/LP
// adjunto»). El remito y la LP armados en la app se mandan desde info@ con la HOJA COMPLETA en PDF (la que se arma para
// mandar por mail, no la del talonario). Destinatarios por tipo (remito / lp) en crm_system_status 'mastin-mails'; los
// cambia un administrador. «Mandarme una prueba» va a la casilla de quien toca o a UNA casilla @grupopoliplast.com.ar
// que escriba (10/12, Felipe: que Juan Manuel y Nahuel la prueben con su mail), con «[PRUEBA]» en el asunto.
// El envío real lo dispara una persona con el botón y solo para un número ya guardado. Nunca escribe en Contabilium.
import { companyMailbox, senderFor } from './company-mailbox.mjs';
import { gmailEnabled, refreshAccessToken, sendMessage } from './gmail.mjs';
import { mimeLogistica } from './logistica-mail.mjs';

export const MAILS_KEY = 'mastin-mails';
export const TIPOS = ['remito', 'lp'];
export const MAX_DEST = 10;
export const MAX_PDF = 4 * 1024 * 1024; // en base64
const MAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$/i;
const NUMERO = /^\d{4}-\d{8}$/;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const NOMBRE = { remito: 'Remito', lp: 'Cuenta de venta y líquido producto (LP)' };

/** Lista de mails limpia: minúsculas, sin repetidos, válidos. Devuelve { lista, malos }. */
export function limpiarMails(value) {
  const crudos = (Array.isArray(value) ? value : String(value || '').split(/[\s,;]+/)).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
  const lista = [];
  const malos = [];
  for (const m of crudos) {
    if (!MAIL.test(m)) malos.push(m);
    else if (!lista.includes(m)) lista.push(m);
  }
  return { lista, malos };
}

const DOMINIO = '@grupopoliplast.com.ar';
/** A quién va la prueba: el mail escrito (uno, de la empresa) o el de quien toca. Devuelve { a } o { error }. */
export function destinoPrueba(para, callerEmail) {
  const escrito = String(para || '').trim().toLowerCase();
  if (!escrito) {
    const propio = String(callerEmail || '').trim().toLowerCase();
    return propio ? { a: [propio] } : { error: 'No sé a qué casilla mandarte la prueba.' };
  }
  if (!MAIL.test(escrito)) return { error: `Mail no válido: ${escrito}` };
  if (!escrito.endsWith(DOMINIO)) return { error: `La prueba solo se manda a mails ${DOMINIO}.` };
  return { a: [escrito] };
}

/** Config guardada → { remito: [...], lp: [...], envios: [...] } siempre con forma. */
export function configMails(detail = {}) {
  const d = detail && typeof detail === 'object' ? detail : {};
  const out = { envios: Array.isArray(d.envios) ? d.envios.slice(0, 30) : [], por: d.por || null, at: d.at || null };
  for (const tipo of TIPOS) out[tipo] = limpiarMails(d[tipo]).lista.slice(0, MAX_DEST);
  return out;
}

/** Asunto y cuerpo del mail. */
export function mailMastin({ tipo, numero, detalle = '', prueba = false, anulado = null }) {
  const nombre = NOMBRE[tipo] || 'Documento';
  // 11/12: aviso de remito ANULADO (al mismo destinatario al que se le mandó). Adjunta el PDF sellado «ANULADO».
  if (anulado) {
    const subject = `${prueba ? '[PRUEBA] ' : ''}ANULADO · Grupo Poliplast · ${nombre} ${numero}`;
    const html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#242424">'
      + (prueba ? '<p style="color:#b45309"><b>Prueba:</b> este mail solo te llegó a vos. A MAS TIN no se mandó nada.</p>' : '')
      + `<p>Hola, les avisamos que el <b>${esc(nombre)} ${esc(numero)}</b> por cuenta y orden de MAS-TIN quedó <b style="color:#c81e25">ANULADO</b>. No lo usen para despachar.</p>`
      + (anulado.motivo ? `<p>Motivo: ${esc(anulado.motivo)}</p>` : '')
      + '<p>Va adjunto el remito con la leyenda ANULADO. Si corresponde, les mandamos el remito nuevo aparte.</p>'
      + '<p>Saludos,<br>Grupo Poliplast</p></div>';
    return { subject, html };
  }
  const subject = `${prueba ? '[PRUEBA] ' : ''}Grupo Poliplast · ${nombre} ${numero}`;
  const html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#242424">'
    + (prueba ? '<p style="color:#b45309"><b>Prueba:</b> este mail solo te llegó a vos. A MAS TIN no se mandó nada.</p>' : '')
    + `<p>Hola, les mandamos ${tipo === 'lp' ? 'la' : 'el'} <b>${esc(nombre)} ${esc(numero)}</b> por cuenta y orden de MAS-TIN.</p>`
    + (detalle ? `<p>${esc(detalle)}</p>` : '')
    + '<p>Va adjunto en PDF. Cualquier diferencia, respondan este mail.</p>'
    + '<p>Saludos,<br>Grupo Poliplast</p></div>';
  return { subject, html };
}

/** Valida el pedido de envío. Devuelve { error } o { tipo, numero, prueba, b64, detalle }. */
export function pedidoEnvio(body = {}) {
  const tipo = TIPOS.includes(body.tipo) ? body.tipo : '';
  if (!tipo) return { error: 'Falta si es remito o LP.' };
  const numero = String(body.numero || '').trim();
  if (!NUMERO.test(numero)) return { error: 'El número tiene que ser como 0002-00001211.' };
  const b64 = String(body.pdf || '').replace(/\s+/g, '');
  if (!b64) return { error: 'Falta el PDF.' };
  if (b64.length > MAX_PDF) return { error: 'El PDF es muy grande para mandarlo por mail.' };
  if (!/^[A-Za-z0-9+/=]+$/.test(b64) || !b64.startsWith('JVBER')) return { error: 'El adjunto no es un PDF.' };
  const anulado = body.anulado && tipo === 'remito' ? { motivo: String(body.anulado.motivo || '').replace(/[\r\n]+/g, ' ').slice(0, 160) } : null;
  return { tipo, numero, prueba: body.prueba === true, para: String(body.para || '').slice(0, 200), b64, detalle: String(body.detalle || '').replace(/[\r\n]+/g, ' ').slice(0, 300), anulado };
}

async function leerConfig(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${MAILS_KEY}`).catch(() => []);
  return rows?.[0]?.detail || {};
}

/** ¿El número ya está guardado? (solo se manda de verdad un remito o LP guardado). */
async function estaGuardado(store, tipo, numero, docsKey) {
  if (tipo === 'remito') {
    const rows = await store.select(`mastin_remitos?select=id&numero=eq.${encodeURIComponent(numero)}&limit=1`).catch(() => []);
    return Boolean(rows?.length);
  }
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${docsKey}`).catch(() => []);
  return (rows?.[0]?.detail?.lps || []).some((l) => l.numero === numero);
}

/** Ops de la action 'mastin': mails-leer, mails-guardar (administradores), mandar. { status, body } */
export async function mastinMailOp(op, body, { caller, store, isAdmin, environment = process.env, http = fetch, now = new Date(), docsKey = 'mastin-docs' }) {
  const config = configMails(await leerConfig(store));
  if (op === 'mails-leer') return { status: 200, body: { ok: true, mails: { ...config, yo: String(caller.email || '').toLowerCase() } } };
  if (op === 'mails-guardar') {
    if (!isAdmin(caller.email)) return { status: 403, body: { error: 'Solo un administrador cambia a quién se le manda.' } };
    const nuevo = { ...config };
    for (const tipo of TIPOS) {
      if (body[tipo] === undefined) continue;
      const { lista, malos } = limpiarMails(body[tipo]);
      if (malos.length) return { status: 400, body: { error: `Mail no válido: ${malos.join(', ')}` } };
      if (lista.length > MAX_DEST) return { status: 400, body: { error: `Hasta ${MAX_DEST} mails por documento.` } };
      nuevo[tipo] = lista;
    }
    nuevo.por = caller.email; nuevo.at = now.toISOString();
    await store.upsert('crm_system_status', [{ key: MAILS_KEY, ok: true, last_run_at: nuevo.at, detail: nuevo }]);
    return { status: 200, body: { ok: true, mails: nuevo } };
  }
  if (op !== 'mandar') return null;
  const pedido = pedidoEnvio(body);
  if (pedido.error) return { status: 400, body: { error: pedido.error } };
  // El aviso de anulación va a quien recibió ese remito (si se mandó); si no, a los mails del remito.
  const previo = pedido.anulado ? config.envios.find((e) => e.tipo === pedido.tipo && e.numero === pedido.numero && !e.anulado) : null;
  const destino = pedido.prueba ? destinoPrueba(pedido.para, caller.email) : { a: previo?.a?.length ? previo.a : config[pedido.tipo] };
  if (destino.error) return { status: 400, body: { error: destino.error } };
  const to = destino.a;
  if (!to.length) return { status: 400, body: { error: `Todavía no hay mails cargados para ${pedido.tipo === 'lp' ? 'la LP' : 'el remito'}: los carga un administrador en «A quién se le manda».` } };
  if (!pedido.prueba && !(await estaGuardado(store, pedido.tipo, pedido.numero, docsKey))) return { status: 409, body: { error: `Primero guardá ${pedido.tipo === 'lp' ? 'la LP' : 'el remito'} ${pedido.numero}.` } };
  if (!gmailEnabled(environment)) return { status: 503, body: { error: 'Gmail sin configurar en la app.' } };
  const sender = await senderFor(store, { fallback: '', environment });
  if (!sender.account || !sender.empresa) return { status: 503, body: { error: sender.aviso || `${companyMailbox(environment)} no está conectada.` } };
  const { subject, html } = mailMastin(pedido);
  const archivo = `${pedido.tipo === 'lp' ? 'LP' : 'Remito'} ${pedido.numero}${pedido.anulado ? ' ANULADO' : ''}.pdf`;
  const accessToken = await refreshAccessToken({ refreshToken: sender.account.refresh_token, clientId: environment.GOOGLE_CLIENT_ID, clientSecret: environment.GOOGLE_CLIENT_SECRET }, http);
  const raw = mimeLogistica({ from: sender.from, to: to.join(', '), subject, html, adjunto: { nombre: archivo, b64: pedido.b64 }, nombre: 'Grupo Poliplast' });
  const sent = await sendMessage({ accessToken, raw }, http);
  if (!pedido.prueba) {
    const envio = { tipo: pedido.tipo, numero: pedido.numero, a: to, por: caller.email, at: now.toISOString(), ...(pedido.anulado ? { anulado: true } : {}) };
    const nuevo = { ...config, envios: [envio, ...config.envios].slice(0, 30) };
    await store.upsert('crm_system_status', [{ key: MAILS_KEY, ok: true, last_run_at: envio.at, detail: nuevo }]).catch(() => null);
  }
  return { status: 200, body: { ok: true, id: sent?.id || null, a: to, prueba: pedido.prueba } };
}

/** Último envío real de un número (para mostrar «Mandada el …»). */
export function ultimoEnvio(mails, tipo, numero) {
  return (mails?.envios || []).find((e) => e.tipo === tipo && e.numero === numero) || null;
}
