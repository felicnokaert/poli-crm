// 11/12 (Felipe): «los recibos de sueldo, cuando llegan al mail de administración o de David, que se suban solos a la app,
// se firmen digitalmente, queden en la app y también en un Drive de la empresa».
//  - Lee la casilla (o casillas) configurada con su Gmail ya conectado a la app (gmail_accounts, solo lectura del mail).
//  - Cada PDF adjunto se parte por persona (CUIL de la hoja → legajo), se guarda en el depósito PRIVADO «rrhh-recibos» y se
//    anota en rrhh_recibos SIN importes (bruto y neto quedan vacíos: no se leen ni se guardan).
//  - La persona lo firma con el dedo en su Perfil («Mis recibos de sueldo»), o RRHH le presta el celular. La firma se estampa
//    en la última hoja con fecha y aclaración y queda la versión firmada.
//  - Copia a Drive: si la casilla se conectó con el permiso de Drive (solo archivos que crea la app), sube el original y el firmado
//    a una carpeta «Recibos de sueldo (Poliplast App)». Sin ese permiso, sigue todo igual y lo avisa.
// Viene APAGADO (crm_system_status 'rrhh-recibos-mail'.detail.enabled). Corre dentro del cron de alertas (cada hora).
// Necesita la migración 20261211_rrhh_recibos_mail.sql (columnas de firma y Drive, y el depósito privado).
import { createHash } from 'node:crypto';
import { serviceHeaders } from './corporate-auth.mjs';
import { refreshAccessToken, authUrl, signState, GMAIL_REDIRECT_URI } from './gmail.mjs';
import { planRecibos, rutaRecibo, rutaFirmado, nombreDrive, periodoLabel, TIPO_LABEL } from '../src/rrhh-recibos.mjs';

export const KEY = 'rrhh-recibos-mail';
export const BUCKET = 'rrhh-recibos';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const CONSULTA_DEFAULT = 'has:attachment filename:pdf newer_than:45d (recibo OR recibos OR haberes OR sueldo OR sueldos OR liquidacion)';
const CARPETA_DRIVE = 'Recibos de sueldo (Poliplast App)';
const POR_PASADA = 6; // mails por corrida (cada función tiene 60 s)
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';

const mailOk = (value) => /^[a-z0-9._%+-]+@grupopoliplast\.com\.ar$/.test(String(value || '').trim().toLowerCase());

export function cleanConfig(detail = {}) {
  const casillas = [...new Set((Array.isArray(detail.casillas) ? detail.casillas : String(detail.casillas || '').split(/[,;\s]+/))
    .map((m) => String(m).trim().toLowerCase()).filter(mailOk))].slice(0, 3);
  return {
    enabled: detail.enabled === true,
    casillas,
    consulta: String(detail.consulta || CONSULTA_DEFAULT).slice(0, 300),
    driveFolderId: String(detail.driveFolderId || '').replace(/[^\w-]/g, '').slice(0, 80),
    vistos: Array.isArray(detail.vistos) ? detail.vistos.map(String).slice(-400) : [],
    lastRun: detail.lastRun || null,
    by: detail.by || '', at: detail.at || '',
  };
}

function rest(environment, http) {
  const base = `${environment.SUPABASE_URL}/rest/v1`;
  return {
    async select(path) {
      const res = await http(`${base}/${path}`, { headers: serviceHeaders(environment) });
      if (!res.ok) { const e = new Error(`base ${res.status}`); e.status = res.status; throw e; }
      return res.json();
    },
    async upsert(table, rows, onConflict) {
      const res = await http(`${base}/${table}${onConflict ? `?on_conflict=${onConflict}` : ''}`, { method: 'POST', headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=representation' }), body: JSON.stringify(rows) });
      if (!res.ok) { const e = new Error(`base ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}`); e.status = res.status; throw e; }
      return res.json().catch(() => []);
    },
    async patch(table, filter, values) {
      const res = await http(`${base}/${table}?${filter}`, { method: 'PATCH', headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }), body: JSON.stringify(values) });
      return res.ok;
    },
    async status(row) {
      await http(`${base}/crm_system_status?on_conflict=key`, { method: 'POST', headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify(row) });
    },
  };
}

const storagePath = (path) => String(path).split('/').map(encodeURIComponent).join('/');

async function subir(environment, http, path, bytes) {
  const res = await http(`${environment.SUPABASE_URL}/storage/v1/object/${BUCKET}/${storagePath(path)}`, { method: 'POST', headers: serviceHeaders(environment, { 'Content-Type': 'application/pdf', 'x-upsert': 'true' }), body: bytes });
  if (!res.ok) throw new Error(`no se pudo guardar el PDF (${res.status})`);
}

async function bajar(environment, http, path) {
  const res = await http(`${environment.SUPABASE_URL}/storage/v1/object/${BUCKET}/${storagePath(path)}`, { headers: serviceHeaders(environment) });
  if (!res.ok) throw new Error(`no se encontró el PDF (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

async function linkFirmado(environment, http, path) {
  const res = await http(`${environment.SUPABASE_URL}/storage/v1/object/sign/${BUCKET}/${storagePath(path)}`, { method: 'POST', headers: serviceHeaders(environment, { 'Content-Type': 'application/json' }), body: JSON.stringify({ expiresIn: 600 }) });
  if (!res.ok) return '';
  const body = await res.json().catch(() => ({}));
  const rel = body.signedURL || body.signedUrl || '';
  return rel ? `${environment.SUPABASE_URL}/storage/v1${rel.startsWith('/') ? '' : '/'}${rel}` : '';
}

// ---------- PDF ----------

/** Texto de cada página (pdfjs, build «legacy» para Node). */
export async function textoPorPagina(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (!globalThis.pdfjsWorker) globalThis.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, verbosity: 0 }).promise;
  const paginas = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    paginas.push(content.items.map((it) => it.str).join(' '));
  }
  await pdf.destroy?.();
  return paginas;
}

/** PDF nuevo con solo esas páginas (índices desde 0). */
export async function separarPaginas(bytes, indices) {
  const { PDFDocument } = await import('pdf-lib');
  const origen = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const nuevo = await PDFDocument.create();
  const copias = await nuevo.copyPages(origen, indices);
  copias.forEach((p) => nuevo.addPage(p));
  return nuevo.save();
}

const fechaAr = (now) => new Date(now).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Estampa la firma (PNG en data URL) abajo a la derecha de la ÚLTIMA hoja, con «Recibí conforme», fecha y aclaración. */
export async function estamparFirma(bytes, { firmaPng, aclaracion = '', now = Date.now() }) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const png = await doc.embedPng(Buffer.from(String(firmaPng).replace(/^data:image\/png;base64,/, ''), 'base64'));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.getPages().at(-1);
  const { width } = page.getSize();
  const ancho = 150; const alto = (png.height / png.width) * ancho;
  const x = width - ancho - 36; const y = 52;
  page.drawImage(png, { x, y, width: ancho, height: Math.min(alto, 60) });
  page.drawLine({ start: { x, y: y - 2 }, end: { x: x + ancho, y: y - 2 }, thickness: 0.5, color: rgb(0.3, 0.3, 0.3) });
  const lineas = [`Recibí conforme · ${fechaAr(now)}`, aclaracion ? `Aclaración: ${aclaracion}` : '', 'Firmado en Poliplast App'].filter(Boolean);
  lineas.forEach((texto, i) => page.drawText(texto.replace(/[^\x20-\xff]/g, ''), { x, y: y - 12 - i * 10, size: 7.5, font, color: rgb(0.15, 0.15, 0.15) }));
  return doc.save();
}

// ---------- Gmail y Drive ----------

async function tokenDe(store, environment, http, email) {
  const [cuenta] = await store.select(`gmail_accounts?select=email,refresh_token&email=eq.${encodeURIComponent(email)}`).catch(() => []);
  if (!cuenta?.refresh_token) return '';
  const token = await refreshAccessToken({ refreshToken: cuenta.refresh_token, clientId: environment.GOOGLE_CLIENT_ID, clientSecret: environment.GOOGLE_CLIENT_SECRET }, http);
  return typeof token === 'string' ? token : token?.access_token || '';
}

async function gget(http, token, path) {
  const res = await http(`${GMAIL}/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Gmail ${res.status}`);
  return res.json();
}

/** Adjuntos PDF de un mail (recorre las partes anidadas). */
export function adjuntosPdf(payload = {}) {
  const out = [];
  const walk = (part) => {
    if (!part) return;
    const name = String(part.filename || '');
    if (part.body?.attachmentId && (/\.pdf$/i.test(name) || part.mimeType === 'application/pdf')) out.push({ id: part.body.attachmentId, nombre: name || 'recibo.pdf' });
    (part.parts || []).forEach(walk);
  };
  walk(payload);
  return out;
}

const b64urlToBytes = (data) => new Uint8Array(Buffer.from(String(data).replace(/-/g, '+').replace(/_/g, '/'), 'base64'));

async function driveFetch(http, token, url, init = {}) {
  const res = await http(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
  if (!res.ok) { const e = new Error(res.status === 403 ? 'falta el permiso de Drive' : `Drive ${res.status}`); e.status = res.status; throw e; }
  return res.json();
}

async function carpetaDrive(http, token, config, guardar) {
  if (config.driveFolderId) return config.driveFolderId;
  const body = await driveFetch(http, token, 'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: CARPETA_DRIVE, mimeType: 'application/vnd.google-apps.folder' }) });
  await guardar(body.id);
  return body.id;
}

/** Sube un PDF a la carpeta de Drive (multipart). Devuelve el id del archivo. */
export async function subirADrive(http, token, carpetaId, nombre, bytes) {
  const limite = `poli${Date.now().toString(36)}`;
  const meta = JSON.stringify({ name: nombre, parents: [carpetaId], mimeType: 'application/pdf' });
  const cuerpo = Buffer.concat([
    Buffer.from(`--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${limite}\r\nContent-Type: application/pdf\r\n\r\n`),
    Buffer.from(bytes), Buffer.from(`\r\n--${limite}--`),
  ]);
  const body = await driveFetch(http, token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${limite}` }, body: cuerpo });
  return body.id;
}

// ---------- Corrida ----------

export async function readConfig(store) {
  const [row] = await store.select(`crm_system_status?select=detail&key=eq.${KEY}&limit=1`).catch(() => []);
  return cleanConfig(row?.detail || {});
}

/** ¿Está aplicada la migración? (columnas de firma en rrhh_recibos). */
async function migracionAplicada(store) {
  try { await store.select('rrhh_recibos?select=firmado_at,drive_file_id&limit=1'); return true; } catch { return false; }
}

export async function runRecibosMail({ environment = process.env, http = fetch, now = Date.now(), force = false } = {}) {
  const store = rest(environment, http);
  let config = await readConfig(store);
  if (!config.enabled && !force) return { ok: true, skipped: 'apagado' };
  if (!config.casillas.length) return { ok: false, error: 'Falta elegir la casilla donde llegan los recibos.' };
  if (!environment.GOOGLE_CLIENT_ID || !environment.GOOGLE_CLIENT_SECRET) return { ok: false, error: 'Falta la conexión con Google.' };
  if (!(await migracionAplicada(store))) return { ok: false, error: 'Falta actualizar la base (migración de recibos de sueldo).' };
  const legajos = await store.select('rrhh_legajos?select=id,cuil,nombre_completo,nombre&limit=1000');
  const nombreDe = (id) => { const l = legajos.find((x) => x.id === id) || {}; return l.nombre_completo || l.nombre || ''; };
  const vistos = new Set(config.vistos);
  const res = { mails: 0, recibos: 0, yaFirmados: 0, sinLegajo: 0, sinPeriodo: 0, drive: 0, driveError: '', errores: [] };
  const guardarCarpeta = async (id) => { config = { ...config, driveFolderId: id }; };
  for (const casilla of config.casillas) {
    let token = '';
    try { token = await tokenDe(store, environment, http, casilla); } catch (e) { res.errores.push(`${casilla}: ${String(e.message).slice(0, 80)}`); continue; }
    if (!token) { res.errores.push(`${casilla}: no está conectada a la app`); continue; }
    let lista = [];
    try { lista = (await gget(http, token, `messages?maxResults=25&q=${encodeURIComponent(config.consulta)}`)).messages || []; } catch (e) { res.errores.push(`${casilla}: ${e.message}`); continue; }
    for (const m of lista.filter((x) => !vistos.has(x.id)).slice(0, POR_PASADA)) {
      try {
        const msg = await gget(http, token, `messages/${m.id}?format=full`);
        for (const adj of adjuntosPdf(msg.payload)) {
          const data = await gget(http, token, `messages/${m.id}/attachments/${adj.id}`);
          const bytes = b64urlToBytes(data.data);
          const sha = createHash('sha256').update(bytes).digest('hex');
          const paginas = await textoPorPagina(bytes);
          const plan = planRecibos(paginas, legajos);
          res.sinLegajo += plan.sinLegajo.length; res.sinPeriodo += plan.sinPeriodo;
          for (const r of plan.recibos) {
            const [previo] = await store.select(`rrhh_recibos?select=id,firmado_at,archivo_sha&legajo_id=eq.${encodeURIComponent(r.legajoId)}&periodo=eq.${r.periodo}&tipo=eq.${r.tipo}`);
            if (previo?.firmado_at) { res.yaFirmados += 1; continue; }
            const parte = await separarPaginas(bytes, r.paginas);
            const ruta = rutaRecibo(r);
            await subir(environment, http, ruta, parte);
            const [fila] = await store.upsert('rrhh_recibos', [{ legajo_id: r.legajoId, periodo: r.periodo, tipo: r.tipo, archivo_path: ruta, leido_por: `mail:${casilla}`, origen: 'mail', archivo_sha: `${sha.slice(0, 16)}:${r.paginas.join('-')}` }], 'legajo_id,periodo,tipo');
            res.recibos += 1;
            if (!res.driveError) {
              try {
                const carpeta = await carpetaDrive(http, token, config, guardarCarpeta);
                const id = await subirADrive(http, token, carpeta, nombreDrive({ periodo: r.periodo, nombre: nombreDe(r.legajoId), tipo: r.tipo }), parte);
                if (fila?.id) await store.patch('rrhh_recibos', `id=eq.${fila.id}`, { drive_file_id: id, drive_cuenta: casilla });
                res.drive += 1;
              } catch (e) { res.driveError = e.message; }
            }
          }
        }
        vistos.add(m.id); res.mails += 1;
      } catch (e) { res.errores.push(String(e.message || e).slice(0, 120)); }
    }
  }
  const lastRun = { at: new Date(now).toISOString(), ...res, errores: res.errores.slice(0, 4) };
  await store.status({ key: KEY, ok: !res.errores.length, last_run_at: lastRun.at, detail: { ...config, vistos: [...vistos].slice(-400), lastRun } });
  return { ok: !res.errores.length, ...lastRun };
}

// ---------- Pedidos desde la pantalla ----------

async function puedeVerRrhh(environment, http, request) {
  try {
    const res = await http(`${environment.SUPABASE_URL}/rest/v1/rpc/puede_ver_rrhh`, { method: 'POST', headers: { apikey: environment.SUPABASE_SERVICE_ROLE_KEY, Authorization: request.headers?.authorization || '', 'Content-Type': 'application/json' }, body: '{}' });
    return res.ok && (await res.json()) === true;
  } catch { return false; }
}

const vista = (r) => ({ id: r.id, periodo: r.periodo, periodoLabel: periodoLabel(r.periodo), tipo: r.tipo, tipoLabel: TIPO_LABEL[r.tipo] || r.tipo, firmadoAt: r.firmado_at || null, firmadoPor: r.firmado_por || '', enDrive: Boolean(r.drive_file_id), legajoId: r.legajo_id });

/**
 * action 'rrhh-recibos'. Ops:
 *  - mios: los recibos de la persona (legajo con su mail). Sin importes.
 *  - ver { id }: link de 10 min al PDF (dueño o RRHH).
 *  - firmar { id, firma, aclaracion }: dueño, o RRHH prestándole el celular.
 *  - lista { periodo }: RRHH ve quién firmó.
 *  - status / set / run / conectar: solo administradores.
 */
export async function rrhhRecibosAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin } = {}) {
  const user = await authenticate(request, environment, http);
  if (!user) return { status: 401, body: { error: 'Iniciá sesión.' } };
  const store = rest(environment, http);
  const body = request.body || {};
  const op = body.op || 'mios';
  const admin = isAdmin(user.email);
  const migrada = await migracionAplicada(store);

  if (op === 'mios') {
    if (!migrada) return { status: 200, body: { ok: true, recibos: [], pendiente: true } };
    const legajos = await store.select(`rrhh_legajos?select=id,nombre_completo&email=ilike.${encodeURIComponent(user.email)}&limit=2`);
    if (!legajos.length) return { status: 200, body: { ok: true, recibos: [], sinLegajo: true } };
    const filas = await store.select(`rrhh_recibos?select=id,legajo_id,periodo,tipo,firmado_at,firmado_por,drive_file_id,archivo_path&legajo_id=in.(${legajos.map((l) => encodeURIComponent(l.id)).join(',')})&archivo_path=not.is.null&order=periodo.desc&limit=36`);
    return { status: 200, body: { ok: true, nombre: legajos[0].nombre_completo || '', recibos: filas.map(vista) } };
  }

  const rrhh = admin || await puedeVerRrhh(environment, http, request);
  const delRecibo = async (id) => {
    const [fila] = await store.select(`rrhh_recibos?select=id,legajo_id,periodo,tipo,archivo_path,firma_path,firmado_at,drive_file_id,drive_cuenta&id=eq.${encodeURIComponent(String(id || ''))}`);
    if (!fila?.archivo_path) return { error: 'No se encontró el recibo.' };
    const [legajo] = await store.select(`rrhh_legajos?select=email,nombre_completo&id=eq.${encodeURIComponent(fila.legajo_id)}`);
    const esDueno = Boolean(legajo?.email) && String(legajo.email).toLowerCase() === String(user.email).toLowerCase();
    if (!esDueno && !rrhh) return { error: 'Ese recibo no es tuyo.', status: 403 };
    return { fila, legajo, esDueno };
  };

  if (op === 'ver') {
    if (!migrada) return { status: 409, body: { error: 'Falta actualizar la base.' } };
    const r = await delRecibo(body.id);
    if (r.error) return { status: r.status || 404, body: { error: r.error } };
    const url = await linkFirmado(environment, http, r.fila.firma_path || r.fila.archivo_path);
    return url ? { status: 200, body: { ok: true, url } } : { status: 502, body: { error: 'No se pudo abrir el PDF.' } };
  }

  if (op === 'firmar') {
    if (!migrada) return { status: 409, body: { error: 'Falta actualizar la base.' } };
    const r = await delRecibo(body.id);
    if (r.error) return { status: r.status || 404, body: { error: r.error } };
    if (r.fila.firmado_at) return { status: 409, body: { error: 'Ya está firmado.' } };
    const firma = String(body.firma || '');
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(firma) || firma.length > 400000) return { status: 400, body: { error: 'Falta la firma.' } };
    const aclaracion = String(body.aclaracion || r.legajo?.nombre_completo || '').trim().slice(0, 80);
    if (!aclaracion) return { status: 400, body: { error: 'Escribí la aclaración (nombre y apellido).' } };
    const now = Date.now();
    const original = await bajar(environment, http, r.fila.archivo_path);
    const firmado = await estamparFirma(original, { firmaPng: firma, aclaracion, now });
    const ruta = rutaFirmado(r.fila.archivo_path);
    await subir(environment, http, ruta, firmado);
    const firmadoPor = r.esDueno ? user.email : `${user.email} (celular de RRHH)`;
    await store.patch('rrhh_recibos', `id=eq.${r.fila.id}`, { firmado_at: new Date(now).toISOString(), firma_path: ruta, firma_nombre: aclaracion, firmado_por: firmadoPor });
    // Copia firmada a Drive con la misma cuenta que subió el original (si tiene el permiso).
    let drive = '';
    if (r.fila.drive_cuenta) {
      try {
        const config = await readConfig(store);
        const token = await tokenDe(store, environment, http, r.fila.drive_cuenta);
        if (token && config.driveFolderId) {
          await subirADrive(http, token, config.driveFolderId, nombreDrive({ periodo: r.fila.periodo, nombre: aclaracion, tipo: r.fila.tipo, firmado: true }), firmado);
          drive = 'ok';
        }
      } catch (e) { drive = e.message; }
    }
    return { status: 200, body: { ok: true, firmadoAt: new Date(now).toISOString(), drive } };
  }

  if (op === 'lista') {
    if (!rrhh) return { status: 403, body: { error: 'Solo RRHH.' } };
    if (!migrada) return { status: 200, body: { ok: true, recibos: [], pendiente: true } };
    const periodo = /^\d{4}-\d{2}$/.test(String(body.periodo || '')) ? body.periodo : '';
    const filas = await store.select(`rrhh_recibos?select=id,legajo_id,periodo,tipo,firmado_at,firmado_por,drive_file_id&archivo_path=not.is.null${periodo ? `&periodo=eq.${periodo}` : ''}&order=periodo.desc&limit=300`);
    return { status: 200, body: { ok: true, recibos: filas.map(vista) } };
  }

  if (!admin) return { status: 403, body: { error: 'Solo administradores.' } };
  const config = await readConfig(store);
  const publica = (c) => ({ ...c, vistos: c.vistos.length, migrada });
  if (op === 'status') {
    const conectadas = {};
    for (const casilla of config.casillas) {
      const [row] = await store.select(`gmail_accounts?select=email,connected_at,last_error&email=eq.${encodeURIComponent(casilla)}`).catch(() => []);
      conectadas[casilla] = Boolean(row);
    }
    return { status: 200, body: { ok: true, config: publica(config), conectadas } };
  }
  if (op === 'set') {
    const next = cleanConfig({ ...config, enabled: body.enabled === true, casillas: body.casillas ?? config.casillas, consulta: body.consulta || config.consulta, driveFolderId: body.driveFolderId ?? config.driveFolderId, by: user.email, at: new Date().toISOString() });
    await store.status({ key: KEY, ok: true, last_run_at: new Date().toISOString(), detail: next });
    return { status: 200, body: { ok: true, config: publica(next) } };
  }
  if (op === 'conectar') {
    const casilla = String(body.casilla || '').trim().toLowerCase();
    if (!config.casillas.includes(casilla)) return { status: 400, body: { error: 'Primero guardá esa casilla.' } };
    const url = authUrl({ clientId: environment.GOOGLE_CLIENT_ID, redirectUri: GMAIL_REDIRECT_URI, state: signState(casilla, environment.SUPABASE_SERVICE_ROLE_KEY, Date.now()), loginHint: casilla, extraScopes: [DRIVE_SCOPE] });
    return { status: 200, body: { ok: true, url, email: casilla } };
  }
  if (op === 'run') return { status: 200, body: await runRecibosMail({ environment, http, force: true }) };
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
