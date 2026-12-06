// Mail de deuda al CLIENTE (06/12, Felipe). Servidor de la action 'mail-deuda-cliente':
//   preview · el comercial del cliente o un administrador: comprobantes adeudados (misma cuenta que Ventas → Deudores,
//             con el corte al 01/01/2026 y sin Mercado Libre), mails del cliente (ficha de Contabilium + memoria del
//             cliente), el mail armado, el texto para WhatsApp y si hay algo que lo frena. `keys` = hasta 6 «EMPRESA|id».
//   send    · lo mismo + `key` y `to` (mails elegidos, todos de la lista permitida): lo manda desde info@ con copia al
//             comercial del cliente. Frena si: No contactar, pausa global, ya se mandó en los últimos 7 días, sin mails.
// Constancia en crm_system_status key «mail-deuda-cliente» (sin migración) y, si existe la tabla, un reclamo por mail en
// cobranza_gestiones (se ve en la ficha del cliente y en Deudores). Nada se manda solo. Nunca escribe en Contabilium.
import { db } from './mercadolibre.mjs';
import { serviceHeaders } from './corporate-auth.mjs';
import { readPause } from './automation-pause.mjs';
import { senderFor } from './company-mailbox.mjs';
import { gmailEnabled, refreshAccessToken, sendMessage } from './gmail.mjs';
import { mimeLogistica } from './logistica-mail.mjs';
import { loadAssignments, loadDirectory } from './aviso-deudas.mjs';
import { clientBalances } from '../src/client-balances.mjs';
import { buildAvisos } from '../src/aviso-deudas.mjs';
import { arToday } from '../src/ar-date.mjs';
import { nameKey } from '../src/contact-memory.mjs';
import { activeEntries, blockedBy } from '../src/do-not-contact.mjs';
import { MAIL_DEUDA_KEY, cleanDestinos, cuentasDePago, deudaItems, deudaMail, deudaWhatsapp, eligibleMails, envioToca, notaEnvio, totalesPorMoneda, withEnvio } from '../src/mail-deuda-cliente.mjs';

const COLS = 'company,id,numero,cliente_id,cliente,tipo,fecha,total,saldo,moneda,tc,synced_at,asociado,vendedor,origen';
const COLS_RAW = 'company,id,numero,cliente_id,cliente,tipo,fecha,total,saldo,moneda,tc,synced_at,asociado:raw->>IdComprobanteAsociado,vendedor:raw->>IDVendedor,origen:raw->>Origen';
/** Empresa del CRM → código de la unidad en Cobros (recibos.unidades_negocio). */
const UNIDAD = { POLIPLAST: 'POLIPLAST', POLIOCHO: 'POLIOCHO', FOAMFACTORY: 'BENOSILIO', COMARG: 'FOAMFACTORY' };
const KEY_RE = /^([A-Z0-9_]+)\|(\d+)$/;

async function readDetail(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${MAIL_DEUDA_KEY}`).catch(() => []);
  return rows?.[0]?.detail && typeof rows[0].detail === 'object' ? rows[0].detail : {};
}

async function clientRows(store, company, clienteId) {
  const path = (cols) => `contabilium_comprobantes?select=${encodeURIComponent(cols)}&company=eq.${company}&cliente_id=eq.${clienteId}&or=(saldo.gt.0.5,saldo.lt.-0.5)&limit=500`;
  try { return await store.select(path(COLS)); } catch { return store.select(path(COLS_RAW)); }
}

async function fichaOf(store, company, clienteId) {
  const rows = await store.select(`contabilium_clientes?select=company,id,cuit,email,raw_mail:raw->>Email&company=eq.${company}&id=eq.${clienteId}&limit=1`)
    .catch(() => store.select(`contabilium_clientes?select=company,id,cuit,email&company=eq.${company}&id=eq.${clienteId}&limit=1`).catch(() => []));
  const row = rows?.[0] || {};
  return { cuit: String(row.cuit || '').replace(/\D/g, ''), mails: [row.email, row.raw_mail].filter(Boolean).map(String) };
}

async function memoryMails(store, { cuit, cliente }) {
  const filters = [];
  if (cuit.length === 11) filters.push(`entity_key.eq.cuit:${cuit}`);
  const name = nameKey(cliente);
  if (name) filters.push(`name_key.eq.${encodeURIComponent(`"${name}"`)}`);
  if (!filters.length) return [];
  return store.select(`contact_memory?select=value,value_key,removed_at&entity_kind=eq.cliente&kind=eq.mail&removed_at=is.null&or=(${filters.join(',')})&limit=50`).catch(() => []);
}

async function paymentAccounts(environment, http, company) {
  const unidad = UNIDAD[company];
  if (!unidad || !environment.SUPABASE_URL) return [];
  try {
    const select = 'banco,moneda,cbu,alias,titular,tipo_identificador,activa,unidad:unidades_negocio!cuentas_bancarias_unidad_id_fkey(codigo)';
    const response = await http(`${environment.SUPABASE_URL}/rest/v1/cuentas_bancarias?select=${encodeURIComponent(select)}&activa=eq.true&limit=50`, { headers: serviceHeaders(environment, { 'Accept-Profile': 'recibos' }) });
    if (!response.ok) return [];
    const rows = await response.json();
    return cuentasDePago((rows || []).filter((row) => row?.unidad?.codigo === unidad));
  } catch { return []; }
}

/** Lista No contactar de todo el equipo (lo que marcó cualquiera vale para todos). */
async function doNotContactAll(store) {
  const rows = await store.select('workspace_states?select=dnc:data->doNotContact&limit=200').catch(() => []);
  return (rows || []).flatMap((row) => activeEntries(Array.isArray(row?.dnc) ? row.dnc : []));
}

/** Todo lo que hace falta para un cliente: comprobantes, comerciales, mails y freno. */
async function buildOne(store, environment, http, key, { today, detail, ctx, now }) {
  const [, company, clienteId] = key.match(KEY_RE) || [];
  const rows = await clientRows(store, company, clienteId);
  const client = clientBalances(rows, { today }).clients.find((row) => row.key === key);
  const items = client ? deudaItems(client) : [];
  if (!client || !items.length) return { key, company, empty: true };
  const ficha = await fichaOf(store, company, clienteId);
  const built = buildAvisos({ clients: [client], directory: ctx.directory, assignments: ctx.assignments, cuits: new Map(ficha.cuit ? [[key, ficha.cuit]] : []) });
  const owners = built.sellers.map((seller) => ({ email: seller.email, name: seller.name }));
  const [memory, cuentas] = await Promise.all([memoryMails(store, { cuit: ficha.cuit, cliente: client.cliente }), paymentAccounts(environment, http, company)]);
  const blockedName = blockedBy({ company: client.cliente }, ctx.dnc);
  const eligible = eligibleMails({ ficha: ficha.mails, memory }).map((entry) => ({ ...entry, blocked: Boolean(blockedName || blockedBy({ email: entry.mail }, ctx.dnc)) }));
  const comercial = owners[0] || null;
  const args = { cliente: client.cliente, company, items, today, comercial: comercial || {}, cuentas };
  const toca = envioToca(detail, key, now);
  return { key, company, cliente: client.cliente, cuit: ficha.cuit, items, totales: totalesPorMoneda(items), owners, eligible, cuentas: cuentas.length, mail: deudaMail(args), whatsapp: deudaWhatsapp(args), blockedName: blockedName ? (blockedName.reason || 'figura en No contactar') : '', toca, last: toca.last };
}

async function context(store, environment, http) {
  const [{ directory }, assignments, dnc] = await Promise.all([loadDirectory(store, environment, http), loadAssignments(store), doNotContactAll(store)]);
  return { directory, assignments, dnc };
}

export async function mailDeudaClienteAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin, now = () => new Date() } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const email = String(caller.email || '').toLowerCase();
  if (email.startsWith('expedicion@')) return { status: 403, body: { error: 'Expedición no ve deudas.' } };
  const admin = isAdmin(email);
  const store = db(environment, http);
  const op = request.body?.op || 'preview';
  const today = arToday(now().getTime());
  const detail = await readDetail(store);
  const ctx = await context(store, environment, http);
  const mine = (one) => admin || one.owners.some((owner) => owner.email === email);

  if (op === 'preview') {
    const keys = [...new Set((Array.isArray(request.body?.keys) ? request.body.keys : [request.body?.key]).map(String).filter((key) => KEY_RE.test(key)))].slice(0, 6);
    if (!keys.length) return { status: 400, body: { error: 'Cliente no válido.' } };
    const out = [];
    for (const key of keys) {
      const one = await buildOne(store, environment, http, key, { today, detail, ctx, now: now() });
      if (one.empty) continue;
      if (!mine(one)) { out.push({ key, company: one.company, cliente: one.cliente, forbidden: true, owners: one.owners.map((o) => o.name) }); continue; }
      out.push(one);
    }
    const pause = await readPause(environment, http);
    return { status: 200, body: { ok: true, today, paused: pause.paused, clients: out } };
  }
  if (op === 'send') {
    const key = String(request.body?.key || '');
    if (!KEY_RE.test(key)) return { status: 400, body: { error: 'Cliente no válido.' } };
    const one = await buildOne(store, environment, http, key, { today, detail, ctx, now: now() });
    if (one.empty) return { status: 400, body: { error: 'Ese cliente no tiene comprobantes pendientes.' } };
    if (!mine(one)) return { status: 403, body: { error: 'Solo lo manda el comercial del cliente o un administrador.' } };
    if (one.blockedName) return { status: 409, body: { error: `El cliente está en No contactar (${one.blockedName}).` } };
    if ((await readPause(environment, http)).paused) return { status: 409, body: { error: 'Lo automático está en pausa: no se manda nada hasta que un administrador lo reanude.' } };
    if (!one.toca.ok) return { status: 409, body: { error: one.toca.motivo } };
    const usable = one.eligible.filter((entry) => !entry.blocked);
    if (!usable.length) return { status: 409, body: { error: one.eligible.length ? 'Los mails del cliente están en No contactar.' : 'El cliente no tiene mail cargado. Copiá el mensaje para WhatsApp.' } };
    const { to, error } = cleanDestinos(request.body?.to, usable);
    if (error) return { status: 400, body: { error } };
    if (!gmailEnabled(environment)) return { status: 503, body: { error: 'Gmail sin configurar en la app.' } };
    const sender = await senderFor(store, { fallback: '', environment });
    if (!sender.account) return { status: 503, body: { error: sender.aviso || 'info@ no está conectada.' } };
    const ccList = [...new Set([...one.owners.map((owner) => owner.email), ...(one.owners.length ? [] : [email])])].filter((mail) => !to.includes(mail));
    try {
      const accessToken = await refreshAccessToken({ refreshToken: sender.account.refresh_token, clientId: environment.GOOGLE_CLIENT_ID, clientSecret: environment.GOOGLE_CLIENT_SECRET }, http);
      await sendMessage({ accessToken, raw: mimeLogistica({ from: sender.from, to: to.join(','), cc: ccList.join(','), subject: one.mail.subject, html: one.mail.html, nombre: 'Grupo Poliplast' }) }, http);
    } catch (failure) {
      return { status: 502, body: { error: String(failure?.message || failure).slice(0, 200) } };
    }
    const at = now().toISOString();
    const byName = String(caller.user_metadata?.full_name || '').slice(0, 80);
    const entry = { at, by: email, byName, to, cc: ccList, from: sender.from, items: one.items.length, totales: one.totales, cliente: one.cliente };
    const fresh = await readDetail(store);
    await store.upsert('crm_system_status', [{ key: MAIL_DEUDA_KEY, ok: true, last_run_at: at, detail: withEnvio(fresh, key, entry, now()) }]).catch(() => {});
    // Constancia en el registro de reclamos (si existe la tabla): se ve en la ficha del cliente y en Ventas → Deudores.
    const [, company, clienteId] = key.match(KEY_RE);
    let gestion = false;
    if (typeof store.insert === 'function') {
      try {
        await store.insert('cobranza_gestiones', [{ company, cliente_id: clienteId, cliente: one.cliente, cuit: one.cuit.length === 11 ? one.cuit : null, tipo: 'reclamo', canal: 'mail', nivel: 1, created_by: email, created_by_name: byName || null, respuesta_tipo: 'sin_respuesta', respuesta: `Mail de estado de cuenta a ${to.join(', ')}`, comprobantes: one.items.slice(0, 30).map((item) => ({ tipo: item.tipo, numero: item.numero, fecha: item.fecha, pendiente: item.pendiente, moneda: item.currency })) }]);
        gestion = true;
      } catch { /* sin la tabla: queda la constancia de crm_system_status y la nota en la ficha */ }
    }
    return { status: 200, body: { ok: true, sent: entry, gestion, nota: notaEnvio({ at, byName, by: email, to, items: one.items, company }) } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
