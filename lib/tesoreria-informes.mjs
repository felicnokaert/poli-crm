// Tesorería → «Informes de la semana» en el servidor (07/12). Lee con la clave del servidor (SOLO lectura: cajas, cheques,
// SERCOB y MAS TIN de Cobros, saldos de POLIOCHO de la copia de Contabilium y el último reporte de saldos de proveedores)
// y arma los tres informes con la lógica pura de src/tesoreria-informes.mjs. Lo único que escribe: lo cargado a mano
// (crm_system_status 'tesoreria-informes', solo administradores) y la constancia del envío semanal
// (crm_system_status 'tenencias-semanal-envio'). Nunca escribe en bancos ni en Contabilium.
// action 'tesoreria-informes': read (administradores y Gerencia), save-manual y test-mail (administradores).
// El mail de los lunes lo dispara el cron de alertas (cada hora, lib/crm-alerts.mjs): sin cron nuevo de Vercel.
import { db } from './mercadolibre.mjs';
import { serviceHeaders } from './corporate-auth.mjs';
import { scopeFor } from './assistant-scope.mjs';
import { senderFor } from './company-mailbox.mjs';
import { recipientsFor } from './mail-alerts.mjs';
import { buildRawMessage, gmailEnabled, refreshAccessToken, sendMessage } from './gmail.mjs';
import { horaAR, workingDays } from './working-day.mjs';
import { readAll } from './caja-proyeccion.mjs';
import { arToday } from '../src/ar-date.mjs';
import { vistaCajas } from '../src/recibos-direct.mjs';
import { cuentaMastin, cuentaSercob, esPromo } from '../src/tesoreria.mjs';
import { clientBalances } from '../src/client-balances.mjs';
import {
  INFORMES_ENVIO_KEY, INFORMES_KEY, MAIL_TIPO, cleanManual, informeMastin, informeP8, informeTenencias, informesMail, tocaEnviar,
} from '../src/tesoreria-informes.mjs';

const APP_URL = 'https://app.grupopoliplast.com.ar';
const ESTADOS = 'estado=in.(confirmado,recibo_emitido,enviado)';
const minus = (iso, days) => new Date(Date.parse(`${iso}T12:00:00Z`) - days * 86400000).toISOString().slice(0, 10);

async function recibos(environment, http, path) {
  const response = await http(`${environment.SUPABASE_URL}/rest/v1/${path}`, { headers: serviceHeaders(environment, { 'Accept-Profile': 'recibos' }) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

const readStatus = async (store, key) => {
  try { const [row] = await store.select(`crm_system_status?select=detail&key=eq.${key}`); return row?.detail || {}; } catch { return {}; }
};

export async function readManual(store) {
  const detail = await readStatus(store, INFORMES_KEY);
  return { ...cleanManual(detail), by: String(detail.by || ''), at: String(detail.at || '') };
}

const PAGO_TERCERO = 'id,fecha_operacion,importe,moneda,importe_ars,sercob_estado,sercob_pagado,tercero_liquidacion_id';
const PAGO_BASE = 'id,fecha_operacion,importe,moneda,importe_ars';
async function pagosTercero(environment, http, codigo, desde) {
  // Sin las columnas de SERCOB / liquidaciones (migración sin aplicar), se lee lo básico.
  try { return await pagosTerceroCon(environment, http, codigo, desde, PAGO_TERCERO); }
  catch { return (await pagosTerceroCon(environment, http, codigo, desde, PAGO_BASE)).map((p) => ({ ...p, sinMigracion: true })); }
}
async function pagosTerceroCon(environment, http, codigo, desde, PAGO_TERCERO) {
  const porCuenta = recibos(environment, http, `pagos?select=${PAGO_TERCERO},cuenta:cuentas_bancarias!inner(dueno:unidades_negocio!cuentas_bancarias_unidad_id_fkey!inner(codigo))&cuenta.dueno.codigo=eq.${codigo}&${ESTADOS}&fecha_operacion=gte.${desde}&limit=1000`);
  const porUnidad = recibos(environment, http, `pagos?select=${PAGO_TERCERO},tercero:unidades_negocio!pagos_unidad_id_fkey!inner(codigo)&tercero.codigo=eq.${codigo}&${ESTADOS}&fecha_operacion=gte.${desde}&limit=1000`);
  const [a, b] = await Promise.allSettled([porCuenta, porUnidad]);
  if (a.status === 'rejected' && b.status === 'rejected') throw a.reason;
  const vistos = new Map();
  for (const p of [...(a.value || []), ...(b.value || [])]) if (!vistos.has(p.id)) vistos.set(p.id, p);
  return [...vistos.values()];
}

/** Todo lo que necesitan los tres informes. Cada lectura es tolerante: si falla, queda en `errores` y sigue. */
export async function loadInformes(store, environment = process.env, http = fetch, { today = arToday() } = {}) {
  const errores = [];
  const soft = async (nombre, fn) => { try { return await fn(); } catch (error) { errores.push(`${nombre}: ${String(error?.message || error).slice(0, 120)}`); return null; } };
  const [cajas, saldos, unidades, cheques, sercob, comisiones, mastin, deudas, reporte, manual] = await Promise.all([
    soft('cajas', () => recibos(environment, http, 'cajas?select=id,nombre,tipo,moneda,unidad_id,saldo_inicial,activa&activa=eq.true')),
    soft('saldos de cajas', () => recibos(environment, http, 'saldos_cajas?select=caja_id,saldo,movimientos,ultimo_movimiento')),
    soft('unidades', () => recibos(environment, http, 'unidades_negocio?select=id,codigo')),
    soft('cheques', () => recibos(environment, http, 'cheques?select=id,nro,banco,es_electronico,importe,fecha_pago,estado,librador_nombre,pago:pagos!inner(estado,moneda,cliente_texto,cliente:clientes(razon_social),unidad:unidades_negocio!pagos_unidad_id_fkey(codigo))&estado=eq.en_cartera&limit=2000')),
    soft('SERCOB', () => pagosTercero(environment, http, 'SERCOB', minus(today, 365))),
    soft('comisión de SERCOB', () => recibos(environment, http, 'terceros_comisiones?select=pct,desde,created_at&tercero=eq.SERCOB&order=desde.desc&limit=50')),
    soft('MAS TIN', () => pagosTercero(environment, http, 'MASTIN', minus(today, 120))),
    soft('cobranzas de POLIOCHO', () => readAll(store, 'contabilium_comprobantes?select=company,id,numero,cliente_id,cliente,tipo,fecha,total,saldo,moneda,tc,synced_at,asociado,vendedor,origen&company=eq.POLIOCHO&or=(saldo.gt.0.5,saldo.lt.-0.5)&order=id')),
    soft('reporte de saldos de proveedores', () => store.select('contabilium_saldos_reporte?select=company,fecha_reporte,razon_social,saldo,moneda&tipo=eq.proveedores&company=in.(POLIPLAST,FOAMFACTORY)&order=fecha_reporte.desc&limit=2000')),
    readManual(store),
  ]);
  const vista = cajas ? vistaCajas(cajas, saldos || [], unidades || []).cajas : [];
  // Del reporte, solo el último de cada empresa.
  const ultimo = new Map();
  for (const row of reporte || []) if (!ultimo.has(row.company)) ultimo.set(row.company, row.fecha_reporte);
  const reporteUltimo = reporte ? reporte.filter((row) => ultimo.get(row.company) === row.fecha_reporte) : null;
  const cobranzas = deudas ? clientBalances(deudas, { today }).totals.deben : null;
  const sercobCuenta = sercob ? cuentaSercob(sercob, comisiones || [], today) : null;
  return {
    today,
    tenencias: informeTenencias({ cheques: cheques || [], cajas: vista, today }),
    p8: informeP8({ cheques: cheques || [], promoCajas: vista.filter((c) => esPromo(c)), cobranzas, sercob: sercobCuenta, manual, today }),
    mastin: informeMastin({ reporte: reporteUltimo, mastin: mastin ? cuentaMastin(mastin, { sinMigracion: mastin.some((p) => p.sinMigracion) }) : null, manual, today }),
    manual: { promo: manual.promo, deudasP8: manual.deudasP8, mastinPagos: manual.mastinPagos, mastinFavor: manual.mastinFavor },
    manualBy: manual.by, manualAt: manual.at,
    chequesLeidos: Boolean(cheques), cajasLeidas: Boolean(cajas),
    errores: [...new Set(errores)],
  };
}

async function deliver(store, to, mail, environment, http) {
  if (!gmailEnabled(environment)) throw new Error('Gmail sin configurar en el servidor');
  const sender = await senderFor(store, { environment });
  if (!sender.account) throw new Error(sender.aviso || 'info@ no está conectada');
  const accessToken = await refreshAccessToken({ refreshToken: sender.account.refresh_token, clientId: environment.GOOGLE_CLIENT_ID, clientSecret: environment.GOOGLE_CLIENT_SECRET }, http);
  await sendMessage({ accessToken, raw: buildRawMessage({ from: sender.from, to, subject: mail.subject, body: mail.body }) }, http);
}

const LINK = `Ver en la app: ${APP_URL} (Gerencia → Administración → Tesorería)`;

/** Lo llama el cron de alertas (cada hora): los lunes (o el primer día hábil de la semana) manda los tres informes. */
export async function tenenciasSemanalSiToca({ environment = process.env, http = fetch, now = Date.now(), calendar = null, store = null } = {}) {
  const st = store || db(environment, http);
  const dest = await recipientsFor(MAIL_TIPO, st);
  if (!dest.activo) return { ok: true, skipped: 'apagado' };
  const pause = await readStatus(st, 'automations-pause');
  if (pause.paused) return { ok: true, skipped: 'lo automático está en pausa' };
  const envio = await readStatus(st, INFORMES_ENVIO_KEY);
  const today = arToday(now);
  const cal = calendar || workingDays({ store: st, http });
  const hoy = await cal.hoy(now);
  const toca = tocaEnviar({ envio, today, habilHoy: hoy.habil, hora: horaAR(now) });
  if (!toca.toca) return { ok: true, skipped: toca.motivo };
  const at = new Date(now).toISOString();
  try {
    const data = await loadInformes(st, environment, http, { today });
    await deliver(st, dest.to, informesMail({ ...data, today, link: LINK }), environment, http);
    await st.upsert('crm_system_status', [{ key: INFORMES_ENVIO_KEY, ok: true, last_run_at: at, detail: { semana: toca.semana, dia: today, para: dest.to, at } }]);
    return { ok: true, enviado: dest.para.length };
  } catch (error) {
    const msg = String(error?.message || error).slice(0, 200);
    const intentos = envio.intentosSemana === toca.semana ? Number(envio.intentos || 0) + 1 : 1;
    await st.upsert('crm_system_status', [{ key: INFORMES_ENVIO_KEY, ok: false, last_run_at: at, detail: { ...envio, intentosSemana: toca.semana, intentos, error: msg, at } }]).catch(() => null);
    return { ok: false, error: msg };
  }
}

// action 'tesoreria-informes'.
export async function tesoreriaInformesAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin, scope = scopeFor } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const mail = String(caller.email || '').toLowerCase();
  const admin = Boolean(isAdmin?.(mail));
  const who = admin ? { role: 'admin' } : await scope(mail, environment, http);
  if (!admin && who?.role !== 'gerencia') return { status: 403, body: { error: 'Solo administradores y Gerencia.' } };
  const store = db(environment, http);
  const op = request.body?.op || 'read';
  const at = new Date().toISOString();

  if (op === 'save-manual') {
    if (!admin) return { status: 403, body: { error: 'Solo un administrador carga estos datos.' } };
    const manual = cleanManual(request.body?.manual);
    await store.upsert('crm_system_status', [{ key: INFORMES_KEY, ok: true, last_run_at: at, detail: { ...manual, by: mail, at } }]);
    return { status: 200, body: { ok: true, manual, by: mail, at } };
  }
  if (op === 'test-mail') {
    if (!admin) return { status: 403, body: { error: 'Solo un administrador manda la prueba.' } };
    const today = arToday();
    try {
      const data = await loadInformes(store, environment, http, { today });
      await deliver(store, mail, informesMail({ ...data, today, prueba: true, link: LINK }), environment, http);
      return { status: 200, body: { ok: true, para: mail } };
    } catch (error) { return { status: 200, body: { ok: false, error: `No salió: ${String(error?.message || error).slice(0, 200)}` } }; }
  }
  if (op !== 'read') return { status: 400, body: { error: 'Operación desconocida.' } };
  const today = arToday();
  const [data, envio, dest] = await Promise.all([
    loadInformes(store, environment, http, { today }),
    readStatus(store, INFORMES_ENVIO_KEY),
    recipientsFor(MAIL_TIPO, store).catch(() => null),
  ]);
  return { status: 200, body: { ok: true, ...data, envio: { semana: envio.semana || '', dia: envio.dia || '', error: envio.error || '', activo: Boolean(dest?.activo), para: dest?.para || [] }, canEdit: admin } };
}
